---
name: concurrent-session-same-repo
description: Outra sessão Claude edita/commita o mesmo repo em paralelo — checar git status/log antes de editar e antes de commitar
metadata: 
  node_type: memory
  type: project
  originSessionId: aa0d3a40-b174-452b-83ff-3027bc5ce8e3
---

Durante julho/2026 houve repetidamente uma **segunda sessão Claude editando e commitando o mesmo repositório** (seed dos 28 testes do V1, FP por critérios, app parametrizável por CA_CATALOG/CA_SCHEMA). Arquivos mudam no disco entre minhas edições.

**Why:** edits podem aplicar sobre estado desatualizado, e um commit pode arrastar trabalho alheio inacabado — ou minha implementação pode já existir (ex.: F1/critérios de FP já estava feito no utils.py quando fui implementar).

**How to apply:** antes de editar, reler o trecho (grep/Read fresco, não confiar no contexto antigo); antes de commitar, `git status/log` + inspecionar o diff para separar o que é meu; verificar se a feature pedida já não foi implementada pela outra sessão.
