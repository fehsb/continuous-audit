// Confere quando as telas se atualizam sozinhas e o que acontece se outra pessoa mudar o teste em revisão.
//   node atualizacao.mjs [--url http://localhost:8791]
// O relógio da página é simulado, então 1 hora passa em um instante.
import { chromium } from "playwright-core";
const i = process.argv.indexOf("--url"), U = i < 0 ? "http://localhost:8791" : process.argv[i + 1];
const nav = await chromium.launch({ channel: "chrome", headless: true });
const MIN = 60000;
const ok = (c, m) => { if (!c) throw Error(m); };
const pedidos = p => p.evaluate(() => { const l = window.__ped; window.__ped = []; return l; });
const passa = async (p, ms) => { for (let r = ms; r > 0; r -= 30000) await p.clock.runFor(Math.min(r, 30000)); await p.waitForTimeout(50); await p.clock.runFor(3000); };
const aba = (p, v) => p.evaluate(v => { window.__vis = v; document.dispatchEvent(new Event("visibilitychange")); }, v);
const ir = async (p, t) => { await p.locator(`.nav-item[aria-label^="${t}"]`).first().click(); await p.clock.runFor(3000); };
const mexe = async p => { await p.mouse.move(300 + Math.random() * 200, 300); await p.mouse.move(600, 420); };
const outro = (p, f) => p.evaluate(f => { const t = window.CA_EX_TESTS.find(t => t.test_name === f.nome); Object.assign(t, f.muda); t.updated_at = "2026-12-28T14:32:05-03:00"; }, f);
const aberto = p => p.locator(".review-card-title").first().innerText();
const testes = l => l.filter(x => x === "GET /tests").length, grc = l => l.filter(x => x.startsWith("GET /grc/")).length;

