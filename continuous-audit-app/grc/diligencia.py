"""Página "Diligência com Apontamentos" do PBI "[PRD] Dashboard Apontamentos de Riscos"
(dataset 861dbd6b), replicada a partir das medidas e colunas calculadas lidas em 04/12/2026.

Duas etapas:
- base(): uma linha por apontamento com os campos que as medidas usam (cacheada);
- calcular(): as medidas para as datas e filtros escolhidos na tela (rápido, sem Graph).

Fidelidade ao PBI: a página usa o Data_Fechamento gravado no apontamento (não o fechamento
derivado dos planos) e o "Tempo em atraso (dias)" calculado com o prazo com planos ou o
novo prazo da extensão. As regras abaixo citam a medida de origem.
"""
from collections import defaultdict
from datetime import date, timedelta
from typing import Optional

from . import rules, service, sharepoint as sp
from .service import _lk, _multi, _d

CRIT_DIAS = {"Crítica": 30, "Alta": 180, "Média": 270, "Baixa": 300}
FORA, DENTRO = "Concluído Fora do Prazo", "Concluído Dentro do Prazo"
AGING = ["Até 30 dias", "Entre 30 a 90 dias", "Acima de 90 dias"]
AGING_RAS = ["Até 30 dias", "Entre 30 e 90 dias", "Acima de 90 dias"]
RAS_GRP = ["Dentro dos limites da RAS", "Dentro do Prazo estendido (com aprovação)", "Acima dos limites da RAS",
           "Plano de ação em atraso"]


def _edate(d: date, meses: int) -> date:
    """EDATE do DAX: soma meses e prende no último dia do mês."""
    m = d.month - 1 + meses
    y, m = d.year + m // 12, m % 12 + 1
    import calendar
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def _aging(dias: Optional[int]) -> str:
    """APONTAMENTOS_DE_RISCOS[Aging Bucket] (vazio conta como <= 30, como no DAX)."""
    d = dias or 0
    return AGING[0] if d <= 30 else AGING[1] if d <= 90 else AGING[2]


