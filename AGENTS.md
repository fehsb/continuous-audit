# Continuous Audit V2 — instruções para agentes

Este arquivo é lido pelo Open Code (e por outras ferramentas que seguem o padrão AGENTS.md).
O contexto técnico do projeto está em `CONTEXT.md`. O conhecimento acumulado está em `memoria/`.

## Como trabalhar aqui

- **Responda sempre em português**, em linguagem simples e sem siglas internas (nada de "F1", "P2", "E28").
- **Leia `memoria/MEMORY.md` no início** e abra as memórias que tiverem a ver com o pedido. Elas valem como regras do projeto.
- **Repositório do app** (`fehsb/continuous-audit`): commit e push direto na `main`, sem branch nem pull request.
- **Depois do push do app**: atualizar a pasta Git do sandbox e fazer o deploy, sem perguntar (passos em `memoria/app-deploy-apos-push.md`).
- **Mexeu no JSX das telas**: rodar `python3 continuous-audit-app/frontend_build.py` e commitar `frontend/dist/` junto.
- **Job do Databricks** fica em outro repositório (`cerccom/data-platform`), com regras próprias: branch + pull request, nada de commit sem ok (ver `memoria/cerccom-data-platform-regras.md`).
- Outra sessão pode estar commitando em paralelo: releia os arquivos e confira o diff antes de commitar.
- Mensagens para pessoas: rascunho pelo Slack, nunca Teams.

## Como gravar memórias

Quando aprender algo que valha para as próximas conversas (uma regra do usuário, uma decisão, um fato do projeto que não está no código):

1. Crie ou atualize um arquivo em `memoria/<nome-curto>.md`, um fato por arquivo, neste formato:

   ```markdown
   ---
   name: nome-curto
   description: resumo de uma linha
   metadata:
     type: user | feedback | project | reference
   ---

   O fato. Para feedback/projeto, termine com **Why:** e **How to apply:**.
   ```

2. Acrescente uma linha em `memoria/MEMORY.md`: `- [Título](arquivo.md) — gancho curto`.
3. Antes de criar, veja se já existe uma memória sobre o assunto e atualize-a em vez de duplicar.

A pasta `memoria/` é sincronizada automaticamente com a memória interna do Claude Code, então o que for gravado aqui também chega lá.
