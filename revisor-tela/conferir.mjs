// Percorre as telas reais do app (com dados de exemplo), clica no que não grava e acusa o que quebrou.
//   node conferir.mjs                 confere e compara com base.json (funções que sumiram)
//   node conferir.mjs --gravar-base   guarda o que existe hoje como referência (só com aprovação do dono do app)
//   node conferir.mjs --real --amb prd  percorre o app publicado com os dados reais, SÓ LENDO: todo envio é barrado
//                                     aqui no navegador. Com --local (e servir.py 8791 no ar) usa as telas desta pasta, antes do deploy.
//                                     Usa o login do Databricks CLI (perfil sandbox) e não compara com base.json.
//   opções: --url http://localhost:8791  --telas Riscos,Matriz  --fotos  --larguras 1440,390  --temas light,dark
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : (process.argv[i + 1] || "").startsWith("--") || !process.argv[i + 1] ? true : process.argv[i + 1]; };
const REAL = !!arg("real", false), AMB = String(arg("amb", "prd")), LOCAL = !!arg("local", false);
const URL_ = String(arg("url", REAL ? "https://continuous-audit-4061355422303323.gcp.databricksapps.com" : "http://localhost:8791")), FOTOS = !!arg("fotos", false), GRAVAR = !!arg("gravar-base", false);
const LARG = String(arg("larguras", GRAVAR ? "1440" : "1440,1180,390")).split(",").map(Number), TEMAS = String(arg("temas", "light")).split(",");
const SAIDA = path.join(AQUI, "saida"), BASE = path.join(AQUI, "base.json");
fs.mkdirSync(SAIDA, { recursive: true });

const TODAS = ["Testes", "Revisão", "Falsos Positivos", "Dashboard", "Painel de Apontamentos", "Diligência", "Matriz de Riscos", "Saúde do cadastro",
  "Pedidos de Prazo", "Planos propostos", "Baixa de Apontamentos", "Apontamentos & Planos", "Riscos", "Controles", "Processos", "Estrutura"];
const so = arg("telas", null), TELAS = so ? TODAS.filter(t => so.split(",").some(x => t.toLowerCase().includes(x.toLowerCase()))) : TODAS;
// Botões que abrem algo sem gravar. Os que gravam, exportam ou navegam para fora ficam de fora.
const ABRE = /^(\+ ?|Nov[oa] |Editar|Reavaliar|Marcar|Mover|Trocar|Renomear|Mudar|Dividir|Juntar|Encerrar|Passar|Desfazer|Ver |Mais filtros|Filtros|Rejeitar|Adicionar|Avaliar|Analisar|Confirmar escolha|Expandir|Abrir )/i;
const NUNCA = /salvar|gravar|aprovar|excluir|enviar|export|csv|baixar|zerar|atualizar|criar |registrar|aplicar/i;

