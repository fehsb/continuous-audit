---
name: slack-consolidado-status
description: "Notificações (Slack + Planner) ENTREGUES, bootstrap feito, board completo; 2 testes silenciosos por decisão; resta merge do fix do overview + rotação de secrets"
metadata: 
  node_type: memory
  type: project
  originSessionId: aa0d3a40-b174-452b-83ff-3027bc5ce8e3
  modified: 2026-07-31T19:36:41.418Z
---

Ciclo de notificações CONCLUÍDO (31/07/2026):
- **Slack**: resumo consolidado por rodada (padrão GRC Alerts), só com trigger. Mensagem inaugural enviada com o retrato do estoque.
- **Planner**: dedup **via API pelo título** `[Continuous Audit] {teste}` (card aberto → atualiza; concluído/inexistente → cria no STAND-BY). A tabela tb_notification_log foi ELIMINADA do design a pedido do usuário (não recriar). Bootstrap executado: 12 cards criados + 1 atualizado.
- **Decisão**: `participants-without-valid-email` (229) e `participants-without-valid-phone-number` (359) ficam com notificação DESATIVADA de propósito (barulhentos); o overview do resumo os declara ("N com notificação desativada" — fix na branch hotfix/slack-overview-optout, commit 0a492f1, aguardando merge).
- SharePoint/Power Automate: descartados. Regra do time: não renomear o prefixo dos cards (título é o vínculo do dedup).
- **Limite do Graph/Planner**: `Checklist.ChecklistItem.Title` ≤ **100 caracteres** — acima disso a PATCH de `/details` inteira volta 400 e a *descrição também não grava* (a chamada é atômica). Foi a causa dos cards nascerem sem checklist E sem notes no bootstrap. O notifier trunca em `_MAX_ITEM` e valida o status de toda chamada Graph (nunca mais falha silenciosa).
- Permissões: usuário NÃO tem CREATE TABLE/MODIFY no schema de produção (só leitura); o SP do job tem tudo — soluções devem evitar escrita de schema por usuário.

- **Reparo dos 13 cards executado (31/07/2026)**: checklist, descrição (com "Tipo de alerta", inclusive *Achado persistente*) e tag **Continuous Audit** aplicados em todos os cards abertos. Cards abertos passam a se autocurar a cada rodada: labels garantidas, descrição reescrita, checklist preenchida só quando vazia (não sobrescreve progresso do time).

**CICLO ENCERRADO (31/07/2026):** todas as PRs mergeadas (job repo main = `912c67b`), nenhuma branch nossa aberta, cópias `Setup/`+`Shared/` byte a byte iguais à produção. Resta ao usuário: Pull no Git folder, apagar o notebook rascunho e rotacionar os 2 client secrets expostos no chat.

**Revisão geral 31/07/2026** (3 varreduras + reconferência no código) → 17 achados, ver [[revisao-geral-achados-abertos]]. Os 5 críticos: alerta perdido para sempre se a notificação falhar; `/api/run-preview` executa SQL arbitrário; falso "reincidente" após rodada com ERROR; `frequency` inválido aborta a rodada inteira; 3 receitas da doc que causam estrago.

**Backlog estacionado:** X7 (FP com prazo), X8 (papéis de acesso), U2 (deep-linking), D3 (acessibilidade); limpeza dos automated-tests legados V1; aposentar Setup/Shared; timezone do cron do job (06:00 UTC = 03:00 BRT).
