---
name: airflow-testes-so-necessarios
description: "No cerccom/data-platform, não disparar nem acrescentar testes de Airflow desnecessários nos PRs"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 58276787-0a58-4a3b-baef-9ab02bdf22e8
  modified: 2026-12-05T16:28:12.529Z
---

Nos PRs do cerccom/data-platform, rodar só os testes de Airflow que forem necessários. Não acrescentar testes de Airflow, não disparar `@ci` repetido nem forçar suítes extras que só gastam tempo e travam o PR.

**Why:** o usuário pediu em 05/12/2026 (PR #2344). Testes desnecessários deixam o PR mais lento e geram mais problema do que resolvem.

**How to apply:**
- Não mexer em `af.yaml` sem necessidade.
- Comentar `@ci` uma vez por push.
- Não forçar o modo full.
- Quando o roteador do CI (`policies/ci-routes.yaml`) escolher o `ci-af-tests` sozinho, explicar o motivo em vez de tentar burlar.

Ver [[cerccom-data-platform-regras]].
