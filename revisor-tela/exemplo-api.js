// Protótipo: substitui o backend por dados simulados em memória.
// Auditoria: gerado aqui. GRC: window.GRC_FIX (gerado rodando o código real do GRC contra um SharePoint falso).
(function () {
  const ME = "maria.souza@exemplo.com";
  const HOJE = new Date(2026, 11, 7, 6, 10, 0);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pad = n => String(n).padStart(2, "0");
  const ts = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const dia = (n, h = 6, m = 10) => { const d = new Date(HOJE); d.setDate(d.getDate() - n); d.setHours(h, m, 0); return d; };
  const uid = () => Math.random().toString(16).slice(2, 10) + "-" + Math.random().toString(16).slice(2, 6) + "-4" + Math.random().toString(16).slice(2, 5);

  const AREAS = ["Cadastro", "Compliance", "Financeiro", "Jurídico", "Operações", "Segurança da Informação", "Tecnologia"];
  const RISKS = [["R100", "Acesso indevido a dados de recebíveis", "Alto"], ["R107", "Registro fora do prazo regulatório", "Crítico"],
    ["R114", "Fraude em cadastro bancário", "Alto"], ["R121", "Indisponibilidade da plataforma de registro", "Alto"],
    ["R128", "Parceiro sem diligência vigente", "Médio"], ["R135", "Perda de trilha de auditoria", "Médio"],
    ["R142", "Erro na conciliação de recebíveis", "Alto"], ["R149", "Vazamento por chave de API exposta", "Alto"],
    ["R156", "Pagamento sem aprovação", "Médio"], ["R163", "Mudança não autorizada em produção", "Alto"],
    ["R170", "Falha em resposta a ofício", "Crítico"], ["R177", "Concentração de fornecedores críticos", "Baixo"]]
    .map(([RiskId, RiskTitle, RiskLevel]) => ({ RiskId, RiskTitle, RiskLevel }));

  // [nome, descrição, área, risco, status, cenário, limite, base de achados, tipo]
  const DEF = [
    ["acessos-privilegiados-sem-revisao", "Contas com perfil administrativo sem revisão nos últimos 90 dias", "Segurança da Informação", "R100", "ACTIVE", "novo", 10, 23, "SQL"],
    ["usuarios-desligados-com-acesso", "Colaboradores desligados que ainda têm login ativo", "Segurança da Informação", "R100", "ACTIVE", "rec", 0, 4, "SQL"],
    ["conciliacao-recebiveis-registrados", "Diferença entre recebíveis registrados e a posição dos participantes", "Operações", "R142", "ACTIVE", "ok", 0, 0, "SQL"],
    ["contratos-sem-registro-d1", "Contratos de efeito sem registro até D+1", "Operações", "R107", "ACTIVE", "per", 50, 117, "SQL"],
    ["duplicatas-sem-lastro", "Duplicatas escrituradas sem documento fiscal correspondente", "Operações", "R107", "ACTIVE", "trt", 0, 9, "SQL"],
    ["mudanca-producao-sem-aprovacao", "Deploys em produção sem mudança aprovada no comitê", "Tecnologia", "R163", "ACTIVE", "ok", 0, 0, "SQL"],
    ["pagamentos-sem-pedido-compra", "Pagamentos a fornecedores sem pedido de compra aprovado", "Financeiro", "R156", "ACTIVE", "novo", 0, 6, "SQL"],
    ["fornecedor-conta-alterada", "Fornecedores com conta bancária alterada nos últimos 7 dias", "Financeiro", "R114", "ACTIVE", "ok", 0, 0, "SQL"],
    ["retencao-logs-5-anos", "Tabelas de log com retenção menor que 5 anos", "Compliance", "R135", "ACTIVE", "err", 0, 0, "PYTHON"],
    ["prazos-regulatorios-vencidos", "Ofícios com prazo de resposta vencido", "Compliance", "R170", "ACTIVE", "per", 0, 2, "SQL"],
    ["chaves-api-sem-rotacao", "Chaves de API ativas há mais de 90 dias sem rotação", "Tecnologia", "R149", "ACTIVE", "trt", 5, 14, "SQL"],
    ["notas-canceladas-apos-faturamento", "Notas fiscais canceladas depois do faturamento do mês", "Financeiro", "R156", "ACTIVE", "ok", 0, 0, "SQL"],
    ["parceiros-sem-diligencia", "Parceiros de integração com diligência vencida", "Compliance", "R128", "ACTIVE", "rec", 0, 3, "SQL"],
    ["cargas-atrasadas-2h", "Cargas do lake com atraso acima de 2 horas", "Tecnologia", "R121", "ACTIVE", "ok", 0, 0, "PYTHON"],
    ["cadastro-participante-sem-cnpj", "Participantes cadastrados sem CNPJ válido", "Cadastro", "R114", "UNDER_REVIEW", "nunca", 0, 0, "SQL"],
    ["tarifas-divergentes-faturamento", "Tarifas faturadas diferentes da tabela vigente", "Financeiro", "R156", "UNDER_REVIEW", "nunca", 0, 0, "SQL"],
    ["backup-sem-teste-restauracao", "Backups sem teste de restauração no trimestre", "Tecnologia", "R121", "PENDING_DELETE", "ok", 0, 0, "SQL"],
    ["concentracao-fornecedores", "Fornecedores com mais de 30% do gasto do mês", "Financeiro", "R177", "PAUSED", "ok", 0, 0, "SQL"],
    ["ofícios-sem-responsavel", "Ofícios recebidos sem responsável atribuído", "Jurídico", "R170", "DRAFT", "nunca", 0, 0, "SQL"],
    ["logins-fora-do-horario", "Logins administrativos fora do horário comercial", "Segurança da Informação", "R100", "REJECTED", "nunca", 0, 0, "SQL"],
  ];
  const ALERT = { ok: "sem_achados", novo: "novo_achado", per: "persistente", rec: "reincidente", trt: "em_tratamento", err: "erro", nunca: "nunca_rodou" };

  const TESTS = DEF.map((d, i) => {
    const [name, desc, area, risco, status, cen, thr, base, qt] = d;
    const execs = [];
    if (cen !== "nunca") for (let k = 0; k < 45; k++) {
      const dd = dia(k, 6, 2 + (i % 9));
      let n = cen === "ok" ? (rnd() < .12 && k > 6 ? 1 + Math.round(rnd() * 2) : 0) : Math.max(0, Math.round(base * (.55 + rnd() * .7)));
      if (k === 0) n = base;
      if (cen === "rec" && k > 0 && k < 6) n = 0;
      let res = n > thr ? "FAILED" : "PASSED";
      if (cen === "err" && (k === 0 || k === 3)) res = "ERROR";
      execs.push({ TestName: name, Description: desc, ResponsibleArea: area, RiskId: risco, Frequency: "DAILY", ExecutionDate: ts(dd),
        IncidentCount: res === "ERROR" ? null : n, IncidentCountRaw: res === "ERROR" ? null : n + (i === 3 && k === 0 ? 2 : 0), Threshold: thr, TestResult: res,
        ShouldActivateChannel: true, ErrorMessage: res === "ERROR" ? "AnalysisException: [TABLE_OR_VIEW_NOT_FOUND] The table or view `compliance`.`logs`.`tb_retencao` cannot be found." : null,
        IsSupressed: cen === "trt" && res === "FAILED", IsRecurrent: cen === "rec" && k === 0, IsContinued: cen === "per" && res === "FAILED" });
    }
    const sql = `SELECT\n  u.user_id,\n  u.email,\n  u.perfil,\n  u.ultima_revisao\nFROM compliance.iam.tb_usuarios u\nWHERE u.perfil = 'admin'\n  AND (u.ultima_revisao IS NULL OR u.ultima_revisao < date_sub(current_date(), 90))`;
    return {
      test_id: `t${1000 + i}-${name.slice(0, 6)}`, test_name: name, output_table: "tb_incidents_" + name.replace(/[^a-z0-9]+/g, "_"),
      description: desc, responsible_area: area, risco_id: risco, threshold: thr, frequency: i % 6 === 5 ? "WEEKLY" : "DAILY", query_type: qt,
      imports: qt === "PYTHON" ? "from pyspark.sql import functions as F" : "",
      query_code: qt === "PYTHON" ? "df = spark.table('compliance.logs.tb_inventario')\ndf_incidents = df.filter(F.col('retencao_anos') < 5)" : sql,
      status, category: ["acesso", "registro", "financeiro", "conformidade"][i % 4], created_by: i % 3 ? "ana.lima@exemplo.com" : ME,
      reviewed_by: status === "ACTIVE" ? "carlos.souza@exemplo.com" : null, rejection_reason: status === "REJECTED" ? "A consulta retorna logins de contas de serviço; filtre só pessoas." : null,
      created_at: ts(dia(120 - i * 4)), updated_at: ts(dia(i * 2 + 1, 15, 30)), activated_at: status === "ACTIVE" ? ts(dia(100 - i * 3)) : null,
      version: 1 + (i % 4), should_activate_channel: i % 5 !== 3, _cen: cen, _execs: execs,
      delete_reason: status === "PENDING_DELETE" ? "O controle passou a ser feito pelo time de infraestrutura." : null,
      delete_requested_by: status === "PENDING_DELETE" ? "ana.lima@exemplo.com" : null, delete_requested_at: status === "PENDING_DELETE" ? ts(dia(2)) : null,
    };
  });

  window.CA_EX_TESTS = TESTS;   // atualizacao.mjs muda um teste por aqui, como se fosse outra pessoa
  const SUPP = [], FPS = [], FPH = [], HIST = [];
  TESTS.forEach((t, i) => {
    HIST.push({ history_id: uid(), test_id: t.test_id, test_name: t.test_name, version: 1, query_type: t.query_type, imports: t.imports, query_code: t.query_code, status_before: null, status_after: "DRAFT", changed_by: t.created_by, changed_at: t.created_at, change_type: "CREATED", comment: null });
    if (t.status !== "DRAFT") HIST.push({ history_id: uid(), test_id: t.test_id, test_name: t.test_name, version: 1, query_type: t.query_type, imports: t.imports, query_code: t.query_code, status_before: "DRAFT", status_after: "UNDER_REVIEW", changed_by: t.created_by, changed_at: ts(dia(110 - i * 4)), change_type: "SUBMITTED_FOR_REVIEW", comment: null });
    if (t.status === "ACTIVE" || t.status === "PAUSED" || t.status === "PENDING_DELETE") HIST.push({ history_id: uid(), test_id: t.test_id, test_name: t.test_name, version: t.version, query_type: t.query_type, imports: t.imports, query_code: t.query_code, status_before: "UNDER_REVIEW", status_after: "ACTIVE", changed_by: "carlos.souza@exemplo.com", changed_at: t.activated_at || ts(dia(90)), change_type: "APPROVED", comment: null });
    if (t.status === "REJECTED") HIST.push({ history_id: uid(), test_id: t.test_id, test_name: t.test_name, version: 1, query_type: t.query_type, imports: t.imports, query_code: t.query_code, status_before: "UNDER_REVIEW", status_after: "REJECTED", changed_by: "carlos.souza@exemplo.com", changed_at: ts(dia(5)), change_type: "REJECTED", comment: t.rejection_reason });
    if (t._cen === "trt") SUPP.push({ suppression_id: uid(), test_id: t.test_id, test_name: t.test_name, linked_entry_id: "GRCAP-" + (1003 + i), linked_entry_title: "Apontamento aberto para " + t.description.toLowerCase(), note: "Plano de ação em andamento com a área.", created_by: ME, created_at: ts(dia(20)), active: true, entry_title: "Apontamento aberto para " + t.description.toLowerCase(), entry_criticality: "Alta", entry_closing_date: null, entry_is_open: true });
  });
  const fp = (t, col, val, note, who, n) => { const id = uid(); const row = { [col]: val, motivo: "conta de serviço" };
    FPS.push({ fp_id: id, test_name: t.test_name, row_hash: id.replace(/-/g, "") + "aa", match_criteria: JSON.stringify([{ column: col, value: val }]), marked_by: who, marked_at: ts(dia(n)), note, active: true });
    FPH.push({ fp_history_id: uid(), fp_id: id, event_type: "marked", test_name: t.test_name, row_hash: "", row_data: JSON.stringify(row), note, actor: who, event_at: ts(dia(n)) }); };
  fp(TESTS[0], "email", "svc-backup@exemplo.com", "Conta de serviço do backup, revisada pelo time de infraestrutura.", ME, 9);
  fp(TESTS[0], "email", "svc-monitoramento@exemplo.com", "Conta técnica sem acesso humano.", "ana.lima@exemplo.com", 15);
  fp(TESTS[3], "contrato_id", "CT-88231", "Contrato cancelado antes do prazo de registro.", ME, 4);
  FPH.push({ fp_history_id: uid(), fp_id: uid(), event_type: "unmarked", test_name: TESTS[6].test_name, row_hash: "", row_data: "{}", note: "Pagamento tinha pedido, só atrasou a integração.", actor: ME, event_at: ts(dia(2)) });

  const DVIEWS = [{ view_id: "v1", title: "Visão geral", position: 0, created_by: ME, created_at: ts(dia(60)), updated_at: ts(dia(3)) },
    { view_id: "v2", title: "Segurança", position: 1, created_by: ME, created_at: ts(dia(40)), updated_at: ts(dia(10)) }];
  const DCHARTS = [
    { chart_id: "c1", view_id: "v1", title: "Achados de acessos por dia", chart_type: "line", test_id: TESTS[0].test_id, config: JSON.stringify({ x_axis: "ArchiveDate", y_aggregation: "COUNT", date_range: "30d", palette: "indigo" }), position: 0, width: "full" },
    { chart_id: "c2", view_id: "v1", title: "Contratos sem registro por participante", chart_type: "bar_h", test_id: TESTS[3].test_id, config: JSON.stringify({ x_axis: "participante", y_aggregation: "COUNT", top_n_series: 6, palette: "teal" }), position: 1, width: "half" },
    { chart_id: "c3", view_id: "v1", title: "Contratos sem registro hoje", chart_type: "kpi", test_id: TESTS[3].test_id, config: JSON.stringify({ y_aggregation: "COUNT", date_range: "1d" }), position: 2, width: "half" },
    { chart_id: "c4", view_id: "v2", title: "Chaves por sistema", chart_type: "pie", test_id: TESTS[10].test_id, config: JSON.stringify({ x_axis: "sistema", y_aggregation: "COUNT", palette: "rose" }), position: 0, width: "half" }];

  const byId = id => TESTS.find(t => t.test_id === id);
  const pub = t => { const { _execs, _cen, ...r } = t; return r; };
  const last = t => t._execs[0];
  const alertOf = t => { const e = last(t); if (!e) return "nunca_rodou"; return ALERT[t._cen] || "sem_achados"; };
  const fpCount = t => FPS.filter(f => f.active && f.test_name === t.test_name).length;
  const listRow = t => { const e = last(t); return { ...pub(t), last_result: e ? e.TestResult : null, last_run: e ? e.ExecutionDate : null,
    last_incident_count: e ? Math.max(0, (e.IncidentCountRaw ?? e.IncidentCount ?? 0) - fpCount(t)) : 0, active_fp_count: fpCount(t),
    has_active_suppression: SUPP.some(s => s.active && s.test_id === t.test_id), last_alert_status: alertOf(t),
    trend: t._execs.slice(0, 14).reverse().map(x => ({ d: x.ExecutionDate, n: x.IncidentCount || 0, r: x.TestResult })) }; };

  const PART = ["Banco Aurora", "Fintech Lume", "Cooperativa Vale", "Banco Meridiano", "Credora Sul", "Pagfácil"];
  const incRows = (t, n, dateStr) => Array.from({ length: n }, (_, k) => {
    const base = /acesso|usuario|login/.test(t.test_name) ? { user_id: "U" + (4100 + k), email: k < 2 ? ["svc-backup@exemplo.com", "svc-monitoramento@exemplo.com"][k] : `colaborador${k + 1}@exemplo.com`, perfil: ["admin", "admin", "dba", "root"][k % 4], ultima_revisao: k % 3 ? `2026-0${(k % 8) + 1}-1${k % 9}` : null }
      : /contrato|duplicata|recebiveis/.test(t.test_name) ? { contrato_id: k === 0 ? "CT-88231" : "CT-" + (88000 + k * 13), participante: PART[k % 6], valor: Math.round(5000 + rnd() * 900000) / 100, data_operacao: "2026-12-0" + (1 + (k % 6)), horas_sem_registro: 24 + (k * 7) % 90 }
      : /chave|api/.test(t.test_name) ? { chave_id: "key_" + (900 + k), sistema: ["registro", "faturamento", "portal", "integração"][k % 4], criada_em: "2026-0" + ((k % 8) + 1) + "-02", dias_ativa: 90 + k * 11 }
      : { id: k + 1, referencia: "REF-" + (7000 + k), area: AREAS[k % 7], valor: Math.round(rnd() * 100000) / 100, observado_em: "2026-12-0" + (1 + (k % 6)) };
    return { ...base, ArchiveDate: dateStr + "T06:10:00" };
  });
  const matchFP = (t, row) => FPS.find(f => f.active && f.test_name === t.test_name && JSON.parse(f.match_criteria || "[]").every(c => String(row[c.column]) === String(c.value)));

  const ok = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fail = (msg, status = 400) => ok({ detail: msg }, status);
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function audit(method, path, q, body) {
    const seg = path.split("/").filter(Boolean);
    if (path === "/user") return { email: ME, name: "Maria Souza", can_self_review: true, catalog: "compliance", schema: "continuous_audit" };
    if (path === "/risks") return RISKS;
    if (path === "/areas") return AREAS.map(Area => ({ Area }));
    if (path === "/orchestrator-health") return { last_run_at: ts(dia(0, 6, 10)), tests_executed: 14, errors: 1, stale: false, running: false, server_now: ts(HOJE) + "-03:00" };
    if (path === "/stats") {
      const sm = {}; TESTS.forEach(t => sm[t.status] = (sm[t.status] || 0) + 1);
      const em = {}; TESTS.forEach(t => t._execs.filter(e => e.ExecutionDate >= ts(dia(30))).forEach(e => em[e.TestResult] = (em[e.TestResult] || 0) + 1));
      const sc = {}; TESTS.filter(t => t.status === "ACTIVE").forEach(t => { const a = alertOf(t); sc[a] = (sc[a] || 0) + 1; });
      return { active: sm.ACTIVE || 0, paused: sm.PAUSED || 0, under_review: (sm.UNDER_REVIEW || 0) + (sm.PENDING_DELETE || 0), cleared: em.PASSED || 0, flagged: em.FAILED || 0, error: em.ERROR || 0, by_alert: sc };
    }
    if (path === "/tests" && method === "GET") return TESTS.map(listRow).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (path === "/dashboard") {
      let ts_ = TESTS.filter(t => t.status === "ACTIVE");
      if (q.area) ts_ = ts_.filter(t => t.responsible_area === q.area);
      if (q.test_name) ts_ = ts_.filter(t => t.test_name === q.test_name);
      if (q.notify === "true") ts_ = ts_.filter(t => t.should_activate_channel); if (q.notify === "false") ts_ = ts_.filter(t => !t.should_activate_channel);
      const inRange = e => (!q.date_from || e.ExecutionDate >= q.date_from) && (!q.date_to || e.ExecutionDate <= q.date_to + "T23:59:59") && (!q.result || e.TestResult === q.result);
      const runs = ts_.flatMap(t => t._execs.filter(inRange));
      const cnt = r => runs.filter(e => e.TestResult === r).length;
      const ba = {}; ts_.forEach(t => ba[t.responsible_area] = (ba[t.responsible_area] || 0) + 1);
      const br = {}; ts_.forEach(t => br[t.risco_id] = (br[t.risco_id] || 0) + 1);
      return { kpis: { total_tests: ts_.length, risks_covered: new Set(ts_.map(t => t.risco_id)).size, areas_covered: new Set(ts_.map(t => t.responsible_area)).size,
          runs_total: runs.length, runs_cleared: cnt("PASSED"), runs_flagged: cnt("FAILED"), runs_error: cnt("ERROR") },
        by_area: Object.entries(ba).map(([area, cnt]) => ({ area, cnt })).sort((a, b) => b.cnt - a.cnt),
        by_risk: Object.entries(br).map(([risco_id, cnt]) => ({ risco_id, risk_title: (RISKS.find(r => r.RiskId === risco_id) || {}).RiskTitle || risco_id, cnt })).sort((a, b) => b.cnt - a.cnt),
        by_test_status: ts_.map(t => { const e = last(t), mine = t._execs.filter(inRange); return { test_name: t.test_name, responsible_area: t.responsible_area, risco_id: t.risco_id, last_result: e && e.TestResult, last_incidents: e ? Math.max(0, (e.IncidentCount || 0) - fpCount(t)) : 0, last_run: e && e.ExecutionDate, total_runs: mine.length, flagged_runs: mine.filter(x => x.TestResult === "FAILED").length }; }).sort((a, b) => b.flagged_runs - a.flagged_runs),
        tests_with_open_entries: SUPP.filter(s => s.active).map(s => { const t = byId(s.test_id); return { test_name: t.test_name, risco_id: t.risco_id, responsible_area: t.responsible_area, open_entries: 1 }; }) };
    }
    if (path === "/risk-entries") {
      const all = (window.GRC_FIX ? window.GRC_FIX.painel.apontamentos : []).map(a => ({ RiskEntryId: a.id, RiskEntryTitle: a.titulo, Criticality: a.criticidade, ResponsibleArea: a.area, OpeningDate: a.abertura, ClosingDate: a.fechamento, ImplementationDeadline: a.prazo_vigente }));
      const s = (q.q || "").toLowerCase();
      return all.filter(a => (!s || (a.RiskEntryId + " " + a.RiskEntryTitle).toLowerCase().includes(s)) && (q.open_only === "false" || !a.ClosingDate)).slice(0, 50);
    }
    if (path === "/run-preview") {
      await wait(700);
      if ((body.query_type || "").toUpperCase() === "PYTHON") return { success: true, message: "Sintaxe OK — o código não é executado aqui; a execução real ocorre no orquestrador. Garanta que o resultado é atribuído a `df_incidents`." };
      if (/drop|delete|insert/i.test(body.query_code || "")) return { success: false, error_kind: "syntax", error: "Erro de sintaxe no SQL na linha 1, posição 0.", raw: "[PARSE_SYNTAX_ERROR]" };
      const rows = incRows(TESTS[0], 6, "2026-12-07").map(({ ArchiveDate, ...r }) => r);
      return { success: true, row_count: rows.length, columns: Object.keys(rows[0]), sample: rows };
    }
    if (path === "/false-positives" && method === "GET") return { items: FPS.filter(f => f.active).map(f => { const t = TESTS.find(x => x.test_name === f.test_name) || {}; const h = FPH.find(x => x.fp_id === f.fp_id); return { ...f, test_id: t.test_id, test_description: t.description, responsible_area: t.responsible_area, test_status: t.status, row_data: h ? h.row_data : null }; }), count: FPS.filter(f => f.active).length };
    if (path === "/false-positives/history") return FPH.slice().sort((a, b) => b.event_at.localeCompare(a.event_at));
    if (path === "/false-positives/batch" && method === "POST") {
      const ch = c => JSON.stringify(c.map(x => [x.column, x.value]).sort()), ja = new Set(FPS.filter(f => f.active && f.test_name === body.test_name).map(f => ch(JSON.parse(f.match_criteria)))), novos = new Map();
      body.items.forEach(x => novos.set(ch(x.match_criteria), x)); let criados = 0;
      novos.forEach((x, k) => { if (ja.has(k)) return; criados++; const id = uid();
        FPS.unshift({ fp_id: id, test_name: body.test_name, row_hash: x.row_hash, match_criteria: JSON.stringify(x.match_criteria), marked_by: ME, marked_at: ts(new Date()), note: body.note, active: true });
        FPH.push({ fp_history_id: uid(), fp_id: id, event_type: "marked", test_name: body.test_name, row_hash: x.row_hash, row_data: JSON.stringify(x.row_data || {}), note: body.note, actor: ME, event_at: ts(new Date()) }); });
      return { criados, ja_existiam: novos.size - criados, achados: body.items.length };
    }
    if (path === "/false-positives" && method === "POST") { const id = uid(); FPS.push({ fp_id: id, test_name: body.test_name, row_hash: body.row_hash, match_criteria: JSON.stringify(body.match_criteria || []), marked_by: ME, marked_at: ts(new Date()), note: body.note, active: true }); FPH.push({ fp_history_id: uid(), fp_id: id, event_type: "marked", test_name: body.test_name, row_hash: body.row_hash, row_data: JSON.stringify(body.row_data || {}), note: body.note, actor: ME, event_at: ts(new Date()) }); return { fp_id: id }; }
    if (seg[0] === "false-positives" && method === "DELETE") { const f = FPS.find(x => x.fp_id === seg[1]); if (f) { f.active = false; FPH.push({ fp_history_id: uid(), fp_id: f.fp_id, event_type: "unmarked", test_name: f.test_name, row_hash: f.row_hash, row_data: "{}", note: f.note, actor: ME, event_at: ts(new Date()) }); } return { unmarked: true }; }
    if (seg[0] === "suppressions" && method === "DELETE") { const s = SUPP.find(x => x.suppression_id === seg[1]); if (s) s.active = false; return { deactivated: true }; }
    if (path === "/dashboard-views" && method === "GET") return DVIEWS.slice().sort((a, b) => a.position - b.position);
    if (path === "/dashboard-views" && method === "POST") { const v = { view_id: uid(), title: body.title, position: DVIEWS.length, created_by: ME, created_at: ts(new Date()), updated_at: ts(new Date()) }; DVIEWS.push(v); return v; }
    if (seg[0] === "dashboard-views" && seg.length === 2 && method === "PUT") { const v = DVIEWS.find(x => x.view_id === seg[1]); Object.assign(v, body); return v; }
    if (seg[0] === "dashboard-views" && seg.length === 2 && method === "DELETE") { DVIEWS.splice(DVIEWS.findIndex(x => x.view_id === seg[1]), 1); return { deleted: true }; }
    if (seg[0] === "dashboard-views" && seg[2] === "charts" && method === "GET") return DCHARTS.filter(c => c.view_id === seg[1]).sort((a, b) => a.position - b.position);
    if (seg[0] === "dashboard-views" && seg[2] === "charts" && method === "POST") { const c = { chart_id: uid(), view_id: seg[1], ...body, config: JSON.stringify(body.config || {}), position: DCHARTS.length }; DCHARTS.push(c); return c; }
    if (seg[0] === "dashboard-charts" && seg.length === 2 && method === "PUT") { const c = DCHARTS.find(x => x.chart_id === seg[1]); Object.assign(c, body, { config: JSON.stringify(body.config || JSON.parse(c.config)) }); return c; }
    if (seg[0] === "dashboard-charts" && seg.length === 2 && method === "DELETE") { DCHARTS.splice(DCHARTS.findIndex(x => x.chart_id === seg[1]), 1); return { deleted: true }; }
    if (seg[0] === "dashboard-charts" && seg[2] === "move") { const c = DCHARTS.find(x => x.chart_id === seg[1]); const sib = DCHARTS.filter(x => x.view_id === c.view_id).sort((a, b) => a.position - b.position); const i = sib.indexOf(c), j = body.direction === "up" ? i - 1 : i + 1; if (sib[j]) [c.position, sib[j].position] = [sib[j].position, c.position]; return { moved: true }; }
    if (seg[0] === "dashboard-charts" && seg[2] === "data") {
      const c = DCHARTS.find(x => x.chart_id === seg[1]); const t = byId(c.test_id); const cfg = JSON.parse(c.config || "{}");
      if (c.chart_type === "kpi") return { chart_type: "kpi", title: c.title, palette: cfg.palette, kpi_value: last(t).IncidentCount || 0, kpi_label: "Achados", labels: [], datasets: [] };
      if (c.chart_type === "line") { const ex = t._execs.slice(0, 30).reverse(); return { chart_type: "line", title: c.title, palette: cfg.palette, labels: ex.map(e => e.ExecutionDate.slice(0, 10)), datasets: [{ label: "Achados", data: ex.map(e => e.IncidentCount || 0) }] }; }
      const labels = c.chart_type === "pie" ? ["registro", "faturamento", "portal", "integração"] : PART;
      return { chart_type: c.chart_type, title: c.title, palette: cfg.palette, labels, datasets: [{ label: "Achados", data: labels.map((_, i) => Math.round(30 / (i + 1) + rnd() * 8)) }] };
    }
    if (seg[0] === "tests" && method === "POST" && seg.length === 1) {
      if (TESTS.some(t => t.test_name === body.test_name)) throw fail("Já existe um teste com esse nome.");
      const t = { ...body, test_id: uid(), status: q.submit === "true" ? "UNDER_REVIEW" : "DRAFT", created_by: ME, created_at: ts(new Date()), updated_at: ts(new Date()), version: 1, _execs: [], _cen: "nunca" };
      TESTS.unshift(t); HIST.push({ history_id: uid(), test_id: t.test_id, test_name: t.test_name, version: 1, status_before: null, status_after: t.status, changed_by: ME, changed_at: t.created_at, change_type: "CREATED" }); return pub(t);
    }
    if (seg[0] === "tests" && seg[1]) {
      const t = byId(seg[1]); if (!t) throw fail("Teste não encontrado", 404);
      const act = seg[2];
      const mark = (to, type, comment) => { HIST.unshift({ history_id: uid(), test_id: t.test_id, test_name: t.test_name, version: t.version, query_type: t.query_type, query_code: t.query_code, imports: t.imports, status_before: t.status, status_after: to, changed_by: ME, changed_at: ts(new Date()), change_type: type, comment: comment || null }); t.status = to; t.updated_at = ts(new Date()); };
      if (!act && method === "GET") return pub(t);
      if (!act && method === "PUT") { Object.assign(t, body); t.version++; mark(q.submit === "true" ? "UNDER_REVIEW" : t.status, "EDITED"); return pub(t); }
      if (act === "history") return HIST.filter(h => h.test_id === t.test_id).sort((a, b) => b.changed_at.localeCompare(a.changed_at));
      if (act === "executions") { const o = +q.offset || 0; return { items: t._execs.slice(o, o + 20), has_more: t._execs.length > o + 20 }; }
      if (act === "hashes") return t._execs.slice(0, 30).map((e, k) => ({ execution_date: e.ExecutionDate, row_count: e.IncidentCount || 0, is_suppressed: e.IsSupressed, is_recurrent: e.IsRecurrent, hash_preview: (e.IncidentCount ? (t._cen === "per" ? "9f3ac21b" : Math.random().toString(16).slice(2, 10)) : "e3b0c442") }));
      if (act === "suppressions" && method === "GET") return SUPP.filter(s => s.test_id === t.test_id);
      if (act === "suppressions" && method === "POST") { const s = { suppression_id: uid(), test_id: t.test_id, test_name: t.test_name, linked_entry_id: body.linked_entry_id, linked_entry_title: body.linked_entry_title, note: body.note, created_by: ME, created_at: ts(new Date()), active: true, entry_title: body.linked_entry_title, entry_criticality: "Alta", entry_is_open: true }; SUPP.unshift(s); return { suppression_id: s.suppression_id }; }
      if (act === "false-positives") return FPS.filter(f => f.test_name === t.test_name);
      if (act === "incident-columns") { const r = incRows(t, 1, "2026-12-07")[0]; const cols = Object.keys(r).filter(k => k !== "ArchiveDate"); return { test_name: t.test_name, output_table: t.output_table, numeric_cols: cols.filter(k => typeof r[k] === "number"), categorical_cols: cols.filter(k => typeof r[k] !== "number") }; }
      if (act === "incidents") {
        await wait(350);
        const dates = t._execs.filter(e => e.IncidentCount).slice(0, 10).map(e => e.ExecutionDate.slice(0, 10));
        const day = q.date_to || q.date_from || dates[0] || "2026-12-07";
        const e0 = t._execs.find(e => e.ExecutionDate.startsWith(day)) || last(t) || {};
        const doDia = (d, e) => incRows(t, Math.min(e.IncidentCountRaw || e.IncidentCount || 0, 60), d).map((r, k) => ({ ...r, _row_hash: "h" + k }));
        // Como no servidor: o código da linha não depende da busca, e o histórico inteiro só com all_dates.
        let rows = q.all_dates ? dates.flatMap(d => doDia(d, t._execs.find(e => e.ExecutionDate.startsWith(d)))) : doDia(day, e0);
        if (q.search) rows = rows.filter(r => JSON.stringify(r).toLowerCase().includes(q.search.toLowerCase()));
        rows.forEach((r, k) => { const m = matchFP(t, r); r._is_false_positive = !!m; r._fp_id = m ? m.fp_id : null; r._fp_note = m ? m.note : null; r._fp_marked_by = m ? m.marked_by : null; r._fp_marked_at = m ? m.marked_at : null; });
        return { columns: rows.length ? Object.keys(rows[0]).filter(k => !k.startsWith("_")) : [], rows, count: rows.length, fp_count: rows.filter(r => r._is_false_positive).length, exec_dates: dates, is_same_as_previous: t._cen === "per", last_hash_meta: { is_suppressed: t._cen === "trt", is_recurrent: t._cen === "rec" }, search: q.search || null, limited: false };
      }
      if ((act === "approve" || act === "reject") && String(body?.versao).slice(0, 19) !== t.updated_at.slice(0, 19)) throw fail("Este teste mudou depois que você o abriu. Confira a versão atual antes de decidir.", 409);
      if (act === "approve") { mark("ACTIVE", "APPROVED"); t.reviewed_by = ME; t.activated_at = ts(new Date()); return pub(t); }
      if (act === "reject") { mark("REJECTED", "REJECTED", body.reason); t.rejection_reason = body.reason; return pub(t); }
      if (act === "pause") { mark("PAUSED", "PAUSED"); return pub(t); }
      if (act === "activate") { mark("ACTIVE", "REACTIVATED"); return pub(t); }
      if (act === "request-delete") { mark("PENDING_DELETE", "DELETE_REQUESTED", body.reason); t.delete_reason = body.reason; t.delete_requested_by = ME; t.delete_requested_at = ts(new Date()); return pub(t); }
      if (act === "clone") { const c = { ...t, test_id: uid(), test_name: t.test_name + "-copia", status: "DRAFT", version: 1, created_by: ME, created_at: ts(new Date()), updated_at: ts(new Date()), _execs: [], _cen: "nunca" }; TESTS.unshift(c); return pub(c); }
    }
    if (path === "/query-check") return { checked: true, message: null };
    throw fail("Rota não simulada no protótipo: " + method + " " + path, 404);
  }

  // ── GRC ─────────────────────────────────────────────────────────────────
  const G = () => window.GRC_FIX;
  // Estrutura: montada a partir dos cadastros de exemplo, no formato de grc/estrutura.py (visao).
  let EST = null;
  function estrutura() {
    if (EST) return EST;
    const c = G().cadastros, pn = G().painel.apontamentos, resp = {};
    pn.forEach(a => { resp[a.area_id] = a.responsavel; });
    const login = e => e.split("@")[0], nome = l => l.split(".").map(x => x[0].toUpperCase() + x.slice(1)).join(" ");
    const mails = [...new Set([ME, ...Object.values(resp), "bruno.dias@exemplo.com"])], fora = "bruno.dias";
    const pessoas = mails.map(e => ({ login: login(e), nome: nome(login(e)), cargo: "Gerente", depto: "Diretoria de Operações", gestor: "Marina Costa", email: e })).filter(p => p.login !== fora);
    const dono = e => ({ email: e, login: login(e), achou: login(e) !== fora, nome: nome(login(e)), cargo: "Gerente", depto: "Diretoria de Operações", gestor: "Marina Costa", gestor_login: null });
    const rp = Object.fromEntries(c.riscos.map(r => [r.item_id, r.processo_ids])), ps = ids => [...new Set((ids || []).flatMap(i => rp[i] || []))];
    const st = Object.fromEntries(pn.map(a => [a.item_id, a.status]));
    EST = { site: "exemplo", hr_ok: true, hr_erro: null, colunas: { area: true, dir: true, proc: true, ctrl: true, risk: true }, renomear: true, pessoas,
      areas: c.ref.areas.map((a, i) => ({ i: a.id, c: "AREA-" + a.id, n: a.nome, at: true, ant: [], dono: i === 0 ? null : dono(i === 1 ? "bruno.dias@exemplo.com" : resp[a.id] || ME) })),
      dirs: c.ref.diretorias.map(d => ({ i: d.id, c: "DIR-" + d.id, n: d.nome, at: true, ant: [], dono: dono(ME) })),
      proc: c.processos.map(p => ({ i: p.item_id, c: p.codigo, n: p.processo, m: p.macro, a: p.area_id, d: p.dire_id, at: true })),
      ctrl: c.controles.map((x, i) => ({ i: x.item_id, c: x.codigo, n: x.titulo, a: x.area_id, o: i % 3 ? nome(login(ME)) : "Time de Riscos", ol: i % 3 ? login(ME) : null, p: ps(x.risco_ids), at: true })),
      risk: c.riscos.map(r => ({ i: r.item_id, c: r.codigo, n: r.titulo, p: r.processo_ids, at: true })),
      apo: c.apontamentos.map(a => ({ i: a.item_id, c: a.codigo, n: a.titulo, a: a.area_id, d: a.dire_id, s: st[a.item_id] || (a.aberto ? "Em andamento" : "Concluído"), cr: a.criticidade, p: ps(a.risco_ids) })),
      plan: c.planos.map(p => ({ i: p.item_id, c: p.codigo, n: p.descricao, a: p.area_id, d: p.dire_id, s: p.aberto ? "Em andamento" : "Concluído", ap: p.ap_id })),
      mudancas: [{ id: "m1", ts: "2026-12-02T15:20:00", user: ME, tipo: "Trocar dono", titulo: "Dono de Tecnologia", motivo: "Mudança de liderança", falhas: 0, desfaz: null, desfeita_por: null,
        linhas: [{ tipo: "area", item_id: "3", rotulo: "AREA-3", nome: "Tecnologia", campo: "dono", de: "bruno.dias", para: "juliana.reis", de_txt: "Bruno Dias", para_txt: "Juliana Reis", ok: true }] }] };
    return EST;
  }
  async function grc(method, path, q, body) {
    const seg = path.split("/").filter(Boolean);
    await wait(200);
    if (method === "GET") {
      if (path === "status") return G().status;
      if (path === "painel") return G().painel;
      if (path === "extensoes") return G().extensoes;
      if (path === "matriz") return G().matriz;
      if (path === "apontamentos/referencias") return G().apref;
      if (path === "cadastros") return G().cadastros;
      if (path === "planos-propostos") return G().planos;
      if (path === "diligencia") return G().diligencia;
      if (path === "encerramento") return G().encerramento;
      if (path === "saude") return G().saude;
      if (path === "estrutura") return estrutura();
      if (seg[0] === "apontamentos" && seg[2] === "historico") return { historico: [{ ts: "2026-12-01T10:12:00", por: ME, antes: { Criticidade: "Média" }, depois: { Criticidade: "Alta" }, motivo: "Exemplo de mudança" }] };
      if (seg[0] === "encerramento" && seg[1]) return G().enc_det[seg[1]] || fail("Apontamento não encontrado", 404);
    } else {
      if (path === "simulacao/zerar") return { ok: true, apagadas: 0 };
      if (seg[0] === "extensoes" && seg[2] === "decisao") {
        const p = G().extensoes.pedidos.find(x => String(x.item_id) === seg[1]);
        if (p) { if (body.viabilidade) { p.viabilidade = body.viabilidade; p.recomendacao = body.recomendacao; p.status = "Pendente aprovação"; } if (body.decisao) { p.decisao = body.decisao; p.comentario = body.comentario; p.status = body.decisao === "Solicitação Aprovada" ? "Aprovado" : "Reprovado"; } }
        return { ok: true, aviso: null };
      }
      if (seg[0] === "planos-propostos" && seg[2] === "decisao") { const c = G().planos.cadastros.find(x => x.item_id === seg[1]); if (c) { c.status = body.decisao; c.observacoes = body.comentario; c.aprovado_por = ME; } return { ok: true, aviso: null, item_id: seg[1] }; }
      return { ok: true, aviso: null, item_id: seg[1] || "900001", id: "GRCAP-901001" };
    }
    throw fail("Rota não simulada: " + path, 404);
  }

  const realFetch = window.fetch.bind(window);
  window.__semRota = [];
  window.fetch = async function (input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.includes("/api/")) return realFetch(input, init);
    const method = (init.method || "GET").toUpperCase();
    const q = Object.fromEntries(url.searchParams.entries());
    const body = init.body ? JSON.parse(init.body) : {};
    const p = url.pathname.slice(url.pathname.indexOf("/api/") + 4);
    try {
      await wait(120 + Math.random() * 180);
      const res = p.startsWith("/grc/") ? await grc(method, p.slice(5), q, body) : await audit(method, p, q, body);
      return res instanceof Response ? res : ok(res);
    } catch (e) { window.__semRota.push(method + " " + p + " " + (e instanceof Response ? e.status : e.message)); return e instanceof Response ? e : fail(String(e && e.message || e), 500); }
  };
  window.open = (u) => { window.dispatchEvent(new CustomEvent("proto-toast", { detail: "No protótipo a exportação não baixa arquivo." })); return null; };
})();