# ── base por apontamento ────────────────────────────────────────────────────
def base() -> dict:
    painel = service.painel()          # status, RAS completo, origem, área etc. (já conferidos com o PBI)
    aponts = {str(a["_id"]): a for a in sp.items(service.L_APONT)}
    planos = sp.items(service.L_PLANOS)
    exts = sp.items(service.L_EXT)
    riscos = {str(r["_id"]): r for r in sp.items(service.L_RISCOS)}
    h = service.hoje()

    plano_por_id = {str(p["_id"]): p for p in planos}
    planos_por_ap = defaultdict(list)
    for p in planos:
        ap = _lk(p, "Apontamento_ID")
        if ap:
            planos_por_ap[ap].append(p)
    # PLANOS_DE_ACAO[Novo_prazo_medida]: maior NOVO_PRAZO das extensões do plano
    np_plano = defaultdict(lambda: None)
    ext_por_ap = defaultdict(list)
    for e in exts:
        pid, d = _lk(e, "PLANO_DE_ACAO_ID"), rules.to_date(e.get("NOVO_PRAZO"))
        if pid and d and (np_plano[pid] is None or d > np_plano[pid]):
            np_plano[pid] = d
        ap = _lk(e, "APONTAMENTO_ID")
        if ap:
            ext_por_ap[ap].append(e)

    out = []
    for r in painel["apontamentos"]:
        aid = r["item_id"]
        a = aponts.get(aid) or {}
        ab = rules.to_date(a.get("Data_Abertura"))
        fech = rules.to_date(a.get("Data_Fechamento"))          # coluna gravada (legado), como no PBI
        pls = planos_por_ap.get(aid, [])
        # extensões válidas: o plano ligado não está Cancelado (RELATED(...Status_excecoes) <> "Cancelado")
        evs = []
        for e in ext_por_ap.get(aid, []):
            pl = plano_por_id.get(_lk(e, "PLANO_DE_ACAO_ID") or "")
            if (pl or {}).get("Status_excecoes") == "Cancelado":
                continue
            npz = rules.to_date(e.get("NOVO_PRAZO"))
            if npz:
                evs.append((rules.to_date(e.get("DATA_ACORDO_NOVO_PRAZO")), npz))
        novo = max((n for _, n in evs), default=None)            # Novo_prazo_medida
        prazo_cp = rules.to_date(r.get("prazo_com_planos"))      # PRAZO_IMPLEMENTACAO_COM_PLANOS_DE_ACAO
        alvo = novo or prazo_cp
        tempo = ((fech or h) - alvo).days if alvo else None      # Tempo em atraso (dias)
        det = (FORA if (tempo or 0) > 0 else DENTRO) if fech else None   # Status_RAS_Detalhado (só concluídos)
        # Teve_Entrega_Parcial
        parcial = False
        if det == FORA:
            ativos = [p for p in pls if p.get("Status_excecoes") != "Cancelado"]
            ok = 0
            for p in ativos:
                pf = rules.to_date(p.get("DATA_FECHAMENTO"))
                if not pf:
                    continue
                pa = np_plano[str(p["_id"])] or rules.to_date(p.get("PRAZO_IMPLEMENTACAO"))
                if ((pf - pa).days if pa else 0) <= 0:
                    ok += 1
            parcial = len(ativos) > 1 and ok >= 1
        # Desvio_RAS e Aging Bucket RAS
        cats = [(riscos.get(x) or {}).get("CATEGORIA_RISCO_R0") or "" for x in _multi(a, "RISCOS_RELACIONADOS")]
        conform = any("Conformidade" in c for c in cats)
        crit = (a.get("Criticidade") or "").strip()
        sem_limite = not crit or crit == "Externo" or (crit == "Baixa" and not conform)
        ref = fech if (r["status"] == "Concluído" and fech) else h
        tem_plano = bool(pls)
        desvio = None
        if ab:
            if not tem_plano:
                desvio = (ref - (ab + timedelta(days=30))).days
            elif sem_limite:
                desvio = "Sem limite RAS"
            else:
                desvio = (ref - (ab + timedelta(days=CRIT_DIAS.get(crit, 0)))).days
        aging_ras = None
        if ab:
            if sem_limite:
                aging_ras = "Sem limite RAS"
            else:
                dv = desvio if isinstance(desvio, int) else None
                aging_ras = ("Dentro do prazo" if dv is None or dv <= 0 else AGING_RAS[0] if dv <= 30
                             else AGING_RAS[1] if dv <= 90 else AGING_RAS[2])
        aberturas_plano = [rules.to_date(p.get("DATA_ABERTURA")) for p in pls]
        aberturas_plano = [x for x in aberturas_plano if x]
        ras = r.get("ras")
        # Status_RAS (regra simples, usada no aging dos acima da RAS)
        if fech:
            ras_s = "Concluído"
        elif not ab:
            ras_s = None
        elif not tem_plano:
            ras_s = "Acima da RAS" if (h - ab).days > 30 else "Dentro da RAS"
        else:
            ras_s = "Acima da RAS" if isinstance(desvio, int) and desvio > 0 else "Dentro da RAS"
        out.append({
            "id": r["id"], "titulo": r["titulo"], "origem": r["origem"], "criticidade": r["criticidade"],
            "diretoria": r["diretoria"], "area": r["area"], "status": r["status"], "ras": ras,
            "ras_grp": "Dentro do Prazo estendido (com aprovação)" if ras and "Prazo estendido" in ras else ras,
            "abertura": ab, "fechamento": fech, "prazo_cp": prazo_cp, "novo_prazo": novo, "extensoes": evs,
            "plano_desde": min(aberturas_plano) if aberturas_plano else None,
            "tempo": tempo, "det": det, "parcial": parcial, "desvio": desvio, "aging_ras": aging_ras,
            "qtd_ext": len({rules.to_date(e.get("NOVO_PRAZO")) for e in ext_por_ap.get(aid, []) if e.get("NOVO_PRAZO")}),
            "tem_plano": tem_plano, "ras_simples": ras_s,
        })
    return {"hoje": h, "apontamentos": out}


# ── medidas ─────────────────────────────────────────────────────────────────
def _estado(a: dict, D: date) -> Optional[str]:
    """Estado do apontamento na data D (medidas "... NA DATA"). None = fora da base aberta."""
    ab, fe = a["abertura"], a["fechamento"]
    if not ab or ab > D or (fe and fe <= D):
        return None
    tem = a["plano_desde"] is not None and a["plano_desde"] <= D
    nps = [n for (da, n) in a["extensoes"] if da and da <= D]
    npd = max(nps) if nps else None
    vig = npd or a["prazo_cp"]
    if tem and vig and D > vig:
        return "atr_cp"
    if not tem and D > ab + timedelta(days=30):
        return "atr_sp"
    if npd and D <= npd:
        return "repl"
    if not npd and vig and D <= vig:
        return "and"
    return "outro"      # o PBI não conta em nenhuma das 4 (ex.: sem plano há menos de 30 dias e prazo vencido)


