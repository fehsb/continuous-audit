"""Checagem de consulta pesada: aponta leitura de tabela gigante sem filtro da coluna que a divide.

Lê só o plano da consulta (EXPLAIN) e os metadados das tabelas (DESCRIBE DETAIL); a consulta em si
não é executada. Caso que originou a checagem: `JOIN foto ON e.ReferenceDt = foto.dt` não limita a
leitura a um dia, e a rodada diária passou a ler 464 TB e estourar o tempo.

Limites conhecidos: não avalia tabelas sem coluna de partição, nem um filtro que existe mas cobre
um período longo demais, nem testes em Python (o código não é executado no app).
"""
import json
import os
import re

LIMITE_BYTES = int(float(os.getenv("CA_HEAVY_SCAN_TB", "1")) * 10**12)

_RE_BLOCO = re.compile(r"^\(\d+\) ", re.M)
_RE_SCAN  = re.compile(r"^(?:Photon)?(?:Batch)?Scan (?:\w+ )?(`?[\w-]+`?\.`?[\w-]+`?\.`?[\w-]+`?)")
_RE_NAO_FILTRA = re.compile(r"isnotnull\([^()]*\)|\btrue\b", re.I)


def leituras(plano: str) -> list[dict]:
    """Leituras de tabela do EXPLAIN FORMATTED: [{tabela, filtro}]."""
    achadas = []
    for bloco in _RE_BLOCO.split(plano)[1:]:
        m = _RE_SCAN.match(bloco)
        if not m or re.search(r"^ReadSchema: struct<>\s*$", bloco, re.M):
            continue   # sem colunas lidas: responde só pelos metadados
        f = re.search(r"^PartitionFilters: \[(.*)\]\s*$", bloco, re.M)
        achadas.append({"tabela": m.group(1).replace("`", ""), "filtro": f.group(1) if f else ""})
    return achadas


def _filtra(filtro: str, colunas: list[str]) -> bool:
    util = _RE_NAO_FILTRA.sub("", filtro)
    return any(re.search(rf"\b{re.escape(c)}\b", util, re.I) for c in colunas)


def _lista(v) -> list[str]:
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            return []
    return list(v) if v is not None else []


def tabelas_pesadas(sql: str, consultar) -> list[dict]:
    """`consultar(sql) -> list[dict]` roda com o acesso do usuário.
    Devolve [{tabela, tb, colunas}] das leituras sem filtro de partição acima do limite."""
    corpo = sql.strip().rstrip(";")
    linhas = consultar(f"EXPLAIN FORMATTED SELECT * FROM (\n{corpo}\n) __check")
    plano = "\n".join(str(v) for r in linhas for v in r.values())
    por_tabela: dict[str, list[str]] = {}
    for l in leituras(plano):
        por_tabela.setdefault(l["tabela"], []).append(l["filtro"])
    pesadas = []
    for tabela, filtros in por_tabela.items():
        nome = ".".join(f"`{p}`" for p in tabela.split("."))
        try:
            d = consultar(f"DESCRIBE DETAIL {nome}")[0]
        except Exception:
            continue   # sem acesso aos metadados: não dá para avaliar esta tabela
        colunas, tamanho = _lista(d.get("partitionColumns")), int(d.get("sizeInBytes") or 0)
        if colunas and tamanho > LIMITE_BYTES and not all(_filtra(f, colunas) for f in filtros):
            pesadas.append({"tabela": tabela, "tb": round(tamanho / 10**12, 1), "colunas": colunas})
    return pesadas


def mensagem(pesadas: list[dict]) -> str:
    partes = []
    for p in pesadas:
        col, tb = p["colunas"][0], f"{p['tb']:g}".replace(".", ",")
        partes.append(
            f"A consulta lê a tabela {p['tabela']} inteira ({tb} TB), porque não há filtro direto em "
            f"{' / '.join(p['colunas'])}.\n"
            f"Coloque a data no WHERE, por exemplo: WHERE {col} = (SELECT max({col}) FROM {p['tabela']}). "
            "Filtrar a data só pelo JOIN não reduz a leitura.")
    return "\n\n".join(partes)
