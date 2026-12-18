"""Monta as visões do GRC a partir das listas do SharePoint (painel, fila, matriz)."""
import re
from collections import defaultdict
from datetime import date, datetime
from zoneinfo import ZoneInfo

from . import rules, sharepoint as sp

L_APONT = "APONTAMENTOS_DE_RISCOS"
L_PLANOS = "PLANOS_DE_ACAO"
L_EXT = "EXTENSAO_PRAZOS"
L_REQ = "REQUISICAO_DE_PRAZOS"
L_RISCOS = "RISCOS"
L_ASSESS = "ASSESSMENTS"
L_CONTROLES = "CONTROLES"
L_AREAS = "AREAS"
L_DIRET = "DIRETORIAS"
L_ORIGEM = "ORIGEM"
LISTAS_TELAS = ("APONTAMENTOS_DE_RISCOS", "PLANOS_DE_ACAO", "EXTENSAO_PRAZOS", "REQUISICAO_DE_PRAZOS",
                "RISCOS", "ASSESSMENTS", "CONTROLES", "AREAS", "DIRETORIAS", "ORIGEM")


def _prefetch(*names) -> None:
    """Busca as listas em paralelo (o Graph responde uma por vez; em série dava ~12 s)."""
    from concurrent.futures import ThreadPoolExecutor
    sp.site_id()
    for n in names:
        sp.list_id(n)
    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(sp.items, names))


def hoje() -> date:
    return datetime.now(ZoneInfo("America/Sao_Paulo")).date()


def _d(v):
    return v.isoformat() if isinstance(v, date) else v


def _lk(item: dict, field: str):
    v = item.get(field + "LookupId")
    return str(v) if v not in (None, "") else None


def _multi(item: dict, field: str) -> list:
    v = item.get(field) or []
    return [str(x.get("LookupId")) for x in v if isinstance(x, dict) and x.get("LookupId") is not None]


def _by_id(rows: list) -> dict:
    return {str(r["_id"]): r for r in rows}


def referencias() -> dict:
    users = sp.users_by_lookup_id()
    areas = {str(a["_id"]): {"nome": a.get("Area"), "resp": users.get(str(a.get("Responsavel_AreaLookupId") or ""))}
             for a in sp.items(L_AREAS)}
    diret = {str(d["_id"]): {"nome": d.get("Diretoria"), "resp": users.get(str(d.get("Responsavel_DiretoriaLookupId") or ""))}
             for d in sp.items(L_DIRET)}
    origem = {str(o["_id"]): o.get("Origem") for o in sp.items(L_ORIGEM)}
    return {"areas": areas, "diretorias": diret, "origens": origem}


def _base():
    _prefetch(L_AREAS, L_DIRET, L_ORIGEM, L_APONT, L_PLANOS, L_EXT, L_REQ, L_RISCOS)
    ref = referencias()
    aponts = sp.items(L_APONT)
    planos = sp.items(L_PLANOS)
    exts = sp.items(L_EXT)
    reqs = sp.items(L_REQ)
    riscos = _by_id(sp.items(L_RISCOS))
    return ref, aponts, planos, exts, reqs, riscos


def _novo_prazo_por_plano(exts: list) -> dict:
    out = {}
    for e in exts:
        pid = _lk(e, "PLANO_DE_ACAO_ID")
        d = rules.to_date(e.get("NOVO_PRAZO"))
        if pid and d and (pid not in out or d > out[pid]):
            out[pid] = d
    return out


def _qtd_ext_por_plano(exts: list) -> dict:
    out = defaultdict(int)
    for e in exts:
        pid = _lk(e, "PLANO_DE_ACAO_ID")
        if pid:
            out[pid] += 1
    return out


