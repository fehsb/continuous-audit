// Abas do GRC (spec v2, A4). Arquivo isolado: tudo dentro de um IIFE e exposto em
// window.GrcPages. Cada aba roda dentro de um ErrorBoundary próprio.
(function () {
const { useState, useEffect, useMemo } = React;
if (!document.getElementById("grc-css")) {
  const css = document.createElement("style"); css.id = "grc-css";
  css.textContent = ".grc-t td{white-space:nowrap;font-size:12.5px;padding:8px 10px}.grc-t th{padding:8px 10px;white-space:nowrap}" +
    ".grc-t td.w{white-space:normal;min-width:220px;max-width:340px}.grc-t td .clip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".grc-charts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:14px}" +
    "@media(max-width:1100px){.grc-charts{grid-template-columns:repeat(2,minmax(0,1fr))}}" +
    ".grc-ch{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:12px 14px;min-width:0}" +
    ".grc-ch h4{margin:0 0 8px;font-size:12px;font-weight:600;color:var(--text);display:flex;justify-content:space-between;gap:8px}" +
    ".grc-ch h4 small{font-weight:400;color:var(--text-muted)}" +
    ".grc-br{display:grid;grid-template-columns:minmax(90px,38%) 1fr 34px;align-items:center;gap:8px;padding:3px 4px;border-radius:6px;cursor:pointer;font-size:12px}" +
    ".grc-br:hover{background:var(--surface-alt)}.grc-br.on{background:var(--primary-soft)}.grc-br.dim{opacity:.38}" +
    ".grc-br .l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}" +
    ".grc-br .t{height:12px;background:var(--surface-alt);border-radius:4px;overflow:hidden}" +
    ".grc-br .b{height:100%;border-radius:4px;min-width:2px;transition:width .35s ease}" +
    ".grc-br .v{text-align:right;font-family:var(--mono);color:var(--text-muted)}" +
    ".grc-cols{display:flex;align-items:flex-end;gap:4px;height:130px;padding-top:6px}" +
    ".grc-col{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;cursor:pointer;border-radius:6px;min-width:0}" +
    ".grc-col:hover{background:var(--surface-alt)}.grc-col.dim{opacity:.38}.grc-col.on{background:var(--primary-soft)}" +
    ".grc-col .b{width:70%;max-width:28px;border-radius:4px 4px 0 0;min-height:2px;transition:height .35s ease}" +
    ".grc-col .v{font-size:10px;font-family:var(--mono);color:var(--text-muted);margin-bottom:2px}" +
    ".grc-col .x{font-size:10px;color:var(--text-muted);margin-top:3px;white-space:nowrap}" +
    ".grc-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 12px;font-size:12px}" +
    ".grc-chip{display:inline-flex;gap:6px;align-items:center;padding:3px 8px;border:1px solid var(--primary-b);background:var(--primary-soft);border-radius:999px;color:var(--text);cursor:pointer}" +
    "@keyframes grcpulse{0%,100%{opacity:.35}50%{opacity:1}}.grc-pulse{animation:grcpulse 1.2s ease-in-out infinite}";
  document.head.appendChild(css);
}

async function grcGet(path) {
  const r = await fetch("/api/grc/" + path, { credentials: "same-origin" });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { detail: t }; }
  if (!r.ok) throw new Error(j.detail || ("HTTP " + r.status));
  return j;
}
async function grcPost(path, body) {
  const r = await fetch("/api/grc/" + path, { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { detail: t }; }
  if (!r.ok) throw new Error(j.detail || ("HTTP " + r.status));
  return j;
}

const fmtD = s => { if (!s) return "—"; const [y, m, d] = String(s).slice(0, 10).split("-"); return `${d}/${m}/${y}`; };
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => String(x).localeCompare(String(y), "pt-BR"));
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

class GrcBoundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) return (
      <div className="alert alert-warn">Esta aba encontrou um erro e foi isolada; as outras continuam funcionando.
        <div style={{ fontFamily: "var(--mono)", fontSize: 11, marginTop: 6 }}>{String(this.state.err.message || this.state.err)}</div></div>);
    return this.props.children;
  }
}

// Cache de tela: o último dado de cada aba fica em memória (não no navegador) e aparece na
// hora ao voltar para a aba. O servidor também responde do cache dele e, se o dado estiver
// velho, recalcula em segundo plano ("atualizando"): a tela pergunta de novo a cada 5 s e
// troca o dado inteiro de uma vez quando o novo fica pronto. Enquanto atualiza, gravar fica
// travado (refreshing) para ninguém decidir em cima de dado velho.
const MEM = {};
function useGrc(path) {
  const [st, setSt] = useState(() => ({ data: MEM[path] || null, err: null, loading: !MEM[path], refreshing: !!MEM[path] }));
  const timer = React.useRef(null), alive = React.useRef(true);
  const fetchIt = (fresh, tries = 0) => {
    setSt(s => ({ ...s, loading: !s.data, refreshing: !!s.data }));
    grcGet(path + (fresh ? "?fresh=1" : "")).then(data => {
      if (!alive.current) return;
      MEM[path] = data;
      const pend = !!(data._cache && data._cache.atualizando);
      setSt({ data, err: null, loading: false, refreshing: pend });
      clearTimeout(timer.current);
      if (pend && tries < 12) timer.current = setTimeout(() => fetchIt(false, tries + 1), 5000);
    }).catch(err => alive.current && setSt(s => ({ ...s, err: err.message, loading: false, refreshing: false })));
  };
  useEffect(() => {
    alive.current = true; fetchIt(false);
    const iv = setInterval(() => fetchIt(false), 120000);   // a cada 2 min confere se há dado novo
    return () => { alive.current = false; clearTimeout(timer.current); clearInterval(iv); };
  }, [path]);
  return [st, () => fetchIt(true)];
}

