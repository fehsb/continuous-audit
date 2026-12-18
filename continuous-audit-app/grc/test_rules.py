"""Testes de tabela das regras do GRC (sem rede): python -m pytest grc/test_rules.py"""
from datetime import date

from grc import rules as r
from grc import rules as R

H = date(2026, 12, 3)


def test_to_date_utc_para_brt():
    assert r.to_date("2026-11-17T03:00:00Z") == date(2026, 11, 17)
    assert r.to_date("2026-11-17T02:00:00Z") == date(2026, 11, 16)
    assert r.to_date(None) is None


def test_matriz_grau():
    casos = {("Baixa", "Baixo"): "Baixo", ("Baixa", "Crítico"): "Médio", ("Média", "Crítico"): "Alto",
             ("Alta", "Médio"): "Médio", ("Alta", "Crítico"): "Crítico", ("Muito Alta", "Alto"): "Alto",
             ("Média", "Alto"): "Médio", ("x", "Alto"): "Indefinido"}
    for (p, i), g in casos.items():
        assert r.grau(p, i) == g, (p, i)


def test_risco_vigente_usa_ultimo_assessment():
    risco = {"GRAU_RESIDUAL_R2": "Alto"}
    a1 = {"_id": "1", "DATA_ASSESSMENT": "2026-01-10T03:00:00Z", "ATUAL_GRAU_RESIDUAL_R2": "Médio"}
    a2 = {"_id": "2", "DATA_ASSESSMENT": "2026-05-10T03:00:00Z", "ATUAL_GRAU_RESIDUAL_R2": "Baixo"}
    assert r.risco_vigente(risco, [a1, a2])["grau_residual"] == "Baixo"
    assert r.risco_vigente(risco, [])["grau_residual"] == "Alto"


def _p(prazo, fech=None, canc=False):
    return {"PRAZO_IMPLEMENTACAO": prazo, "DATA_FECHAMENTO": fech, "Status_excecoes": "Cancelado" if canc else None}


def test_status_plano():
    assert r.status_plano(_p("2026-12-01T03:00:00Z", canc=True), None, H)["status"] == "Cancelado"
    assert r.status_plano(_p("2026-12-01T03:00:00Z", "2026-11-30T03:00:00Z"), None, H)["status"] == "Concluído"
    assert r.status_plano(_p("2026-12-01T03:00:00Z"), None, H)["status"] == "Em atraso"
    assert r.status_plano(_p("2026-12-10T03:00:00Z"), None, H)["status"] == "Em andamento"
    assert r.status_plano(_p("2026-12-01T03:00:00Z"), date(2027, 1, 1), H)["status"] == "Prazo replanejado"
    assert r.status_plano(_p("2026-11-01T03:00:00Z"), date(2026, 12, 1), H)["status"] == "Em atraso"
    assert r.status_plano(_p("2026-12-01T03:00:00Z"), None, H)["dias_atraso"] == 2


def test_status_apontamento():
    ap = {"Prazo_implementacao": "2026-11-01T03:00:00Z"}
    assert r.status_apontamento(ap, [], None, H)["status"] == "Em atraso"
    conc = r.status_plano(_p("2026-11-20T03:00:00Z", "2026-11-25T03:00:00Z"), None, H)
    st = r.status_apontamento(ap, [conc], None, H)
    assert st["status"] == "Concluído" and st["fechamento"] == date(2026, 11, 25)
    aberto = r.status_plano(_p("2027-01-10T03:00:00Z"), None, H)
    st = r.status_apontamento(ap, [conc, aberto], None, H)
    assert st["status"] == "Em andamento" and st["prazo_com_planos"] == date(2027, 1, 10)
    canc = r.status_plano(_p("2027-01-10T03:00:00Z", canc=True), None, H)
    assert r.status_apontamento(ap, [canc], None, H)["tem_plano"] is False


def test_categoria_e_aging():
    assert r.categoria("Em atraso", 5, False) == "Em Atraso sem Plano de Ação"
    assert r.categoria("Em atraso", 5, True) == "Em Atraso com Plano de Ação"
    assert r.categoria("Em andamento", -10, False) == "Pendente de Plano de Ação"
    assert r.categoria("Em andamento", -10, True) == "A Vencer nos Próximos 30 Dias"
    assert r.categoria("Em andamento", -31, True) == "A Vencer (prazo mais distante)"
    assert r.categoria("Concluído", 5, True) is None
    assert [r.aging(d) for d in (0, 30, 31, 90, 91)] == [None, "Até 30 dias", "Entre 30 a 90 dias",
                                                          "Entre 30 a 90 dias", "Acima de 90 dias"]


