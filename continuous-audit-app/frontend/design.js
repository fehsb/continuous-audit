// Camada de interação do visual (vidro líquido): fundo, pílula do menu, busca rápida (⌘K),
// ondulação nos botões, luz no vidro e troca de tema em círculo. Não altera dados.
(function () {
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const bg = document.createElement("div"); bg.className = "ag-bg"; bg.setAttribute("aria-hidden", "true");
  bg.innerHTML = '<i class="ag-orb o1"></i><i class="ag-orb o2"></i><i class="ag-orb o3"></i><i class="ag-orb o4"></i>';
  document.body.prepend(bg);

  // ── Pílula que desliza até o item ativo do menu ──
  function pill() {
    const nav = $(".sidebar .nav"); if (!nav) return;
    let p = $(".ag-pill", nav);
    if (!p) { p = document.createElement("span"); p.className = "ag-pill"; nav.appendChild(p); }
    const on = $(".nav-item.active", nav);
    if (!on) { p.style.opacity = 0; return; }
    p.style.height = on.offsetHeight + "px";
    p.style.transform = `translateY(${on.offsetTop}px)`;
    p.style.opacity = 1;
  }

  // ── Botão de busca no topo (React pode refazer o topo; recoloca quando some) ──
  function kbar() {
    const top = $(".topbar"); if (!top || $(".ag-k", top)) return;
    const b = document.createElement("button");
    b.className = "ag-k"; b.type = "button"; b.setAttribute("aria-label", "Busca rápida");
    b.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Ir para tela, teste ou apontamento</span><kbd>⌘K</kbd>';
    b.addEventListener("click", openPal);
    const title = $(".topbar-title", top);
    title ? title.after(b) : top.prepend(b);
  }

  // ── Gráficos: mesma tipografia, dica em vidro escuro, grade discreta ──
  function chartDefaults() {
    if (!window.Chart) return;
    const C = Chart.defaults;
    C.font.family = "Inter, system-ui, sans-serif"; C.font.size = 12;
    C.animation.duration = RM ? 0 : 900; C.animation.easing = "easeOutQuart";
    C.elements.bar.borderRadius = 8; C.elements.line.tension = .4; C.elements.point.radius = 0;
    C.elements.arc.borderWidth = 0;
    Object.assign(C.plugins.tooltip, {
      backgroundColor: "rgba(14,18,32,.92)", titleColor: "#fff", bodyColor: "rgba(255,255,255,.82)",
      borderColor: "rgba(255,255,255,.12)", borderWidth: 1, padding: 11, cornerRadius: 12, boxPadding: 5,
      usePointStyle: true, titleFont: { weight: "600", size: 12.5 }, bodyFont: { size: 12 }, caretSize: 0, displayColors: true,
    });
    C.plugins.legend.labels.usePointStyle = true; C.plugins.legend.labels.pointStyle = "circle";
  }
  chartDefaults();

  // Cor da barra do sistema no celular acompanha o tema
  const corBarra = () => { const m = $('meta[name="theme-color"]'); if (m) m.content = document.documentElement.dataset.theme === "dark" ? "#06080f" : "#f2f4f9"; };
  corBarra();
  new MutationObserver(corBarra).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ── Celular: tabelas com cabeçalho viram cartões (cada célula ganha o nome da coluna) ──
  // Tabelas largas de dados (prévia, achados) seguem com rolagem lateral.
  function cards() {
    document.querySelectorAll("#root table").forEach(t => {
      const ths = t.tHead ? [...t.tHead.rows[0]?.cells || []] : [];
      if (ths.length < 3 || t.closest(".prev-wrap") || t.style.minWidth || t.dataset.nocards != null || t.querySelector(".ag-heat")) return;
      if (!t.classList.contains("ag-cards")) t.classList.add("ag-cards");
      const nomes = ths.map(th => th.textContent.replace(/[▲▼↑↓⇅↕⌃⌄]/g, "").trim());
      [...t.tBodies].forEach(tb => [...tb.rows].forEach(tr => {
        if (tr.cells.length === 1 && tr.cells[0].colSpan > 1) { tr.classList.add("ag-cards-full"); return; }
        let i = 0;
        [...tr.cells].forEach(td => { const n = nomes[i] || ""; if (td.dataset.label !== n) td.dataset.label = n; i += td.colSpan || 1; });
      }));
    });
  }

  // ── Celular: listas longas mostram 10 cartões por vez, com botão para ver mais (nada some) ──
  const CEL = matchMedia("(max-width:760px)");
  const PASSO = 10;
  function limitar() {
    document.querySelectorAll("#root .ag-more").forEach(b => { const t = b.previousElementSibling; if (!t || !t.matches("table.ag-cards")) b.remove(); });
    document.querySelectorAll("#root table.ag-cards").forEach(t => {
      const rows = [...t.querySelectorAll("tbody tr:not(.ag-cards-full):not(.grp-row)")];
      let b = t.nextElementSibling && t.nextElementSibling.classList.contains("ag-more") ? t.nextElementSibling : null;
      if (!CEL.matches || rows.length <= PASSO + 2) {
        rows.forEach(r => r.classList.contains("ag-hide") && r.classList.remove("ag-hide"));
        if (b) b.hidden = true;
        return;
      }
      const lim = +(t.dataset.lim || PASSO);
      rows.forEach((r, i) => { const h = i >= lim; if (r.classList.contains("ag-hide") !== h) r.classList.toggle("ag-hide", h); });
      if (!b) {
        b = document.createElement("button"); b.type = "button"; b.className = "ag-more";
        b.addEventListener("click", () => { t.dataset.lim = (+(t.dataset.lim || PASSO)) + PASSO * 2; tick(); });
        t.after(b);
      }
      const falta = rows.length - lim;
      b.hidden = falta <= 0;
      const txt = `Mostrar mais ${Math.min(falta, PASSO * 2)} · ${falta} restante${falta > 1 ? "s" : ""}`;
      if (b.textContent !== txt) b.textContent = txt;
    });
  }
  CEL.addEventListener?.("change", () => tick());

  let raf = 0;
  const tick = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { pill(); kbar(); cards(); limitar(); }); };
  new MutationObserver(tick).observe(document.getElementById("root"), { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", tick);

  // ── Ondulação ao tocar ──
  document.addEventListener("pointerdown", e => {
    if (RM) return;
    const b = e.target.closest(".btn,.nav-item,.tab,.type-opt,.ag-k"); if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, s = document.createElement("span");
    s.className = "ag-rip"; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.style.overflow = "hidden"; b.appendChild(s); setTimeout(() => s.remove(), 700);
  }, true);

  // ── Luz que acompanha o ponteiro no vidro ──
  document.addEventListener("pointermove", e => {
    const g = e.target.closest(".stat-card,.kpi-card,.dash-card,.review-card,.grc-ch,.ov-tile,.sh-metric"); if (!g) return;
    const r = g.getBoundingClientRect(); g.style.setProperty("--mx", e.clientX - r.left + "px"); g.style.setProperty("--my", e.clientY - r.top + "px");
  }, { passive: true });

  // ── Troca de tema com revelação circular ──
  let reentry = false;
  document.addEventListener("click", e => {
    const b = e.target.closest(".theme-btn"); if (!b || reentry || RM || !document.startViewTransition) return;
    e.preventDefault(); e.stopPropagation();
    const x = e.clientX, y = e.clientY, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const t = document.startViewTransition(() => new Promise(res => { reentry = true; b.click(); reentry = false; requestAnimationFrame(() => requestAnimationFrame(res)); setTimeout(res, 120); }));
    t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] },
      { duration: 700, easing: "cubic-bezier(.22,1,.36,1)", pseudoElement: "::view-transition-new(root)" }));
  }, true);

  // ── Busca rápida ──
  const scrim = document.createElement("div"); scrim.className = "ag-scrim";
  const pal = document.createElement("div"); pal.className = "ag-pal"; pal.setAttribute("role", "dialog"); pal.setAttribute("aria-modal", "true"); pal.setAttribute("aria-label", "Busca rápida");
  pal.innerHTML = '<input placeholder="Buscar tela, teste ou apontamento…" autocomplete="off" aria-label="Buscar"/><ul role="listbox"></ul><div class="ft"><span>↑↓ navegar</span><span>Enter abrir</span><span>Esc fechar</span></div>';
  document.body.append(scrim, pal);
  const inp = $("input", pal), ul = $("ul", pal);
  let items = [], res = [], sel = 0, lastFocus = null;

  async function build() {
    const out = [];
    document.querySelectorAll(".sidebar .nav-item").forEach(b => {
      const label = (b.querySelector(".nav-label") || b).textContent.trim();
      out.push({ t: label, k: "Tela", g: label[0], go: () => b.click() });
    });
    out.push({ t: "Novo teste", k: "Ação", g: "+", go: () => { goNav("Testes"); setTimeout(() => { const n = [...document.querySelectorAll(".topbar .btn-primary")].find(x => /Novo Teste/i.test(x.textContent)); n && n.click(); }, 450); } });
    out.push({ t: "Alternar tema claro/escuro", k: "Ação", g: "◐", go: () => { const b = $(".theme-btn"); b && b.click(); } });
    try {
      const tests = await (await fetch("/api/tests")).json();
      tests.forEach(t => out.push({ t: t.test_name, sub: t.description, k: "Teste", g: "T", go: () => openTest(t.test_name) }));
    } catch (e) { /* sem testes na busca */ }
    try {
      const p = await (await fetch("/api/grc/painel?amb=" + (localStorage.getItem("grc_amb") === "prd" ? "prd" : "beta"))).json();
      (p.apontamentos || []).forEach(a => out.push({ t: `${a.id} · ${a.titulo}`, k: "Apontamento", g: "A", go: () => { window.GrcIr && window.GrcIr("apontamentos", { item_id: String(a.item_id) }); } }));
    } catch (e) { /* sem apontamentos na busca */ }
    return out;
  }
  function goNav(label) { const b = [...document.querySelectorAll(".sidebar .nav-item")].find(x => x.textContent.trim().startsWith(label)); b && b.click(); }
  function openTest(name) {
    goNav("Testes");
    let n = 0; const iv = setInterval(() => {
      const cell = [...document.querySelectorAll(".cell-name")].find(c => c.textContent.trim() === name);
      if (cell) { clearInterval(iv); cell.closest("tr").click(); } else if (++n > 30) clearInterval(iv);
    }, 120);
  }
  function filter() {
    const q = norm(inp.value).trim();
    res = (q ? items.filter(x => norm(x.t + " " + (x.sub || "")).includes(q)) : items.filter(x => x.k !== "Apontamento")).slice(0, 12);
    sel = 0; draw();
  }
  function draw() {
    ul.innerHTML = res.length ? res.map((x, i) => `<li role="option" data-i="${i}" class="${i === sel ? "on" : ""}" aria-selected="${i === sel}"><span class="gl">${esc(x.g || "")}</span><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.t)}</span><small>${x.k}</small></li>`).join("")
      : '<li style="cursor:default;color:var(--text-subtle)">Nada encontrado</li>';
    const on = $("li.on", ul); on && on.scrollIntoView({ block: "nearest" });
  }
  async function openPal() {
    lastFocus = document.activeElement;
    pal.classList.add("on"); scrim.classList.add("on"); inp.value = ""; items = []; res = []; draw();
    setTimeout(() => inp.focus(), 30);
    items = await build(); filter();
  }
  function closePal() { pal.classList.remove("on"); scrim.classList.remove("on"); lastFocus && lastFocus.focus && lastFocus.focus(); }
  function pick(i) { const x = res[i]; if (!x) return; closePal(); setTimeout(x.go, 60); }
  inp.addEventListener("input", filter);
  ul.addEventListener("click", e => { const li = e.target.closest("[data-i]"); li && pick(+li.dataset.i); });
  scrim.addEventListener("click", closePal);
  addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); pal.classList.contains("on") ? closePal() : openPal(); return; }
    if (!pal.classList.contains("on")) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePal(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(res.length - 1, sel + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === "Enter") { e.preventDefault(); pick(sel); }
  }, true);

})();
