"""Saúde do cadastro: junta numa tela o que está incompleto, incoerente ou fora da regra.

Só lê e aponta; nunca grava. Cada verificação confere algo que já existe no app:
- "regra": regra que o app já aplica ao gravar (rules.py); dado antigo pode estar fora dela.
- "atencao": merece olhar, mas não fere regra.
- "organizacao": higiene do cadastro (insumo para revisar a estrutura de riscos).
As situações de apontamento e plano vêm do Painel (mesma regra), para não haver dois números.
"""
import re
from difflib import SequenceMatcher

from . import rules

_PES = {"Baixo": 1, "Médio": 2, "Alto": 3, "Crítico": 4}
_PC = {"Baixa": 1, "Média": 2, "Alta": 3, "Crítica": 4}
_EF_OK = rules.CTRL_BONS
_ORIGEM_SEM_RISCO = rules.ORIGENS_SEM_RISCO   # R1.4: só estas dispensam o risco
SEMELHANCA = 0.9


def _norm(s) -> str:
    return re.sub(r"\s+", " ", str(s or "").lower()).strip()


def _neutro(p: dict) -> bool:
    """Processo genérico "sem processo associado" (ex.: GRCPR-Neutro) não conta como processo."""
    return "neutro" in _norm(p.get("codigo")) or "sem processo" in _norm(p.get("processo"))


def pares_parecidos(riscos: list, limite: float = SEMELHANCA) -> list:
    """Pares de riscos com título quase igual. Filtro rápido antes da comparação completa."""
    ts = [(r, _norm(r.get("titulo"))) for r in riscos if r.get("titulo")]
    out = []
    for i in range(len(ts)):
        a, ta = ts[i]
        for j in range(i + 1, len(ts)):
            b, tb = ts[j]
            if abs(len(ta) - len(tb)) > 25:
                continue
            m = SequenceMatcher(None, ta, tb)
            if m.real_quick_ratio() > limite and m.quick_ratio() > limite and m.ratio() > limite:
                out.append((a, b))
    return out