// ── roda dentro da página ──
const COLHER = (mob) => {
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const t = s => (s || "").replace(/[\n\t ]+/g, " ").replace(/\d+([.,/]\d+)*%?/g, "#").replace(/[▲▼↑↓⇅▾▸›…]/g, "").trim().slice(0, 70);
  const inv = new Set(), prob = [];
  const add = (k, v) => { v = t(v); if (v && v !== "#") inv.add(k + ": " + v); };
  const raiz = [document.querySelector(".content"), document.querySelector(".topbar"), ...document.querySelectorAll('[role=dialog],.modal,.sh')].filter(Boolean);
  const todos = [...new Set(raiz.flatMap(r => [...r.querySelectorAll("*")]))].filter(vis);
  const nome = e => e.getAttribute("aria-label") || e.innerText || e.title || e.querySelector("title")?.textContent || "";
  const linha = e => e.closest("tbody,.estr-list,[data-lista]");
  for (const e of todos) {
    const tag = e.tagName;
    if (tag === "BUTTON" || e.getAttribute("role") === "tab") { if (!nome(e).trim()) prob.push(["botão sem nome", e.outerHTML.slice(0, 140)]); if (!linha(e)) add("botão", nome(e)); else add("botão na lista", nome(e).length < 24 ? nome(e) : ""); }
    if (tag === "TH") add("coluna", e.innerText);
    if (tag === "SELECT") add("filtro/campo", (e.closest("label,.filter-group,.field")?.querySelector(".filter-label,.field-label,label")?.innerText || "") || e.getAttribute("aria-label") || e.options[0]?.text);
    if (/INPUT|TEXTAREA/.test(tag)) add("campo", e.placeholder || e.getAttribute("aria-label") || (e.closest("label,.filter-group,.field")?.innerText || "").split("\n")[0] || e.type);
    if (tag === "CANVAS") add("gráfico", (e.closest(".grc-ch,.dash-card,.table-card,section")?.querySelector("h2,h3,h4,.dash-card-title,.table-title")?.innerText || "").split("\n")[0] || "sem título");
    if (/^H[2-4]$/.test(tag) || e.classList.contains("dash-card-title")) { if (!linha(e)) add("título", e.childNodes[0]?.nodeType === 3 ? e.childNodes[0].textContent : e.innerText.split("\n")[0]); }
    if (/kpi-label|stat-label|ov-lbl/.test(e.className)) add("indicador", e.innerText);
  }
  // ── defeitos visíveis ──
  const L = innerWidth, rola = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/auto|scroll|hidden|clip/.test(s.overflowX)) return true; } return false; };
  if (document.documentElement.scrollWidth > L + 1) prob.push(["página rola de lado", document.documentElement.scrollWidth + " px em " + L]);
  const ct = document.querySelector(".content"); if (ct && ct.scrollWidth > ct.clientWidth + 2) prob.push(["conteúdo mais largo que a tela", ct.scrollWidth + " px em " + ct.clientWidth]);
  const lum = c => { const f = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const mix = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3]));
  const fundo = e => { const pilha = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.webkitBackgroundClip === "text" || s.backgroundClip === "text") return null;
      if (s.backgroundImage !== "none") { const cs = s.backgroundImage.match(/(rgba?|color|oklab|oklch|hsla?)\([^()]*\)|#[0-9a-f]{3,8}/gi); if (/url\(/.test(s.backgroundImage) || !cs) return null; const m = cs.map(rgba); pilha.push(m.reduce((a, c) => a.map((v, i) => v + c[i] / m.length), [0, 0, 0, 0])); if (m.every(c => c[3] > .95)) break; }
      const c = rgba(s.backgroundColor); if (c[3] > 0) pilha.push(c); if (c[3] > .98) break; }
    let b = document.documentElement.dataset.theme === "dark" ? [6, 12, 32] : [240, 244, 251]; while (pilha.length) b = mix(pilha.pop(), b); return b; };
  const visto = new Set();
  for (const e of todos) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), tx = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (r.right > L + 2 && r.left < L && !rola(e)) prob.push(["sai da tela", t(e.innerText || e.className) + " (" + Math.round(r.right) + " px)"]);
    if (tx && /hidden|clip/.test(s.overflowX) && s.textOverflow !== "ellipsis" && e.scrollWidth > e.clientWidth + 3 && s.webkitLineClamp === "none" && (() => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect().width > r.width + 2; })()) prob.push(["texto cortado", t(e.innerText)]);
    if (tx && parseFloat(s.fontSize) > 0 && parseFloat(s.fontSize) < 10.5) prob.push(["letra pequena demais", t(e.innerText) + " (" + s.fontSize + ")"]);
    if (tx && !e.closest(":disabled,[aria-disabled=true],svg") && s.webkitTextFillColor !== "rgba(0, 0, 0, 0)") {
      const b = fundo(e); if (b) { let op = 1; for (let p = e; p; p = p.parentElement) op *= +getComputedStyle(p).opacity; const c = rgba(s.color); c[3] *= op; const f = mix(c, b), a = lum(f), z = lum(b), k = (Math.max(a, z) + .05) / (Math.min(a, z) + .05), g = parseFloat(s.fontSize) >= 18.6 || (parseFloat(s.fontSize) >= 14 && +s.fontWeight >= 700);
        const ch = s.color + "|" + b.map(Math.round); if (k < (g ? 3 : 4.4) && !visto.has(ch)) { visto.add(ch); prob.push(["contraste baixo", t(e.innerText) + " (" + k.toFixed(1) + ":1) ." + String(e.className).slice(0, 40)]); } } }
    if (mob && /BUTTON|SELECT|INPUT/.test(e.tagName) && !/checkbox|radio|file/.test(e.type) && r.height < 32) prob.push(["alvo pequeno para o dedo", t(nome(e) || e.placeholder) + " (" + Math.round(r.height) + " px)"]);
  }
  for (const d of document.querySelectorAll("[role=dialog],.modal")) { const r = d.getBoundingClientRect(); if (vis(d) && (r.top < -2 || r.bottom > innerHeight + 2)) prob.push(["janela sai da tela", t(d.innerText).slice(0, 50) + " (" + Math.round(r.top) + " a " + Math.round(r.bottom) + " de " + innerHeight + ")"]); }
  return { inv: [...inv], prob };
};