def test_ras():
    assert r.ras_dias("Alta", True, False) == 180
    assert r.ras_dias("Média", True, False) == 270
    assert r.ras_dias("Baixa", True, True) == 300
    assert r.ras_dias("Baixa", True, False) is None
    assert r.ras_dias("Externo", True, True) is None
    assert r.ras_dias("Alta", False, False) == 30
    ab = date(2026, 1, 1)
    assert r.status_ras(ab, date(2026, 6, 30), 180)["status"] == "Dentro da RAS"
    assert r.status_ras(ab, date(2026, 7, 1), 180)["status"] == "Acima da RAS"
    assert r.status_ras(ab, date(2026, 7, 1), 180, "Líder de GRC")["status"].startswith("Dentro do prazo estendido")
    assert r.status_ras(ab, date(2030, 1, 1), None)["status"] == "Sem limite RAS"


def test_ras_painel_pbi():
    ab, h = date(2026, 1, 1), date(2026, 12, 3)
    f = r.status_ras_painel
    # sem limite vem antes de "tem plano": Externo, vazio, Baixa sem Conformidade
    assert f(ab, "Externo", False, False, None, 50, None, h)["status"] == r.RAS_DENTRO
    assert f(ab, "Baixa", False, True, None, 50, None, h)["status"] == r.RAS_DENTRO
    # sem plano: 30 dias da abertura
    assert f(date(2026, 11, 10), "Alta", False, False, None, 0, None, h)["status"] == r.RAS_DENTRO
    assert f(ab, "Alta", False, False, None, 0, None, h)["status"] == r.RAS_SEM_PLANO
    # dentro do limite pela data de referência (não pelo prazo vigente)
    assert f(date(2026, 8, 1), "Alta", False, True, None, 5, None, h)["status"] == r.RAS_DENTRO
    # passou do limite: em atraso → Acima, mesmo com aprovação
    assert f(ab, "Alta", False, True, None, 3, "COAUD", h)["status"] == r.RAS_ACIMA
    # passou do limite, sem atraso: com aprovação → prazo estendido; sem → Acima
    assert f(ab, "Média", False, True, None, -10, "Líder de GRC", h)["status"] == "Dentro do Prazo estendido (aprovação Líder de GRC)"
    assert f(ab, "Média", False, True, None, -10, None, h)["status"] == r.RAS_ACIMA
    # concluído: referência é o fechamento
    assert f(ab, "Alta", False, True, date(2026, 6, 1), 0, None, h)["status"] == r.RAS_DENTRO
    assert f(None, "Alta", False, True, None, 0, None, h)["status"] is None


def test_status_pedido():
    assert r.status_pedido({"Aprovador": "Auto Aprovado"}) == "Aprovado"
    assert r.status_pedido({"Aprovador": "Líder de GRC", "AprovacaoGestor": "Solicitação Recusada"}) == "Reprovado"
    assert r.status_pedido({"Aprovador": "COAUD"}) == "Em deliberação comitê"
    assert r.status_pedido({"Aprovador": "Líder de GRC", "Recomendacao": "x", "ViabilidadenoPrazo": "y"}) == "Pendente aprovação"
    assert r.status_pedido({"Aprovador": "Líder de GRC"}) == "Avaliação pendente"


def test_pode_decidir():
    assert r.pode_decidir("ana@cerc.com", "Self Identified", "x@cerc.inf.br", "ana@cerc.inf.br")
    assert not r.pode_decidir("ana@cerc.com", "Auditoria Interna", "x@cerc.inf.br", "ana@cerc.inf.br")
    assert r.pode_decidir("cesar.cruz@cerc.com", "Auditoria Interna", "x@cerc.inf.br", "ana@cerc.inf.br")
    assert not r.pode_decidir("", "Self Identified", None, None)


