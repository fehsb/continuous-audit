"""Reparo único das rodadas quebradas de 05/12 e 06/12/2026 (uso único — remover depois).

O que aconteceu: o orquestrador do job caiu antes de rodar qualquer teste em duas
rodadas (bug do max() corrigido no cerccom/data-platform#2346), e o notify-run marcou
todos os testes esperados como "não executado". Essas linhas ERROR não são resultado
de teste nenhum e escondem os resultados reais no app.

O botão faz duas coisas, separadas:
1. Limpar — apaga SÓ as linhas "não executado" dessas duas rodadas (73 em cada tabela).
   Confere a contagem exata antes de apagar; se não bater, não apaga nada.
2. Rodar — dispara uma execução única (serverless, como o service principal do app)
   do notebook NOTEBOOK (abaixo), que usa o motor do job.

Restrito a quem está em SELF_REVIEW_ALLOWED.
"""
import json
import os
import uuid

from fastapi import Depends, HTTPException
from pydantic import BaseModel

import db

_RUNS = {   # rodadas quebradas: job_run_id → janela (parede BRT; a sessão do app é BRT)
    "288576985187015": ("2026-12-05 16:48:00", "2026-12-05 17:06:00"),
    "268902506566136": ("2026-12-06 06:00:00", "2026-12-06 06:16:00"),
}
_ESPERADO = 73          # 48 (05/12) + 25 (06/12) em cada tabela
_MSG = "não executado — a rodada foi interrompida antes deste teste"

# participants-joined-cerc-same-month-as-cnpj-creation já rodou em 06/12; faltam os da KN1.
TESTES = [
    "participant-reputational-review-overdue",
    "participant-ownership-change-without-review",
]
_KN1_TESTES = {"participant-reputational-review-overdue",
               "participant-ownership-change-without-review"}

# Motor (cópia fiel de _shared da main do cerccom/data-platform, commit 37540e5) e o
# notebook da rodada ficam SÓ no workspace — o código do monorepo não vem para este repo.
NOTEBOOK = "/Workspace/GRC/Projects/Continuous Audit v2/reparo-20261205/continuous_audit/rodada_reparo"


def _tabelas():
    from main import CATALOG, SCHEMA
    return (f"{CATALOG}.{SCHEMA}.tb_tests_executions", f"{CATALOG}.{SCHEMA}.tb_run_events")


def _exige_admin(user):
    from main import SELF_REVIEW_ALLOWED
    if user.email not in SELF_REVIEW_ALLOWED:
        raise HTTPException(403, "Reparo restrito ao administrador do app.")


def _filtro_exec():
    janelas = " OR ".join(f"(ExecutionDate >= '{a}' AND ExecutionDate < '{b}')"
                          for a, b in _RUNS.values())
    return f"TestResult = 'ERROR' AND startswith(ErrorMessage, '{_MSG}') AND ({janelas})"


def _filtro_eventos():
    ids = ", ".join(f"'{r}'" for r in _RUNS)
    return f"run_id IN ({ids}) AND not_run"


def _contagens():
    t_exec, t_ev = _tabelas()
    n_exec = db.query(f"SELECT COUNT(*) AS n FROM {t_exec} WHERE {_filtro_exec()}")[0]["n"]
    n_ev = db.query(f"SELECT COUNT(*) AS n FROM {t_ev} WHERE {_filtro_eventos()}")[0]["n"]
    return int(n_exec or 0), int(n_ev or 0)


def _kn1_tipos():
    try:
        rows = db.query("""
            SELECT column_name, data_type FROM sandbox.information_schema.columns
            WHERE table_schema = 'grc' AND table_name = 'kn1'
              AND column_name IN ('Data da Conclusão do Último Cadastro',
                                  'Data Prevista para Próxima Revisão do Último Cadastro')""")
        return {r["column_name"]: r["data_type"] for r in rows}
    except Exception as e:
        return {"erro": str(e)[:200]}


def _ultimas(testes):
    t_exec, _ = _tabelas()
    nomes = ", ".join(f"'{t}'" for t in testes)
    rows = db.query(f"""
        SELECT TestName, TestResult, ExecutionDate FROM (
          SELECT TestName, TestResult, ExecutionDate,
                 row_number() OVER (PARTITION BY TestName ORDER BY ExecutionDate DESC) AS rn
          FROM {t_exec} WHERE TestName IN ({nomes})) WHERE rn = 1""")
    return {r["TestName"]: {"resultado": r["TestResult"], "em": r["ExecutionDate"]} for r in rows}