const TOKEN = REAL ? JSON.parse(execFileSync(fs.existsSync(process.env.HOME + "/.local/bin/databricks") ? process.env.HOME + "/.local/bin/databricks" : "databricks", ["-p", "sandbox", "auth", "token"], { encoding: "utf8" })).access_token : "";
const barrados = [], tempos = {};
async function subir() {
  if (REAL) return null;
  try { await fetch(URL_); return null; } catch { /* sobe abaixo */ }
  const p = spawn("python3", [path.join(AQUI, "servir.py"), new URL(URL_).port], { stdio: "ignore" });
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 250)); try { await fetch(URL_); return p; } catch { /* espera */ } }
  throw Error("o servidor de exemplo não subiu");
}

// Bibliotecas e letras da internet ficam guardadas, para a conferência ser rápida e igual toda vez.
const REDE = path.join(AQUI, "node_modules", ".rede"); fs.mkdirSync(REDE, { recursive: true });
const pend = {};
async function daRede(rota) {
  const u = rota.request().url(), f = path.join(REDE, Buffer.from(u).toString("base64url").slice(-120));
  pend[f] ||= (async () => { if (fs.existsSync(f)) return; const r = await fetch(u, { headers: { "user-agent": rota.request().headers()["user-agent"] } }); if (!r.ok) throw Error(r.status + " " + u);
    fs.writeFileSync(f + ".t", r.headers.get("content-type") || ""); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); })();
  try { await pend[f]; await rota.fulfill({ body: fs.readFileSync(f), contentType: fs.readFileSync(f + ".t", "utf8"), headers: { "access-control-allow-origin": "*" } }); } catch { delete pend[f]; await rota.continue().catch(() => 0); }
}

const srv = await subir();
const nav = await chromium.launch({ channel: "chrome", headless: true });
const base = fs.existsSync(BASE) ? JSON.parse(fs.readFileSync(BASE, "utf8")) : {}, atual = {}, erros = [];
const JANELA = ".modal,.sh,[role=dialog]";

