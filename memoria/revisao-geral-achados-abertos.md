---
name: revisao-geral-achados-abertos
description: "Backlog técnico aberto do Continuous Audit V2 após a revisão de 31/07/2026 — 5 críticos, 8 médios, 4 decisões; nenhum corrigido ainda"
metadata: 
  node_type: memory
  type: project
  originSessionId: aa0d3a40-b174-452b-83ff-3027bc5ce8e3
  modified: 2026-07-31T20:48:18.858Z
---

Revisão geral de 31/07/2026 (app + motor + doc, com os críticos reconferidos no código). **Nenhum destes foi corrigido** — é backlog aberto. Painel: https://claude.ai/code/artifact/7742c094-d38c-4197-95f0-feac2ca07cde

**Críticos — 3 CORRIGIDOS em 31/07/2026** (branch `hotfix/motor-alertas-perdidos`, commit `eb38005`, aguardando merge):
1. ✅ Alerta perdido em falha de envio — hash de teste que vai notificar agora fica retido em `PENDING_HASHES` e só é consolidado por `flush_pending_hashes()` depois que o resumo sai; Slack falhou → descarta tudo, card específico falhou → só aquele volta. Falha de entrega custa repetição, nunca silêncio.
2. ✅ Falso "reincidente" após ERROR — `was_previous_result_flagged` passa a olhar a última execução **conclusiva** (FAILED ou PASSED).
3. ✅ `frequency` inválido — checagem de agenda saiu de fora do try; vira erro daquele teste e o laço segue.

**Críticos DISPENSADOS pelo usuário (não corrigir sem pedido explícito):**
- `main.py:690` — `/api/run-preview` executa SQL arbitrário com o SP do app. Decisão consciente do usuário em 31/07/2026.
- `docs/continuous-audit-v2.md` §3/7.2/9/10 — as 3 receitas que causam estrago (tb_notification_log inexistente, concluir cards manuais, testar notificação com nome real). Também dispensado.

**Médios:** seção de erro do Slack estoura 3.000 chars do Block Kit (~14 erros); `main.py:147` sem 401 quando falta o header (dev@local aprova tudo); `main.py:883` duplica achados se o job rodar 2× no mesmo dia; `min` sombreado quebra o retry do teste `claude-token-audit-log` (`utils.py:366`); ordenação por Tendência pontua salto 0→N como 1 e afunda teste com erro (`index.html:2843`); ordenar por categoria + Agrupar deixa a tabela sem seta e inerte (`index.html:2929`); teste recriado herda execuções do cancelado homônimo (`main.py:1116`); paginação parcial do Planner duplica cards.

**Decisões:** fuso do cron (`0 0 6 * * ?` sem timezone_id → provável 03:00 BRT, confirmar na tela do job); expiração do client secret do Planner falha em silêncio; `databricks-sdk` sem versão fixa em `requirements.txt:4`; hash ignora nulos e inclui falsos positivos (`utils.py:166` e `:403`).

**Why:** o ciclo de notificações foi dado como concluído, mas a revisão mostrou que o desenho perde alertas em falha de envio — o oposto da promessa do produto.

**How to apply:** ao retomar, começar pelos 5 críticos; os do motor vão por branch → PR no cerccom/data-platform (ver [[deploy-repo-job-databricks]] e [[cerccom-data-platform-regras]]), os do app direto na main (ver [[git-workflow-main-direct]]).
