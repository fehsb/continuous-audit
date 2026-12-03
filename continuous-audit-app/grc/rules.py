"""Regras do GRC, sem I/O (spec v2, A2). Fonte de cada regra: Propostas/spec-grc-v2.md
e o levantamento (dataset PBI 861dbd6b para status; apps de PRD para o resto)."""
from datetime import date, datetime, timedelta, timezone
from typing import Optional

# ── Datas ───────────────────────────────────────────────────────────────────
def to_date(v) -> Optional[date]:
    """Data do SharePoint (UTC, ex. 2026-11-17T03:00:00Z) → data em BRT."""
    if not v:
        return None
    if isinstance(v, date) and not isinstance(v, datetime):
        return v
    s = str(v).replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None) - timedelta(hours=3)
    return dt.date()


# ── R3.1 Matriz de grau ─────────────────────────────────────────────────────
PROBS = ["Baixa", "Média", "Alta", "Muito Alta"]
IMPACTOS = ["Baixo", "Médio", "Alto", "Crítico"]
_MATRIZ = {
    "Baixa":      ["Baixo", "Baixo", "Médio", "Médio"],
    "Média":      ["Baixo", "Baixo", "Médio", "Alto"],
    "Alta":       ["Baixo", "Médio", "Alto", "Crítico"],
    "Muito Alta": ["Baixo", "Médio", "Alto", "Crítico"],
}
NIVEL = {"Baixo": 1, "Médio": 2, "Alto": 3, "Crítico": 4}


def grau(prob: Optional[str], impacto: Optional[str]) -> str:
    if prob in _MATRIZ and impacto in IMPACTOS:
        return _MATRIZ[prob][IMPACTOS.index(impacto)]
    return "Indefinido"


# ── R3.2 Valor vigente do risco ─────────────────────────────────────────────
def risco_vigente(risco: dict, assessments: list) -> dict:
    """Último ASSESSMENTS do risco (DATA_ASSESSMENT, depois id); senão os campos do RISCOS."""
    ult = None
    for a in assessments:
        k = (to_date(a.get("DATA_ASSESSMENT")) or date.min, int(a.get("_id") or a.get("id") or 0))
        if ult is None or k > ult[0]:
            ult = (k, a)
    if ult:
        a = ult[1]
        return {
            "fonte": "assessment", "data": to_date(a.get("DATA_ASSESSMENT")),
            "prob_inerente": a.get("ATUAL_PROBABILIDADE_INERENTE_R2"),
            "impacto_inerente": a.get("ATUAL_IMPACTO_INERENTE_R2"),
            "grau_inerente": a.get("ATUAL_GRAU_INERENTE_R2"),
            "prob_residual": a.get("ATUAL_PROBABILIDADE_RESIDUAL_R2"),
            "impacto_residual": a.get("ATUAL_IMPACTO_RESIDUAL_R2"),
            "grau_residual": a.get("ATUAL_GRAU_RESIDUAL_R2"),
        }
    return {
        "fonte": "cadastro", "data": None,
        "prob_inerente": risco.get("PROBABILIDADE_INERENTE_R2"),
        "impacto_inerente": risco.get("IMPACTO_INERENTE_R2"),
        "grau_inerente": risco.get("GRAU_INERENTE_R2"),
        "prob_residual": risco.get("PROBABILIDADE_RESIDUAL_R2"),
        "impacto_residual": risco.get("IMPACTO_RESIDUAL_R2"),
        "grau_residual": risco.get("GRAU_RESIDUAL_R2"),
    }


# ── R8.1 Status do plano (regra do PBI) ─────────────────────────────────────
def status_plano(plano: dict, novo_prazo: Optional[date], hoje: date) -> dict:
    prazo = to_date(plano.get("PRAZO_IMPLEMENTACAO"))
    fech = to_date(plano.get("DATA_FECHAMENTO"))
    if (plano.get("Status_excecoes") or "") == "Cancelado":
        st = "Cancelado"
    elif fech:
        st = "Concluído"
    elif novo_prazo:
        st = "Em atraso" if hoje > novo_prazo else "Prazo replanejado"
    else:
        st = "Em atraso" if (prazo and hoje > prazo) else "Em andamento"
    alvo = novo_prazo or prazo
    ref = fech or hoje
    atraso = (ref - alvo).days if alvo else None
    return {"status": st, "prazo": prazo, "novo_prazo": novo_prazo, "prazo_vigente": alvo,
            "fechamento": fech, "dias_atraso": atraso}


# ── R8.2/R8.3 Status do apontamento (regra do PBI) ──────────────────────────
def prazo_com_planos(prazo_apont: Optional[date], planos_st: list) -> Optional[date]:
    ativos = [p for p in planos_st if p["status"] != "Cancelado"]
    if not ativos:
        return prazo_apont
    conc = [p["prazo"] for p in ativos if p["status"] == "Concluído" and p["prazo"]]
    abertos = [p["prazo"] for p in ativos if p["status"] != "Concluído" and p["prazo"]]
    max_conc = max(conc) if conc else None
    cand = [d for d in abertos if max_conc is None or d > max_conc]
    if cand:
        return max(cand)
    return max_conc or prazo_apont