const hhmm = s => s ? String(s).slice(11, 16) : "";
function StatusBar({ st, onReload }) {
  const [gs] = useGrc("status");
  const s = gs.data, c = st && st.data && st.data._cache;
  const busy = st && (st.refreshing || st.loading);
  return (
    <div className="alert" style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap",
      background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-muted)", fontSize: 12.5 }}>
      <span style={{ width: 9, height: 9, borderRadius: "50%", background: s ? (s.ok ? "var(--success)" : "var(--danger)") : "var(--border-strong)" }} />
      <strong style={{ color: "var(--text)" }}>SharePoint</strong>
      <span>{s ? (s.ok ? `site ${s.site}` : (s.error || "indisponível")) : "verificando…"}</span>
      {s && <span className="badge" style={{ background: s.gravacao ? "var(--warning-soft)" : "var(--surface-alt)" }}>
        {s.gravacao ? "gravação ligada" : "modo leitura"}</span>}
      <span style={{ flex: 1 }} />
      {c && <span title={c.erro_atualizacao || ""}>dados de {hhmm(c.gerado_em)}{c.erro_atualizacao ? " · última atualização falhou" : ""}</span>}
      {busy && <span className="grc-pulse" style={{ color: "var(--primary)" }}>● atualizando</span>}
      {onReload && <button className="btn btn-ghost btn-sm" onClick={onReload} disabled={busy}>Recarregar</button>}
    </div>
  );
}