# ── Painel de apontamentos (3.8) ────────────────────────────────────────────
def painel() -> dict:
    ref, aponts, planos, exts, reqs, riscos = _base()
    h = hoje()
    np_plano = _novo_prazo_por_plano(exts)
    qtd_ext = _qtd_ext_por_plano(exts)
    planos_por_ap = defaultdict(list)
    for p in planos:
        ap = _lk(p, "Apontamento_ID")
        if ap:
            planos_por_ap[ap].append(p)
    ext_por_ap = defaultdict(list)
    for e in exts:
        ap = _lk(e, "APONTAMENTO_ID")
        if ap:
            ext_por_ap[ap].append(e)
    aprov_por_ap = {}
    for r in sorted(reqs, key=lambda r: r.get("Created") or ""):
        ap = _lk(r, "Apontamento_ID")
        if ap and r.get("AprovacaoGestor") == "Solicitação Aprovada" and (r.get("Aprovador") or "") in rules.APROVADORES_RAS:
            aprov_por_ap[ap] = r.get("Aprovador")

    out = []
    for a in aponts:
        aid = str(a["_id"])
        pls = []
        for p in planos_por_ap.get(aid, []):
            st = rules.status_plano(p, np_plano.get(str(p["_id"])), h)
            st.update({"id": p.get("PLANO_DE_ACAO_ID"), "descricao": (p.get("DESCRICAO_PLANO_DE_ACAO") or "")[:400],
                       "area": ref["areas"].get(_lk(p, "AREA_PLANO_DE_ACAO") or "", {}).get("nome"),
                       "repactuacoes": qtd_ext.get(str(p["_id"]), 0),
                       "assumido": rules._st(p.get("Status_excecoes")) == rules._st(rules.ASSUM)})   # só leitura: renovação anual
            pls.append(st)
        cancelados = {str(p["_id"]) for p in planos_por_ap.get(aid, []) if p.get("Status_excecoes") == "Cancelado"}
        nps = [rules.to_date(e.get("NOVO_PRAZO")) for e in ext_por_ap.get(aid, [])
               if _lk(e, "PLANO_DE_ACAO_ID") not in cancelados]
        nps = [d for d in nps if d]
        st = rules.status_apontamento(a, pls, max(nps) if nps else None, h)
        rids = _multi(a, "RISCOS_RELACIONADOS")
        conform = any((riscos.get(r) or {}).get("CATEGORIA_RISCO_R0") == "Conformidade" for r in rids)
        abertura = rules.to_date(a.get("Data_Abertura"))
        fech_bruto = rules.to_date(a.get("Data_Fechamento"))
        ras = rules.status_ras_painel(
            abertura, a.get("Criticidade"), conform, bool(planos_por_ap.get(aid)),
            fech_bruto if st["status"] == "Concluído" else None, st["dias_atraso"], aprov_por_ap.get(aid), h)
        area = ref["areas"].get(_lk(a, "Area_apontamento") or "", {})
        dire = ref["diretorias"].get(_lk(a, "Diretoria_responsavel_pelo_apont") or "", {})
        out.append({
            "id": a.get("Apontamento_ID"), "titulo": a.get("Titulo_Apontamento"),
            "descricao": (a.get("Descricao_Apontamento") or "")[:600],
            "origem": ref["origens"].get(_lk(a, "Origem") or ""), "criticidade": a.get("Criticidade"),
            "ciclo": a.get("Ciclo"), "area": area.get("nome"), "diretoria": dire.get("nome"),
            "responsavel": area.get("resp") or dire.get("resp"),
            "abertura": _d(abertura), "status": st["status"], "prazo": _d(st["prazo"]),
            "prazo_com_planos": _d(st["prazo_com_planos"]), "novo_prazo": _d(st["novo_prazo"]),
            "prazo_vigente": _d(st["prazo_vigente"]), "fechamento": _d(st["fechamento"]),
            "dias_atraso": st["dias_atraso"], "aging": rules.aging(st["dias_atraso"]) if st["status"] != "Concluído" else None,
            "categoria": rules.categoria(st["status"], st["dias_atraso"], st["tem_plano"]),
            "ras": ras["status"], "ras_limite": _d(ras["limite"]),
            "riscos": [(riscos.get(r) or {}).get("RISCO_ID") for r in rids],
            "item_id": aid, "etag": a.get("_etag"), "sim": bool(a.get("_sim")), "titulo_completo": a.get("Titulo_Apontamento"),
            "descricao_completa": a.get("Descricao_Apontamento"), "origem_id": _lk(a, "Origem"),
            "area_id": _lk(a, "Area_apontamento"), "dire_id": _lk(a, "Diretoria_responsavel_pelo_apont"),
            "risco_ids": rids, "top5": a.get("TOP_5_RISK"),
            "planos": [{k: _d(v) for k, v in p.items()} for p in pls],
        })
    out.sort(key=lambda x: (int(re.sub(r"\D", "", x["id"] or "") or 0), int(x["item_id"])), reverse=True)
    return {"hoje": h.isoformat(), "site": sp.site_path(), "apontamentos": out, "categorias": rules.CATEGORIAS}


