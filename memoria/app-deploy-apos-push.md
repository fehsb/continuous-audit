---
name: app-deploy-apos-push
description: "Depois de todo commit+push do app, fazer sozinho o pull na Git folder do sandbox e o deploy do app continuous-audit — sem perguntar"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1805b5dc-5b12-45d5-a48c-77c534b44525
  modified: 2026-11-24T23:51:49.865Z
---

Pedido permanente do usuário (24/11/2026): após commit + push do app na main do fehsb/continuous-audit, **sempre** atualizar o sandbox e fazer o deploy, sem pedir confirmação.

Passos (perfil `sandbox`, workspace 4061355422303323):
1. Pull da Git folder `/Workspace/GRC/Projects/Continuous Audit v2/continuous-audit` (repo id `304060568383598`, branch main): `databricks -p sandbox repos update 304060568383598 --branch main` → conferir `head_commit_id` = commit recém-pushado (`repos get`).
2. Deploy: `databricks -p sandbox apps deploy continuous-audit --source-code-path "/Workspace/GRC/Projects/Continuous Audit v2/continuous-audit/continuous-audit-app"` (síncrono, ~1–2 min).
3. Conferir `apps get continuous-audit` → app RUNNING com o deployment novo; reportar o id.

**Why:** o usuário não quer fazer o passo manual nem ser perguntado a cada entrega.

**How to apply:** vale só para o app (ver [[git-workflow-main-direct]]); o job vai por PR no cerccom (ver [[cerccom-data-platform-regras]]). Se o login do sandbox expirar, pedir `~/.local/bin/databricks auth login --profile sandbox`.