function Sel({ label, value, onChange, options, all = "Todos" }) {
  return (
    <div className="filter-group">
      <span className="filter-label" style={{ fontSize: 10, color: "var(--text-muted)", fontFamily: "var(--mono)", textTransform: "uppercase" }}>{label}</span>
      <select className="sel-filter" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

function Kpi({ label, val, cls, onClick, active }) {
  return (
    <div className={`kpi-card ${cls}`} onClick={onClick}
      style={{ cursor: onClick ? "pointer" : "default", outline: active ? "2px solid var(--primary)" : "none" }}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-val">{val}</div>
    </div>
  );
}

const ST_COR = { "Em atraso": "var(--danger)", "Prazo replanejado": "#d97706", "Em andamento": "#3b82f6",
  "Concluído": "var(--success)", "Cancelado": "var(--text-subtle)" };
function StBadge({ s }) {
  return <span className="badge" style={{ color: ST_COR[s] || "var(--text-muted)", border: `1px solid ${ST_COR[s] || "var(--border)"}`, background: "transparent" }}>{s || "—"}</span>;
}

function Modal({ title, sub, onClose, children, foot }) {
  useEffect(() => { const f = e => e.key === "Escape" && onClose(); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-head"><div><div className="modal-title">{title}</div>{sub && <div className="modal-sub">{sub}</div>}</div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>
  );
}

function KV({ items }) {
  return (
    <div className="kv-grid">{items.map(([k, v]) => (
      <div key={k} className="kv-item"><div className="kv-lbl">{k}</div><div className="kv-val">{v ?? "—"}</div></div>))}</div>
  );
}

// ── Gráficos e filtro cruzado ───────────────────────────────────────────────
// Cada gráfico conta as linhas com TODOS os filtros menos o dele (como no PBI): a barra
// escolhida fica marcada e as outras continuam visíveis para trocar. Clicar de novo limpa.
function cross(rows, dims, f, except) {
  return rows.filter(r => Object.keys(dims).every(k => k === except || !f[k] || dims[k](r) === f[k]));
}
function contar(rows, fn, ordem) {
  const m = {};
  rows.forEach(r => { const k = fn(r); if (k != null && k !== "") m[k] = (m[k] || 0) + 1; });
  let ks = Object.keys(m);
  ks = ordem ? ordem.filter(k => m[k]).concat(ks.filter(k => !ordem.includes(k)).sort((a, b) => m[b] - m[a]))
    : ks.sort((a, b) => m[b] - m[a]);
  return ks.map(k => ({ k, n: m[k] }));
}
function BarList({ title, sub, data, sel, onPick, cor, max = 8 }) {
  const [all, setAll] = useState(false);
  const d = all ? data : data.slice(0, max);
  const top = Math.max(1, ...data.map(x => x.n));
  return (
    <div className="grc-ch">
      <h4>{title}<small>{sub}</small></h4>
      {d.map(x => (
        <div key={x.k} className={`grc-br ${sel === x.k ? "on" : sel ? "dim" : ""}`} title={`${x.k}: ${x.n} · clique para filtrar`}
          onClick={() => onPick(sel === x.k ? "" : x.k)}>
          <span className="l">{x.k}</span>
          <span className="t"><span className="b" style={{ display: "block", width: `${(x.n / top) * 100}%`, background: (cor && cor(x.k)) || "var(--primary)" }} /></span>
          <span className="v">{x.n}</span>
        </div>))}
      {!data.length && <div style={{ fontSize: 12, color: "var(--text-muted)", padding: 6 }}>Sem dados com esses filtros</div>}
      {data.length > max && <button className="btn btn-ghost btn-sm" style={{ marginTop: 4, fontSize: 11 }} onClick={() => setAll(!all)}>
        {all ? "mostrar menos" : `mostrar todas (${data.length})`}</button>}
    </div>
  );
}
function Colunas({ title, sub, data, sel, onPick, cor, rotulo }) {
  const top = Math.max(1, ...data.map(x => x.n));
  return (
    <div className="grc-ch">
      <h4>{title}<small>{sub}</small></h4>
      <div className="grc-cols">
        {data.map(x => (
          <div key={x.k} className={`grc-col ${sel === x.k ? "on" : sel ? "dim" : ""}`} title={`${rotulo ? rotulo(x.k) : x.k}: ${x.n} · clique para filtrar`}
            onClick={() => onPick(sel === x.k ? "" : x.k)}>
            <span className="v">{x.n || ""}</span>
            <span className="b" style={{ height: `${(x.n / top) * 100}%`, background: (cor && cor(x.k)) || "var(--primary)" }} />
            <span className="x">{rotulo ? rotulo(x.k) : x.k}</span>
          </div>))}
      </div>
    </div>
  );
}
function Chips({ f, labels, onClear, onClearAll }) {
  const on = Object.keys(labels).filter(k => f[k]);
  if (!on.length) return null;
  return (
    <div className="grc-chips">
      <span style={{ color: "var(--text-muted)" }}>Filtros:</span>
      {on.map(k => <span key={k} className="grc-chip" onClick={() => onClear(k)} title="remover filtro">
        <span style={{ color: "var(--text-muted)" }}>{labels[k]}</span>{/^\d{4}-\d{2}$/.test(f[k]) || f[k] === "vencido" || f[k] === "depois" ? mesRot(f[k]) : f[k]} ✕</span>)}
      <a href="#" onClick={e => { e.preventDefault(); onClearAll(); }}>limpar tudo</a>
    </div>
  );
}
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesRot = k => k === "vencido" ? "vencidos" : k === "depois" ? "depois" : `${MESES[+k.slice(5, 7) - 1]}/${k.slice(2, 4)}`;
const COR_STATUS = s => ({ "Em atraso": "var(--danger)", "Prazo replanejado": "var(--warning)", "Em andamento": "var(--primary)",
  "Concluído": "var(--success)", "Cancelado": "var(--text-subtle)" })[s];
const rasGrp = s => !s ? null : s.includes("Prazo estendido") ? "Prazo estendido (com aprovação)" : s;
const COR_RAS = s => ({ "Dentro dos limites da RAS": "var(--success)", "Acima dos limites da RAS": "var(--danger)",
  "Plano de ação em atraso": "var(--warning)", "Prazo estendido (com aprovação)": "var(--primary)" })[s];
const COR_CAT = s => s && s.startsWith("Em Atraso") ? "var(--danger)" : s === "Pendente de Plano de Ação" ? "var(--warning)"
  : s === "A Vencer nos Próximos 30 Dias" ? "#d4a017" : "var(--primary)";
const COR_AGING = s => ({ "Até 30 dias": "#f59e0b", "Entre 30 a 90 dias": "#ea580c", "Acima de 90 dias": "var(--danger)" })[s];

// ── Painel de apontamentos (3.8) ────────────────────────────────────────────
function mesesDe(hoje) {
  const y = +hoje.slice(0, 4), m = +hoje.slice(5, 7) - 1, out = [];
  for (let i = 0; i < 12; i++) { const d = new Date(y, m + i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
  return out;
}
const VAZIO_AP = { q: "", visao: "abertos", status: "", cat: "", ras: "", dire: "", area: "", origem: "", crit: "", ciclo: "", aging: "", venc: "" };
const LBL_AP = { status: "Status", cat: "Categoria", ras: "RAS", dire: "Diretoria", area: "Área", origem: "Origem", crit: "Criticidade",
  ciclo: "Ciclo", aging: "Aging", venc: "Vencimento" };

function PainelApontamentos() {
  const [st, reload] = useGrc("painel");
  const [f, setF] = useState(VAZIO_AP);
  const [sel, setSel] = useState(null);
  const A = st.data?.apontamentos || [];
  const hoje = st.data?.hoje || new Date().toISOString().slice(0, 10);
  const meses = useMemo(() => mesesDe(hoje), [hoje]);
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const venc = a => {
    if (a.status === "Concluído" || !a.prazo_vigente) return null;
    const k = a.prazo_vigente.slice(0, 7);
    return k < meses[0] ? "vencido" : meses.includes(k) ? k : "depois";
  };
  const DIMS = { status: a => a.status, cat: a => a.categoria, ras: a => rasGrp(a.ras), dire: a => a.diretoria, area: a => a.area,
    origem: a => a.origem, crit: a => a.criticidade, ciclo: a => a.ciclo, aging: a => a.aging, venc };
  const base = useMemo(() => A.filter(a =>
    (f.visao === "todos" || (f.visao === "abertos" ? a.status !== "Concluído" : f.visao === "concluidos" ? a.status === "Concluído"
      : ["Auditoria Interna", "Auditoria Externa"].includes(a.origem))) &&
    (!f.q || norm(`${a.id} ${a.titulo} ${a.responsavel} ${(a.riscos || []).join(" ")}`).includes(norm(f.q)))), [A, f.visao, f.q]);
  const by = k => cross(base, DIMS, f, k);
  const rows = by(null);
  const abertos = cross(base, DIMS, f, "status").filter(a => a.status !== "Concluído");
  const n = s => abertos.filter(a => a.status === s).length;
  const acima = abertos.filter(a => a.ras === "Acima dos limites da RAS").length;
  const tgl = (k, v) => set(k)(f[k] === v ? "" : v);
  const vencData = ["vencido", ...meses, "depois"].map(k => ({ k, n: by("venc").filter(a => venc(a) === k).length }));
  return (
    <>
      <StatusBar st={st} onReload={reload} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      <div className="kpi-grid">
        <Kpi label="Abertos" val={abertos.length} cls="c-indigo" onClick={() => set("status")("")} active={!f.status} />
        <Kpi label="Em atraso" val={n("Em atraso")} cls="c-red" onClick={() => tgl("status", "Em atraso")} active={f.status === "Em atraso"} />
        <Kpi label="Prazo replanejado" val={n("Prazo replanejado")} cls="c-amber" onClick={() => tgl("status", "Prazo replanejado")} active={f.status === "Prazo replanejado"} />
        <Kpi label="Em andamento" val={n("Em andamento")} cls="c-blue" onClick={() => tgl("status", "Em andamento")} active={f.status === "Em andamento"} />
        <Kpi label="Pendente de plano" val={abertos.filter(a => a.categoria === "Pendente de Plano de Ação").length} cls="c-slate"
          onClick={() => tgl("cat", "Pendente de Plano de Ação")} active={f.cat === "Pendente de Plano de Ação"} />
        <Kpi label="Acima da RAS" val={acima} cls="c-red" onClick={() => tgl("ras", "Acima dos limites da RAS")} active={f.ras === "Acima dos limites da RAS"} />
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 4 }}>{[["abertos", "Abertos"], ["concluidos", "Concluídos"], ["auditoria", "Visão Auditoria"], ["todos", "Todos"]].map(([k, l]) =>
          <button key={k} className={`btn btn-sm ${f.visao === k ? "btn-primary" : "btn-ghost"}`} onClick={() => set("visao")(k)}>{l}</button>)}</div>
        <input className="filter-input" style={{ minWidth: 260 }} placeholder="Buscar ID, título, responsável, risco" value={f.q} onChange={e => set("q")(e.target.value)} />
        <Sel label="Ciclo" value={f.ciclo} onChange={set("ciclo")} options={uniq(A.map(a => a.ciclo))} />
        <Sel label="Área" value={f.area} onChange={set("area")} options={uniq(by("area").map(a => a.area))} />
      </div>
      <Chips f={f} labels={LBL_AP} onClear={k => set(k)("")} onClearAll={() => setF(p => ({ ...VAZIO_AP, visao: p.visao, q: p.q }))} />
      {st.loading && !st.data ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> : <>
        <div className="grc-charts">
          <BarList title="Status" sub="clique para filtrar" data={contar(by("status"), DIMS.status, ["Em atraso", "Prazo replanejado", "Em andamento", "Concluído"])}
            sel={f.status} onPick={set("status")} cor={COR_STATUS} />
          <BarList title="Categoria do follow-up" sub="só abertos" data={contar(by("cat"), DIMS.cat, st.data?.categorias)} sel={f.cat} onPick={set("cat")} cor={COR_CAT} />
          <BarList title="Status RAS" sub="regra do PBI" data={contar(by("ras"), DIMS.ras, ["Acima dos limites da RAS", "Plano de ação em atraso",
            "Prazo estendido (com aprovação)", "Dentro dos limites da RAS"])} sel={f.ras} onPick={set("ras")} cor={COR_RAS} />
          <BarList title="Diretoria" data={contar(by("dire"), DIMS.dire)} sel={f.dire} onPick={set("dire")} />
          <BarList title="Origem" data={contar(by("origem"), DIMS.origem)} sel={f.origem} onPick={set("origem")} />
          <BarList title="Criticidade" data={contar(by("crit"), DIMS.crit, ["Alta", "Média", "Baixa", "Externo"])} sel={f.crit} onPick={set("crit")} />
          <div style={{ gridColumn: "span 2", minWidth: 0 }}>
            <Colunas title="Vencimento do prazo vigente" sub="abertos · por mês" data={vencData} sel={f.venc} onPick={set("venc")} rotulo={mesRot}
              cor={k => k === "vencido" ? "var(--danger)" : "var(--primary)"} />
          </div>
          <BarList title="Aging do atraso" sub="só em atraso" data={contar(by("aging"), DIMS.aging, ["Até 30 dias", "Entre 30 a 90 dias", "Acima de 90 dias"])}
            sel={f.aging} onPick={set("aging")} cor={COR_AGING} />
        </div>
        <div className="table-card">
          <div style={{ overflow: "auto", maxHeight: "62vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>ID</th><th>Título</th><th>Origem</th><th>Crit.</th><th>Área</th><th>Status</th>
                <th>Prazo vigente</th><th>Atraso</th><th>RAS</th><th>Categoria</th><th>Planos</th></tr></thead>
              <tbody>{rows.map(a => (
                <tr key={a.id} onClick={() => setSel(a)} style={{ cursor: "pointer" }}>
                  <td className="cell-mono">{a.id}</td>
                  <td className="w"><div className="cell-name clip" title={a.titulo}>{a.titulo}</div>
                    <div className="cell-sub">{a.responsavel || "—"}</div></td>
                  <td>{a.origem}</td><td>{a.criticidade}</td><td>{a.area}</td><td><StBadge s={a.status} /></td>
                  <td className="cell-mono">{fmtD(a.prazo_vigente)}</td>
                  <td className="cell-mono" style={{ color: a.dias_atraso > 0 && a.status !== "Concluído" ? "var(--danger)" : "inherit" }}>
                    {a.status !== "Concluído" && a.dias_atraso != null ? (a.dias_atraso > 0 ? `${a.dias_atraso} d` : `vence em ${-a.dias_atraso} d`) : "—"}</td>
                  <td style={{ fontSize: 12, color: a.ras === "Acima dos limites da RAS" ? "var(--danger)" : "inherit" }}>{a.ras}</td>
                  <td style={{ fontSize: 12 }}>{a.categoria || "—"}</td>
                  <td className="cell-mono">{a.planos.length}</td>
                </tr>))}
                {!rows.length && <tr><td colSpan={11} className="empty" style={{ textAlign: "center", padding: 24 }}>Nenhum apontamento com esses filtros</td></tr>}
              </tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
            {rows.length} de {A.length} · status, categoria e RAS pela regra do dataset PBI "[PRD] Dashboard Apontamentos de Riscos" · hoje {fmtD(hoje)}</div>
        </div>
      </>}
      {sel && <Modal title={`${sel.id} · ${sel.titulo}`} sub={`${sel.origem} · ${sel.criticidade} · ${sel.area}`} onClose={() => setSel(null)}>
        <KV items={[["Status", <StBadge s={sel.status} />], ["Categoria", sel.categoria], ["Abertura", fmtD(sel.abertura)],
          ["Prazo do apontamento", fmtD(sel.prazo)], ["Prazo com planos", fmtD(sel.prazo_com_planos)], ["Novo prazo (extensão)", fmtD(sel.novo_prazo)],
          ["Fechamento", fmtD(sel.fechamento)], ["Dias em atraso", sel.dias_atraso], ["Aging", sel.aging], ["RAS", sel.ras],
          ["Limite RAS", fmtD(sel.ras_limite)], ["Responsável", sel.responsavel], ["Diretoria", sel.diretoria], ["Riscos", (sel.riscos || []).join(", ")]]} />
        <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Descrição</div>
        <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{sel.descricao || "—"}</div>
        <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Planos de ação ({sel.planos.length})</div>
        <table className="grc-t"><thead><tr><th>Plano</th><th>Status</th><th>Prazo</th><th>Novo prazo</th><th>Fechamento</th><th>Repact.</th></tr></thead>
          <tbody>{sel.planos.map(p => <tr key={p.id}><td className="cell-mono" title={p.descricao}>{p.id}</td><td><StBadge s={p.status} /></td>
            <td className="cell-mono">{fmtD(p.prazo)}</td><td className="cell-mono">{fmtD(p.novo_prazo)}</td>
            <td className="cell-mono">{fmtD(p.fechamento)}</td><td className="cell-mono">{p.repactuacoes}</td></tr>)}
            {!sel.planos.length && <tr><td colSpan={6} style={{ color: "var(--text-muted)" }}>Sem plano de ação</td></tr>}</tbody></table>
      </Modal>}
    </>
  );
}

// ── Fila de pedidos de prazo (3.6) ──────────────────────────────────────────
function FilaExtensoes({ toast }) {
  const [st, reload] = useGrc("extensoes");
  const [gst] = useGrc("status");
  const VAZIO = { q: "", status: "", origem: "", crit: "", aprov: "", mes: "", repact: "", dire: "" };
  const [f, setF] = useState(VAZIO);
  const [sel, setSel] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const P = st.data?.pedidos || [];
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const repG = p => p.repactuacoes >= 3 ? "3 ou mais" : String(p.repactuacoes || 0);
  const DIMS = { status: p => p.status, origem: p => p.origem, crit: p => p.criticidade, aprov: p => p.aprovador || "(vazio)",
    mes: p => (p.criado || "").slice(0, 7), repact: repG, dire: p => p.diretoria };
  const base = P.filter(p => !f.q || norm(`${p.extensao_id} ${p.apontamento} ${p.plano} ${p.titulo} ${p.area}`).includes(norm(f.q)));
  const by = k => cross(base, DIMS, f, k);
  const rows = by(null);
  const cnt = s => by("status").filter(p => p.status === s).length;
  const meses12 = useMemo(() => { const h = (st.data?.hoje || new Date().toISOString()).slice(0, 7); const y = +h.slice(0, 4), m = +h.slice(5, 7) - 1;
    return Array.from({ length: 12 }, (_, i) => { const d = new Date(y, m - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }); }, [st.data?.hoje]);
  // Gravar só com gravação ligada e com o dado já atualizado (nunca durante a atualização em segundo plano).
  const gravacao = !!gst.data?.gravacao && !st.refreshing && !st.loading;
  async function salvar(body) {
    setSaving(true);
    try {
      const r = await grcPost(`extensoes/${sel.item_id}/decisao`, { etag: sel.etag, ...body });
      toast && toast(r.aviso ? `Gravado · ${r.aviso}` : "Gravado ✓");
      setSel(null); reload();
    } catch (e) { toast ? toast(e.message, "error") : alert(e.message); }
    finally { setSaving(false); }
  }
  const avaliacaoAberta = sel && !sel.viabilidade && !sel.recomendacao && !["CORI", "COAUD", "Auto Aprovado"].includes(sel.aprovador);
  const decisaoAberta = sel && !sel.decisao;
  return (
    <>
      <StatusBar st={st} onReload={reload} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      <div className="kpi-grid">
        {(st.data?.status || []).map((s, i) => <Kpi key={s} label={s} val={cnt(s)} cls={["c-amber", "c-indigo", "c-slate", "c-green", "c-red"][i]}
          onClick={() => set("status")(f.status === s ? "" : s)} active={f.status === s} />)}
        <Kpi label="Total" val={by("status").length} cls="c-blue" onClick={() => set("status")("")} active={!f.status} />
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
        <input className="filter-input" style={{ minWidth: 260 }} placeholder="Buscar GRCEX, GRCAP, GRCPL, título" value={f.q} onChange={e => set("q")(e.target.value)} />
      </div>
      <Chips f={f} labels={{ status: "Status", origem: "Origem", crit: "Criticidade", aprov: "Aprovador", mes: "Pedido em", repact: "Repactuações", dire: "Diretoria" }}
        onClear={k => set(k)("")} onClearAll={() => setF(p => ({ ...VAZIO, q: p.q }))} />
      {st.data && <div className="grc-charts">
        <BarList title="Status do pedido" data={contar(by("status"), DIMS.status, st.data.status)} sel={f.status} onPick={set("status")}
          cor={k => ({ "Aprovado": "var(--success)", "Reprovado": "var(--danger)", "Avaliação pendente": "var(--warning)" })[k]} />
        <BarList title="Instância aprovadora" data={contar(by("aprov"), DIMS.aprov)} sel={f.aprov} onPick={set("aprov")} />
        <BarList title="Repactuações do plano" sub="extensões já feitas" data={contar(by("repact"), repG, ["0", "1", "2", "3 ou mais"])} sel={f.repact} onPick={set("repact")}
          cor={k => k === "3 ou mais" ? "var(--danger)" : "var(--primary)"} />
        <div style={{ gridColumn: "span 2", minWidth: 0 }}>
          <Colunas title="Pedidos por mês" sub="últimos 12 meses · data do pedido" sel={f.mes} onPick={set("mes")} rotulo={mesRot}
            data={meses12.map(k => ({ k, n: by("mes").filter(p => DIMS.mes(p) === k).length }))} />
        </div>
        <BarList title="Origem do apontamento" data={contar(by("origem"), DIMS.origem)} sel={f.origem} onPick={set("origem")} />
      </div>}
      <div className="table-card">
        {st.loading && !st.data ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> : (
          <div style={{ overflow: "auto", maxHeight: "62vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>Pedido</th><th>Apontamento</th><th>Plano</th><th>Origem</th><th>Crit.</th><th>Prazo atual</th>
                <th>Prazo desejado</th><th>Repact.</th><th>RAS</th><th>Aprovador</th><th>Status</th></tr></thead>
              <tbody>{rows.map(p => (
                <tr key={p.item_id} onClick={() => { setSel(p); setForm({}); }} style={{ cursor: "pointer" }}>
                  <td className="cell-mono">{p.extensao_id}</td>
                  <td className="w"><div className="cell-mono">{p.apontamento}</div><div className="cell-sub clip" title={p.titulo}>{p.titulo}</div></td>
                  <td className="cell-mono">{p.plano}</td><td>{p.origem}</td><td>{p.criticidade}</td>
                  <td className="cell-mono">{fmtD(p.prazo_atual)}</td><td className="cell-mono">{fmtD(p.prazo_desejado)}</td>
                  <td className="cell-mono">{p.repactuacoes}</td>
                  <td style={{ fontSize: 12, color: p.ras === "Acima da RAS" ? "var(--danger)" : "inherit" }} title="regra do pedido (REQ_EXT_PRAZO): prazo desejado × limite de autoaprovação">{p.ras}</td>
                  <td>{p.aprovador || "—"}</td><td><span className="badge">{p.status}</span></td>
                </tr>))}
                {!rows.length && <tr><td colSpan={11} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Nenhum pedido com esses filtros</td></tr>}
              </tbody>
            </table>
          </div>)}
        <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
          {rows.length} de {P.length} pedidos · REQUISICAO_DE_PRAZOS ao vivo</div>
      </div>
      {sel && <Modal title={`${sel.extensao_id} · ${sel.apontamento} · ${sel.plano}`} sub={`${sel.status} · ${sel.origem} · ${sel.criticidade} · ${sel.area}`}
        onClose={() => setSel(null)}
        foot={<>
          {!gst.data?.gravacao ? <span style={{ fontSize: 12, color: "var(--text-muted)", marginRight: "auto" }}>Modo leitura: a decisão continua no GESTAO até a virada (fase F3).</span>
            : !gravacao && <span className="grc-pulse" style={{ fontSize: 12, color: "var(--primary)", marginRight: "auto" }}>Atualizando os dados: a gravação libera quando terminar.</span>}
          <button className="btn btn-ghost" onClick={() => setSel(null)}>Fechar</button>
        </>}>
        <KV items={[["Prazo atual do plano", fmtD(sel.prazo_atual)], ["Prazo desejado", fmtD(sel.prazo_desejado)], ["Repactuações do plano", sel.repactuacoes],
          ["RAS", sel.ras], ["Limite RAS", fmtD(sel.ras_limite)], ["Aprovador", sel.aprovador], ["Decisão", sel.decisao], ["Comentário", sel.comentario]]} />
        {[["Justificativa da solicitação", sel.justificativa], ["Evolução do plano", sel.detalhamento], ["Plano de ação", sel.plano_descricao],
          ["Viabilidade no prazo (GRC)", sel.viabilidade], ["Recomendação (GRC)", sel.recomendacao]].map(([k, v]) =>
          <div key={k}><div style={{ margin: "12px 0 4px", fontWeight: 600, fontSize: 13 }}>{k}</div>
            <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{v || "—"}</div></div>)}
        {avaliacaoAberta && <div style={{ marginTop: 16, padding: 12, border: "1px solid var(--border)", borderRadius: "var(--rs)" }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Passo 1 · Avaliação do GRC</div>
          <textarea className="field-textarea" placeholder="Viabilidade no prazo" disabled={!gravacao} value={form.viabilidade || ""} onChange={e => setForm(p => ({ ...p, viabilidade: e.target.value }))} style={{ width: "100%", minHeight: 60 }} />
          <textarea className="field-textarea" placeholder="Recomendação" disabled={!gravacao} value={form.recomendacao || ""} onChange={e => setForm(p => ({ ...p, recomendacao: e.target.value }))} style={{ width: "100%", minHeight: 60, marginTop: 6 }} />
          <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} disabled={!gravacao || saving || !form.viabilidade?.trim() || !form.recomendacao?.trim()}
            onClick={() => salvar({ viabilidade: form.viabilidade, recomendacao: form.recomendacao })}>Gravar avaliação</button>
        </div>}
        {decisaoAberta && <div style={{ marginTop: 16, padding: 12, border: "1px solid var(--border)", borderRadius: "var(--rs)" }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Passo 2 · Decisão {sel.pode_decidir ? "" : <span style={{ fontWeight: 400, fontSize: 12, color: "var(--text-muted)" }}>(só o responsável da área decide)</span>}</div>
          <textarea className="field-textarea" placeholder="Comentário" disabled={!gravacao || !sel.pode_decidir} value={form.comentario || ""} onChange={e => setForm(p => ({ ...p, comentario: e.target.value }))} style={{ width: "100%", minHeight: 50 }} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="btn btn-success btn-sm" disabled={!gravacao || !sel.pode_decidir || saving} onClick={() => salvar({ decisao: "Solicitação Aprovada", comentario: form.comentario })}>Aprovar</button>
            <button className="btn btn-danger btn-sm" disabled={!gravacao || !sel.pode_decidir || saving} onClick={() => salvar({ decisao: "Solicitação Recusada", comentario: form.comentario })}>Recusar</button>
          </div>
        </div>}
      </Modal>}
    </>
  );
}

// ── Matriz de riscos (3.9) ──────────────────────────────────────────────────
const GRAU_COR = { "Baixo": "#16a34a", "Médio": "#f59e0b", "Alto": "#ea580c", "Crítico": "#dc2626" };
const MATRIZ = { "Baixa": ["Baixo", "Baixo", "Médio", "Médio"], "Média": ["Baixo", "Baixo", "Médio", "Alto"],
  "Alta": ["Baixo", "Médio", "Alto", "Crítico"], "Muito Alta": ["Baixo", "Médio", "Alto", "Crítico"] };

function MatrizRiscos() {
  const [st, reload] = useGrc("matriz");
  const [tipo, setTipo] = useState("residual");
  const VZ = { cat: "", grau: "", fonte: "", ctrl: "", aps: "" };
  const [f, setF] = useState(VZ);
  const [cel, setCel] = useState(null);
  const [lista, setLista] = useState(null);
  const pk = tipo === "residual" ? "prob_residual" : "prob_inerente", ik = tipo === "residual" ? "impacto_residual" : "impacto_inerente";
  const gk = tipo === "residual" ? "grau_residual" : "grau_inerente";
  const ctrlG = r => r.controles >= 3 ? "3 ou mais" : String(r.controles || 0);
  const DIMS = { cat: r => r.categoria, grau: r => r[gk] || "(sem grau)", fonte: r => r.fonte === "cadastro" ? "Cadastro (nunca reavaliado)" : "Último assessment",
    ctrl: ctrlG, aps: r => r.apontamentos_abertos > 0 ? "Com apontamento aberto" : "Sem apontamento aberto" };
  const ALL = st.data?.riscos || [];
  const by = k => cross(ALL, DIMS, f, k);
  const R = by(null);
  const pick = k => v => { setF(p => ({ ...p, [k]: v })); setLista(null); };
  const setCat = pick("cat"), cat = f.cat;
  const probs = st.data?.probs || [], imps = st.data?.impactos || [];
  const conta = (p, i) => R.filter(r => r[pk] === p && r[ik] === i);
  const foraMatriz = R.filter(r => !probs.includes(r[pk]) || !imps.includes(r[ik]));
  const cob = [
    ["Riscos sem controle", R.filter(r => !r.controles)],
    ["Nunca reavaliados (valor do cadastro)", R.filter(r => r.fonte === "cadastro")],
    ["Residual Alto/Crítico com apontamento aberto", R.filter(r => ["Alto", "Crítico"].includes(r.grau_residual) && r.apontamentos_abertos > 0)],
    ["Riscos sem processo", R.filter(r => !r.processos)],
  ];
  const sel = lista || (cel ? { titulo: `${cel[0]} × ${cel[1]}`, itens: conta(cel[0], cel[1]) } : null);
  return (
    <>
      <StatusBar st={st} onReload={reload} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 4 }}>{[["residual", "Residual"], ["inerente", "Inerente"]].map(([k, l]) =>
          <button key={k} className={`btn btn-sm ${tipo === k ? "btn-primary" : "btn-ghost"}`} onClick={() => { setTipo(k); setCel(null); setLista(null); setF(p => ({ ...p, grau: "" })); }}>{l}</button>)}</div>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{R.length} riscos · valor vigente = último assessment; sem assessment, o cadastro</span>
      </div>
      <Chips f={f} labels={{ cat: "Categoria", grau: "Grau", fonte: "Fonte", ctrl: "Controles", aps: "Apontamentos" }}
        onClear={k => pick(k)("")} onClearAll={() => { setF(VZ); setCel(null); setLista(null); }} />
      {st.data && <div className="grc-charts">
        <BarList title="Categoria (R0)" data={contar(by("cat"), DIMS.cat)} sel={f.cat} onPick={pick("cat")} />
        <BarList title={`Grau ${tipo}`} data={contar(by("grau"), DIMS.grau, ["Crítico", "Alto", "Médio", "Baixo"])} sel={f.grau} onPick={pick("grau")}
          cor={k => GRAU_COR[k] || "var(--text-subtle)"} />
        <BarList title="Controles por risco" data={contar(by("ctrl"), ctrlG, ["0", "1", "2", "3 ou mais"])} sel={f.ctrl} onPick={pick("ctrl")}
          cor={k => k === "0" ? "var(--danger)" : "var(--primary)"} />
        <BarList title="Fonte do valor vigente" data={contar(by("fonte"), DIMS.fonte)} sel={f.fonte} onPick={pick("fonte")}
          cor={k => k.startsWith("Cadastro") ? "var(--warning)" : "var(--primary)"} />
        <BarList title="Apontamentos abertos" data={contar(by("aps"), DIMS.aps)} sel={f.aps} onPick={pick("aps")}
          cor={k => k.startsWith("Com") ? "var(--danger)" : "var(--primary)"} />
      </div>}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(420px, 1fr) minmax(300px, 1fr)", gap: 16 }}>
        <div className="table-card" style={{ padding: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: `110px repeat(${imps.length}, 1fr)`, gap: 6 }}>
            {[...probs].reverse().map(p => (
              <React.Fragment key={p}>
                <div style={{ fontSize: 12, display: "flex", alignItems: "center", color: "var(--text-muted)" }}>{p}</div>
                {imps.map((i, ix) => {
                  const n = conta(p, i).length, g = (MATRIZ[p] || [])[ix];
                  const on = cel && cel[0] === p && cel[1] === i;
                  return <button key={i} title={`${p} × ${i}: ${n} riscos · clique para listar`} onClick={() => { setCel(on ? null : [p, i]); setLista(null); }}
                    style={{ height: 64, border: on ? "3px solid var(--text)" : "1px solid var(--border)", borderRadius: 8, cursor: "pointer",
                      background: GRAU_COR[g] || "var(--surface-alt)", opacity: n ? 1 : .35, color: "#fff", fontWeight: 700, fontSize: 20 }}>
                    {n}<div style={{ fontSize: 10, fontWeight: 400 }}>{g}</div></button>;
                })}
              </React.Fragment>))}
            <div />
            {imps.map(i => <div key={i} style={{ fontSize: 12, textAlign: "center", color: "var(--text-muted)" }}>{i}</div>)}
          </div>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 10 }}>Linhas: probabilidade · colunas: impacto
            {foraMatriz.length > 0 && <> · <a href="#" onClick={e => { e.preventDefault(); setLista({ titulo: "Fora da matriz (valores vazios ou fora da tabela)", itens: foraMatriz }); }}>{foraMatriz.length} fora da matriz</a></>}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 14 }}>
            {cob.map(([l, it]) => <div key={l} className="kpi-card c-slate" style={{ cursor: "pointer" }} onClick={() => { setLista({ titulo: l, itens: it }); setCel(null); }}>
              <div className="kpi-label">{l}</div><div className="kpi-val">{it.length}</div></div>)}
          </div>
        </div>
        <div className="table-card">
          <div style={{ padding: "10px 13px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{sel ? `${sel.titulo} · ${sel.itens.length}` : "Clique numa célula ou num indicador"}</div>
          <div style={{ overflow: "auto", maxHeight: "60vh" }}>
            {sel && <table className="grc-t"><thead><tr><th>Risco</th><th>Título</th><th>Grau</th><th>Ctrl</th><th>Apont.</th></tr></thead>
              <tbody>{sel.itens.map(r => <tr key={r.id}><td className="cell-mono">{r.id}</td>
                <td className="w">{r.titulo}<div className="cell-sub">{r.categoria}{r.data_assessment ? ` · avaliado em ${fmtD(r.data_assessment)}` : " · cadastro"}</div></td>
                <td><span style={{ color: GRAU_COR[r[gk]] || "inherit", fontWeight: 600 }}>{r[gk] || "—"}</span></td>
                <td className="cell-mono">{r.controles}</td><td className="cell-mono">{r.apontamentos_abertos}</td></tr>)}</tbody></table>}
          </div>
        </div>
      </div>
    </>
  );
}

const wrap = C => props => <GrcBoundary><C {...props} /></GrcBoundary>;
window.GrcPages = {
  painel: { label: "Painel de Apontamentos", titulo: "Painel de Apontamentos", icon: "chart", C: wrap(PainelApontamentos) },
  extensoes: { label: "Pedidos de Prazo", titulo: "Fila de Pedidos de Prazo", icon: "check", C: wrap(FilaExtensoes) },
  matriz: { label: "Matriz de Riscos", titulo: "Matriz de Riscos", icon: "grid", C: wrap(MatrizRiscos) },
};
})();