def calcular(cad: dict, painel: dict) -> dict:
    R, C, P = cad.get("riscos") or [], cad.get("controles") or [], cad.get("processos") or []
    A, PL = cad.get("apontamentos") or [], cad.get("planos") or []
    rid = {r["item_id"]: r for r in R}
    cid = {c["item_id"]: c for c in C}
    neutros = {p["item_id"] for p in P if _neutro(p)}
    pa = {a["item_id"]: a for a in painel.get("apontamentos") or []}
    abertos = [a for a in A if a.get("aberto")]
    ab_ids = {a["item_id"] for a in abertos}

    def risco(r):
        return {"tipo": "risco", "item_id": r["item_id"], "codigo": r.get("codigo")}

    def ap(a):
        return {"tipo": "apontamento", "item_id": a["item_id"], "codigo": a.get("codigo")}

    def plano(p):
        return {"tipo": "plano", "item_id": p["item_id"], "codigo": p.get("codigo"), "ap_item_id": p.get("ap_id")}

    def grau(g):
        return _PES.get(g or "")

    ck = []

    def add(area, tipo, cid_, titulo, explica, itens):
        ck.append({"id": cid_, "area": area, "tipo": tipo, "titulo": titulo, "explica": explica,
                   "n": len(itens), "itens": itens})

    # ── Apontamentos e planos
    add("apontamentos", "regra", "ap_sem_risco", "Apontamento sem risco",
        "Só Reguladores e Auditoria Externa dispensam o risco.",
        [ap(a) for a in abertos if not a.get("risco_ids")
         and (pa.get(a["item_id"]) or {}).get("origem") not in _ORIGEM_SEM_RISCO])

    def acima(a):
        gs = [grau((rid.get(x) or {}).get("grau_residual")) for x in a.get("risco_ids") or []]
        gs = [g for g in gs if g]
        return a.get("criticidade") in _PC and gs and _PC[a["criticidade"]] > max(gs)
    add("apontamentos", "atencao", "ap_acima", "Criticidade acima do risco",
        "A criticidade está acima do grau residual atual do risco. A trava só vale ao criar ou ao mudar a criticidade ou o risco.",
        [ap(a) for a in abertos if acima(a)])
    add("apontamentos", "atencao", "ap_atraso_sem_plano", "Em atraso sem plano de ação",
        "Mesma categoria do Painel.",
        [ap(a) for a in abertos if (pa.get(a["item_id"]) or {}).get("categoria") == "Em Atraso sem Plano de Ação"])
    assumidos = {p["item_id"] for p in PL if p.get("assumido")}
    atraso, renov = [], []
    for a in painel.get("apontamentos") or []:
        for p in a.get("planos") or []:
            if p.get("status") == "Em atraso":
                (renov if p.get("assumido") else atraso).append(
                    {"tipo": "plano", "item_id": None, "codigo": p.get("id"), "ap_item_id": a.get("item_id")})
    add("apontamentos", "atencao", "plano_atraso", "Plano em atraso",
        "Mesma regra do Painel: prazo com as prorrogações aprovadas.", atraso)
    add("apontamentos", "atencao", "assumido_vencido", "Risco assumido com renovação vencida",
        "O prazo de renovação da decisão de assumir o risco passou. No Painel, conta como plano em atraso.", renov)
    add("apontamentos", "organizacao", "ap_falta_encerrar", "Planos concluídos, falta encerrar",
        "Todos os planos foram concluídos, mas o apontamento segue sem data de encerramento.",
        [ap(a) for a in abertos if (pa.get(a["item_id"]) or {}).get("status") == "Concluído"])
    add("apontamentos", "organizacao", "plano_ap_encerrado", "Plano aberto em apontamento encerrado",
        "O apontamento foi encerrado, mas o plano ficou sem conclusão.",
        [plano(p) for p in PL if p.get("aberto") and p.get("ap_id") and p["ap_id"] not in ab_ids and p["item_id"] not in assumidos])
    add("apontamentos", "organizacao", "plano_orfao", "Plano sem apontamento",
        "Plano solto, sem apontamento ligado.", [plano(p) for p in PL if not p.get("ap_id")])
    add("apontamentos", "organizacao", "ap_multi", "Apontamento antigo com mais de um risco",
        "Permitido para os antigos; a regra de um risco vale para os novos e para quem trocar os riscos.",
        [ap(a) for a in abertos if len(a.get("risco_ids") or []) > 1])

    # ── Riscos
    def sem_ctrl_bom(r):
        return not any((cid.get(x) or {}).get("efetividade") in _EF_OK for x in r.get("controle_ids") or [])
    add("riscos", "atencao", "res_sem_ctrl", "Residual abaixo do inerente sem controle efetivo",
        "Na criação, o app trava o residual igual ao inerente sem controle bom. Estes vieram de reavaliações ou de controles que pioraram depois.",
        [risco(r) for r in R if grau(r.get("grau_residual")) and grau(r.get("grau_inerente"))
         and grau(r["grau_residual"]) < grau(r["grau_inerente"]) and sem_ctrl_bom(r)])
    add("riscos", "regra", "res_maior", "Residual acima do inerente",
        "O residual não pode ser pior que o inerente.",
        [risco(r) for r in R if grau(r.get("grau_residual")) and grau(r.get("grau_inerente"))
         and grau(r["grau_residual"]) > grau(r["grau_inerente"])])

    def grau_errado(r):
        for t in ("inerente", "residual"):
            g = rules.grau(r.get(f"prob_{t}"), r.get(f"impacto_{t}"))
            if r.get(f"grau_{t}") and g != "Indefinido" and g != r[f"grau_{t}"]:
                return True
        return False
    add("riscos", "regra", "grau_pxi", "Grau diferente de probabilidade × impacto",
        "O grau gravado não bate com a tabela da matriz.", [risco(r) for r in R if grau_errado(r)])
    add("riscos", "atencao", "risco_sem_ctrl", "Risco sem controle",
        "Nenhum controle ligado; o residual fica igual ao inerente.",
        [risco(r) for r in R if not r.get("controle_ids")])
    add("riscos", "organizacao", "nunca_reavaliado", "Nunca reavaliado",
        "O grau vem do cadastro, sem nenhuma reavaliação.", [risco(r) for r in R if r.get("fonte") == "cadastro"])
    add("riscos", "organizacao", "titulo_parecido", "Títulos quase iguais",
        "Pares de riscos com título muito parecido: podem ser duplicados ou sobrepostos.",
        [{"tipo": "par", "itens": [risco(a), risco(b)]} for a, b in pares_parecidos(R)])
    add("riscos", "organizacao", "risco_sem_proc", "Risco sem processo",
        "Inclui os ligados só ao processo genérico \"sem processo associado\".",
        [risco(r) for r in R if not [x for x in r.get("processo_ids") or [] if x not in neutros]])

    # ── Controles e processos
    add("controles", "atencao", "ctrl_inexistente", "Controle inexistente ligado a risco",
        "O app recomenda abrir um apontamento quando o controle passa a ser inexistente.",
        [{"tipo": "controle", "item_id": c["item_id"], "codigo": c.get("codigo")} for c in C
         if c.get("efetividade") == "Inexistente" and c.get("risco_ids")])
    add("controles", "organizacao", "ctrl_sem_risco", "Controle sem risco",
        "Controle que não mitiga nenhum risco.",
        [{"tipo": "controle", "item_id": c["item_id"], "codigo": c.get("codigo")} for c in C if not c.get("risco_ids")])
    add("processos", "organizacao", "proc_sem_risco", "Processo sem risco",
        "Processo mapeado sem nenhum risco.",
        [{"tipo": "processo", "item_id": p["item_id"], "codigo": p.get("codigo")} for p in P
         if not p.get("risco_ids") and p["item_id"] not in neutros])

    return {"site": cad.get("site"), "hoje": painel.get("hoje"), "verificacoes": ck}