def _sem_plano(a: dict, D: date) -> bool:
    """Qtd Sem Plano de Acao NA DATA: aberto em D e sem plano aberto até D (sem a regra dos 30 dias)."""
    ab, fe = a["abertura"], a["fechamento"]
    if not ab or ab > D or (fe and fe <= D):
        return False
    return not (a["plano_desde"] and a["plano_desde"] <= D)


def _ciclo(rows: list, D: date, corte: date) -> dict:
    """Status dos Apontamentos por Diretoria + Diligência Concluídos, para um ciclo."""
    por = defaultdict(lambda: {"conc": 0, "and": 0, "atr_cp": 0, "atr_sp": 0, "repl": 0, "dentro": 0, "fora": 0})
    for a in rows:
        dr = a["diretoria"] or "(sem diretoria)"
        fe = a["fechamento"]
        if fe and corte <= fe <= D:
            por[dr]["conc"] += 1
            if a["det"] == FORA:
                por[dr]["fora"] += 1
            elif a["det"] == DENTRO:
                por[dr]["dentro"] += 1
        e = _estado(a, D)
        if e in ("and", "atr_cp", "atr_sp", "repl"):
            por[dr][e] += 1
    linhas = []
    for dr, v in por.items():
        tot = v["conc"] + v["and"] + v["atr_cp"] + v["atr_sp"] + v["repl"]
        if tot:
            linhas.append({"diretoria": dr, **v, "total": tot})
    linhas.sort(key=lambda x: -x["total"])
    s = lambda k: sum(x[k] for x in linhas)
    return {"data": D, "linhas": linhas, "total": s("total"), "concluidos": s("conc"),
            "em_atraso": s("atr_cp") + s("atr_sp"), "dentro": s("dentro"), "fora": s("fora")}