# ── Fila de pedidos de prazo (3.6) ──────────────────────────────────────────
def fila_extensoes(user_email: str) -> dict:
    ref, aponts, planos, exts, reqs, riscos = _base()
    h = hoje()
    aps = _by_id(aponts)
    pls = _by_id(planos)
    np_plano = _novo_prazo_por_plano(exts)
    qtd_ext = _qtd_ext_por_plano(exts)
    resp_aud = next((v["resp"] for v in ref["areas"].values() if v["nome"] == "Auditoria Interna"), None)
    resp_ris = next((v["resp"] for v in ref["areas"].values() if v["nome"] == "Riscos e Compliance"), None)
    out = []
    for r in reqs:
        a = aps.get(_lk(r, "Apontamento_ID") or "") or {}
        p = pls.get(_lk(r, "PLANO_DE_ACAO_ID") or "") or {}
        origem = ref["origens"].get(_lk(a, "Origem") or "")
        crit = a.get("Criticidade")
        rids = _multi(a, "RISCOS_RELACIONADOS")
        conform = any((riscos.get(x) or {}).get("CATEGORIA_RISCO_R0") == "Conformidade" for x in rids)
        abertura = rules.to_date(a.get("Data_Abertura"))
        desejado = rules.to_date(r.get("PrazoDesejado"))
        if crit == "Externo":
            ras_txt, ras_lim = "Externo: sempre deliberação", None
        else:
            lim = rules.ras_dias(crit, True, conform)
            st = rules.status_ras(abertura, desejado, lim)
            ras_txt, ras_lim = st["status"], st["limite"]
        prazo_atual = np_plano.get(str(p.get("_id"))) or rules.to_date(p.get("PRAZO_IMPLEMENTACAO"))
        status = rules.status_pedido(r)
        out.append({
            "item_id": r["_id"], "etag": r["_etag"], "extensao_id": r.get("EXTENSAO_ID"), "status": status,
            "apontamento": a.get("Apontamento_ID"), "titulo": a.get("Titulo_Apontamento"),
            "origem": origem, "criticidade": crit,
            "area": ref["areas"].get(_lk(a, "Area_apontamento") or "", {}).get("nome"),
            "diretoria": ref["diretorias"].get(_lk(a, "Diretoria_responsavel_pelo_apont") or "", {}).get("nome"),
            "plano": p.get("PLANO_DE_ACAO_ID"), "plano_descricao": (p.get("DESCRICAO_PLANO_DE_ACAO") or "")[:400],
            "prazo_atual": _d(prazo_atual), "prazo_desejado": _d(desejado),
            "repactuacoes": qtd_ext.get(str(p.get("_id")), 0),
            "ras": ras_txt, "ras_limite": _d(ras_lim),
            "justificativa": r.get("JustificativadaSolicitacao"),
            "detalhamento": r.get("DetalhamentoEvolucaodoPlanodeAca"),
            "viabilidade": r.get("ViabilidadenoPrazo"), "recomendacao": r.get("Recomendacao"),
            "aprovador": r.get("Aprovador"), "decisao": r.get("AprovacaoGestor"),
            "comentario": r.get("ComentarioGestor"), "criado": r.get("Created"),
            "pode_decidir": rules.pode_decidir(user_email, origem, resp_aud, resp_ris) if user_email else False,
        })
    out.sort(key=lambda x: x["criado"] or "", reverse=True)
    return {"hoje": h.isoformat(), "site": sp.site_path(), "pedidos": out, "status": rules.STATUS_PEDIDO,
            "resp_auditoria": resp_aud, "resp_riscos": resp_ris}


def com_permissao(fila: dict, user_email: str) -> dict:
    """A fila em cache é a mesma para todos; o 'pode decidir' é calculado por usuário."""
    ra, rr = fila.get("resp_auditoria"), fila.get("resp_riscos")
    peds = [{**p, "pode_decidir": rules.pode_decidir(user_email, p["origem"], ra, rr)} for p in fila["pedidos"]]
    return {**fila, "pedidos": peds}


# ── Matriz de riscos (3.9) ──────────────────────────────────────────────────
# Histórico fechado do PBI "[PRD] Ferramenta_GRC - Dashboard Matriz de Riscos" (tabelas Evolucao_GRC,
# 2023_Status_Apontamentos e 2024_Status_Apontamentos, importadas de planilha; lidas em 04/12/2026).
EVOLUCAO_HIST = [
    {"periodo": "2023", "processos_periodo": 280, "processos": 280, "ap_atraso": 7, "ap_andamento": 41, "ap_replanejados": 11,
     "ap_concluidos": 51, "ap_em_curso": 52, "ap_total": 110, "riscos_alto": 87, "riscos_medio": 156, "riscos_baixo": 65,
     "riscos_critico": 0, "riscos": 308, "controles": 205, "ctrl_preventivo": 171, "ctrl_detectivo": 42, "ctrl_diretivo": 12,
     "ctrl_corretivo": 4},
    {"periodo": "2024", "processos_periodo": 128, "processos": 328, "ap_atraso": 42, "ap_andamento": 28, "ap_replanejados": 6,
     "ap_concluidos": 126, "ap_em_curso": 34, "ap_total": 202, "riscos_alto": 127, "riscos_medio": 205, "riscos_baixo": 118,
     "riscos_critico": 4, "riscos": 454, "controles": 434, "ctrl_preventivo": 104, "ctrl_detectivo": 23, "ctrl_diretivo": 17,
     "ctrl_corretivo": 3},
]
STATUS_HIST = {"2023": {"Concluído": 51, "Em andamento": 41, "Prazo reagendado": 11, "Em atraso": 7},
               "2024": {"Concluído": 126, "Em atraso": 42, "Em andamento": 28, "Prazo replanejado": 6}}