def status_apontamento(apont: dict, planos_st: list, novo_prazo: Optional[date], hoje: date) -> dict:
    prazo_ap = to_date(apont.get("Prazo_implementacao"))
    ativos = [p for p in planos_st if p["status"] != "Cancelado"]
    fech = to_date(apont.get("Data_Fechamento"))
    if not fech and ativos and all(p["status"] == "Concluído" for p in ativos):
        fs = [p["fechamento"] for p in ativos if p["fechamento"]]
        fech = max(fs) if fs else None
    prazo_cp = prazo_com_planos(prazo_ap, planos_st)
    if fech:
        st = "Concluído"
    elif novo_prazo:
        st = "Em atraso" if hoje > novo_prazo else "Prazo replanejado"
    else:
        st = "Em atraso" if (prazo_cp and hoje > prazo_cp) else "Em andamento"
    alvo = novo_prazo or prazo_cp
    ref = fech or hoje
    atraso = (ref - alvo).days if alvo else None
    return {"status": st, "prazo": prazo_ap, "prazo_com_planos": prazo_cp, "novo_prazo": novo_prazo,
            "prazo_vigente": alvo, "fechamento": fech, "dias_atraso": atraso,
            "tem_plano": bool(ativos)}


# ── R8.4 Aging e categoria do follow-up ─────────────────────────────────────
def aging(dias_atraso: Optional[int]) -> Optional[str]:
    if dias_atraso is None or dias_atraso <= 0:
        return None
    if dias_atraso <= 30:
        return "Até 30 dias"
    if dias_atraso <= 90:
        return "Entre 30 a 90 dias"
    return "Acima de 90 dias"


def categoria(status: str, dias_atraso: Optional[int], tem_plano: bool) -> Optional[str]:
    if status == "Concluído" or dias_atraso is None:
        return None
    if dias_atraso > 0:
        return "Em Atraso com Plano de Ação" if tem_plano else "Em Atraso sem Plano de Ação"
    if not tem_plano:
        return "Pendente de Plano de Ação"
    if dias_atraso >= -30:
        return "A Vencer nos Próximos 30 Dias"
    return "A Vencer (prazo mais distante)"


CATEGORIAS = ["Em Atraso sem Plano de Ação", "Em Atraso com Plano de Ação", "Pendente de Plano de Ação",
              "A Vencer nos Próximos 30 Dias", "A Vencer (prazo mais distante)"]


# ── R8.5 / 3.10 RAS ─────────────────────────────────────────────────────────
def ras_dias(criticidade: Optional[str], tem_plano: bool, conformidade: bool) -> Optional[int]:
    """Limite total da RAS em dias a partir da Data_Abertura; None = sem limite."""
    if not tem_plano:
        return 30
    c = (criticidade or "").strip()
    if c == "Alta":
        return 180
    if c == "Média":
        return 270
    if c == "Baixa":
        return 300 if conformidade else None
    return None  # Externo e valores fora da tabela


def status_ras(abertura: Optional[date], prazo_vigente: Optional[date], limite_dias: Optional[int],
               aprovacao_extensao: Optional[str] = None) -> dict:
    if limite_dias is None or not abertura:
        return {"status": "Sem limite RAS", "limite": None}
    limite = abertura + timedelta(days=limite_dias)
    if prazo_vigente and prazo_vigente > limite:
        if aprovacao_extensao:
            return {"status": f"Dentro do prazo estendido (aprovação {aprovacao_extensao})", "limite": limite}
        return {"status": "Acima da RAS", "limite": limite}
    return {"status": "Dentro da RAS", "limite": limite}


# ── Status RAS do painel: réplica do Status_RAS_Completo do dataset PBI 861dbd6b ─
RAS_DENTRO = "Dentro dos limites da RAS"
RAS_ACIMA = "Acima dos limites da RAS"
RAS_SEM_PLANO = "Plano de ação em atraso"
RAS_DIAS_PBI = {"Crítica": 30, "Alta": 180, "Média": 270, "Baixa": 300}
APROVADORES_RAS = ("COAUD", "CORI", "Líder de Auditoria", "Líder de GRC")


