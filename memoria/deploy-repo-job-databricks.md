---
name: deploy-repo-job-databricks
description: Divisão de repositórios — fehsb/continuous-audit (GitHub pessoal) é O APP; o JOB/motor agora vive no monorepo cerccom/data-platform em src/risk_and_audit_management (ADO aposentado)
metadata:
  node_type: memory
  type: project
  originSessionId: 1805b5dc-5b12-45d5-a48c-77c534b44525
  modified: 2026-11-24T23:35:42.078Z
---

Divisão oficial (atualizada pelo usuário em 24/11/2026):
- **fehsb/continuous-audit** (GitHub pessoal, repo raiz desta pasta) = **o app**: `continuous-audit-app/` (FastAPI + frontend). Commit direto na main + push (ver [[git-workflow-main-direct]]). `Setup/` e `Shared/` aqui são cópias de referência do motor, NÃO deploy.
- **cerccom/data-platform** (monorepo "Orion", GitHub corporativo, clone em `repos/data-platform`) = **os jobs**, em `src/risk_and_audit_management/`. Regras em [[cerccom-data-platform-regras]].
- **job-databricks-continuous-audit** (Azure DevOps, clone em `repos/job-databricks-continuous-audit`) = **APOSENTADO**: PR 215014 removeu os workflows legados; não editar mais lá.

Mapa do motor no monorepo: `jobs/continuous_audit/run_all_tests.py` (orquestrador, `%run ../_shared/utils` etc.), `jobs/continuous_audit/config.yaml` (job `job-databricks-continuous-audit-${var.env}`, cron 06:00 America/Sao_Paulo, schedule nativo PAUSED) + `af.yaml` (a DAG do Airflow é quem dispara), `jobs/_shared/utils.py`, `slack_notifier.ipynb`, `planner_notifier.ipynb`, `automated_tests/<categoria>/<teste>/`. 9 ingestões em `jobs/data_ingestions/<workflow>/`. Em 24/11/2026 o `utils.py` do monorepo == main do ADO (fixes de alerta perdido/reincidente/frequency já estão lá).

App: https://continuous-audit-4061355422303323.gcp.databricksapps.com/ (workspace sandbox). Tabelas de produção: `compliance.continuous_audit`.

**Why:** mudança de motor só no repo do app (ou no ADO) não chega à produção.

**How to apply:** mexeu no app → fehsb/continuous-audit. Mexeu no motor/job → branch + PR no cerccom/data-platform seguindo [[cerccom-data-platform-regras]]. Ao tocar Setup/Shared aqui, sincronizar com `src/risk_and_audit_management/jobs/` ou aposentá-los.
