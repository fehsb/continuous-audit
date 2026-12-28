"""Revisão só vale para a versão vista, e o registro da estrutura não consulta o banco à toa."""
import pytest
from fastapi.testclient import TestClient

import db
import main
from grc import estrutura, sharepoint as sp

REVISOR = {"x-forwarded-email": "revisor@exemplo.com"}
V1, V2 = "2026-12-28T14:00:00-03:00", "2026-12-28T14:32:05-03:00"


class Banco:
    """Um teste em memória. `no_meio` roda entre a leitura e a gravação da decisão."""

    def __init__(self, **campos):
        self.t = {"test_id": "t1", "test_name": "teste", "version": 3, "query_type": "SQL", "imports": "", "query_code": "SELECT 1",
                  "status": "UNDER_REVIEW", "created_by": "autor@exemplo.com", "updated_at": V1, "has_pending_review": False, **campos}
        self.updates, self.historico, self.no_meio = [], [], None

    def query(self, sql, params=None):
        return [dict(self.t)]

    def execute_count(self, sql, params=None):
        if self.no_meio:
            self.no_meio()
        assert "test_id = %(id)s" in sql and "<=> %(versao)s" in sql and params["id"] == "t1"
        if params["versao"] != self.t["updated_at"][:19].replace("T", " "):
            return 0
        self.updates.append((sql, params))
        return 1

    def execute(self, sql, params=None):
        assert "tb_test_configurations_history" in sql, "decisão gravada sem conferir a versão"
        self.historico.append(params)


@pytest.fixture
def usar(monkeypatch):
    def _usar(**campos):
        b = Banco(**campos)
        for n in ("query", "execute", "execute_count"):
            monkeypatch.setattr(db, n, getattr(b, n))
        return b
    return _usar


api = TestClient(main.app)          # sem "with": não roda a preparação do banco na subida
PENDENTE = {"status": "ACTIVE", "has_pending_review": True, "pending_submitted_by": "autor@exemplo.com", "pending_query_code": "SELECT 2"}
CASOS = [{}, PENDENTE, {"status": "PENDING_DELETE"}]


def decidir(acao, versao):
    corpo = {"versao": versao, **({"reason": "motivo"} if acao == "reject" else {})}
    return api.post(f"/api/tests/t1/{acao}", json=corpo, headers=REVISOR)


@pytest.mark.parametrize("acao", ["approve", "reject"])
@pytest.mark.parametrize("campos", CASOS)
def test_versao_vista_decide(usar, acao, campos):
    b = usar(**campos)
    r = decidir(acao, V1)
    assert r.status_code == 200, r.text
    assert len(b.updates) == 1 and len(b.historico) == 1
    sql, p = b.updates[0]
    assert sql.count("WHERE") == 1 and sql.count("SET") == 1
    import re
    assert set(re.findall(r"%\((\w+)\)s", sql)) == set(p)


@pytest.mark.parametrize("acao", ["approve", "reject"])
@pytest.mark.parametrize("campos", CASOS)
@pytest.mark.parametrize("versao", [V1, None])
def test_versao_antiga_ou_ausente_e_recusada(usar, acao, campos, versao):
    b = usar(**{**campos, "updated_at": V2})
    r = decidir(acao, versao)
    assert r.status_code == 409 and not b.updates and not b.historico


@pytest.mark.parametrize("acao", ["approve", "reject"])
@pytest.mark.parametrize("campos", CASOS)
def test_troca_durante_a_gravacao_nao_decide_nem_registra(usar, acao, campos):
    b = usar(**campos)
    b.no_meio = lambda: b.t.update(updated_at=V2, query_code="SELECT 999")
    r = decidir(acao, V1)
    assert r.status_code == 409 and not b.updates and not b.historico


def test_tela_antiga_sem_corpo_pede_para_recarregar(usar):
    b = usar()
    r = api.post("/api/tests/t1/approve", headers=REVISOR)
    assert r.status_code == 409 and "Recarregue" in r.json()["detail"] and not b.updates


def test_autor_continua_sem_poder_aprovar(usar):
    b = usar()
    r = api.post("/api/tests/t1/approve", json={"versao": V1}, headers={"x-forwarded-email": "autor@exemplo.com"})
    assert r.status_code == 403 and not b.updates


# ── Registro de mudanças da estrutura ───────────────────────────────────────
@pytest.fixture
def registro(monkeypatch):
    monkeypatch.setattr(estrutura, "LOG_ARQUIVO", "")
    monkeypatch.setattr(estrutura, "_mud", {"n": 0, "v": {}})
    st = {"linhas": [], "leituras": 0, "falha": False, "no_meio": None}

    def query(sql, params=None):
        st["leituras"] += 1
        if st["falha"]:
            raise RuntimeError("banco fora")
        r = [dict(x) for x in st["linhas"] if x["site"] == params["s"]]
        f, st["no_meio"] = st["no_meio"], None
        if f:
            f()
        return r

    def execute(sql, params=None):
        if sql.startswith("INSERT"):
            st["linhas"].append({"ts": str(params["ts"]), "user_email": params["u"], "item_id": params["i"], "depois": params["d"], "site": params["s"]})
    monkeypatch.setattr(db, "query", query)
    monkeypatch.setattr(db, "execute", execute)
    return st


def ids():
    return [m["id"] for m in estrutura.mudancas()]


def test_registro_so_le_o_banco_quando_muda(registro):
    estrutura._registrar("a", {"titulo": "A"})
    for _ in range(5):
        assert ids() == ["a"]
    assert registro["leituras"] == 1
    estrutura._registrar("b", {"titulo": "B"})
    assert sorted(ids()) == ["a", "b"] and registro["leituras"] == 2


def test_gravacao_durante_a_leitura_nao_deixa_dado_antigo(registro):
    registro["no_meio"] = lambda: estrutura._registrar("novo", {})
    ids()
    assert ids() == ["novo"]


def test_falha_na_leitura_nao_vira_lista_vazia_guardada(registro):
    estrutura._registrar("a", {})
    registro["falha"] = True
    assert ids() == []
    registro["falha"] = False
    assert ids() == ["a"]


def test_registro_separa_producao_e_beta(registro):
    estrutura._registrar("prd", {})
    t = sp.MODO.set("beta")
    try:
        estrutura._registrar("beta", {})
        assert ids() == ["beta"]
    finally:
        sp.MODO.reset(t)
    assert ids() == ["prd"]


def test_quem_recebe_o_registro_nao_altera_a_memoria(registro):
    estrutura._registrar("a", {"linhas": [{"ok": True}]})
    ids()
    estrutura.mudancas()[0]["linhas"][0].pop("ok")
    assert estrutura.mudancas()[0]["linhas"] == [{"ok": True}]
