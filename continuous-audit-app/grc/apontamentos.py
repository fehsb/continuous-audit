"""Aba Apontamentos & Planos (spec v2, 3.1 e 3.2): cadastro e edição de apontamentos.

Planos aparecem só para leitura (R2.1–R2.3): quem cria plano é o Cadastro de PA (F1, P2 em aberto).
"""
from collections import defaultdict
from datetime import date, timedelta
from typing import Optional

from . import rules, service as S, sharepoint as sp


def referencias() -> dict:
    S._prefetch(S.L_AREAS, S.L_DIRET, S.L_ORIGEM, S.L_RISCOS, S.L_ASSESS, "SUBCATEGORIA_RISCOS_R1")
    ref = S.referencias()
    r1 = {str(x["_id"]): x.get("SUBCATEGORIA_RISCO_R1") for x in sp.items("SUBCATEGORIA_RISCOS_R1")}
    por_risco = defaultdict(list)
    for a in sp.items(S.L_ASSESS):
        rid = S._lk(a, "RISCO_AVALIADO")
        if rid:
            por_risco[rid].append(a)
    riscos = []
    for r in sp.items(S.L_RISCOS):
        v = rules.risco_vigente(r, por_risco.get(str(r["_id"]), []))
        riscos.append({"id": str(r["_id"]), "codigo": r.get("RISCO_ID"), "titulo": (r.get("TITULO_RISCO") or "")[:200],
                       "categoria": r.get("CATEGORIA_RISCO_R0"), "grau_residual": v["grau_residual"],
                       "r1": r1.get(S._lk(r, "SUBCATEGORIA_RISCO_R1") or "")})
    riscos.sort(key=lambda x: x["codigo"] or "")
    ordena = lambda d: sorted(({"id": k, "nome": v} for k, v in d.items() if v), key=lambda x: x["nome"])  # noqa: E731
    return {
        "origens": ordena(ref["origens"]),
        "diretorias": ordena({k: v["nome"] for k, v in ref["diretorias"].items()}),
        "areas": ordena({k: v["nome"] for k, v in ref["areas"].items()}),
        "riscos": riscos,
        "criticidades": sp.choices(S.L_APONT, "Criticidade"),
        "top5": [c for c in sp.choices(S.L_APONT, "TOP_5_RISK") if "(legado)" not in c],
        "origens_sem_risco": sorted(rules.ORIGENS_SEM_RISCO),
    }


def _iso(d: str) -> str:
    """'AAAA-MM-DD' (data BRT) → meia-noite BRT em UTC, como o Power Apps grava."""
    return f"{d[:10]}T03:00:00Z"


def _graus(ref: dict, ids: list) -> list:
    g = {r["id"]: r["grau_residual"] for r in ref["riscos"]}
    return [g.get(str(i)) for i in ids]


class Invalido(Exception):
    def __init__(self, erros):
        super().__init__("; ".join(erros))
        self.erros = erros


def salvar(item_id: Optional[str], body: dict, etag: Optional[str], ref: Optional[dict] = None) -> dict:
    ref = ref or referencias()
    origem_nome = next((o["nome"] for o in ref["origens"] if o["id"] == str(body.get("origem") or "")), None)
    riscos = [str(x) for x in (body.get("riscos") or [])]
    atual = None
    if item_id is not None:
        atual = next((a for a in sp.items(S.L_APONT, fresh=True) if str(a["_id"]) == str(item_id)), None)
        if not atual:
            raise Invalido(["Apontamento não encontrado"])
    antes_regra = None if atual is None else {
        "criticidade": atual.get("Criticidade"), "riscos": S._multi(atual, "RISCOS_RELACIONADOS"),
        "fechado": bool(atual.get("Data_Fechamento"))}
    erros = rules.validar_apontamento(
        {**body, "riscos": riscos}, _graus(ref, riscos), origem_nome,
        tinha_riscos=bool(atual and S._multi(atual, "RISCOS_RELACIONADOS")), edicao=atual is not None,
        antes=antes_regra)
    if erros:
        raise Invalido(erros)

    campos = {
        "Titulo_Apontamento": body["titulo"].strip(),
        "Descricao_Apontamento": body["descricao"].strip(),
        "Criticidade": body["criticidade"],
        "OrigemLookupId": int(body["origem"]),
        "Diretoria_responsavel_pelo_apontLookupId": int(body["diretoria"]),
        "Area_apontamentoLookupId": int(body["area"]),
        "TOP_5_RISK": body.get("top5") or None,
        "RISCOS_RELACIONADOSLookupId@odata.type": "Collection(Edm.Int32)",
        "RISCOS_RELACIONADOSLookupId": [int(x) for x in riscos],
    }
    if atual is None:
        ab = date.fromisoformat(body["data_abertura"][:10])
        campos.update({"Data_Abertura": _iso(ab.isoformat()),
                       "Prazo_implementacao": _iso((ab + timedelta(days=30)).isoformat()),   # R1.2
                       "Ciclo": str(ab.year)})
        r = sp.create_item(S.L_APONT, campos, lambda i: {"Apontamento_ID": rules.id_apontamento(i)})   # P3
        novo = rules.id_apontamento(r["id"])
        return {"ok": True, "item_id": r["id"], "id": novo, "antes": {}, "depois": {**campos, "Apontamento_ID": novo}}

    # edição (R1.4): só os campos editáveis; exige mudança real
    antes = {
        "Titulo_Apontamento": atual.get("Titulo_Apontamento"), "Descricao_Apontamento": atual.get("Descricao_Apontamento"),
        "Criticidade": atual.get("Criticidade"), "OrigemLookupId": S._lk(atual, "Origem"),
        "Diretoria_responsavel_pelo_apontLookupId": S._lk(atual, "Diretoria_responsavel_pelo_apont"),
        "Area_apontamentoLookupId": S._lk(atual, "Area_apontamento"), "TOP_5_RISK": atual.get("TOP_5_RISK"),
        "RISCOS_RELACIONADOSLookupId": sorted(int(x) for x in S._multi(atual, "RISCOS_RELACIONADOS")),
    }
    novo = {k: (sorted(v) if isinstance(v, list) else (str(v) if k.endswith("LookupId") and v is not None else v))
            for k, v in campos.items() if not k.endswith("@odata.type")}
    mudou = {k: v for k, v in novo.items() if (antes.get(k) or None) != (v or None)}
    if not mudou:
        raise Invalido(["Nada mudou"])
    sp.update_item(S.L_APONT, item_id, campos, etag)
    depois = dict(mudou)
    if (body.get("motivo") or "").strip():
        depois["_motivo"] = body["motivo"].strip()        # justificativa (mudança de criticidade) vai para o histórico
    return {"ok": True, "item_id": item_id, "id": atual.get("Apontamento_ID"),
            "antes": {k: antes.get(k) for k in mudou}, "depois": depois}