def calcular(b: dict, d1: date, d2: date, corte: date, f: dict, conc_ini: Optional[date], conc_fim: Optional[date]) -> dict:
    h = b["hoje"]
    rows = [a for a in b["apontamentos"]
            if all(not f.get(k) or a.get(k) == f[k] for k in ("origem", "diretoria", "area", "criticidade"))]

    c2, c1 = _ciclo(rows, d2, corte), _ciclo(rows, d1, corte)
    tot2, tot1 = c2["total"], c1["total"]
    atr2, atr1 = c2["em_atraso"], c1["em_atraso"]
    sp2 = sum(_sem_plano(a, d2) for a in rows)
    sp1 = sum(_sem_plano(a, d1) for a in rows)
    rp2 = sum(_estado(a, d2) == "repl" for a in rows)
    rp1 = sum(_estado(a, d1) == "repl" for a in rows)
    div = lambda x, y: (x / y) if y else 0.0
    kpis = {
        "concluidos": sum(1 for a in rows if a["fechamento"] and d1 <= a["fechamento"] <= d2),         # Variação Concluídos Texto
        "concluidos_fora": sum(1 for a in rows if a["fechamento"] and d1 < a["fechamento"] <= d2 and a["det"] == FORA),
        "pp_concluidos": div(c2["concluidos"], tot2) - div(c1["concluidos"], tot1),
        "atraso": atr2 - atr1, "pct_atraso": (atr2 / atr1 - 1) if atr1 else None,
        "pp_atraso": div(atr2, tot2) - div(atr1, tot1),
        "sem_plano": sp2 - sp1, "pp_sem_plano": div(sp2, tot2) - div(sp1, tot1),
        "replanejados": rp2 - rp1,
    }

    # Trimestres: um ponto no 1º dia de cada trimestre, de corte até d2 (Parâmetro Data[É Inicio Trimestre])
    tri = []
    q = date(corte.year, (corte.month - 1) // 3 * 3 + 1, 1)
    if q < corte:
        q = _edate(q, 3)
    while q <= d2:
        est = [_estado(a, q) for a in rows]
        abertos = sum(1 for a in rows if a["abertura"] and a["abertura"] <= q and (not a["fechamento"] or a["fechamento"] > q))
        atr = sum(1 for e in est if e in ("atr_cp", "atr_sp"))
        ini, fim = _edate(q, -3), q - timedelta(days=1)
        fo = sum(1 for a in rows if a["fechamento"] and ini <= a["fechamento"] <= fim and a["det"] == FORA)
        de = sum(1 for a in rows if a["fechamento"] and ini <= a["fechamento"] <= fim and a["det"] == DENTRO)
        tri.append({"data": q, "atraso": atr, "abertos": abertos, "pct_atraso": div(atr, abertos),
                    "fora": fo, "dentro": de, "pct_fora": div(fo, fo + de)})
        q = _edate(q, 3)

    # Concluídos no período escolhido (tabelas de baixo)
    conc = [a for a in rows if a["fechamento"] and (not conc_ini or a["fechamento"] >= conc_ini)
            and (not conc_fim or a["fechamento"] <= conc_fim)]
    crits = ["Alta", "Média", "Baixa", "Externo"]
    fora_crit = defaultdict(lambda: defaultdict(int))
    tot_dir = defaultdict(int)
    parcial = defaultdict(int)
    fora_dir = defaultdict(int)
    aging_altos = defaultdict(lambda: defaultdict(int))
    for a in conc:
        dr = a["diretoria"] or "(sem diretoria)"
        tot_dir[dr] += 1
        if a["det"] == FORA:
            fora_dir[dr] += 1
            fora_crit[dr][a["criticidade"] or "(vazio)"] += 1
            if a["parcial"]:
                parcial[dr] += 1
            if a["criticidade"] == "Alta":
                aging_altos[dr][_aging(a["tempo"])] += 1
    fora_tab = sorted(({"diretoria": dr, **{c: div(fora_crit[dr].get(c, 0), tot_dir[dr]) if fora_crit[dr].get(c) else None for c in crits},
                        "total": div(fora_dir[dr], tot_dir[dr])} for dr in tot_dir if fora_dir[dr]), key=lambda x: -x["total"])
    parc_tab = sorted(({"diretoria": dr, "pct": div(parcial[dr], fora_dir[dr])} for dr in parcial), key=lambda x: -x["pct"])
    aging_tab = sorted(({"diretoria": dr, **{k: v.get(k, 0) for k in AGING}, "total": sum(v.values())} for dr, v in aging_altos.items()),
                       key=lambda x: -x["total"])

    # RAS: aging dos em andamento acima da RAS e % de concluídos por status RAS
    ag_ras = defaultdict(lambda: defaultdict(int))
    for a in rows:
        if a["ras_simples"] == "Acima da RAS" and a["aging_ras"] in AGING_RAS:
            ag_ras[a["diretoria"] or "(sem diretoria)"][a["aging_ras"]] += 1
    ras_conc = defaultdict(lambda: defaultdict(int))
    for a in rows:
        if a["fechamento"] and corte <= a["fechamento"] <= d2 and a["ras_grp"]:
            ras_conc[a["diretoria"] or "(sem diretoria)"][a["ras_grp"]] += 1

    tabela = [{"id": a["id"], "origem": a["origem"], "criticidade": a["criticidade"], "titulo": a["titulo"],
               "diretoria": a["diretoria"], "area": a["area"], "abertura": _d(a["abertura"]), "extensoes": a["qtd_ext"],
               "tempo": a["tempo"], "status": a["status"], "ras": a["ras"], "desvio": a["desvio"], "tem_plano": a["tem_plano"]}
              for a in rows]

    return {
        "hoje": _d(h), "d1": _d(d1), "d2": _d(d2), "corte": _d(corte),
        "conc_ini": _d(conc_ini), "conc_fim": _d(conc_fim), "n": len(rows),
        "kpis": kpis,
        "ciclo_atual": {**c2, "data": _d(d2)}, "ciclo_anterior": {**c1, "data": _d(d1)},
        "trimestres": [{**t, "data": _d(t["data"])} for t in tri],
        "fora_prazo": {"criticidades": crits, "linhas": fora_tab,
                       "total": div(sum(fora_dir.values()), sum(tot_dir.values()))},
        "entrega_parcial": {"linhas": parc_tab, "total": div(sum(parcial.values()), sum(fora_dir.values()))},
        "aging_altos": {"buckets": AGING, "linhas": aging_tab},
        "aging_ras": {"buckets": AGING_RAS, "linhas": sorted(({"diretoria": dr, **{k: v.get(k, 0) for k in AGING_RAS},
                                                                "total": sum(v.values())} for dr, v in ag_ras.items()),
                                                              key=lambda x: x["diretoria"])},
        "ras_concluidos": {"grupos": RAS_GRP, "linhas": sorted(({"diretoria": dr, **{k: v.get(k, 0) for k in RAS_GRP},
                                                                  "total": sum(v.values())} for dr, v in ras_conc.items()),
                                                                key=lambda x: -x["total"])},
        "tabela": tabela,
        "opcoes": {k: sorted({a[k] for a in b["apontamentos"] if a.get(k)}) for k in ("origem", "diretoria", "area", "criticidade")},
    }


def padrao(h: date) -> dict:
    """Datas iniciais como no PBI salvo: corte 01/01/2024, comparação de 1º de junho (6 meses atrás) até hoje."""
    d1 = _edate(date(h.year, h.month, 1), -6)
    return {"corte": date(2024, 1, 1), "d1": d1, "d2": h, "conc_ini": date(2024, 1, 1), "conc_fim": h}
