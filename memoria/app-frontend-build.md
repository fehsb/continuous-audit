---
name: app-frontend-build
description: "Depois de mexer em index.html (bloco JSX) ou grc*.jsx do app, rodar python3 continuous-audit-app/frontend_build.py antes do commit"
metadata:
  node_type: memory
  type: project
  originSessionId: 3478de82-5412-4ee3-b47c-3cbbde87194a
  modified: 2026-12-07T22:07:32.977Z
---

Desde 07/12/2026 o app serve as telas pré-compiladas de frontend/dist/ (sem Babel no navegador, abre mais rápido no celular).
O servidor só usa a versão compilada se a assinatura em dist/build.json bater com as fontes; senão cai sozinho no Babel (nada quebra, só fica mais lento).

**Why:** uma edição sem recompilar silenciosamente perde o ganho de velocidade.
**How to apply:** em qualquer mudança no JSX, rodar `python3 continuous-audit-app/frontend_build.py` e commitar frontend/dist junto. Ver [[app-deploy-apos-push]].
