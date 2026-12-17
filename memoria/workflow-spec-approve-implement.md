---
name: workflow-spec-approve-implement
description: Rito de trabalho do usuário — spec numerada → aprovação por item → implementar/validar/commit+push; prefere entregas visuais
metadata: 
  node_type: memory
  type: feedback
  originSessionId: aa0d3a40-b174-452b-83ff-3027bc5ce8e3
---

O usuário trabalha em ciclos: pedir revisão/diagnóstico → receber **especificação numerada** (problema → onde → o que fazer → aceite) → aprovar/vetar item a item (às vezes via AskUserQuestion) → mandar "faça" → implementar → validar (py_compile no backend; extrair o JSX do index.html e compilar com `npx esbuild --loader:.jsx=jsx`; para mudanças de UI, teste local aprovado em 04/09/2026: servidor Python no scratchpad que serve o index.html real e simula /api/* com fixtures, aberto no Browser pane via .claude/launch.json temporário, apagado antes do commit) → commit direto na main + push.

**Why:** ele decide escopo por item (ex.: adiou X7/X8, U2, D3) e não gosta de texto corrido — pediu explicitamente tabelas/artifacts visuais para revisões longas.

**How to apply:** para revisões/propostas grandes, entregar artifact visual ou tabela; para specs, formato agent-ready numerado; nunca implementar item vetado sem novo pedido. Backlog adiado conhecido: X7 (FP com prazo), X8 (papéis de acesso), U2 (deep-linking), D3 (acessibilidade). Ver [[git-workflow-main-direct]] e [[concurrent-session-same-repo]].