for (const tema of TEMAS) for (const w of LARG) {
  const mob = w < 761;
  await Promise.all(Array.from({ length: 5 }, async (_, k) => {
    for (const tela of TELAS.filter((_, i) => i % 5 === k)) {
      const ctx = await nav.newContext({ viewport: { width: w, height: mob ? 844 : 900 }, reducedMotion: "reduce", hasTouch: mob, isMobile: mob, serviceWorkers: "block" });
      await ctx.addInitScript(t => { localStorage.setItem("ca.theme", JSON.stringify(t)); window.confirm = () => true; }, tema);
      if (REAL) {
        await ctx.addInitScript(a => localStorage.setItem("grc_amb", a), AMB);
        // O login vai só para o app, nunca para as bibliotecas da internet; e nada que grave sai daqui.
        await ctx.route(u => u.origin === new URL(URL_).origin, rota => { const q = rota.request();
          if (q.method() !== "GET" && !/\/api\/query-check$/.test(q.url())) { barrados.push(q.method() + " " + new URL(q.url()).pathname); return rota.fulfill({ status: 423, contentType: "application/json", body: '{"detail":"barrado pela conferência"}' }); }
          // --local: telas desta pasta (ainda não publicadas) com os dados do app publicado
          if (LOCAL && !new URL(q.url()).pathname.startsWith("/api/")) return rota.fetch({ url: q.url().replace(new URL(URL_).origin, "http://localhost:8791") }).then(async x => { const b = await x.body(); return rota.fulfill({ response: x, body: /html/.test(x.headers()["content-type"]) ? b.toString().replace(/<script src="\/_exemplo[^>]*><\/script>/g, "") : b }); }, () => rota.abort());
          return rota.continue({ headers: { ...q.headers(), authorization: "Bearer " + TOKEN } }); });
      }
      await ctx.route(u => u.origin !== new URL(URL_).origin && !/localhost|127\.0\.0\.1/.test(u.hostname), daRede);
      const pg = await ctx.newPage(), onde = `${tela} · ${w}px${tema === "dark" ? " · escuro" : ""}`;
      const inv = new Set(), vistos = new Set(); let passo = "abrir";
      const anota = (tipo, det) => { const ch = tipo + "|" + det; if (!vistos.has(ch)) { vistos.add(ch); erros.push({ onde, passo, tipo, det }); } };
      pg.on("pageerror", e => anota("ERRO DE CÓDIGO", e.message.slice(0, 200)));
      if (REAL) pg.on("response", x => x.status() >= 400 && x.status() !== 423 && x.url().startsWith(URL_) && anota("RESPOSTA COM ERRO", x.status() + " " + new URL(x.url()).pathname));
      pg.on("console", m => m.type() === "error" && !/Failed to load|manifest|ERR_/.test(m.text()) && anota("erro no console", m.text().slice(0, 200)));
      let nf = 0;
      const colhe = async nome => {
        passo = nome; await pg.waitForTimeout(350);
        if (REAL) await pg.waitForFunction(() => ![...document.querySelectorAll(".spinner,.ag-skel,.loading")].some(e => e.getBoundingClientRect().height > 1), null, { timeout: 60000 }).then(() => pg.waitForTimeout(500), () => anota("CARREGANDO SEM FIM", nome));
        const r = await pg.evaluate(COLHER, mob); r.inv.forEach(x => inv.add(x)); r.prob.forEach(p => anota(p[0], p[1]));
        if (FOTOS) await pg.screenshot({ path: path.join(SAIDA, `${REAL ? "real_" + AMB + "_" : ""}${tela.replace(/\W+/g, "-")}_${w}${tema === "dark" ? "_escuro" : ""}_${String(nf++).padStart(2, "0")}_${nome.replace(/[^\wÀ-ú]+/g, "-").slice(0, 30)}.png`) });
      };
      const aberta = () => pg.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.getBoundingClientRect().height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length, JANELA);
      const fecha = async () => { for (let i = 0; i < 4 && await aberta(); i++) { await pg.keyboard.press("Escape"); await pg.waitForTimeout(260); if (await aberta()) { const x = pg.locator(`:is(${JANELA}) :is(button[aria-label*="echar"],.sh-x,.modal-close,.modal-head button)`).last(); if (await x.isVisible().catch(() => 0)) await x.click({ timeout: 800 }).catch(() => 0); await pg.waitForTimeout(200); } }
        if (await aberta()) { anota("janela não fecha", passo); return false; } return true; };
      const ir = async () => {
        await pg.goto(URL_ + "/"); await pg.waitForSelector(mob ? ".mnav-b" : ".nav-item", { timeout: 20000 });
        if (mob) { await pg.locator(".mnav-b", { hasText: "Mais" }).click(); await pg.locator(".msheet-it").filter({ hasText: new RegExp("^\\s*\\d*\\s*" + tela.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }).first().click(); }
        else await pg.locator(`.nav-item[aria-label^="${tela}"]`).first().click();
        if (REAL) { const t0 = Date.now(); await pg.waitForLoadState("networkidle", { timeout: 40000 }).catch(() => 0);
          await pg.waitForFunction(() => !document.querySelector(".content .spinner,.content .ag-skel"), null, { timeout: 60000 }).catch(() => anota("CARREGANDO SEM FIM", "mais de 60 s")); tempos[tela + " " + w] ||= Date.now() - t0; }
        await pg.waitForTimeout(REAL ? 500 : 1300);
      };
      try {
        await ir(); await colhe("tela");
        // abas da própria tela
        const lerAbas = () => pg.evaluate(() => [...document.querySelectorAll('.content [role=tab],.content .ag-vtabs button,.content .grc-tabs button,.content .estr-tabs button,.content .tabs button,.content .ab button,.content .ds-all')].filter(e => e.getBoundingClientRect().height > 1).map(e => e.innerText.trim()).filter(Boolean));
        const fila = [...new Set(await lerAbas())], feitas = new Set();
        while (fila.length && feitas.size < 24) { const a = fila.shift(); if (feitas.has(a)) continue; feitas.add(a);
          const b = pg.locator(".content button", { hasText: a }).first(); if (!await b.isVisible().catch(() => 0)) continue;
          await b.click({ timeout: 1500 }).catch(e => anota("não deu para clicar", a + ": " + e.message.split("\n")[0])); await colhe("aba " + a);
          (await lerAbas()).filter(x => !feitas.has(x) && !fila.includes(x)).reverse().forEach(x => fila.unshift(x)); }
        // telas de fila: abre também os outros itens da lista ao lado (cada tipo de pedido mostra botões próprios)
        for (let i = 1; i < 4 && tela === "Revisão"; i++) { const b = pg.locator(".content .ld-i").nth(i); if (await b.isVisible().catch(() => 0)) { await b.click(); await colhe("item " + (i + 1)); } }
        // primeiro item da lista → detalhe → abas do detalhe → botões que só abrem
        await ir(); passo = "abrir item";
        const alvo = await pg.evaluate(() => { const e = [...document.querySelectorAll(".content tbody tr, .content .estr-it, .content .sd-head, .content [data-abrir], .content [data-lista] .ld-i")].find(e => e.getBoundingClientRect().height > 1 && !e.classList.contains("grp-row") && (e.tagName !== "TR" || getComputedStyle(e).cursor === "pointer" || e.onclick || e.querySelector("td"))); if (!e) return false; e.setAttribute("data-revisor", "1"); return true; });
        if (alvo) {
          await pg.locator('[data-revisor="1"]').first().click({ timeout: 2000, position: { x: 40, y: 12 } }).catch(e => anota("não deu para clicar", "primeiro item: " + e.message.split("\n")[0])); await pg.waitForTimeout(500); await colhe("detalhe");
          const ab2 = await pg.evaluate(s => [...document.querySelectorAll(`:is(${s},.content) :is([role=tab],.sh-tab,.estr-tabs button)`)].filter(e => !e.closest(".ab,.ds,.ag-vtabs,.ov")).map(e => e.innerText.trim()).filter(Boolean), JANELA);
          for (const a of [...new Set(ab2)].slice(0, 9)) { const b = pg.locator(`:is([role=tab],.sh-tab,.estr-tabs button)`, { hasText: a.split("\n")[0] }).last(); if (await b.isVisible().catch(() => 0)) { await b.click({ timeout: 1500 }).catch(() => 0); await colhe("detalhe, aba " + a); } }
          const bs = await pg.evaluate(s => [...([...document.querySelectorAll(s)].filter(e => e.getBoundingClientRect().height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).pop() || document).querySelectorAll("button")].filter(e => e.getBoundingClientRect().height > 1 && !e.disabled && !e.closest(".sidebar,.topbar,.mnav,tbody")).map(e => e.innerText.trim()), JANELA);
          for (const b of [...new Set(bs)].filter(x => ABRE.test(x) && !NUNCA.test(x)).slice(0, 10)) {
            const el = pg.getByRole("button", { name: b, exact: true }).last(); if (!await el.isVisible().catch(() => 0)) continue;
            const antes = await aberta(); await el.click({ timeout: 1500 }).catch(e => anota("não deu para clicar", b + ": " + e.message.split("\n")[0])); await colhe("detalhe, " + b);
            if (await aberta() > antes) { await pg.keyboard.press("Escape"); await pg.waitForTimeout(260); if (await aberta() > antes) { await pg.locator(".modal-head button").last().click({ timeout: 800 }).catch(() => 0); await pg.waitForTimeout(260); } }
            if (antes && !await aberta()) { await ir(); await pg.evaluate(() => { const e = [...document.querySelectorAll(".content tbody tr,.content .estr-it,.content [data-abrir],.content [data-lista] .ld-i")].find(e => e.getBoundingClientRect().height > 1 && !e.classList.contains("grp-row")); e && e.click(); }); await pg.waitForTimeout(500); }
          }
          await fecha();
        }
        // botões da tela que só abrem
        await ir();
        const bt = await pg.evaluate(() => [...document.querySelectorAll(".content button,.topbar button")].filter(e => e.getBoundingClientRect().height > 1 && !e.disabled && !e.closest("tbody")).map(e => e.innerText.trim()));
        for (const b of [...new Set(bt)].filter(x => ABRE.test(x) && !NUNCA.test(x)).slice(0, 8)) {
          const el = pg.getByRole("button", { name: b, exact: true }).first(); if (!await el.isVisible().catch(() => 0)) continue;
          await el.click({ timeout: 1500 }).catch(e => anota("não deu para clicar", b + ": " + e.message.split("\n")[0])); await colhe("botão " + b); await fecha();
        }
        (await pg.evaluate(() => window.__semRota || [])).forEach(r => anota("dados sem resposta no exemplo", r));
      } catch (e) { anota("TELA NÃO ABRIU", e.message.split("\n")[0]); }
      if (w >= 761) atual[tela] = [...new Set([...(atual[tela] || []), ...inv])].sort();
      await ctx.close();
    }
  }));
}
await nav.close(); if (srv) srv.kill();

if (GRAVAR) { fs.writeFileSync(BASE, JSON.stringify({ ...base, ...atual }, null, 1)); console.log("base gravada:", Object.entries(atual).map(([k, v]) => k + " " + v.length).join(", ")); }
// aceitos.json: o que mudou de forma de propósito ("tela": {"item": "onde está agora"}).
const ACEITOS = fs.existsSync(path.join(AQUI, "aceitos.json")) ? JSON.parse(fs.readFileSync(path.join(AQUI, "aceitos.json"), "utf8")) : {};
const sumiu = GRAVAR || REAL || Math.max(...LARG) < 761 ? [] : TELAS.flatMap(t => (base[t] || []).filter(x => !(atual[t] || []).includes(x) && !(ACEITOS[t] || {})[x]).map(x => ({ tela: t, item: x })));
const novo = GRAVAR || REAL ? [] : TELAS.flatMap(t => (atual[t] || []).filter(x => !(base[t] || []).includes(x)).map(x => ({ tela: t, item: x })));
fs.writeFileSync(path.join(SAIDA, REAL ? `real_${AMB}_${LARG.join("-")}.json` : "resultado.json"), JSON.stringify({ sumiu, novo, erros }, null, 1));
const grupo = {}; erros.forEach(e => { (grupo[e.tipo] ||= []).push(e); });
if (REAL) { console.log("app publicado, " + AMB + " · envios barrados: " + ([...new Set(barrados)].join(", ") || "nenhum")); console.log("carregar (ms):", Object.entries(tempos).map(([k, v]) => k + " " + v).join(", ")); }
console.log("\n== FUNÇÕES QUE SUMIRAM (" + sumiu.length + ") =="); const ps = {}; sumiu.forEach(s => (ps[s.tela] ||= []).push(s.item)); Object.entries(ps).forEach(([t, l]) => console.log("• " + t + "\n   " + l.join("\n   ")));
for (const [t, l] of Object.entries(grupo).sort((a, b) => /[A-Z]{4}/.test(b[0]) - /[A-Z]{4}/.test(a[0]) || b[1].length - a[1].length)) { console.log(`\n== ${t} (${l.length}) ==`); l.slice(0, 25).forEach(e => console.log(`• ${e.onde} [${e.passo}] ${e.det}`)); if (l.length > 25) console.log(`  … e mais ${l.length - 25} (saida/resultado.json)`); }
if (!erros.length && !sumiu.length) console.log("\nNada quebrado.");
process.exit(sumiu.length || erros.some(e => /[A-Z]{4}/.test(e.tipo)) ? 1 : 0);