const F = {
  "aba escondida por 1 h não consulta nada; ao voltar, confere": async p => {
    await aba(p, "hidden"); await pedidos(p); await passa(p, 60 * MIN);
    const l = await pedidos(p); ok(!l.length, "consultou escondida: " + l.slice(0, 5));
    await aba(p, "visible"); await passa(p, 3000); const v = await pedidos(p);
    ok(testes(v) === 1 && grc(v) >= 1, "não conferiu ao voltar: " + v);
  },
  "tela à vista e parada para em 10 min; ao mexer, confere": async p => {
    await mexe(p); await passa(p, 12 * MIN); await pedidos(p); await passa(p, 60 * MIN);
    const l = await pedidos(p); ok(!l.length, "consultou parada: " + l.slice(0, 5));
    await mexe(p); await passa(p, 3000); ok(testes(await pedidos(p)) === 1, "não conferiu ao mexer");
  },
  "em uso, a lista de testes se renova a cada 5 min": async p => {
    await pedidos(p); for (let k = 0; k < 20; k++) { await mexe(p); await passa(p, MIN); }
    const n = testes(await pedidos(p)); ok(n >= 3 && n <= 4, "leituras em 20 min: " + n);
  },
  "voltar rápido não consulta de novo": async p => {
    await pedidos(p); await aba(p, "hidden"); await passa(p, 20000); await aba(p, "visible"); await passa(p, 3000);
    ok(!testes(await pedidos(p)), "consultou depois de 20 s");
  },
  "mudança de outra pessoa aparece sem carregar a tela de novo": async p => {
    const nome = await p.locator("table.tl-tests tbody tr").first().innerText(); await p.evaluate(() => { window.CA_EX_TESTS[0].test_name = "mudou-por-outra-pessoa"; });
    await aba(p, "hidden"); await passa(p, 5 * MIN); await aba(p, "visible");
    ok(!await p.locator(".loading").count(), "mostrou carregando"); await passa(p, 3000);
    ok(await p.getByText("mudou-por-outra-pessoa").count(), "não apareceu; antes: " + nome.slice(0, 40));
  },
  "falha na conferência mantém a lista": async p => {
    const n = await p.locator("table.tl-tests tbody tr").count(); await p.evaluate(() => { window.__falha = true; });
    await aba(p, "hidden"); await passa(p, 5 * MIN); await aba(p, "visible"); await passa(p, 5000);
    ok(n && n === await p.locator("table.tl-tests tbody tr").count(), "a lista sumiu"); ok(!await p.locator(".toast").count(), "mostrou erro de fundo");
    await p.getByRole("button", { name: "Atualizar", exact: true }).click(); await passa(p, 3000);
    ok(n === await p.locator("table.tl-tests tbody tr").count(), "a lista sumiu no Atualizar");
  },
  "conferência lenta não desfaz o que veio depois": async p => {
    await aba(p, "hidden"); await passa(p, 5 * MIN); await p.evaluate(() => { window.__lento = 20000; }); await aba(p, "visible"); await p.clock.runFor(500);
    await p.evaluate(() => { window.__lento = 0; window.CA_EX_TESTS[0].test_name = "nome-mais-novo"; });
    await p.getByRole("button", { name: "Atualizar", exact: true }).click(); await passa(p, 3000); ok(await p.getByText("nome-mais-novo").count(), "não atualizou");
    await passa(p, 30000); ok(await p.getByText("nome-mais-novo").count(), "a resposta antiga voltou para a tela");
  },
  "revisão: teste mudado com a tela aberta trava até conferir": async p => {
    await ir(p, "Revisão"); const nome = await aberto(p); await outro(p, { nome, muda: { query_code: "SELECT 'consulta trocada'", description: "Objetivo trocado" } });
    await aba(p, "hidden"); await passa(p, 5 * MIN); await aba(p, "visible"); await passa(p, 3000);
    ok(await aberto(p) === nome, "trocou o teste aberto"); ok(await p.getByText("Objetivo trocado").count(), "não mostrou a versão nova");
    const b = p.locator(".review-actions .btn-success"); ok(await b.isDisabled(), "deixou aprovar sem conferir");
    await p.getByRole("button", { name: "Já conferi" }).click(); ok(!await b.isDisabled(), "continuou travado"); await b.click(); await passa(p, 5000);
    ok((await pedidos(p)).some(x => /POST .*approve/.test(x)), "não aprovou"); ok(!await p.getByText("mudou depois que você o abriu").count(), "aviso ficou preso");
  },
  "revisão: aprovar versão velha é recusado e traz a nova": async p => {
    await ir(p, "Revisão"); const nome = await aberto(p); await outro(p, { nome, muda: { description: "Trocado agora" } });
    await p.locator(".review-actions .btn-success").click(); await passa(p, 5000);
    ok(await aberto(p) === nome && await p.getByText("Trocado agora").count(), "não trouxe a versão nova"); ok(await p.locator(".review-actions .btn-success").isDisabled(), "deixou aprovar de novo sem conferir");
    ok(await p.evaluate(n => window.CA_EX_TESTS.find(t => t.test_name === n).status !== "ACTIVE" || window.CA_EX_TESTS.find(t => t.test_name === n).has_pending_review, nome), "aprovou");
  },
  "revisão: recusa que falha não perde o motivo": async p => {
    await ir(p, "Revisão"); const nome = await aberto(p); await p.locator(".review-actions .btn-danger").click(); await p.locator(".review-card input").first().fill("Falta filtro");
    await outro(p, { nome, muda: {} }); await p.getByRole("button", { name: "Confirmar", exact: true }).click(); await passa(p, 5000);
    ok(await p.locator(".review-card input").first().inputValue() === "Falta filtro", "perdeu o motivo");
  },
  "revisão: decidido por outra pessoa não põe outro no lugar": async p => {
    await ir(p, "Revisão"); const nome = await aberto(p); await outro(p, { nome, muda: { status: "CANCELLED", has_pending_review: false } });
    await aba(p, "hidden"); await passa(p, 5 * MIN); await aba(p, "visible"); await passa(p, 3000);
    ok(await p.getByText("Este teste saiu da fila").count() && !await p.locator(".review-card").count(), "pôs outro teste no lugar");
    await p.locator(".ld-i").first().click(); ok(await p.locator(".review-card").count() === 1, "não abriu o próximo");
  },
  "revisão: depois de aprovar, segue para o próximo": async p => {
    await ir(p, "Revisão"); const nome = await aberto(p); await p.locator(".review-actions .btn-success").click(); await passa(p, 5000);
    ok(await aberto(p) !== nome, "não avançou"); ok(!await p.locator(".review-actions .btn-success").isDisabled() || await p.getByText("não pode aprová-la").count(), "próximo veio travado");
  },
  "formulário aberto não perde o que foi digitado": async p => {
    await p.getByRole("button", { name: "+ Novo Teste" }).click(); const c = p.locator(".modal textarea, .modal input[type=text], .modal input.field-input").first(); await c.fill("digitado-aqui");
    await aba(p, "hidden"); await passa(p, 30 * MIN); await aba(p, "visible"); await passa(p, 5000); ok(await c.inputValue() === "digitado-aqui", "perdeu o texto");
  },
  "falha na conferência avisa que o dado está velho e some quando volta": async p => {
    await p.evaluate(() => { window.__falha = true; }); await aba(p, "hidden"); await passa(p, 5 * MIN); await aba(p, "visible"); await passa(p, 5000);
    const a = p.getByText("Não foi possível atualizar"); ok(await a.count(), "ficou defasada sem avisar");
    await p.evaluate(() => { window.__falha = false; }); await p.getByRole("button", { name: "Tentar de novo" }).click(); await passa(p, 3000); ok(!await a.count(), "aviso ficou preso");
  },
  "vincular apontamento ou restaurar versão atualiza a lista": async p => {
    await p.locator("table.tl-tests tbody tr").first().click(); await p.locator(".sh-tabs button", { hasText: "Achados" }).click(); await p.getByRole("button", { name: /Analisar achados/i }).click(); await passa(p, 3000);
    await p.locator(".achados-row").getByRole("button", { name: "FP", exact: true }).first().click(); const m = p.locator(".modal").last(); await m.locator("input[type=checkbox]").first().click(); await m.locator("textarea").fill("x");
    await pedidos(p); await p.getByRole("button", { name: "Confirmar falso positivo" }).click(); await passa(p, 3000);
    const l = await pedidos(p); ok(l.includes("POST /false-positives"), "não gravou"); ok(testes(l) === 1, "a lista não se atualizou: " + l);
  },
  "revisão no celular: motivo de um teste não passa para outro": async p => {
    await ir(p, "Revisão"); await p.setViewportSize({ width: 900, height: 900 }); await passa(p, 1000);
    await p.locator(".review-actions .btn-danger").first().click(); await p.locator(".review-card input").first().fill("motivo do primeiro");
    await p.locator(".review-actions .btn-danger:not([disabled])").first().click(); ok(await p.locator(".review-card input").first().inputValue() === "", "levou o motivo para outro teste");
  },
  "falsos positivos e dashboard conferem ao voltar": async p => {
    for (const [t, u] of [["Falsos Positivos", "GET /false-positives"], ["Dashboard", "GET /dashboard"]]) {
      await ir(p, t); await aba(p, "hidden"); await pedidos(p); await passa(p, 10 * MIN); ok(!(await pedidos(p)).length, t + " consultou escondida");
      await aba(p, "visible"); await passa(p, 3000); ok((await pedidos(p)).includes(u), t + " não conferiu ao voltar");
    }
  },
};
let mal = 0;
const L = Object.entries(F);
await Promise.all([0, 1, 2, 3].map(async k => { for (const [nome, faz] of L.filter((_, i) => i % 4 === k)) {
  const c = await nav.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), p = await c.newPage(); p.setDefaultTimeout(5000);
  const er = []; p.on("pageerror", e => er.push(e.message));
  try {
    await p.clock.install();
    await c.addInitScript(() => { window.__vis = "visible"; Object.defineProperty(document, "visibilityState", { get: () => window.__vis }); window.confirm = () => true; localStorage.setItem("grc_amb", "beta"); });
    await p.goto(U + "/"); await p.waitForSelector(".nav-item", { timeout: 20000 });
    await p.evaluate(() => { const f = window.fetch; window.__ped = []; window.fetch = async (u, i = {}) => { const a = new URL(String(u), location.href).pathname.replace("/api", ""), m = i.method || "GET"; window.__ped.push(m + " " + a);
      if (window.__falha && m === "GET") return new Response('{"detail":"fora do ar"}', { status: 500, headers: { "content-type": "application/json" } });
      const r = await f(u, i), txt = await r.text(); if (window.__lento) await new Promise(ok => setTimeout(ok, window.__lento)); return new Response(txt, { status: r.status, headers: { "content-type": "application/json" } }); }; });
    await p.getByRole("button", { name: "Atualizar", exact: true }).waitFor({ timeout: 100 }).catch(() => 0); await passa(p, 3000);
    await p.getByRole("button", { name: "Atualizar", exact: true }).click(); await passa(p, 3000); await faz(p);
    if (er.length) throw Error("erro de código: " + er[0]);
    console.log("ok   ", nome);
  } catch (e) { mal++; console.log("FALHOU", nome, "→", e.message.split("\n").slice(0, 3).join(" ").slice(0, 400)); await p.screenshot({ path: `saida/atualizacao_${nome.replace(/\W+/g, "-").slice(0, 50)}.png` }).catch(() => 0); }
  await c.close(); } }));
await nav.close(); console.log(mal ? `\n${mal} com problema` : "\nTudo certo"); process.exit(mal ? 1 : 0);