def test_apontamento_crud():
    v = r.validar_apontamento
    ok = {"origem": "1", "titulo": "t", "descricao": "d", "criticidade": "Média", "data_abertura": "2026-12-01",
          "diretoria": "1", "area": "1", "riscos": ["5"]}
    assert v(ok, ["Médio"], "Riscos e Controles Internos") == []
    assert any("risco" in e for e in v({**ok, "riscos": []}, [], "Auditoria Interna"))
    assert v({**ok, "riscos": [], "criticidade": "Alta"}, [], "Reguladores") == []
    assert any("maior que o grau" in e for e in v({**ok, "criticidade": "Alta"}, ["Médio"], "Auditoria Interna"))
    assert v({**ok, "criticidade": "Externo"}, ["Baixo"], "Auditoria Interna") == []
    assert v({**ok, "criticidade": "Alta"}, ["Baixo", "Alto"], "Auditoria Interna") == []   # risco mais grave
    assert any("remover todos" in e for e in v({**ok, "riscos": []}, [], "Reguladores", tinha_riscos=True, edicao=True))
    assert r.criticidade_sugerida(["Baixo", "Alto", "Médio"]) == "Alta"
    assert r.id_apontamento(453) == "GRCAP-1453"


def test_risco_crud():
    ok = {"processos": ["1"], "titulo": "t", "descricao": "d", "r0": "Operacional", "r1": "3",
          "prob_inerente": "Alta", "impacto_inerente": "Alto", "prob_residual": "Média", "impacto_residual": "Médio",
          "mitigacao": "existente", "controles": ["9"]}
    v = r.validar_risco_novo
    assert v(ok, True) == []
    assert any("travado" in e for e in v(ok, False))                         # sem controle bom: residual = inerente
    assert v({**ok, "mitigacao": "nenhum", "controles": [], "prob_residual": "Alta", "impacto_residual": "Alto"}, False) == []
    assert any("maior que o inerente" in e for e in v({**ok, "prob_residual": "Muito Alta", "impacto_residual": "Crítico"}, True))
    assert any("processo" in e for e in v({**ok, "processos": []}, True))
    assert any("controle existente" in e for e in v({**ok, "controles": []}, True))
    assert r.residual_liberado(["Inefetivo", "Parcialmente efetivo"]) and not r.residual_liberado(["Inefetivo", None])
    assert r.validar_risco_edicao({**ok, "titulo": "  "}) == ["Título é obrigatório"]
    assert (r.id_risco(526), r.id_controle(552), r.id_processo(369)) == ("R1526", "C1552", "GRCPR-368")


def test_reavaliacao():
    ult = {"prob_inerente": "Alta", "impacto_inerente": "Alto", "prob_residual": "Média", "impacto_residual": "Alto",
           "grau_residual": "Médio"}
    base = {"data": "2026-12-04", "area_resp": "Riscos e Controles Internos", "prob_inerente": "Alta", "impacto_inerente": "Alto",
            "controle": "7", "efetividade": "Efetivo", "tipologia": "Preventivo", "frequencia": "Mensal", "operacionalizacao": "Manual"}
    v = r.validar_reavaliacao
    assert any("Nada mudou" in e for e in v({**base, "prob_residual": "Média", "impacto_residual": "Alto"}, ult))
    assert v({**base, "prob_residual": "Baixa", "impacto_residual": "Alto"}, ult) == []                       # Baixa×Alto = Médio (igual ao último)
    assert any("não pode aumentar" in e for e in v({**base, "prob_residual": "Alta", "impacto_residual": "Alto"}, ult))
    assert any("deve ser reduzido" in e for e in v({**base, "prob_residual": "Baixa", "impacto_residual": "Alto"}, ult, True))
    assert v({**base, "prob_residual": "Baixa", "impacto_residual": "Baixo"}, ult, True) == []
    rui = {**base, "efetividade": "Inefetivo"}
    assert any("não pode ser reduzido" in e for e in v({**rui, "prob_residual": "Baixa", "impacto_residual": "Baixo"}, ult))
    assert any("maior que o inerente" in e for e in v({**base, "prob_inerente": "Baixa", "impacto_inerente": "Baixo",
                                                      "prob_residual": "Média", "impacto_residual": "Alto"}, ult))   # E19
    sem = {k: x for k, x in base.items() if k not in ("controle", "tipologia", "frequencia", "operacionalizacao")}
    assert any("controle avaliado" in e for e in v({**sem, "prob_residual": "Baixa", "impacto_residual": "Baixo"}, ult))
    assert v({**sem, "controle_inexistente": True, "efetividade": "Inexistente", "prob_residual": "Alta",
              "impacto_residual": "Médio"}, ult) == []
    assert any("Tipologia" in e for e in v({**base, "tipologia": "", "prob_residual": "Baixa", "impacto_residual": "Baixo"}, ult))