def register(app, get_user):
    @app.get("/api/reparo")
    def reparo_estado(user=Depends(get_user)):
        _exige_admin(user)
        n_exec, n_ev = _contagens()
        tipos = _kn1_tipos()
        kn1_ok = all(v in ("DATE", "TIMESTAMP", "TIMESTAMP_NTZ") for k, v in tipos.items()
                     if k != "erro") and len(tipos) == 2
        try:
            ultimas = _ultimas(TESTES)
        except Exception:
            ultimas = {}
        return {
            "linhas_execucoes": n_exec, "linhas_eventos": n_ev, "esperado": _ESPERADO,
            "kn1_ok": kn1_ok, "kn1_tipos": tipos,
            "testes": [{"nome": t, "usa_kn1": t in _KN1_TESTES, "ultima": ultimas.get(t)}
                       for t in TESTES],
        }

    @app.post("/api/reparo/limpar")
    def reparo_limpar(user=Depends(get_user)):
        _exige_admin(user)
        n_exec, n_ev = _contagens()
        if n_exec == 0 and n_ev == 0:
            return {"apagadas_execucoes": 0, "apagadas_eventos": 0, "msg": "Já estava limpo."}
        if n_exec != _ESPERADO or n_ev != _ESPERADO:
            raise HTTPException(409, f"Contagem inesperada ({n_exec} execuções, {n_ev} eventos; "
                                     f"esperado {_ESPERADO} em cada). Nada foi apagado.")
        t_exec, t_ev = _tabelas()
        db.execute(f"DELETE FROM {t_exec} WHERE {_filtro_exec()}")
        db.execute(f"DELETE FROM {t_ev} WHERE {_filtro_eventos()}")
        resto = _contagens()
        print(f"[reparo] {user.email} limpou {n_exec} execuções e {n_ev} eventos; resto={resto}")
        return {"apagadas_execucoes": n_exec - resto[0], "apagadas_eventos": n_ev - resto[1]}

    class RodarIn(BaseModel):
        testes: list[str]

    @app.post("/api/reparo/rodar")
    def reparo_rodar(body: RodarIn, user=Depends(get_user)):
        _exige_admin(user)
        testes = [t for t in body.testes if t in TESTES]
        if not testes:
            raise HTTPException(400, "Escolha ao menos um dos testes do reparo.")
        w = db._client()
        rid = f"reparo-20261205-{uuid.uuid4().hex[:8]}"
        r = w.api_client.do("POST", "/api/2.1/jobs/runs/submit", body={
            "run_name": f"Continuous Audit — reparo 05/12 ({user.email})",
            "timeout_seconds": 10800,
            "tasks": [{
                "task_key": "rodada_reparo",
                "notebook_task": {
                    "notebook_path": NOTEBOOK,
                    "source": "WORKSPACE",
                    "base_parameters": {"run_id": rid, "tests": ",".join(testes)},
                },
            }],
        })
        print(f"[reparo] {user.email} disparou {testes} → run {r.get('run_id')} ({rid})")
        return {"job_run_id": r.get("run_id"), "rodada": rid, "testes": testes}

    @app.get("/api/reparo/run/{job_run_id}")
    def reparo_status(job_run_id: int, user=Depends(get_user)):
        _exige_admin(user)
        w = db._client()
        run = w.api_client.do("GET", "/api/2.1/jobs/runs/get", query={"run_id": job_run_id})
        st = run.get("state", {})
        out = {"estado": st.get("life_cycle_state"), "resultado": st.get("result_state"),
               "mensagem": st.get("state_message"), "url": run.get("run_page_url"),
               "saida": None}
        if st.get("life_cycle_state") in ("TERMINATED", "INTERNAL_ERROR", "SKIPPED"):
            try:
                task_id = run["tasks"][0]["run_id"]
                o = w.api_client.do("GET", "/api/2.1/jobs/runs/get-output",
                                    query={"run_id": task_id})
                res = (o.get("notebook_output") or {}).get("result")
                out["saida"] = json.loads(res) if res else None
                out["erro"] = o.get("error")
            except Exception as e:
                out["erro"] = str(e)[:300]
        return out
