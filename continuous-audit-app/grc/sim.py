"""Modo Simulação: grava numa camada própria, por cima da leitura ao vivo do PRD.

O app lê o SharePoint de PRD normalmente. No modo Simulação, cada gravação (criar ou
alterar item) vira uma linha em `tb_grc_simulacao` (Delta) e é aplicada por cima dos
itens lidos. Nada vai para o SharePoint e nenhum fluxo do Power Automate dispara.

- Itens criados na simulação recebem IDs a partir de 900001 (o GRCAP fica GRCAP-901001…),
  para nunca se confundirem com itens reais.
- eTag de item tocado na simulação = "sim-<seq>"; um eTag velho dá conflito, igual ao Graph.
- Local (sem banco): GRC_SIM_FILE aponta para um JSON que faz o papel da tabela.
- "Zerar simulação" apaga as linhas da tabela.
"""
import copy
import json
import os
import threading
import time
from datetime import datetime, timezone

_lock = threading.Lock()
_rows = {"v": None}
SIM_BASE_ID = 900000


def _table() -> str:
    return f"{os.getenv('CA_CATALOG', 'compliance')}.{os.getenv('CA_SCHEMA', 'continuous_audit')}.tb_grc_simulacao"


def _file():
    return os.getenv("GRC_SIM_FILE")


def _load() -> list:
    if _rows["v"] is not None:
        return _rows["v"]
    if _file():
        rows = json.load(open(_file())) if os.path.exists(_file()) else []
    else:
        import db
        db.execute(f"CREATE TABLE IF NOT EXISTS {_table()} (seq BIGINT, ts TIMESTAMP, usuario STRING, "
                   f"lista STRING, item_id STRING, op STRING, campos STRING)")
        rows = [{**r, "campos": json.loads(r["campos"] or "{}")}
                for r in db.query(f"SELECT seq, usuario, lista, item_id, op, campos FROM {_table()} ORDER BY seq")]
    _rows["v"] = rows
    return rows


def _append(row: dict) -> None:
    if _file():
        rows = (json.load(open(_file())) if os.path.exists(_file()) else []) + [row]
        json.dump(rows, open(_file(), "w"), ensure_ascii=False)
    else:
        import db
        db.execute(f"INSERT INTO {_table()} VALUES (:seq, :ts, :u, :l, :i, :op, :c)",
                   {"seq": row["seq"], "ts": datetime.now(timezone.utc).replace(tzinfo=None), "u": row["usuario"],
                    "l": row["lista"], "i": row["item_id"], "op": row["op"],
                    "c": json.dumps(row["campos"], ensure_ascii=False)})
    _rows["v"] = None


def reset() -> int:
    with _lock:
        n = len(_load())
        if _file():
            json.dump([], open(_file(), "w"))
        else:
            import db
            db.execute(f"DELETE FROM {_table()}")
        _rows["v"] = None
        return n


def resumo() -> dict:
    rows = _load()
    return {"gravacoes": len(rows), "criados": sum(1 for r in rows if r["op"] == "create"),
            "ultima": max((r["seq"] for r in rows), default=None)}


# ── forma de leitura ─────────────────────────────────────────────────────────
def _to_read_shape(campos: dict, lookup_label) -> dict:
    """Campos no formato de gravação do Graph → formato em que o Graph devolve na leitura."""
    out = {}
    for k, v in campos.items():
        if k.endswith("@odata.type"):
            continue
        if k.endswith("LookupId"):
            base = k[:-len("LookupId")]
            if isinstance(v, list):
                out[base] = [{"LookupId": int(x), "LookupValue": lookup_label(base, str(x))} for x in v]
            else:
                out[k] = str(v) if v not in (None, "") else None
        else:
            out[k] = v
    return out


def overlay(name: str, base: list, lookup_label) -> list:
    rows = [r for r in _load() if r["lista"] == name]
    if not rows:
        return base
    by_id = {str(i["_id"]): i for i in base}
    out = {k: v for k, v in by_id.items()}
    for r in rows:
        f = _to_read_shape(r["campos"], lookup_label)
        iid = r["item_id"]
        if r["op"] == "create":
            now = datetime.fromtimestamp(r["seq"] / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            out[iid] = {**f, "id": iid, "_id": iid, "Created": now, "Modified": now, "_modified": now,
                        "_modified_by": r["usuario"], "_sim": True}
        elif iid in out:
            it = copy.copy(out[iid])
            it.update(f)
            it["_modified_by"] = r["usuario"]
            it["_sim"] = True
            out[iid] = it
        out[iid]["_etag"] = f'"sim-{r["seq"]}"'
    return list(out.values())


def write(name: str, item_id, campos: dict, etag, atual: dict, usuario: str, id_campos=None) -> dict:
    """Grava na simulação. `atual` = item como está agora (com overlay), para checar o eTag."""
    from .sharepoint import ConflictError
    with _lock:
        if item_id is not None:
            if etag and atual and atual.get("_etag") != etag:
                raise ConflictError(412, "Alguém alterou este item depois que você abriu. Recarregue e tente de novo.")
            op, iid = "update", str(item_id)
        else:
            criados = [int(r["item_id"]) for r in _load() if r["lista"] == name and r["op"] == "create"]
            op, iid = "create", str(max(criados, default=SIM_BASE_ID) + 1)
            if id_campos:
                campos = {**campos, **id_campos(iid)}
        seq = int(time.time() * 1000)
        _append({"seq": seq, "usuario": usuario, "lista": name, "item_id": iid, "op": op, "campos": campos})
        return {"id": iid, "eTag": f'"sim-{seq}"'}