def test_controle_processo_e_fila_planos():
    c = {"area": "1", "titulo": "t", "descricao": "d", "objetivo": "o", "efetividade": "Efetivo", "frequencia": "Mensal",
         "tipologia": "Preventivo", "operacionalizacao": "Manual", "riscos": ["2"]}
    assert r.validar_controle(c) == []
    assert any("risco" in e for e in r.validar_controle({**c, "riscos": []}))
    assert r.validar_controle({**c, "riscos": []}, via_risco=True) == []
    assert r.validar_controle({**c, "efetividade": ""}, edicao=True) == []       # atributo não entra na edição
    assert r.controle_vigente({"EFETIVIDADE_CONTROLE": "Inefetivo"}, [
        {"_id": "1", "DATA_ASSESSMENT": "2026-01-01T03:00:00Z", "ATUAL_EFETIVIDADE_CONTROLE": "Efetivo"},
        {"_id": "2", "DATA_ASSESSMENT": "2026-03-01T03:00:00Z", "ATUAL_EFETIVIDADE_CONTROLE": "Parcialmente efetivo"}])["efetividade"] == "Parcialmente efetivo"
    assert len(r.validar_processo({"macro": "m"})) == 4
    assert r.validar_decisao_plano("Em análise", "Aprovado", "") == []
    assert any("justificativa" in e for e in r.validar_decisao_plano("Em análise", "Reprovado", " "))
    assert any("já está" in e for e in r.validar_decisao_plano("Aprovado", "Aprovado", ""))
    assert r.norm_id(" grcap-1428 ") == "GRCAP-1428"


def test_diligencia_estado_na_data():
    from datetime import date
    from grc import diligencia as dg
    assert dg._edate(date(2026, 3, 31), -1) == date(2026, 2, 28)
    assert dg._edate(date(2026, 1, 15), -3) == date(2025, 10, 15)
    base = {"abertura": date(2026, 1, 1), "fechamento": None, "prazo_cp": date(2026, 3, 1), "plano_desde": None, "extensoes": []}
    assert dg._estado(base, date(2025, 12, 31)) is None                     # ainda não aberto
    assert dg._estado(base, date(2026, 1, 20)) == "and"                    # sem plano, dentro dos 30 dias
    assert dg._estado(base, date(2026, 2, 5)) == "atr_sp"                  # sem plano depois de 30 dias
    com_plano = {**base, "plano_desde": date(2026, 1, 10)}
    assert dg._estado(com_plano, date(2026, 3, 2)) == "atr_cp"             # plano e prazo vencido
    ext = {**com_plano, "extensoes": [(date(2026, 2, 20), date(2026, 6, 1))]}
    assert dg._estado(ext, date(2026, 3, 2)) == "repl"                     # extensão acordada antes da data
    assert dg._estado(ext, date(2026, 2, 19)) == "and"                     # extensão ainda não acordada
    assert dg._estado({**ext, "fechamento": date(2026, 3, 1)}, date(2026, 3, 2)) is None   # já fechado
    assert dg._sem_plano(base, date(2026, 1, 5)) and not dg._sem_plano(com_plano, date(2026, 1, 15))


# ── Baixa de apontamentos (app de encerramento) ─────────────────────────────
def _pl(i, status="", fech=None, obs=""):
    return {"id": str(i), "codigo": f"GRCPL-{i}", "status": status, "fech": fech, "obs": obs}


def test_decisoes_baixa():
    assert R.DEC_ASSUMIR in R.decisoes_baixa("Operacional", "Alta", True)
    assert R.DEC_ASSUMIR not in R.decisoes_baixa("Conformidade", "Alta", True)
    assert R.DEC_ASSUMIR not in R.decisoes_baixa("Operacional", "Crítica", True)
    assert R.DEC_ASSUMIR not in R.decisoes_baixa(None, "Alta", False)


def test_baixa_total_e_fechamento():
    h = date(2026, 12, 6)
    planos = [_pl(1, fech=date(2026, 5, 1)), _pl(2), _pl(3)]
    final, e = R.montar_baixa(R.DEC_TOTAL, planos, {"2": {"fech": date(2026, 11, 30)}, "3": {"status": "Cancelado"}}, [], h)
    assert not e
    assert R.validar_baixa(R.DEC_TOTAL, final, 1, 0) == []
    assert R.validar_baixa(R.DEC_TOTAL, final, 0, 0) == ["Anexe a evidência (obrigatória nesta opção)."]
    assert R.fechamento_apontamento(final) == date(2026, 11, 30)          # cancelado (hoje) não conta
    final2, _ = R.montar_baixa(R.DEC_TOTAL, planos, {"2": {"fech": date(2026, 11, 30)}}, [], h)
    assert "Todos os planos devem estar encerrados" in R.validar_baixa(R.DEC_TOTAL, final2, 1, 0)[0]


