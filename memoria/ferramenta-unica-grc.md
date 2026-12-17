---
name: ferramenta-unica-grc
description: "Iniciativa (03/12/2026) de transformar o app da Continuous Audit na ferramenta única de GRC sobre as listas do SharePoint via Graph — decisões, limites da credencial, achados; spec v2 em Propostas/spec-grc-v2.md aguardando aprovação"
metadata:
  node_type: memory
  type: project
  originSessionId: bc5c0d23-2a42-48f7-8b36-2ecc5e52d29e
  modified: 2026-12-03T19:08:16.560Z
---

Em 2026-12-03 o Fernando pediu para centralizar o GRC no app da Continuous Audit, com mais abas e as listas do SharePoint como fonte, via Graph. Docs: `Propostas/spec-grc-v2.md` (a spec para aprovar), `Propostas/levantamento-regras-grc.md` (fórmulas lidas dos apps e fluxos de PRD) e `Propostas/ferramenta-unica-grc.md` (v1, histórico).

**Decidido por ele (03/12):**
- Usuários: só GRC + Auditoria. As telas das áreas ficam nos Power Apps.
- Listas: GovernancaCERC = PRD; BETAFerramentaGRC = testes.
- Nome do app mantido.
- **Não mexer em coluna nem em estrutura de lista.**
- Arquitetura resiliente, mas simples.
- Credencial = Defender-app (`compliance-grc/sharepoint-*`).
- Escopo: CRUD + filas + painel de apontamentos + matriz.
- Replicar as regras com fidelidade e apontar os erros.
- Não trocar o secret do cockpit. O cockpit já lê do scope.

**Limites e fatos que mudam o desenho:**
- O Defender-app tem só Sites.ReadWrite.All, Group.ReadWrite.All e User.ReadBasic.All, **sem Mail.Send**: e-mail continua no Power Automate.
- O F3 (notificação de extensão) tem gatilho Power Apps, então o app não consegue chamá-lo.
- Lake = D-1: as telas de trabalho leem pelo Graph.

**Achados confirmados com dados:**
- E28: o REQ_EXT_PRAZO sobrescreve o Aprovador de 9 requisições autoaprovadas.
- E1: 1 plano duplicado (GRCAP-1444).
- E14: o app grava "último+1" e o fluxo regrava ID+1000.

**Nome não garante ambiente:** há fluxos produtivos sem [PRD] no nome, como [Diretoria]/[MTeam] FollowUp e Get_Planner_Data. Para saber o ambiente, conferir o estado, as execuções e o site do gatilho, nunca o nome. A regra oficial de status dos apontamentos fica no dataset PBI 861dbd6b, e está transcrita no levantamento.

**Decidido depois:**
- P1 = opção (a), em 03/12. Fluxo novo FX1 (spec 3.11) para o e-mail da decisão de extensão. É criado e testado no BETA e só é ligado em PRD junto com o desligamento do GESTAO, para não duplicar e-mail. A criação ainda espera ok.
- P5 resolvida: regra de status do PBI.

**Em aberto:**
- P4, P6, P7 e P8 (P2 e P3 decididas).

