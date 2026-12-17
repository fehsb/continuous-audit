---
name: planner-card-mensal-triagem
description: "Card mensal de triagem no Planner substituiu card por teste (PR cerccom/data-platform#2443, mergeado e em produção desde 09/12/2026)"
metadata:
  node_type: memory
  type: project
  originSessionId: daa74197-b68e-4d25-85fd-527ea26de844
  modified: 2026-12-09T03:19:34.505Z
---

Em 09/12/2026 o usuário aprovou trocar "um card por teste" por **um card por mês** no Planner: `[Continuous Audit] Triagem dos testes — mmm/aaaa`. Proposta em `Propostas/card-unico-testes-planner.md`; regras em `jobs/_shared/planner_triagem.py` (Python puro, testado com Planner falso), notebook `planner_notifier.ipynb` só monta o Graph, + `notify_run.py` (PR cerccom/data-platform#2443, branch feat/ca-card-mensal-planner).

Regras decididas: linha por teste; dono entre colchetes escrito pelo time; linha só concluída pelo painel (apontamento vinculado, falso positivo ou teste limpo) e não some; marcação à mão sem painel é desmarcada; virada do mês encerra o anterior com resumo e leva os abertos. Decidido: card no sprint corrente, cards antigos em andamento ficam até o dono concluir. **Todo o time é sempre responsável pelo card** (membros do grupo do Planner; o job inclui quem faltar a cada rodada).

Os 6 cards antigos sem dono e sem progresso foram excluídos em 09/12.

Revisão automática (bot shift-cerc) do repo exige: no máximo 5 testes por PR + Test map com `budget:` no corpo; nada de exec de notebook em teste (usar módulo .py puro); LIMIT em todo collect. PR #2443 mergeado em 09/12/2026 (aprovado pelo Cesar) e testado em prd no mesmo dia (repair da tarefa notify-run): card de dez/2026 criado com o time todo. Teste leve do job = `databricks jobs repair-run --json '{"run_id":<run do dia>,"rerun_tasks":["notify-run"]}' -p prd` (duplica o resumo do Slack). O bot de revisão (shift-cerc) não bloqueia o merge; só a aprovação humana do grupo de compliance.

**Why:** cards demais no Planner e esforço do time não registrado.
**How to apply:** mensagens a colegas vão pelo Slack (rascunho), ver [[comunicacao-pelo-slack]]. Ver [[cerccom-data-platform-regras]].