def test_baixa_travas():
    h = date(2026, 12, 6)
    planos = [_pl(1, fech=date(2026, 5, 1)), _pl(2, status="Cancelado", fech=date(2026, 1, 1)), _pl(3)]
    _, e = R.montar_baixa(R.DEC_PARCIAL, planos, {"1": {"status": "Cancelado"}}, [], h)
    assert e and "não pode ser alterado" in e[0]
    _, e = R.montar_baixa(R.DEC_PLANOS, planos, {"3": {"fech": date(2026, 12, 1)}}, [], h)
    assert e and "não pode ser preenchida" in e[0]
    final, e = R.montar_baixa(R.DEC_PLANOS, planos, {"3": {"status": "Cancelado"}}, [], h)
    assert not e and final[2]["fech"] == h
    assert R.validar_baixa(R.DEC_PLANOS, final, 0, 1) == ["É necessário manter ao menos 1 plano de ação ativo (sem status Cancelado)."]
    final, _ = R.montar_baixa(R.DEC_PLANOS, planos, {}, [{"fech": None}], h)
    assert R.validar_baixa(R.DEC_PLANOS, final, 0, 1) == []


def test_baixa_parcial():
    h = date(2026, 12, 6)
    planos = [_pl(1), _pl(2)]
    final, _ = R.montar_baixa(R.DEC_PARCIAL, planos, {"1": {"fech": date(2026, 12, 1)}}, [], h)
    assert R.validar_baixa(R.DEC_PARCIAL, final, 1, 0) == []
    final, _ = R.montar_baixa(R.DEC_PARCIAL, planos, {}, [], h)
    assert R.validar_baixa(R.DEC_PARCIAL, final, 1, 0)[0].startswith("Conclua ao menos 1 plano")


def test_baixa_assumir():
    h = date(2026, 12, 6)
    planos = [_pl(1), _pl(2, fech=date(2026, 3, 1))]
    final, e = R.montar_baixa(R.DEC_ASSUMIR, planos, {}, [{"fech": None}], h)
    assert not e
    assert final[0]["status"] == "Cancelado" and final[0]["fech"] == h       # aberto é cancelado automaticamente
    assert final[1]["status"] == "" and final[1]["fech"] == date(2026, 3, 1)  # concluído não muda
    assert final[2]["status"] == "Risco assumido"
    assert R.validar_baixa(R.DEC_ASSUMIR, final, 1, 0) == []
    assert R.prazo_plano_novo(R.DEC_ASSUMIR, None, h, None, None, h) == date(2027, 12, 6)


def test_prazo_plano_novo_total():
    h = date(2026, 12, 6)
    assert R.prazo_plano_novo(R.DEC_TOTAL, None, h, date(2026, 6, 1), date(2026, 9, 1), h) == date(2026, 9, 1)
    assert R.prazo_plano_novo(R.DEC_TOTAL, None, h, None, None, h) == h
    assert R.prazo_plano_novo(R.DEC_PARCIAL, date(2027, 1, 1), h, None, None, h) == date(2027, 1, 1)


def test_prazo_limite_plano():
    ab = date(2026, 1, 10)
    assert R.prazo_limite_plano("Crítica", ab, None) == date(2026, 3, 11)
    assert R.prazo_limite_plano("Externo", ab, None) == date(2026, 12, 31)
    assert R.prazo_limite_plano("Alta", ab, date(2026, 8, 1)) == date(2026, 8, 1)


# ── Estrutura: donos de áreas e diretorias ──────────────────────────────────
def test_chave_pessoa_ignora_dominio():
    assert R.chave_pessoa("Felipe.Trucolo@cerc.inf.br") == "felipe.trucolo"
    assert R.chave_pessoa("felipe.trucolo@cerc.com") == R.chave_pessoa("felipe.trucolo@cerc.inf.br")
    assert R.chave_pessoa(None) == "" and R.chave_pessoa("") == ""


_PES = [{"login": "iasmine.rinaldi", "nome": "IASMINE MASSIGNAN RINALDI"}, {"login": "camila.carmo2", "nome": "CAMILA DO CARMO SOUZA"},
        {"login": "ana.silva", "nome": "ANA PAULA SILVA"}, {"login": "ana.costa", "nome": "ANA SILVA COSTA"}]


