"""Só consulta: nada que grava passa pela validação, e valores digitados nunca entram no texto do SQL."""
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import db
import main
import validation


@pytest.mark.parametrize("q", [
    "WITH x AS (SELECT 1 AS a) INSERT INTO t SELECT a FROM x",
    "with x as (select (1) a), y as (select 2)\ninsert overwrite t select a from x",
    "WITH x AS (SELECT 1) /* SELECT */ MERGE INTO t USING x ON true WHEN MATCHED THEN DELETE",
    "WITH x AS (SELECT 1) -- SELECT\nDELETE FROM t",
    "WITH x AS (SELECT 1) UPDATE t SET a = 1",
    "WITH x AS (SELECT 1) FROM x INSERT INTO t SELECT *",
    "INSERT INTO t SELECT 1", "DROP TABLE t", "SELECT 1; DROP TABLE t",
])
def test_comando_que_grava_e_recusado(q):
    with pytest.raises(ValueError):
        validation.validate("SQL", "", q)


@pytest.mark.parametrize("q", [
    "SELECT 1", "SELECT updated_at, 'insert into; x' AS m FROM t WHERE acao = 'DELETE';",
    "WITH x AS (SELECT 1 AS a), y AS (SELECT * FROM x WHERE a IN (1, 2)) SELECT * FROM y",
    "WITH x AS (SELECT 1 AS a) (SELECT a FROM x) UNION ALL SELECT 2", "-- nota\nWITH x (a) AS (SELECT 1) SELECT a FROM x",
    "WITH ultimo_delete AS (SELECT 'delete' AS acao) SELECT acao AS update_feito FROM ultimo_delete",
])
def test_consulta_legitima_passa(q):
    validation.validate("SQL", "", q)


def test_nome_de_tabela_e_coluna():
    assert main._coluna("a`) x") == "`a``) x`"
    for n in ("t; DROP", "a.b", "t\n", "T`"):
        with pytest.raises(HTTPException):
            main._safe_table_name(n)


def test_valores_digitados_vao_como_parametro(monkeypatch):
    mau = "x' OR 1=1 --"
    vistos = []

    def query(sql, params=None):
        vistos.append(sql)
        assert mau not in sql
        return []
    monkeypatch.setattr(db, "query", query)
    monkeypatch.setattr(db, "execute", lambda sql, params=None: vistos.append(sql) or (mau not in sql) or pytest.fail(sql))
    api = TestClient(main.app, raise_server_exceptions=False)
    p = {k: mau for k in ("q", "area", "test_name", "result", "date_from", "date_to", "notify", "search")}
    for u in ("/api/risk-entries", "/api/dashboard", f"/api/tests/{mau}", f"/api/tests/{mau}/history", f"/api/tests/{mau}/incidents",
              f"/api/tests/{mau}/suppressions", f"/api/tests/{mau}/false-positives", f"/api/dashboard-views/{mau}/charts"):
        api.get(u, params=p, headers={"x-forwarded-email": mau})
    assert len(vistos) >= 8
    assert api.get("/api/false-positives/history", params={"limit": "1; DROP"}).status_code == 422