def status_ras_painel(abertura: Optional[date], criticidade: Optional[str], conformidade: bool,
                      tem_plano: bool, concluido_em: Optional[date], dias_atraso: Optional[int],
                      aprovador: Optional[str], hoje_: date) -> dict:
    """Igual ao PBI: compara a data de referência (hoje, ou o fechamento) com abertura + dias
    da criticidade; acima do limite só conta como 'Acima' se o apontamento está em atraso ou
    não tem extensão aprovada por COAUD/CORI/Líder. Sem limite (Externo, vazio, Baixa sem
    Conformidade) é sempre 'Dentro'."""
    if not abertura:
        return {"status": None, "limite": None}
    c = (criticidade or "").strip()
    sem_limite = not c or c == "Externo" or (c == "Baixa" and not conformidade)
    ref = concluido_em or hoje_
    if sem_limite:
        return {"status": RAS_DENTRO, "limite": None}
    if not tem_plano:
        lim = abertura + timedelta(days=30)
        return {"status": RAS_DENTRO if ref <= lim else RAS_SEM_PLANO, "limite": lim}
    dias = RAS_DIAS_PBI.get(c)
    if dias is None:   # criticidade fora da tabela: o DATEDIFF do PBI dá vazio e cai em "Acima"
        return {"status": RAS_ACIMA, "limite": None}
    lim = abertura + timedelta(days=dias)
    if (ref - lim).days <= 0:
        return {"status": RAS_DENTRO, "limite": lim}
    if dias_atraso is not None and dias_atraso > 0:
        return {"status": RAS_ACIMA, "limite": lim}
    if aprovador:
        return {"status": f"Dentro do Prazo estendido (aprovação {aprovador})", "limite": lim}
    return {"status": RAS_ACIMA, "limite": lim}


# ── R6.2 Status do pedido de extensão ───────────────────────────────────────
def status_pedido(req: dict) -> str:
    aprov = (req.get("Aprovador") or "").strip()
    dec = (req.get("AprovacaoGestor") or "").strip()
    if aprov == "Auto Aprovado":
        return "Aprovado"
    if dec == "Solicitação Recusada":
        return "Reprovado"
    if dec == "Solicitação Aprovada":
        return "Aprovado"
    if aprov in ("CORI", "COAUD"):
        return "Em deliberação comitê"
    if (req.get("Recomendacao") or "").strip() and (req.get("ViabilidadenoPrazo") or "").strip():
        return "Pendente aprovação"
    return "Avaliação pendente"


STATUS_PEDIDO = ["Avaliação pendente", "Pendente aprovação", "Em deliberação comitê", "Aprovado", "Reprovado"]


# ── R6.4 Quem pode decidir ──────────────────────────────────────────────────
ORIGENS_AUDITORIA = {"Auditoria Interna", "Auditoria Externa"}


def _local(email: Optional[str]) -> str:
    return (email or "").split("@")[0].strip().lower()


def pode_decidir(user_email: str, origem: Optional[str], resp_auditoria: Optional[str],
                 resp_riscos: Optional[str]) -> bool:
    """Compara pela parte antes do @ (o tenant tem @cerc.com e @cerc.inf.br)."""
    u = _local(user_email)
    if not u:
        return False
    if origem in ORIGENS_AUDITORIA:
        return u in {_local(resp_auditoria), "cesar.cruz"}
    return u == _local(resp_riscos)


# ── 3.1 Apontamentos: cadastro e edição (regras do PRD_FERRAMENTA_GRC_CRUD) ─────
ORIGENS_SEM_RISCO = {"Reguladores", "Auditoria Externa"}
PESO = {"Baixo": 1, "Baixa": 1, "Médio": 2, "Média": 2, "Alto": 3, "Alta": 3, "Crítico": 4, "Crítica": 4}
GRAU_PARA_CRIT = {"Baixo": "Baixa", "Médio": "Média", "Alto": "Alta", "Crítico": "Crítica"}


def risco_mais_grave(graus: list) -> Optional[str]:
    gs = [g for g in graus if g in PESO]
    return max(gs, key=lambda g: PESO[g]) if gs else None


def criticidade_sugerida(graus_residuais: list) -> Optional[str]:
    """R1.3: pelo grau residual vigente do risco mais grave."""
    g = risco_mais_grave(graus_residuais)
    return GRAU_PARA_CRIT.get(g) if g else None


def validar_apontamento(d: dict, graus_residuais: list, origem_nome: Optional[str],
                        tinha_riscos: bool = False, edicao: bool = False) -> list:
    """Lista de erros (vazia = pode salvar). d: titulo, descricao, origem, criticidade,
    data_abertura, diretoria, area, riscos (lista de ids)."""
    erros = []
    for k, rot in (("origem", "Origem"), ("titulo", "Título"), ("descricao", "Descrição"), ("criticidade", "Criticidade"),
                   ("diretoria", "Diretoria"), ("area", "Área")):
        if not str(d.get(k) or "").strip():
            erros.append(f"{rot} é obrigatório")
    if not edicao and not d.get("data_abertura"):
        erros.append("Data de abertura é obrigatória")
    riscos = d.get("riscos") or []
    if not riscos and origem_nome not in ORIGENS_SEM_RISCO:
        erros.append("Relacione ao menos um risco (só Reguladores e Auditoria Externa dispensam)")
    if edicao and tinha_riscos and not riscos:
        erros.append("Não é possível remover todos os riscos do apontamento")
    crit = d.get("criticidade")
    g = risco_mais_grave(graus_residuais)
    if crit and crit != "Externo" and g and PESO.get(crit, 0) > PESO[g]:
        erros.append(f"Criticidade {crit} maior que o grau residual do risco mais grave ({g}). "
                     f"Reavalie o risco ou ajuste a criticidade.")
    return erros


def id_apontamento(item_id) -> str:
    return f"GRCAP-{int(item_id) + 1000}"