def matriz() -> dict:
    _prefetch(L_RISCOS, L_ASSESS, L_CONTROLES, L_APONT, "PROCESSOS", "SUBCATEGORIA_RISCOS_R1", L_AREAS, L_DIRET)
    riscos = sp.items(L_RISCOS)
    assess = sp.items(L_ASSESS)
    controles = sp.items(L_CONTROLES)
    aponts = sp.items(L_APONT)
    processos = sp.items("PROCESSOS")
    r1 = {str(x["_id"]): x.get("SUBCATEGORIA_RISCO_R1") for x in sp.items("SUBCATEGORIA_RISCOS_R1")}
    areas = {str(a["_id"]): a.get("Area") for a in sp.items(L_AREAS)}
    diret = {str(d["_id"]): d.get("Diretoria") for d in sp.items(L_DIRET)}
    proc = {str(p["_id"]): {"diretoria": diret.get(_lk(p, "DIRETORIA_PROCESSO") or ""), "area": areas.get(_lk(p, "AREA_PROCESSO") or ""),
                            "modificado": (p.get("Modified") or p.get("_modified") or "")[:10]} for p in processos}
    por_risco = defaultdict(list)
    for a in assess:
        rid = _lk(a, "RISCO_AVALIADO")
        if rid:
            por_risco[rid].append(a)
    ctrl_por_risco = defaultdict(int)
    for c in controles:
        for rid in _multi(c, "RISCOS_RELACIONADOS"):
            ctrl_por_risco[rid] += 1
    abertos_por_risco = defaultdict(int)
    for a in aponts:
        if not a.get("Data_Fechamento"):
            for rid in _multi(a, "RISCOS_RELACIONADOS"):
                abertos_por_risco[rid] += 1
    out = []
    for r in riscos:
        rid = str(r["_id"])
        v = rules.risco_vigente(r, por_risco.get(rid, []))
        out.append({
            "item_id": rid, "id": r.get("RISCO_ID"), "titulo": r.get("TITULO_RISCO"), "categoria": r.get("CATEGORIA_RISCO_R0"),
            "fonte": v["fonte"], "data_assessment": _d(v["data"]),
            "prob_inerente": v["prob_inerente"], "impacto_inerente": v["impacto_inerente"],
            "grau_inerente": v["grau_inerente"], "prob_residual": v["prob_residual"],
            "impacto_residual": v["impacto_residual"], "grau_residual": v["grau_residual"],
            "controles": ctrl_por_risco.get(rid, 0), "apontamentos_abertos": abertos_por_risco.get(rid, 0),
            "processos": len(_multi(r, "PROCESSOS_RELACIONADOS")),
            "subcategoria": r1.get(_lk(r, "SUBCATEGORIA_RISCO_R1") or ""),
            "diretorias": sorted({proc[p]["diretoria"] for p in _multi(r, "PROCESSOS_RELACIONADOS") if p in proc and proc[p]["diretoria"]}),
            "areas": sorted({proc[p]["area"] for p in _multi(r, "PROCESSOS_RELACIONADOS") if p in proc and proc[p]["area"]}),
        })
    out.sort(key=lambda x: x["id"] or "")
    fechados = sum(1 for a in aponts if a.get("Data_Fechamento"))
    hoje_ = {"periodo": f"hoje ({hoje().strftime('%d/%m/%Y')})", "processos": len(processos), "riscos": len(out),
             "riscos_critico": sum(1 for x in out if x["grau_inerente"] == "Crítico"),
             "riscos_alto": sum(1 for x in out if x["grau_inerente"] == "Alto"),
             "riscos_medio": sum(1 for x in out if x["grau_inerente"] == "Médio"),
             "riscos_baixo": sum(1 for x in out if x["grau_inerente"] == "Baixo"),
             "controles": len(controles), "ap_concluidos": fechados, "ap_em_curso": len(aponts) - fechados, "ap_total": len(aponts)}
    return {"site": sp.site_path(), "riscos": out, "probs": rules.PROBS, "impactos": rules.IMPACTOS,
            "totais": {"processos": len(processos), "riscos": len(out), "controles": len(controles)},
            "processos": list(proc.values()), "evolucao": EVOLUCAO_HIST + [hoje_], "status_hist": STATUS_HIST}