**Why:** um app por processo e a lógica espalhada. O CA já tem a base técnica.
**Implementado (03/12, commit 25a229c, deploy feito):** abas GRC no app — Painel de Apontamentos, Pedidos de Prazo, Matriz de Riscos — lendo o GovernancaCERC ao vivo (grc/sharepoint.py, rules.py, service.py, router.py; frontend/grc.jsx). Gravação da decisão pronta e desligada (GRC_WRITE_ENABLED). Pendente: credencial sharepoint-* no scope compliance-grc do **sandbox** + READ para o SP do app (efa82e01…); a cópia foi bloqueada pelo classificador, o usuário roda. FX1 no BETA ficou parado no meio (sem envio).
**Atualizado (03/12, d79be61, deploy feito):** RAS do painel replica o Status_RAS_Completo do PBI (453/453 batem; status, categoria e dias também). Gráficos com filtro cruzado nas 3 abas. Cache SWR no servidor (grc/cache.py, aquecimento na subida) + listas em paralelo; gravação trava enquanto atualiza. Credencial no sandbox já resolvida.
**03/12 (49e0905, 0140f6a, deploy feito):** aba Apontamentos & Planos com cadastro/edição (3.1; planos só leitura até P2). P3 decidido = Sim (app grava GRCAP = ID+1000). Seletor Produção/Simulação: Simulação lê o PRD e grava em compliance.continuous_audit.tb_grc_simulacao (grc/sim.py), com 'Zerar'. Espelho APP_* no BETA foi escolhido mas falhou: Defender-app não cria lista (precisa Sites.Manage.All) → usuário escolheu a Simulação no Databricks. BETA não espelha o PRD (nomes/colunas diferentes). Acesso ao app (A6) = GRP-Corporate-Compliance + cesar.cruz + estevan.neri + admins.
**04/12 (dafa128, deploy feito):** F2 entregue: abas Riscos (criar com mitigação/travas, editar, reavaliar → ASSESSMENTS), Controles, Processos (cascata + assistente de alinhar área) em grc/cadastros.py + frontend/grc_cadastros.jsx (usa window.GrcKit). P2 decidido = (a). Fila Planos propostos pronta; em PRD travada por GRC_PLANOS_FILA_PRD até a Ana ajustar o F1 (pedido em Propostas/ajuste-f1-cadastro-pa.md, ainda não enviado). Aplicadas as correções E19/E20/E21/E22. IDs recentes de RISCOS/CONTROLES/PROCESSOS seguem a fórmula do F9 (conferido). Credencial local: envsp.sh usa perfil sandbox (prd perdeu acesso ao scope).
**04/12 (c5a59c3, deploy feito):** visuais do PBI replicados e conferidos com os números do PBI em 04/12:
- aba Diligência nova (grc/diligencia.py + frontend/grc_diligencia.jsx), com KPIs, ciclos, 12 trimestres, tabelas e Status RAS;
- Painel com barras empilhadas por criticidade;
- Matriz com processos avaliados no ciclo, estoque e evolução (2023/2024 fixos, vindos da planilha do PBI).
Não replicado: filtro Top 5 na Matriz (a lista RISCOS não tem o campo) e os links do Power App.
Achado: no PBI, "processo avaliado" = coluna Modified, que é frágil (qualquer edição conta).
**06/12 (53316ae, deploy feito):** aba Baixa de Apontamentos (grc/encerramento.py + frontend/grc_encerramento.jsx), réplica do app de encerramento lido em todos os componentes; reavaliação igual ao Power App; Matriz inerente × residual lado a lado; Top 5 sugerido no cadastro. De-para em linguagem simples: Propostas/de-para-power-apps-app.md. Em PRD a baixa fica travada como as outras gravações (GRC_WRITE_ENABLED). Servidor local de teste: rodar run_local.sh pelo Bash em segundo plano (pelo preview_start a credencial falha).
**06/12 (leitura, sem código):** lidos os 3 fluxos restantes (evidências de controle, evidências de extensão, lembrete mensal) e os 3 relatórios PBI (Matriz, Apontamentos, Risco Regulatório) — levantamento seções F10–F12 e B1–B3; de-para atualizado. (07/12: a "falha" do lembrete mensal NÃO existia — o caso se chama "Em Atraso" mas compara "Em Atraso com Plano de Ação"; execução de 01/12 confirmou. Lição: no Power Automate, ler o valor do campo Equals/Peek code, não o nome do caso.) Painel regulatório: usuário decidiu em 07/12 que NÃO entra no app agora (fica no Power BI); não propor tela. Faltas no app: filtro Top 5 na Matriz e tabelas completas filtradas pela matriz.
**07/12 (0e8140e, deploy feito):** Matriz com Top 5, Categoria e tabelas completas (CSV); menu GRC em grupos (Acompanhar / Filas de trabalho / Cadastros); atalhos Dar baixa ↔ apontamento (window.GrcIr / GrcKit.lerParam); checklist na baixa; destaque de pendentes na fila de prazos; textos sem códigos; index.html com no-cache. Resumo consolidado de erros e pendências no topo do levantamento.
**How to apply:** o resto ainda não está implementado. Esperar a aprovação item a item da spec v2 ([[workflow-spec-approve-implement]]). Não criar ou editar fluxo, app ou lista sem ok. Testar primeiro no BETA.
