---
name: cerccom-data-platform-regras
description: "Regras de trabalho do monorepo cerccom/data-platform (Orion) aplicadas ao job da auditoria contínua — branch+PR, @ci, deploy prd no merge, uv/ruff, hooks"
metadata:
  node_type: memory
  type: reference
  originSessionId: 1805b5dc-5b12-45d5-a48c-77c534b44525
  modified: 2026-12-17T17:05:37.079Z
---

Monorepo `cerccom/data-platform` (INTERNAL, trunk-based, main protegida). Clone local: `repos/data-platform`. Lido em 24/11/2026: AGENTS.md, CONTRIBUTING.md, src/CONTEXT.md, src/risk_and_audit_management/CONTEXT.md, wiki 06-cicd.

**Fluxo**: branch a partir de `main` (ex. `feat/…`, `fix/…`) → PR para main (1 PR por assunto, diff mínimo, título no estilo `fix(risk_and_audit_management): …`, descrição em PT-BR dizendo se a mudança é local/área/global) → comentar **`@ci`** no PR para rodar o gate (testes, `rc-status`, `orion-plan`); nada roda sozinho no PR → review aprovada (CODEOWNERS de `/src/risk_and_audit_management/` = `@cerccom/grp_corporate_compliance_base`) → squash-merge em main → deploy automático int+prd por unidade. Label `deploy:dev` = deploy self-universe em dev (opcional). Branch precisa estar em dia com main senão rc-status falha.

**Unidades DAB do domínio**: `jobs/continuous_audit` e `jobs/data_ingestions` (ambas sincronizam `../_shared`). Mudança só em `jobs/_shared/` (utils/notifiers/testes) → no PR **nenhuma unidade é planejada**; no merge vira deploy só de arquivos. Configs (os 10): `deploy: {dev: false, int: false, prd: true}` → o domínio vai SÓ para prd no merge, sem passar por int (decisão do usuário, nunca usou int; não habilitar int/dev sem pedido), schedule nativo PAUSED, Airflow (`af.yaml`) dispara. Identidade `COMPLIANCE` (SP-Runner-Corporate-Compliance-prd) via `src/bundle.config.yml`; não criar SP/permissão inline. Nunca criar `config.yaml` em `_shared`/`docs`; não usar `jobs/ingestions`.

**Para passar rápido pelo merge (aprendido no PR #2761, 17/12/2026)**: (1) o usuário NÃO quer Test map nem atender o revisor automático SHIFT (shift-cerc[bot]) — ele só comenta e não bloqueia o merge; ignorar os apontamentos dele; (1b) merge da main na branch NÃO derruba a aprovação, mas mudança real de código derruba (dismiss_stale_reviews); qualquer commit novo na branch (até merge da main) zera as checagens obrigatórias → comentar `@ci` de novo; ao ver BLOCKED, conferir primeiro se os checks obrigatórios existem no commit HEAD; (2) evitar ruído de diff em .ipynb (reescrever JSON com ensure_ascii=False troca escapes Unicode e vira apontamento) — editar só as linhas necessárias; (3) docstring só com o contrato atual, sem "Antes…"; (4) helper repetido entre notebooks vira apontamento: justificar no PR ou usar `_shared`; (5) auto-merge NÃO é confiável com a fila: ligado com o PR bloqueado, não enfileirou quando ficou verde; e `gh pr merge --squash` não enfileira ("strategy set by merge queue"). Quando estiver CLEAN+APPROVED, enfileirar direto: `gh api graphql` mutation `enqueuePullRequest(input:{pullRequestId:<id>})`. Se a fila tirar o PR ("O @ci do PR não vale mais"), NÃO atualizar a branch: o bot já redispara o @ci na main; quando ficar verde, a fila/auto-merge retoma.

**Regras de código**: sempre `uv run` (`uv run ruff format <paths>` + `uv run ruff check <paths>` antes de commitar; `uv run pytest`), nunca python/pytest direto. Testes do domínio em `src/risk_and_audit_management/tests/`, comportamento observável, sem testes tautológicos (skill `/sdlc` em `.github/skills/sdlc`). Edição em vários arquivos → script Python determinístico ("one shot execution"). Atualizar o CONTEXT.md do domínio quando mudar estrutura/regra. Mensagens de erro explícitas (esperado/recebido/correção).

**Para agentes**: AGENTS.md diz "não commitar em nenhuma branch sem um humano mandar" — só commitar/push/abrir PR com ok explícito do usuário. Hook `.github/hooks/protected-branches.sh` bloqueia git mutável na main e git com operadores de shell (`&&`, `|`) na main: rodar um comando git por vez. Responder em PT-BR.

**Contas/CLI**: `gh` tem duas contas — `fernando-baptista_CERCcom` (ativa, para cerccom) e `fehsb` (repo pessoal do app). Databricks CLI: usar só o perfil `sandbox` (workspace 4061355422303323, onde está o app); login renovado em 24/11/2026 (se expirar, o usuário roda `~/.local/bin/databricks auth login --profile sandbox` — o binário fica em ~/.local/bin, que não está no PATH do terminal dele; no meu Bash está). Perfil `prd` (workspace 660779490027454, começa com 6) = onde rodam os JOBS (o app fica no sandbox 4061355422303323); login válido e liberado pelo usuário em 24/11/2026 para leitura. Job: `job-databricks-continuous-audit-prd` id 324389652604475 (schedule nativo PAUSED, Airflow dispara). Perfil DEFAULT aponta ao mesmo host mas está expirado — usar `-p prd`.

Ver [[deploy-repo-job-databricks]].
