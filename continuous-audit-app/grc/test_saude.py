"""Saúde do cadastro: cada verificação só lê e aponta; nenhuma regra nova."""
from grc import saude


def _cad():
    return {
        "riscos": [
            {"item_id": "1", "codigo": "R1", "titulo": "Falha no registro de cédulas", "grau_inerente": "Alto", "grau_residual": "Baixo",
             "prob_inerente": "Alta", "impacto_inerente": "Alto", "prob_residual": "Baixa", "impacto_residual": "Baixo",
             "controle_ids": [], "processo_ids": ["9"], "fonte": "assessment"},
            {"item_id": "2", "codigo": "R2", "titulo": "Falha no registro de cédula", "grau_inerente": "Médio", "grau_residual": "Médio",
             "controle_ids": ["5"], "processo_ids": ["8"], "fonte": "cadastro"},
        ],
        "controles": [{"item_id": "5", "codigo": "C5", "efetividade": "Efetivo", "risco_ids": ["2"]},
                      {"item_id": "6", "codigo": "C6", "efetividade": None, "risco_ids": []}],
        "processos": [{"item_id": "8", "codigo": "GRCPR-1", "processo": "Registro", "risco_ids": ["2"]},
                      {"item_id": "9", "codigo": "GRCPR-Neutro", "processo": "sem processo associado", "risco_ids": ["1"]}],
        "apontamentos": [{"item_id": "40", "codigo": "GRCAP-40", "aberto": True, "criticidade": "Alta", "risco_ids": ["2"]},
                         {"item_id": "41", "codigo": "GRCAP-41", "aberto": True, "criticidade": "Baixa", "risco_ids": []},
                         {"item_id": "42", "codigo": "GRCAP-42", "aberto": True, "criticidade": "Baixa", "risco_ids": []}],
        "planos": [{"item_id": "70", "codigo": "GRCPL-70", "ap_id": "40", "aberto": True, "assumido": True},
                   {"item_id": "71", "codigo": "GRCPL-71", "ap_id": None, "aberto": True}],
    }


def _painel():
    return {"hoje": "2026-12-18", "apontamentos": [
        {"item_id": "40", "status": "Em atraso", "categoria": "Em Atraso com Plano de Ação", "origem": "Auditoria Interna",
         "planos": [{"id": "GRCPL-70", "status": "Em atraso", "assumido": True}]},
        {"item_id": "41", "status": "Em atraso", "categoria": "Em Atraso sem Plano de Ação", "origem": "Reguladores", "planos": []},
        {"item_id": "42", "status": "Em andamento", "categoria": "Pendente de Plano de Ação", "origem": "Auditoria Interna", "planos": []}]}


def _n(r):
    return {c["id"]: c["n"] for c in r["verificacoes"]}


def test_verificacoes():
    n = _n(saude.calcular(_cad(), _painel()))
    assert n["ap_sem_risco"] == 1            # GRCAP-42; o 41 é de Reguladores (dispensado)
    assert n["ap_acima"] == 1                # Alta com risco Médio
    assert n["ap_atraso_sem_plano"] == 1     # categoria oficial do Painel
    assert n["plano_atraso"] == 0            # risco assumido vencido tem linha própria
    assert n["assumido_vencido"] == 1
    assert n["plano_orfao"] == 1
    assert n["res_sem_ctrl"] == 1            # R1: Alto → Baixo sem controle
    assert n["grau_pxi"] == 0
    assert n["risco_sem_ctrl"] == 1 and n["nunca_reavaliado"] == 1
    assert n["risco_sem_proc"] == 1          # só ligado ao processo genérico
    assert n["proc_sem_risco"] == 0          # o genérico não entra
    assert n["ctrl_sem_risco"] == 1
    assert n["titulo_parecido"] == 1


def test_pendente_de_plano_nao_e_problema():
    n = _n(saude.calcular(_cad(), _painel()))
    assert n["ap_atraso_sem_plano"] == 1     # o 42 está dentro dos 30 dias: não entra
