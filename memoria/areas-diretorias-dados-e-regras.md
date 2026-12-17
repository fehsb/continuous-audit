---
name: areas-diretorias-dados-e-regras
description: Achados de 08/12/2026 sobre as listas AREAS/DIRETORIAS e a tabela de funcionários; regras para a futura tela de troca de dono/desativação de área
metadata:
  node_type: memory
  type: project
  originSessionId: 38115e9d-7838-4647-a354-bb6c2b9ae464
  modified: 2026-12-08T22:10:05.278Z
---

Aba Estrutura entregue em 08/12/2026 (commit 0c4cb19, deploy no sandbox): trocar dono de área/diretoria, desativar. Decisão do usuário: estado numa coluna Sim/Não `Ativa` (padrão Sim) criada à mão nas listas AREAS e DIRETORIAS (a credencial do app NÃO cria colunas); histórico e marcas no log tb_grc_audit_log. Pendências: criar a coluna (BETA e PRD), confirmar permissão de leitura de tb_hr_employees para o app, testar gravar pessoa (usuário precisa existir na lista de usuários do site), filtrar Ativa nos Power Apps. Código: grc/estrutura.py, frontend/grc_estrutura.jsx, spec em Propostas/spec-estrutura-donos.md.

Fatos dos dados (08/12/2026):
- tb_hr_employees (compliance.cerc_data) só tem pessoas atuais (247); hierarquia só por ManagerName (texto). Responsável no SharePoint vem com e-mail @cerc.inf.br (antigo) para 7 áreas, mas a pessoa está ativa no @cerc.com: casar pela parte antes do @ ou pelo nome, nunca pelo e-mail inteiro.
- Só 4 responsáveis realmente ausentes: Operação de TI, CSC, Mercado de Capitais e Economia Real, Projetos Estruturais.
- 17 áreas sem processo; 3 delas (Interop Excellence, Parcerias, Projetos Regulatórios Escrituradora e Registradora) têm os processos cadastrados sob outra área (via controle → risco → processo). Sem processo ≠ área morta.
- Assessments guardam a área por TEXTO ("Riscos e Controles Internos", que não existe em AREAS; a área é "Riscos e Compliance"); dono do controle também é texto. Nunca renomear área.
- Quem tem dois vínculos na tabela (diretores com contrato adicional em 'licença') vale pelo ativo; o 'licença' era o segundo contrato.
- Plano com área diferente da do apontamento (212 de 821) é normal, não é erro. 4 diretores aparecem em "licença sem vencimento": provável classificação estatutária, não alertar.


v2 (08/12/2026, à noite): usuário achou a v1 ruim; aprovou as 7 recomendações da spec `Propostas/spec-estrutura-v2.md`. Implementada e no ar (commit 8273758): endpoint genérico `estrutura/aplicar` (linhas tipo/item/campo/de/para conferidas contra o valor atual) + registro ESTRUTURA_MUDANCA no tb_grc_audit_log nos dois ambientes + desfazer. Coluna `Ativa` criada também em PROCESSOS, CONTROLES, RISCOS (beta e PRD). Pendente: renomear em PRD só com GRC_ESTRUTURA_RENOMEAR_PRD=1 depois de conferir fluxos/Power Apps que filtram área pelo nome. A cópia do beta não tem donos nem vínculos risco→processo (limitação do script de cópia). Fatos novos: nenhum item tem campo de pessoa (dono da área responde por tudo); AREAS não tem diretoria (copiada em processo/apontamento/plano; 6 áreas em >1 diretoria); itens apontam por ID (renomear propaga); DepartmentName do RH = diretoria; dono de controle texto casa pelo nome (primeiro nome igual + demais contidos): 198 de 448.

**Why:** evitar a tela criar alertas falsos (ex.: tratar domínio antigo como "saiu").
**How to apply:** ao especificar a tela, usar essas regras de casamento e não sinalizar os casos acima. Ver [[ferramenta-unica-grc]].