def test_casa_nome_primeiro_nome_e_demais_contidos():
    assert R.casa_nome("Iasmine Rinaldi", _PES)["login"] == "iasmine.rinaldi"
    assert R.casa_nome("Camila Carmo", _PES)["login"] == "camila.carmo2"       # "do" é ignorado
    assert R.casa_nome("Camila do Carmo", _PES)["login"] == "camila.carmo2"
    assert R.casa_nome("Rinaldi", _PES) is None                                # primeiro nome precisa bater
    assert R.casa_nome("Ana Silva", _PES) is None                              # duas pessoas servem: não casa
    assert R.casa_nome("", _PES) is None


def test_valor_igual():
    assert R.valor_igual("12", 12) and R.valor_igual(None, "") and R.valor_igual(True, True)
    assert not R.valor_igual(True, None) and not R.valor_igual("Área  A", "Área B")
    assert R.valor_igual("Área  A", "área a")


def test_reverter_so_gravadas_de_tras_para_frente_e_criar_vira_desativar():
    l = [{"tipo": "area", "item_id": "__nova", "novo_id": "90", "campo": "criar", "ok": True},
         {"tipo": "proc", "item_id": "5", "campo": "area", "de": "1", "para": "90", "de_txt": "A", "para_txt": "B", "ok": True},
         {"tipo": "ctrl", "item_id": "7", "campo": "area", "de": "1", "para": "90", "ok": False}]
    r = R.reverter(l)
    assert [x["item_id"] for x in r] == ["5", "90"]
    assert r[0]["de"] == "90" and r[0]["para"] == "1" and r[0]["para_txt"] == "A"
    assert r[1]["campo"] == "ativo" and r[1]["para"] is False


def test_apontamento_um_risco_motivo_e_encerrado():
    v = r.validar_apontamento
    ok = {"origem": "1", "titulo": "t", "descricao": "d", "criticidade": "Média", "data_abertura": "2026-12-01",
          "diretoria": "1", "area": "1", "riscos": ["5"]}
    assert any("apenas um risco" in e for e in v({**ok, "riscos": ["5", "6"]}, ["Médio", "Médio"], "Auditoria Interna"))
    antes = {"criticidade": "Média", "riscos": ["5", "6"], "fechado": False}
    # apontamento antigo com dois riscos: editar sem mexer nos riscos continua valendo
    assert v({**ok, "riscos": ["6", "5"], "titulo": "novo"}, ["Médio", "Médio"], "Auditoria Interna", True, True, antes) == []
    # mudar a criticidade pede justificativa
    a1 = {"criticidade": "Alta", "riscos": ["5"], "fechado": False}
    assert any("Justifique" in e for e in v({**ok, "criticidade": "Baixa"}, ["Alto"], "Auditoria Interna", True, True, a1))
    assert v({**ok, "criticidade": "Baixa", "motivo": "risco reavaliado"}, ["Alto"], "Auditoria Interna", True, True, a1) == []
    # risco reavaliado para baixo depois: corrigir só a descrição não é barrado pela criticidade antiga
    a2 = {"criticidade": "Média", "riscos": ["5"], "fechado": False}
    assert v({**ok, "descricao": "nova"}, ["Baixo"], "Auditoria Interna", True, True, a2) == []
    # encerrado não edita
    assert v(ok, ["Médio"], "Auditoria Interna", True, True, {**a2, "fechado": True}) == ["Apontamento encerrado não pode ser editado"]


def test_probabilidade_muito_alta_nas_duas_grafias():
    assert r.grau("Muito alta", "Crítico") == r.grau("Muito Alta", "Crítico") == "Crítico"
    assert r.canon_prob("Muito alta") == "Muito Alta"
    assert r.opcao_da_lista("Muito Alta", ["Muito alta", "Alta"]) == "Muito alta"
    assert r.opcao_da_lista("Muito Alta", ["Muito Alta", "Alta"]) == "Muito Alta"
    assert r.risco_vigente({"PROBABILIDADE_INERENTE_R2": "Muito alta"}, [])["prob_inerente"] == "Muito Alta"


def test_controle_sem_inexistente_no_cadastro():
    c = {"area": "1", "titulo": "t", "descricao": "d", "objetivo": "o", "efetividade": "Inexistente", "frequencia": "Mensal",
         "tipologia": "Detectivo", "operacionalizacao": "Manual", "riscos": ["1"]}
    assert any("Inexistente" in e for e in r.validar_controle(c))
    assert r.validar_controle({**c, "efetividade": "Efetivo"}) == []
