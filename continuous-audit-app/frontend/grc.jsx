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
    ".grc-leg{display:flex;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--text-muted);margin:-2px 0 8px}.grc-leg i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}" +
    ".grc-st{display:flex;gap:2px;height:14px;border-radius:4px;overflow:hidden;background:var(--surface-alt)}" +
    ".grc-st span{height:100%;min-width:2px;display:flex;align-items:center;justify-content:center;font-size:9.5px;color:#fff;font-family:var(--mono);overflow:hidden;transition:width .35s ease}" +
    ".grc-colst{display:flex;flex-direction:column-reverse;width:70%;max-width:30px;gap:2px}.grc-colst span{display:block;min-height:0;transition:height .35s ease}.grc-colst span:last-child{border-radius:4px 4px 0 0}" +
    "@keyframes grcpulse{0%,100%{opacity:.35}50%{opacity:1}}.grc-pulse{animation:grcpulse 1.2s ease-in-out infinite}";
  document.head.appendChild(css);
}

// Ambiente: "prd" = Produção (leitura ao vivo) · "beta" = SharePoint beta (lê e grava direto no site
// BETAFerramentaGRC, cópia do PRD sem fluxos de notificação). A escolha fica salva no navegador.
let AMB = localStorage.getItem("grc_amb") === "prd" ? "prd" : "beta";   // padrão: SharePoint beta (Produção só lê)
function setAmb(a) { AMB = a; localStorage.setItem("grc_amb", a); window.dispatchEvent(new Event("grc-amb")); }
function useAmb() {
  const [a, setA] = useState(AMB);
  useEffect(() => { const f = () => setA(AMB); window.addEventListener("grc-amb", f); return () => window.removeEventListener("grc-amb", f); }, []);
  return a;
}
const comAmb = path => path + (path.includes("?") ? "&" : "?") + "amb=" + AMB;

// ── Gravações em andamento ───────────────────────────────────────────────────
// Toda gravação (POST/DELETE) vira um cartão no canto: o que está sendo salvo, tempo decorrido,
// barra em movimento e o resultado. A mesma gravação não pode ser enviada de novo enquanto a
// primeira não termina (chave = caminho; na criação, caminho + conteúdo).
const OPS = { lista: [], ouvintes: new Set() };
const opsMudou = () => OPS.ouvintes.forEach(f => f(OPS.lista.slice()));
const nItens = (x, um, varios) => `${x} ${x === 1 ? um : varios}`;
function descreverOp(metodo, path, body) {
  const b = body || {}, p = path.split("?")[0], seg = p.split("/");
  const anexos = (b.anexos || []).length + ((b.controle_novo || {}).anexos || []).length;
  const novo = seg.length === 1;
  const A = { riscos: "risco", controles: "controle", processos: "processo", apontamentos: "apontamento" }[seg[0]];
  const Cap = x => x ? x[0].toUpperCase() + x.slice(1) : "Item";
  let titulo = "Gravando", feito = "Gravado", partes = [], tipo = novo ? "criar" : "editar";
  if (metodo === "DELETE") { titulo = `Excluindo ${A || "item"}`; feito = `${Cap(A)} excluído`; tipo = "excluir"; }
  else if (seg[2] === "reavaliar") { titulo = "Registrando a reavaliação"; feito = "Reavaliação registrada"; partes = ["assessment novo"]; tipo = "reavaliar"; }
  else if (seg[2] === "alinhar") { titulo = "Alinhando a área dos vinculados"; feito = "Área alinhada"; }
  else if (seg[2] === "decisao") { titulo = seg[0] === "extensoes" ? "Gravando a decisão do pedido de prazo" : "Gravando a decisão do plano proposto"; feito = "Decisão gravada"; tipo = "decidir"; }
  else if (seg[0] === "encerramento") { titulo = "Registrando a baixa"; feito = "Baixa registrada"; tipo = "baixa";
    const nm = Object.keys(b.mudancas || {}).length, nn = (b.novos || []).length, ne = (b.evidencias || []).length;
    if (nm) partes.push(nItens(nm, "plano alterado", "planos alterados")); if (nn) partes.push(nItens(nn, "plano novo", "planos novos")); if (ne) partes.push(nItens(ne, "evidência", "evidências")); }
  else if (seg[0] === "estrutura") { const des = seg[1] === "mudancas"; titulo = des ? "Desfazendo a mudança na estrutura" : "Aplicando a mudança na estrutura"; feito = des ? "Mudança desfeita" : "Mudança aplicada"; }
  else if (A) { titulo = `${novo ? "Criando" : "Salvando"} ${A}`; feito = `${Cap(A)} ${novo ? "criado" : "salvo"}`;
    if (seg[0] === "riscos" && novo && b.mitigacao === "novo") partes.push("controle novo");
    if (seg[0] === "riscos" && novo && b.mitigacao === "existente") partes.push(nItens((b.controles || []).length, "controle ligado", "controles ligados"));
    if (b.alinhar) { const t = ["controles", "apontamentos", "planos"].reduce((s, k) => s + (b.alinhar[k] || []).length, 0); partes.push(nItens(t, "vinculado alinhado", "vinculados alinhados")); }
    if (seg[0] === "apontamentos" && b.motivo) partes.push("com justificativa"); }
  if (anexos) partes.push(nItens(anexos, "anexo", "anexos"));
  const chave = metodo + " " + p + (novo && metodo === "POST" ? " " + JSON.stringify(b).length + ":" + (b.titulo || b.descricao || "").slice(0, 40) : "");
  return { titulo, feito, partes, tipo, chave, alvo: seg.slice(0, 2).join("/") };
}
async function comProgresso(metodo, path, body, enviar, desc) {
  const d = desc ? { partes: [], tipo: "editar", alvo: null, ...desc } : descreverOp(metodo, path, body);
  const ja = OPS.lista.find(o => o.chave === d.chave && o.fase === "enviando");
  if (ja) { ja.pulso = Date.now(); opsMudou(); throw new Error("Esta gravação já está em andamento: aguarde o cartão no canto da tela terminar."); }
  const op = { id: Math.random().toString(36).slice(2), ...d, fase: "enviando", inicio: Date.now(), amb: d.destino === "app" ? null : AMB, form: OCULTOS.size > 0 };
  OPS.lista = [...OPS.lista, op]; opsMudou();
  try {
    const r = await enviar();
    const falhas = r && (Array.isArray(r.falhas) ? r.falhas.length : r.falhas);
    Object.assign(op, { fase: "ok", fim: Date.now(), resultado: r && r.id ? String(r.id) : null,
      aviso: [r && r.aviso, falhas ? "Parte dos itens não gravou: veja o aviso na tela." : null].filter(Boolean).join(" ") || null, parcial: !!falhas });
    opsMudou();
    setTimeout(() => { op.sai = true; opsMudou(); setTimeout(() => { OPS.lista = OPS.lista.filter(o => o !== op); opsMudou(); }, 320); }, op.aviso ? 9000 : 4200);
    return r;
  } catch (e) {
    Object.assign(op, { fase: "erro", fim: Date.now(), erro: e.message || String(e) });
    opsMudou();
    throw e;
  }
}
// As telas de testes (index.html) usam o mesmo cartão: AgProgresso({ titulo, chave, partes, alvo }, () => promessa).
window.AgProgresso = (desc, enviar) => comProgresso("POST", desc.chave || desc.titulo, null, enviar, { destino: "app", ...desc });

// Formulários escondidos enquanto gravam. Enquanto houver um, abrir outro item ou trocar de tela
// espera a gravação terminar (rolar, filtrar e buscar continuam livres). Sem isso, o fim da gravação
// fechava ou trocava o que o usuário abriu depois, e um erro perdia o que foi digitado.
const OCULTOS = new Set();
function livre() {
  if (!OCULTOS.size) return true;
  OPS.lista.forEach(o => { if (o.fase === "enviando") { o.pulso = Date.now(); o.espera = true; } });
  opsMudou();
  return false;
}
window.GrcLivre = livre;

function useOps() {
  const [l, setL] = useState(OPS.lista);
  useEffect(() => { OPS.ouvintes.add(setL); return () => OPS.ouvintes.delete(setL); }, []);
  return l;
}
// true enquanto houver gravação em andamento para o item (ex.: "riscos/12"): trava o "Editar" dele.
function useGravando(alvo) { return useOps().some(o => o.fase === "enviando" && alvo && o.alvo === alvo); }
const IC_OP = { ok: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>,
  erro: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 7v6M12 17h.01"/></svg> };
function CartaoOp({ op }) {
  const [, tic] = useState(0);
  useEffect(() => { if (op.fase !== "enviando") return; const iv = setInterval(() => tic(x => x + 1), 1000); return () => clearInterval(iv); }, [op.fase]);
  const seg = Math.max(0, Math.round(((op.fim || Date.now()) - op.inicio) / 1000));
  const fechar = () => { OPS.lista = OPS.lista.filter(o => o !== op); opsMudou(); };
  const pulsa = op.pulso && Date.now() - op.pulso < 600;
  const sub = op.fase === "enviando" ? (op.espera ? "Termina em instantes; depois você abre o próximo item." : seg < 6 ? (op.destino === "app" ? "Enviando…" : "Enviando ao SharePoint…") : seg < 20 ? (op.destino === "app" ? "Gravando… pode seguir usando a tela." : "Gravando no SharePoint… pode seguir usando a tela.") : `Ainda gravando: ${op.destino === "app" ? "está demorando" : "o SharePoint está lento"}, não precisa repetir.`)
    : op.fase === "ok" ? `${op.resultado ? op.resultado + " · " : ""}${op.tipo === "excluir" ? "excluído" : "gravado"}${op.amb === "beta" ? " no beta" : ""}. A lista atualiza em seguida.${op.aviso ? " " + op.aviso : ""}`
    : op.erro;
  return (
    <div className={`ag-op ${op.fase}${op.parcial ? " parcial" : ""}${op.sai ? " sai" : ""}${pulsa ? " pulsa" : ""}`} role={op.fase === "erro" ? "alert" : "status"} aria-live={op.fase === "erro" ? "assertive" : "polite"}>
      <div className="ag-op-top">
        <span className="ag-op-ic" aria-hidden="true">{op.fase === "enviando" ? null : IC_OP[op.fase]}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="ag-op-tt">{op.fase === "erro" ? "Não gravou: " + op.titulo.toLowerCase() : op.fase === "ok" ? (op.feito || "Gravado") : op.titulo}</div>
          <div className="ag-op-sub" style={op.fase === "erro" ? { color: "var(--danger)" } : null}>{sub}</div>
          {op.partes.length > 0 && <div className="ag-op-partes">{op.partes.map(x => <span key={x}>{x}</span>)}</div>}
          {op.fase === "erro" && <div className="ag-op-acoes">{op.form && <span style={{ fontSize: 11.5, color: "var(--text-muted)", marginRight: "auto", alignSelf: "center" }}>O formulário voltou com o que foi digitado.</span>}
            <button className="btn btn-ghost btn-sm" onClick={fechar}>Fechar</button></div>}
        </div>
        <span className="ag-op-t" aria-hidden="true">{seg} s</span>
      </div>
      <div className="ag-op-bar"><i /></div>
    </div>);
}
function PainelOps() {
  const l = useOps();
  return <div className="ag-ops" aria-label="Gravações em andamento">{l.map(op => <CartaoOp key={op.id} op={op} />)}</div>;
}
(() => { const el = document.createElement("div"); document.body.appendChild(el); ReactDOM.createRoot(el).render(<PainelOps />); })();

async function grcGet(path) {
  const r = await fetch("/api/grc/" + comAmb(path), { credentials: "same-origin" });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { detail: t }; }
  if (!r.ok) throw new Error(j.detail || ("HTTP " + r.status));
  return j;
}
// rotulo: código do item (ex.: GRCAP-1966), mostrado no cartão no lugar do número interno.
async function grcDelete(path, rotulo) { return comProgresso("DELETE", path, null, () => grcDelete0(path).then(r => ({ ...r, id: rotulo || r.id }))); }
async function grcDelete0(path) {
  const r = await fetch("/api/grc/" + comAmb(path), { method: "DELETE", credentials: "same-origin" });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { detail: t }; }
  if (!r.ok) throw new Error(j.detail || ("HTTP " + r.status));
  return j;
}

async function grcPost(path, body) { return comProgresso("POST", path, body, () => grcPost0(path, body)); }
async function grcPost0(path, body) {
  const r = await fetch("/api/grc/" + comAmb(path), { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { detail: t }; }
  if (!r.ok) throw new Error(j.detail || ("HTTP " + r.status));
  return j;
}

// Por que não dá para gravar agora: Produção só lê; no beta, é só a releitura em andamento.
const MsgLeitura = () => <span style={{ fontSize: 12, color: "var(--text-muted)", marginRight: "auto" }}>{AMB === "prd"
  ? "Produção está em modo leitura. Troque para SharePoint beta para testar a gravação."
  : "Atualizando os dados do SharePoint… a gravação volta em instantes."}</span>;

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
// travado só enquanto a primeira resposta não chega; a conferência de fundo não trava (cada gravação
// confere a versão do item no SharePoint, então dado velho dá aviso de conflito, nunca sobrescreve).
const MEM = {};
function useGrc(path0) {
  const amb = useAmb(), path = path0, key = amb + ":" + path0;
  const [st, setSt] = useState(() => ({ data: MEM[key] || null, err: null, loading: !MEM[key], refreshing: !!MEM[key] }));
  const timer = React.useRef(null), alive = React.useRef(true);
  // silencioso = conferência de fundo (a cada 2 min / depois de gravar): não marca "atualizando"
  // antes da resposta, senão os formulários abertos travavam e diziam "modo leitura" sem motivo.
  const fetchIt = (fresh, tries = 0, silencioso = false) => {
    if (!silencioso) setSt(s => ({ ...s, loading: !s.data, refreshing: !!s.data }));
    grcGet(path + (fresh ? (path.includes("?") ? "&" : "?") + "fresh=1" : "")).then(data => {
      if (!alive.current) return;
      MEM[key] = data;
      const pend = !!(data._cache && data._cache.atualizando);
      // Com o servidor recalculando em segundo plano, a tela mostra o dado de agora e só confere de novo
      // depois; não trava a gravação por isso (o aviso "atualizando" fica na barra de status).
      setSt({ data, err: null, loading: false, refreshing: false });
      clearTimeout(timer.current);
      if (pend && tries < 12) timer.current = setTimeout(() => fetchIt(false, tries + 1, true), 5000);
    }).catch(err => alive.current && setSt(s => ({ ...s, err: silencioso && s.data ? s.err : err.message, loading: false, refreshing: false })));
  };
  useEffect(() => {
    alive.current = true;
    setSt({ data: MEM[key] || null, err: null, loading: !MEM[key], refreshing: !!MEM[key] });
    fetchIt(false);
    const parar = window.CAEmUso.cada(() => fetchIt(false, 0, true), 120000, 60000);   // com a tela em uso, confere a cada 2 min; ao voltar, na hora
    return () => { alive.current = false; clearTimeout(timer.current); parar(); };
  }, [key]);
  // reload() = "Recarregar" (relê tudo do SharePoint); reload("salvo") = depois de gravar: o servidor
  // já descartou o cache das telas e relê só as listas que mudaram.
  return [st, modo => fetchIt(modo !== "salvo")];
}

const hhmm = s => s ? String(s).slice(11, 16) : "";
function StatusBar({ st, onReload, toast }) {
  const [gs, reloadGs] = useGrc("status");
  const amb = useAmb();
  const s = gs.data, c = st && st.data && st.data._cache;
  const busy = st && (st.refreshing || st.loading || !!(c && c.atualizando));
  return (
    <>
      <div className="sp-bar">
        <div style={{ display: "flex", gap: 3, background: "var(--surface-alt)", padding: 3, borderRadius: 8 }}>
          {[["prd", "Produção"], ["beta", "SharePoint beta"]].map(([k, l]) =>
            <button key={k} className={`btn btn-sm ${amb === k ? (k === "beta" ? "btn-warning" : "btn-primary") : "btn-ghost"}`}
              style={{ border: "none", ...(amb === k && k === "beta" ? { background: "#8a6000", color: "#fff" } : {}) }} aria-pressed={amb === k}
              onClick={() => setAmb(k)} title={k === "beta" ? "Site de teste BETAFerramentaGRC: lê e grava direto nele, sem notificações" : "SharePoint GovernancaCERC ao vivo"}>{l}</button>)}
        </div>
        <span className="sp-dot" style={{ width: 9, height: 9, borderRadius: "50%", background: s ? (s.ok ? "var(--success)" : "var(--danger)") : "var(--border-strong)" }} />
        <span className="sp-site">{s ? (s.ok ? `site ${s.site}` : (s.error || "indisponível")) : "verificando…"}</span>
        {s && <span className="badge" style={{ background: s.gravacao ? "var(--warning-soft)" : "var(--surface-alt)" }}>
          {s.gravacao ? "gravação ligada" : "modo leitura"}</span>}
        {amb === "beta" ? <span className="sp-beta" title="Dados do site BETAFerramentaGRC (cópia do PRD). O que você gravar fica só nele; o PRD não é afetado e não há fluxo de notificação.">
          <span>Dados do site BETAFerramentaGRC (cópia do PRD). O que você gravar fica só nele; o PRD não é afetado e não há fluxo de notificação.</span></span>
          : <span style={{ flex: 1 }} />}
        {c && <span title={c.erro_atualizacao || ""}>dados de {hhmm(c.gerado_em)}{c.erro_atualizacao ? " · última atualização falhou" : ""}</span>}
        {busy && <span className="grc-pulse" style={{ color: "var(--primary)" }}>● atualizando</span>}
        {busy && <span className="ag-faixa" aria-hidden="true"><i /></span>}
        {onReload && <button className="btn btn-ghost btn-sm" onClick={() => onReload()} disabled={st && (st.refreshing || st.loading)}>Recarregar</button>}
      </div>
    </>
  );
}

function Sel({ label, value, onChange, options, all = "Todos" }) {
  return (
    <div className="filter-group">
      <span className="filter-label">{label}</span>
      <select className="sel-filter" aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

// Cartões clicáveis também respondem ao teclado (Enter ou espaço).
const tecla = fn => fn ? { role: "button", tabIndex: 0, onKeyDown: e => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); fn(e); } } } : {};

// Largura da tela (muda sozinho ao girar o celular ou redimensionar).
function useLargura(max) {
  const mq = useMemo(() => matchMedia(`(max-width:${max}px)`), [max]);
  const [m, setM] = useState(mq.matches);
  useEffect(() => { const f = () => setM(mq.matches); f(); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [mq]);
  return m;
}

// No celular os filtros ficam atrás de um botão, para não empurrar o conteúdo; no computador aparecem direto.
function Filtros({ ativos = 0, children }) {
  const cel = useLargura(760), [on, setOn] = useState(false);
  if (!cel) return <>{children}</>;
  return <><button type="button" className="btn btn-ghost btn-sm" aria-expanded={on} onClick={() => setOn(!on)}>{on ? "Fechar filtros" : `Filtros${ativos ? ` (${ativos})` : ""}`}</button>
    {on && <div className="filt">{children}</div>}</>;
}

// Peça de destaque em azul: uma por tela, com o que a pessoa precisa ver primeiro.
function Faixa({ titulo, sub, acao, children, cls = "" }) {
  return <section className={"fx " + cls}>
    {(titulo || acao) && <div className="fx-hd"><div>{titulo && <h3>{titulo}</h3>}{sub && <p>{sub}</p>}</div>{acao}</div>}
    {children}</section>;
}
function Bloco({ n, l, cor, on, dim, onClick, title }) {
  return <button type="button" className={`fx-t${on ? " on" : dim ? " dim" : ""}`} aria-pressed={!!on} onClick={onClick} title={title}>
    <b>{n}</b><span>{cor && <i style={{ "--c": cor }} />}{l}</span></button>;
}
// Barra dividida por grau, para comparar antes e depois dos controles.
const GRAU_FUNDO = { "Baixo": "#c9e8da", "Médio": "#fbe3a0", "Alto": "#f58a8f", "Crítico": "#bd9bf2" };
function Fluxo({ titulo, sub, data, sel, onPick }) {
  return <div className="fx-fl"><h4>{titulo}<small>{sub}</small></h4>
    <div className="fx-seg">{data.map(x => <button key={x.k} type="button" className={sel === x.k ? "on" : sel ? "dim" : ""} aria-pressed={sel === x.k} title={`${titulo} · ${x.k}: ${x.n} · clique para filtrar`}
      style={{ flex: `${x.n} 1 0`, "--f": GRAU_FUNDO[x.k] || "#d6deef" }} onClick={() => onPick(sel === x.k ? "" : x.k)}><b>{x.n}</b><span>{x.k}</span></button>)}
      {!data.length && <span style={{ fontSize: 12.5 }}>Sem dados com esses filtros</span>}</div></div>;
}
// Várias distribuições num cartão só: uma por vez, ou todas abertas. A escolha fica guardada por tela.
// itens = [chave, rótulo, gráfico, filtrando?]
function Distribuicoes({ id, itens }) {
  const ch = "grc_ds_" + id, ler = () => { try { return localStorage.getItem(ch) || ""; } catch { return ""; } };
  const [aba, setAba] = useState(ler);
  const ir = k => { setAba(k); try { localStorage.setItem(ch, k); } catch { /* sem armazenamento, vale só agora */ } };
  const todas = aba === "*", at = itens.find(x => x[0] === aba) || itens[0];
  return <section className="ds" aria-label="Distribuições">
    <div className="ds-hd"><div className="ds-tabs" role="tablist" aria-label="Ver por">{itens.map(([k, l, , f]) =>
      <button key={k} type="button" role="tab" aria-selected={!todas && at[0] === k} className={!todas && at[0] === k ? "on" : ""} onClick={() => ir(k)}>{l}{f && <i title="com filtro" />}</button>)}</div>
      <button type="button" className="ds-all" aria-pressed={todas} onClick={() => ir(todas ? itens[0][0] : "*")}>{todas ? "Ver uma" : "Ver todas"}</button></div>
    {todas ? <div className="grc-charts" style={{ marginBottom: 0 }}>{itens.map(([k, , g]) => <React.Fragment key={k}>{g}</React.Fragment>)}</div> : <div className="ds-c" key={at[0]}>{at[2]}</div>}
  </section>;
}
// Listas em cartões: 30 por vez, para a página não ficar enorme com a base inteira. Volta ao começo quando o filtro muda.
function useParte(lista, chave, passo = 30) {
  const [n, setN] = useState(passo);
  useEffect(() => { setN(passo); }, [chave]);
  const resta = lista.length - n;
  return [lista.slice(0, n), resta > 0 && <button type="button" className="btn btn-ghost" onClick={() => setN(n + passo)}>Mostrar mais {Math.min(passo, resta)} de {resta}</button>];
}
function Abas({ itens, valor, onChange, rotulo }) {
  return <div className="ab" role="tablist" aria-label={rotulo}>{itens.map(([k, l]) =>
    <button key={k} type="button" role="tab" aria-selected={valor === k} className={valor === k ? "on" : ""} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

function Kpi({ label, val, cls, onClick, active }) {
  return (
    <div className={`kpi-card ${cls}${active ? " on" : ""}`} onClick={onClick} {...tecla(onClick)} aria-pressed={onClick ? !!active : undefined}
      style={{ cursor: onClick ? "pointer" : "default" }}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-val">{val}</div>
    </div>
  );
}

const ST_COR = { "Em atraso": "var(--danger)", "Prazo replanejado": "var(--c-err)", "Em andamento": "var(--c-trt)",
  "Concluído": "var(--success)", "Cancelado": "var(--text-subtle)" };
function StBadge({ s }) {
  const c = ST_COR[s] || "var(--text-muted)";
  return <span className="badge" style={{ color: c, border: `1px solid color-mix(in srgb,${c} 28%,transparent)`, background: `color-mix(in srgb,${c} 10%,transparent)` }}>{s || "—"}</span>;
}

// Pilha de janelas: Esc fecha só a de cima (antes fechava todas as abertas de uma vez).
// fixo = formulário: não fecha com clique fora nem com Esc (um clique errado perdia o que foi digitado).
const PILHA = [];
function Modal({ title, sub, onClose, children, foot, fixo, oculto }) {
  const cb = React.useRef(onClose); cb.current = onClose;
  useEffect(() => {
    const eu = {}; PILHA.push(eu);
    const f = e => { if (e.key === "Escape" && PILHA[PILHA.length - 1] === eu && !fixo) { e.stopPropagation(); cb.current(); } };
    window.addEventListener("keydown", f);
    return () => { window.removeEventListener("keydown", f); PILHA.splice(PILHA.indexOf(eu), 1); };
  }, []);
  // oculto = gravando em segundo plano: a janela some (a tela fica livre) mas o formulário continua
  // montado; se a gravação falhar, ele volta com o que foi digitado.
  useEffect(() => { if (!oculto) return; const eu = {}; OCULTOS.add(eu); return () => { OCULTOS.delete(eu); }; }, [oculto]);
  if (oculto) return null;
  // Sempre no <body>: aberta de dentro de outra janela ou de um cartão com efeito de vidro, ficava presa e cortada.
  return ReactDOM.createPortal(
    <div className="overlay gaveta" onMouseDown={e => !fixo && e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        <div className="modal-head"><div style={{ flex: 1, minWidth: 0 }}><h2 className="modal-title">{title}</h2>{sub && <div className="modal-sub">{sub}</div>}</div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Fechar" title="Fechar"><Icon name="x" size={15}/></button></div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>, document.body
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
        <div key={x.k} className={`grc-br ${sel === x.k ? "on" : sel ? "dim" : ""}`} title={`${x.k}: ${x.n} · clique para filtrar`} {...tecla(() => onPick(sel === x.k ? "" : x.k))}
          onClick={() => onPick(sel === x.k ? "" : x.k)}>
          <span className="l">{x.k}</span>
          <span className="t"><span className="b" style={{ display: "block", width: `${(x.n / top) * 100}%`, "--bc": (cor && cor(x.k)) || "var(--s1)" }} /></span>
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
          <div key={x.k} className={`grc-col ${sel === x.k ? "on" : sel ? "dim" : ""}`} title={`${rotulo ? rotulo(x.k) : x.k}: ${x.n} · clique para filtrar`} {...tecla(() => onPick(sel === x.k ? "" : x.k))}
            onClick={() => onPick(sel === x.k ? "" : x.k)}>
            <span className="v">{x.n || ""}</span>
            <span className="b" style={{ height: `${(x.n / top) * 100}%`, "--bc": (cor && cor(x.k)) || "var(--s1)" }} />
            <span className="x">{rotulo ? rotulo(x.k) : x.k}</span>
          </div>))}
      </div>
    </div>
  );
}
// Barras horizontais empilhadas (série por cor). pct = cada barra soma 100%.
// Escala na horizontal: do menor (esquerda) para o mais relevante (direita), como na matriz.
const CRIT_ORDEM = ["Baixa", "Média", "Alta", "Crítica", "Externo"];
// Uma paleta só para grau de risco e criticidade de apontamento. Externo fica fora da régua, em azul.
const GRAU_COR = { "Baixo": "var(--c-ok)", "Médio": "var(--c-amber)", "Alto": "var(--c-new)", "Crítico": "var(--g-crit)" };
const CRIT_COR = { "Baixa": GRAU_COR["Baixo"], "Média": GRAU_COR["Médio"], "Alta": GRAU_COR["Alto"], "Crítica": GRAU_COR["Crítico"], "Externo": "var(--c-trt)" };
const Crit = ({ c }) => <span style={{ color: CRIT_COR[c] || "inherit", fontWeight: 600 }}>{c || "—"}</span>;
function empilhar(rows, fnK, fnS, ordemS) {
  const m = {};
  rows.forEach(r => { const k = fnK(r), s = fnS(r); if (k == null || k === "" || s == null || s === "") return;
    (m[k] = m[k] || { k, v: {}, n: 0 }).v[s] = (m[k].v[s] || 0) + 1; m[k].n++; });
  const ls = Object.values(m).sort((a, b) => b.n - a.n);
  const ss = [...new Set(ls.flatMap(l => Object.keys(l.v)))];
  const series = (ordemS || []).filter(s => ss.includes(s)).concat(ss.filter(s => !(ordemS || []).includes(s)));
  return { linhas: ls, series };
}
function Legenda({ series, cor }) {
  return <div className="grc-leg">{series.map(s => <span key={s}><i style={{ background: cor(s) }} />{s}</span>)}</div>;
}
function Empilhada({ title, sub, linhas, series, cor, sel, onPick, pct, max = 8, fmt }) {
  const [all, setAll] = useState(false);
  const d = all ? linhas : linhas.slice(0, max);
  const top = Math.max(1, ...linhas.map(x => x.n));
  return (
    <div className="grc-ch">
      <h4>{title}<small>{sub}</small></h4>
      <Legenda series={series} cor={cor} />
      {d.map(x => (
        <div key={x.k} className={`grc-br ${sel === x.k ? "on" : sel ? "dim" : ""}`} style={{ cursor: onPick ? "pointer" : "default" }}
          title={`${x.k}: ${series.filter(s => x.v[s]).map(s => `${s} ${pct ? Math.round(100 * x.v[s] / x.n) + "%" : x.v[s]}`).join(" · ")}`}
          onClick={() => onPick && onPick(sel === x.k ? "" : x.k)}>
          <span className="l">{x.k}</span>
          <span className="grc-st" style={{ width: pct ? "100%" : `${Math.max(2, (x.n / top) * 100)}%`, background: "transparent" }}>
            {series.filter(s => x.v[s]).map(s => {
              const w = 100 * x.v[s] / x.n;
              return <span key={s} style={{ width: `${w}%`, background: cor(s), ...(/amber|warning|c-err/.test(cor(s) || "") ? { color: "#2b1d00", textShadow: "none" } : {}) }}>{w >= (pct ? 14 : 18) && (x.n / top > .25 || pct) ? (pct ? Math.round(w) + "%" : x.v[s]) : ""}</span>;
            })}
          </span>
          <span className="v">{fmt ? fmt(x) : pct ? "" : x.n}</span>
        </div>))}
      {!linhas.length && <div style={{ fontSize: 12, color: "var(--text-muted)", padding: 6 }}>Sem dados com esses filtros</div>}
      {linhas.length > max && <button className="btn btn-ghost btn-sm" style={{ marginTop: 4, fontSize: 11 }} onClick={() => setAll(!all)}>
        {all ? "mostrar menos" : `mostrar todas (${linhas.length})`}</button>}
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
  : s === "A Vencer nos Próximos 30 Dias" ? "var(--c-amber)" : "var(--primary)";
const COR_AGING = s => ({ "Até 30 dias": "var(--c-amber)", "Entre 30 a 90 dias": "var(--c-per)", "Acima de 90 dias": "var(--danger)" })[s];

// ── Painel de apontamentos (3.8) ────────────────────────────────────────────
function mesesDe(hoje) {
  const y = +hoje.slice(0, 4), m = +hoje.slice(5, 7) - 1, out = [];
  for (let i = 0; i < 12; i++) { const d = new Date(y, m + i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
  return out;
}
const VAZIO_AP = { q: "", visao: "abertos", status: "", cat: "", ras: "", dire: "", area: "", origem: "", crit: "", ciclo: "", aging: "", venc: "", top5: "" };
const LBL_AP = { status: "Status", cat: "Categoria", ras: "RAS", dire: "Diretoria", area: "Área", origem: "Origem", crit: "Criticidade",
  ciclo: "Ciclo", aging: "Aging", venc: "Vencimento", top5: "Top 5 Risk" };

function PainelApontamentos({ toast }) {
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
    origem: a => a.origem, crit: a => a.criticidade, ciclo: a => a.ciclo, aging: a => a.aging, venc, top5: a => a.top5 };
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
  const total = cross(A.filter(a => !f.q || norm(`${a.id} ${a.titulo} ${a.responsavel} ${(a.riscos || []).join(" ")}`).includes(norm(f.q))), DIMS, f, "status").length;
  const crit = a => a.criticidade || "(sem criticidade)";
  const top5 = empilhar(by("top5").filter(a => a.status !== "Concluído"), DIMS.top5, crit, CRIT_ORDEM);
  const dirs = empilhar(by("dire"), DIMS.dire, crit, CRIT_ORDEM);
  const ags = empilhar(by("aging"), DIMS.aging, crit, CRIT_ORDEM);
  ags.linhas.sort((x, y) => ["Até 30 dias", "Entre 30 a 90 dias", "Acima de 90 dias"].indexOf(x.k) - ["Até 30 dias", "Entre 30 a 90 dias", "Acima de 90 dias"].indexOf(y.k));
  const corCrit = s => CRIT_COR[s] || "var(--text-subtle)";
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {st.data && <div className="dupla">
        <Faixa titulo={`${abertos.length} apontamentos abertos de ${total}`} sub={acima > 0 ? `${acima} acima da RAS (limite de tolerância ao risco)` : "Nenhum acima da RAS"}
          acao={<button className="btn btn-primary btn-sm" onClick={() => tgl("status", "Em atraso")}>{f.status === "Em atraso" ? "Ver todos" : "Ver os atrasados"}</button>}>
          <div className="fx-n" style={{ marginBottom: 10 }}><b>{n("Em atraso")}</b><span>em atraso</span></div>
          <Colunas title="Vencimento do prazo vigente" sub="abertos · por mês" data={vencData} sel={f.venc} onPick={set("venc")} rotulo={mesRot}
            cor={k => k === "vencido" ? "var(--danger)" : "var(--s1)"} />
        </Faixa>
        <Distribuicoes id="painel" itens={[
          ["dire", "Diretoria", <Empilhada title="Diretoria por criticidade" sub="clique para filtrar" linhas={dirs.linhas} series={dirs.series} cor={corCrit} sel={f.dire} onPick={set("dire")} />, f.dire],
          ["status", "Status", <BarList title="Status" sub="clique para filtrar" data={contar(by("status"), DIMS.status, ["Em atraso", "Prazo replanejado", "Em andamento", "Concluído"])}
            sel={f.status} onPick={set("status")} cor={COR_STATUS} />, f.status],
          ["cat", "Follow-up", <BarList title="Categoria do follow-up" sub="só abertos" data={contar(by("cat"), DIMS.cat, st.data?.categorias)} sel={f.cat} onPick={set("cat")} cor={COR_CAT} />, f.cat],
          ["ras", "RAS", <BarList title="Status RAS" sub="regra do PBI" data={contar(by("ras"), DIMS.ras, ["Acima dos limites da RAS", "Plano de ação em atraso",
            "Prazo estendido (com aprovação)", "Dentro dos limites da RAS"])} sel={f.ras} onPick={set("ras")} cor={COR_RAS} />, f.ras],
          ["aging", "Atraso", <Empilhada title="Aging do atraso por criticidade" sub="só em atraso" linhas={ags.linhas} series={ags.series} cor={corCrit} sel={f.aging} onPick={set("aging")} />, f.aging],
          ["origem", "Origem", <BarList title="Origem" data={contar(by("origem"), DIMS.origem)} sel={f.origem} onPick={set("origem")} />, f.origem],
          ["crit", "Criticidade", <BarList title="Criticidade" data={contar(by("crit"), DIMS.crit, ["Crítica", "Alta", "Média", "Baixa", "Externo"])} sel={f.crit} onPick={set("crit")} cor={corCrit} />, f.crit],
          ["top5", "Top 5", <Empilhada title="Top 5 Risks em aberto" sub="por criticidade" linhas={top5.linhas} series={top5.series} cor={corCrit} sel={f.top5} onPick={set("top5")} />, f.top5],
        ]} />
      </div>}
      <div className="kpi-grid">
        <Kpi label="Abertos" val={abertos.length} cls="c-indigo" onClick={() => set("status")("")} active={!f.status} />
        <Kpi label="No total" val={total} cls="c-slate" onClick={() => setF(p => ({ ...p, visao: "todos", status: "" }))} active={f.visao === "todos" && !f.status} />
        <Kpi label="Em atraso" val={n("Em atraso")} cls="c-red" onClick={() => tgl("status", "Em atraso")} active={f.status === "Em atraso"} />
        <Kpi label="Prazo replanejado" val={n("Prazo replanejado")} cls="c-amber" onClick={() => tgl("status", "Prazo replanejado")} active={f.status === "Prazo replanejado"} />
        <Kpi label="Em andamento" val={n("Em andamento")} cls="c-blue" onClick={() => tgl("status", "Em andamento")} active={f.status === "Em andamento"} />
        <Kpi label="Pendente de plano" val={abertos.filter(a => a.categoria === "Pendente de Plano de Ação").length} cls="c-slate"
          onClick={() => tgl("cat", "Pendente de Plano de Ação")} active={f.cat === "Pendente de Plano de Ação"} />
        <Kpi label="Acima da RAS" val={acima} cls="c-red" onClick={() => tgl("ras", "Acima dos limites da RAS")} active={f.ras === "Acima dos limites da RAS"} />
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
        <Abas rotulo="Visão" valor={f.visao} onChange={set("visao")} itens={[["abertos", "Abertos"], ["concluidos", "Concluídos"], ["auditoria", "Visão Auditoria"], ["todos", "Todos"]]} />
        <input className="filter-input" style={{ minWidth: 260 }} placeholder="Buscar ID, título, responsável, risco" value={f.q} onChange={e => set("q")(e.target.value)} />
        <Filtros ativos={[f.ciclo, f.area].filter(Boolean).length}><Sel label="Ciclo" value={f.ciclo} onChange={set("ciclo")} options={uniq(A.map(a => a.ciclo))} />
        <Sel label="Área" value={f.area} onChange={set("area")} options={uniq(by("area").map(a => a.area))} /></Filtros>
      </div>
      <Chips f={f} labels={LBL_AP} onClear={k => set(k)("")} onClearAll={() => setF(p => ({ ...VAZIO_AP, visao: p.visao, q: p.q }))} />
      {st.loading && !st.data ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> : <>
        <div className="table-card">
          <div style={{ overflow: "auto", maxHeight: "62vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>ID</th><th>Título</th><th>Origem</th><th>Top 5 Risk</th><th>Crit.</th><th>Área</th><th>Status</th>
                <th>Prazo vigente</th><th>Atraso</th><th>RAS</th><th>Categoria</th><th>Planos</th></tr></thead>
              <tbody>{rows.map(a => (
                <tr key={a.id} onClick={() => setSel(a)} style={{ cursor: "pointer" }}>
                  <td className="cell-mono">{a.id}</td>
                  <td className="w"><div className="cell-name clip" title={a.titulo}>{a.titulo}</div>
                    <div className="cell-sub">{a.responsavel || "—"}</div></td>
                  <td>{a.origem}</td><td style={{ fontSize: 12 }}>{a.top5 || "—"}</td><td><Crit c={a.criticidade} /></td><td>{a.area}</td><td><StBadge s={a.status} /></td>
                  <td className="cell-mono">{fmtD(a.prazo_vigente)}</td>
                  <td className="cell-mono" style={{ color: a.dias_atraso > 0 && a.status !== "Concluído" ? "var(--danger)" : "inherit" }}>
                    {a.status !== "Concluído" && a.dias_atraso != null ? (a.dias_atraso > 0 ? `${a.dias_atraso} d` : `vence em ${-a.dias_atraso} d`) : "—"}</td>
                  <td style={{ fontSize: 12, color: a.ras === "Acima dos limites da RAS" ? "var(--danger)" : "inherit" }}>{a.ras}</td>
                  <td style={{ fontSize: 12 }}>{a.categoria || "—"}</td>
                  <td className="cell-mono">{a.planos.length}</td>
                </tr>))}
                {!rows.length && <tr><td colSpan={12} className="empty" style={{ textAlign: "center", padding: 24 }}>Nenhum apontamento com esses filtros</td></tr>}
              </tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
            {rows.length} de {A.length} · status, categoria e RAS pela regra do dataset PBI "[PRD] Dashboard Apontamentos de Riscos" · hoje {fmtD(hoje)}</div>
        </div>
      </>}
      {sel && <Modal title={`${sel.id} · ${sel.titulo}`} sub={`${sel.origem} · ${sel.criticidade} · ${sel.area}`} onClose={() => setSel(null)}
        foot={<>
          <button className="btn btn-ghost" onClick={() => setSel(null)}>Fechar</button>
          <button className="btn btn-ghost" onClick={() => irPara("apontamentos", { item_id: sel.item_id })}>Abrir no cadastro</button>
          {sel.status !== "Concluído" && <button className="btn btn-primary" onClick={() => irPara("encerramento", { item_id: sel.item_id })}>Dar baixa</button>}
        </>}>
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

const COR_PED = { "Avaliação pendente": "var(--c-err)", "Pendente aprovação": "var(--c-trt)", "Em deliberação comitê": "var(--c-slate)", "Aprovado": "var(--success)", "Reprovado": "var(--danger)" };
// ── Fila de pedidos de prazo (3.6) ──────────────────────────────────────────
function FilaExtensoes({ toast }) {
  const [st, reload] = useGrc("extensoes");
  const [gst] = useGrc("status");
  const VAZIO = { q: "", status: "", origem: "", crit: "", aprov: "", mes: "", repact: "", dire: "" };
  const [f, setF] = useState(VAZIO);
  const [vis, setVis] = useState("fila");
  const [sel, setSel] = useState(null);
  const [form, setForm] = useState({});
  const [erroExt, setErroExt] = useState(null);   // resposta do SharePoint quando a decisão não grava
  const [saving, setSaving] = useState(false);
  const P = st.data?.pedidos || [];
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const repG = p => p.repactuacoes >= 3 ? "3 ou mais" : String(p.repactuacoes || 0);
  const DIMS = { status: p => p.status, origem: p => p.origem, crit: p => p.criticidade, aprov: p => p.aprovador || "(vazio)",
    mes: p => (p.criado || "").slice(0, 7), repact: repG, dire: p => p.diretoria };
  const base = P.filter(p => !f.q || norm(`${p.extensao_id} ${p.apontamento} ${p.plano} ${p.titulo} ${p.area}`).includes(norm(f.q)));
  const by = k => cross(base, DIMS, f, k);
  const rows = by(null);
  const [parte, maisPed] = useParte(rows, JSON.stringify(f));
  const cnt = s => by("status").filter(p => p.status === s).length;
  const meses12 = useMemo(() => { const h = (st.data?.hoje || new Date().toISOString()).slice(0, 7); const y = +h.slice(0, 4), m = +h.slice(5, 7) - 1;
    return Array.from({ length: 12 }, (_, i) => { const d = new Date(y, m - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }); }, [st.data?.hoje]);
  // Gravar só com gravação ligada e com o dado já atualizado (nunca durante a atualização em segundo plano).
  const gravacao = !!gst.data?.gravacao && !st.refreshing && !st.loading;
  async function salvar(body) {
    setSaving(true); setErroExt(null);
    try {
      await grcPost(`extensoes/${sel.item_id}/decisao`, { etag: sel.etag, ...body });   // o cartão no canto mostra o progresso
      setSel(null); reload("salvo");
    } catch (e) { setErroExt(e.message || String(e)); }
    finally { setSaving(false); }
  }
  const avaliacaoAberta = sel && !sel.viabilidade && !sel.recomendacao && !["CORI", "COAUD", "Auto Aprovado"].includes(sel.aprovador);
  const decisaoAberta = sel && !sel.decisao;
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {st.data && (() => { const ST = st.data.status || [], pend = ST.slice(0, 3), n = P.filter(p => pend.includes(p.status)).length, COR = ["var(--c-err)", "var(--c-trt)", "var(--c-slate)", "var(--c-ok)", "var(--c-new)"];
        return <Faixa titulo={n ? `${n} pedido(s) esperando o GRC` : "Nenhum pedido esperando o GRC agora"} sub={n ? "Avaliação, aprovação ou deliberação do comitê. Clique numa situação para ver só esses pedidos." : "Abaixo, o histórico de todos os pedidos."}>
          <div className="fx-tiles">{ST.map((s, i) => <Bloco key={s} n={cnt(s)} l={s} cor={COR[i]} on={f.status === s} dim={!!f.status} onClick={() => set("status")(f.status === s ? "" : s)} />)}
            <Bloco n={by("status").length} l="Total" on={!f.status} dim={!!f.status} onClick={() => set("status")("")} /></div></Faixa>; })()}
      <div className="barra">
        <Abas rotulo="Visão" valor={vis} onChange={setVis} itens={[["fila", "Fila"], ["numeros", "Números"]]} />
        <input className="filter-input" style={{ flex: "0 1 320px" }} placeholder="Buscar GRCEX, GRCAP, GRCPL, título" value={f.q} onChange={e => set("q")(e.target.value)} />
      </div>
      <Chips f={f} labels={{ status: "Status", origem: "Origem", crit: "Criticidade", aprov: "Aprovador", mes: "Pedido em", repact: "Repactuações", dire: "Diretoria" }}
        onClear={k => set(k)("")} onClearAll={() => setF(p => ({ ...VAZIO, q: p.q }))} />
      {vis === "numeros" && st.data && <div className="grc-charts">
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
      {st.loading && !st.data ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> : <div className="fila">
        {parte.map(p => { const dias = p.prazo_atual && p.prazo_desejado ? Math.round((new Date(p.prazo_desejado) - new Date(p.prazo_atual)) / 864e5) : null;
          return <button key={p.item_id} type="button" className="fc" data-abrir onClick={() => { if (!livre()) return; setSel(p); setForm({}); setErroExt(null); }}>
            <div className="fc-h"><div><div className="fc-l"><span className="badge" style={{ color: COR_PED[p.status] || "var(--text-muted)", background: `color-mix(in srgb,${COR_PED[p.status] || "var(--text-muted)"} 11%,transparent)` }}>{p.status}</span>
              <span>{p.extensao_id} · {p.apontamento} · {p.plano}</span><span>{p.area}</span></div>
              <h5>{p.titulo}</h5><small className="fc-ds">{p.plano_descricao}</small></div>
              <div className="fc-pz"><span><small>Prazo atual</small><br />{fmtD(p.prazo_atual)}</span><span aria-hidden="true">→</span><span><small>Prazo desejado</small><br /><b>{fmtD(p.prazo_desejado)}</b></span>
                {dias != null && <span className="badge" style={{ color: "var(--primary)", background: "var(--primary-soft)" }}>{dias > 0 ? "+" : dias < 0 ? "−" : ""}{Math.abs(dias)} dias</span>}</div></div>
            <div className="fc-m"><span><em>Criticidade</em><span style={{ color: CRIT_COR[p.criticidade], fontWeight: 500 }}>{p.criticidade}</span></span><span><em>Origem</em>{p.origem}</span><span><em>Repactuações</em>{p.repactuacoes}</span>
              <span title="regra do pedido (REQ_EXT_PRAZO): prazo desejado × limite de autoaprovação"><em>RAS</em><span style={{ color: p.ras === "Acima da RAS" ? "var(--danger)" : "inherit" }}>{p.ras}</span></span><span><em>Aprovador</em>{p.aprovador || "—"}</span></div>
          </button>; })}
        {!rows.length && <div className="fc" style={{ textAlign: "center", cursor: "default", color: "var(--text-muted)" }}>Nenhum pedido com esses filtros</div>}
        {maisPed}
        <div style={{ padding: "0 6px", fontSize: 12, color: "var(--text-muted)" }}>{rows.length} de {P.length} pedidos · REQUISICAO_DE_PRAZOS ao vivo</div>
      </div>}
      {sel && <Modal fixo oculto={saving} title={`${sel.extensao_id} · ${sel.apontamento} · ${sel.plano}`} sub={`${sel.status} · ${sel.origem} · ${sel.criticidade} · ${sel.area}`}
        onClose={() => setSel(null)}
        foot={<>
          {!gst.data?.gravacao ? <span style={{ fontSize: 12, color: "var(--text-muted)", marginRight: "auto" }}>Modo leitura: a decisão continua no Power App de gestão de prazos até a troca para este app.</span>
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
        {erroExt && <div className="alert alert-warn" style={{ marginTop: 12, fontSize: 12.5 }}><strong>Não gravou:</strong> {erroExt}</div>}
      </Modal>}
    </>
  );
}

// ── Matriz de riscos (3.9) ──────────────────────────────────────────────────
const MATRIZ = { "Baixa": ["Baixo", "Baixo", "Médio", "Médio"], "Média": ["Baixo", "Baixo", "Médio", "Alto"],
  "Alta": ["Baixo", "Médio", "Alto", "Crítico"], "Muito Alta": ["Baixo", "Médio", "Alto", "Crítico"] };

// Tabelas "Relação de Riscos / Processos / Controles" do relatório da Matriz no Power BI.
// Seguem os mesmos filtros da matriz (e a célula ou indicador clicado, se houver).
function RelacaoMatriz({ riscos, titulo, cad, aba, setAba }) {
  const [q, setQ] = useState("");
  const cR = useMemo(() => Object.fromEntries((cad?.riscos || []).map(r => [r.item_id, r])), [cad]);
  const cP = useMemo(() => Object.fromEntries((cad?.processos || []).map(p => [p.item_id, p])), [cad]);
  const cC = useMemo(() => Object.fromEntries((cad?.controles || []).map(c => [c.item_id, c])), [cad]);
  const ids = k => [...new Set(riscos.flatMap(r => (cR[r.item_id] || {})[k] || []))];
  const procs = ids("processo_ids").map(i => cP[i]).filter(Boolean).sort((a, b) => (a.codigo || "").localeCompare(b.codigo || ""));
  const ctrls = ids("controle_ids").map(i => cC[i]).filter(Boolean).sort((a, b) => (a.codigo || "").localeCompare(b.codigo || "", "pt", { numeric: true }));
  const cod = (lst, m) => (lst || []).map(i => (m[i] || {}).codigo).filter(Boolean).join(", ");
  const bate = o => !q || norm(Object.values(o).filter(v => typeof v === "string").join(" ")).includes(norm(q));
  const G = g => <span style={{ color: GRAU_COR[g] || "inherit", fontWeight: 600 }}>{g || "—"}</span>;
  const ABAS = [["riscos", "Riscos", riscos.length], ["processos", "Processos", procs.length], ["controles", "Controles", ctrls.length]];
  const csv = () => {
    const linhas = aba === "riscos" ? [["Risco", "Título", "Processos", "Controles", "Prob. inerente", "Impacto inerente", "Grau inerente", "Prob. residual", "Impacto residual", "Grau residual", "Subcategoria", "Categoria"],
      ...riscos.map(r => [r.id, r.titulo, cod((cR[r.item_id] || {}).processo_ids, cP), cod((cR[r.item_id] || {}).controle_ids, cC), r.prob_inerente, r.impacto_inerente, r.grau_inerente, r.prob_residual, r.impacto_residual, r.grau_residual, r.subcategoria, r.categoria])]
      : aba === "processos" ? [["Diretoria", "Área", "Macroprocesso", "Processo", "Nome", "Descrição"], ...procs.map(p => [p.diretoria, p.area, p.macro, p.codigo, p.processo, p.descricao])]
      : [["Controle", "Título", "Descrição", "Efetividade", "Frequência", "Tipologia", "Operacionalização", "Objetivo", "Controle-chave", "Normativo"],
        ...ctrls.map(c => [c.codigo, c.titulo, c.descricao, c.efetividade, c.frequencia, c.tipologia, c.operacionalizacao, c.objetivo, c.chave ? "Sim" : "Não", c.reg_id])];
    const txt = "\ufeff" + linhas.map(l => l.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv" })); a.download = `matriz_${aba}.csv`; a.click();
  };
  return (
    <div className="table-card" style={{ marginTop: 16 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 13px", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
        <strong style={{ marginRight: 6 }}>Relação</strong>
        {ABAS.map(([k, l, n]) => <button key={k} className={`btn btn-sm ${aba === k ? "btn-primary" : "btn-ghost"}`} onClick={() => setAba(k)}>{l} ({n})</button>)}
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{titulo ? `de: ${titulo}` : "seguindo os filtros acima"}</span>
        <span style={{ flex: 1 }} />
        <input className="filter-input" placeholder="Buscar nesta tabela" value={q} onChange={e => setQ(e.target.value)} style={{ width: 200 }} />
        <button className="btn btn-ghost btn-sm" onClick={csv}>Baixar CSV</button>
      </div>
      {!cad && aba !== "riscos" ? <div className="loading" style={{ padding: 24 }}><div className="spinner" /></div> :
      <div style={{ overflow: "auto", maxHeight: "60vh" }}>
        {aba === "riscos" && <table className="grc-t"><thead className="sticky"><tr><th>Risco</th><th>Título</th><th>Processos</th><th>Controles</th>
          <th>Inerente (P × I)</th><th>Grau inerente</th><th>Residual (P × I)</th><th>Grau residual</th><th>Subcategoria</th><th>Categoria</th></tr></thead>
          <tbody>{riscos.filter(bate).map(r => { const c = cR[r.item_id] || {};
            return <tr key={r.item_id || r.id}><td className="cell-mono">{r.id}</td><td className="w"><div className="clip" title={r.titulo}>{r.titulo}</div></td>
              <td className="cell-mono" style={{ fontSize: 11 }}>{cod(c.processo_ids, cP) || "—"}</td><td className="cell-mono" style={{ fontSize: 11 }}>{cod(c.controle_ids, cC) || "—"}</td>
              <td style={{ fontSize: 12 }}>{r.prob_inerente} × {r.impacto_inerente}</td><td>{G(r.grau_inerente)}</td>
              <td style={{ fontSize: 12 }}>{r.prob_residual} × {r.impacto_residual}</td><td>{G(r.grau_residual)}</td>
              <td style={{ fontSize: 12 }}>{r.subcategoria}</td><td style={{ fontSize: 12 }}>{r.categoria}</td></tr>; })}</tbody></table>}
        {aba === "processos" && <table className="grc-t"><thead className="sticky"><tr><th>Diretoria</th><th>Área</th><th>Macroprocesso</th><th>Processo</th><th>Nome</th><th>Descrição</th></tr></thead>
          <tbody>{procs.filter(bate).map(p => <tr key={p.item_id}><td style={{ fontSize: 12 }}>{p.diretoria}</td><td style={{ fontSize: 12 }}>{p.area}</td><td style={{ fontSize: 12 }}>{p.macro}</td>
            <td className="cell-mono">{p.codigo}</td><td style={{ fontSize: 12 }}>{p.processo}</td><td className="w"><div className="clip" title={p.descricao}>{p.descricao}</div></td></tr>)}
            {!procs.length && <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: 16 }}>Nenhum processo relacionado</td></tr>}</tbody></table>}
        {aba === "controles" && <table className="grc-t"><thead className="sticky"><tr><th>Controle</th><th>Título</th><th>Descrição</th><th>Efetividade</th><th>Frequência</th><th>Tipologia</th><th>Operacionalização</th><th>Objetivo</th><th>Chave</th><th>Normativo</th></tr></thead>
          <tbody>{ctrls.filter(bate).map(c => <tr key={c.item_id}><td className="cell-mono">{c.codigo}</td><td style={{ fontSize: 12 }}>{c.titulo}</td>
            <td className="w"><div className="clip" title={c.descricao}>{c.descricao}</div></td><td>{c.efetividade || "—"}</td><td style={{ fontSize: 12 }}>{c.frequencia}</td>
            <td style={{ fontSize: 12 }}>{c.tipologia}</td><td style={{ fontSize: 12 }}>{c.operacionalizacao}</td><td className="w"><div className="clip" title={c.objetivo}>{c.objetivo}</div></td>
            <td>{c.chave ? "Sim" : "Não"}</td><td className="cell-mono" style={{ fontSize: 11 }}>{c.reg_id || "—"}</td></tr>)}
            {!ctrls.length && <tr><td colSpan={10} style={{ textAlign: "center", color: "var(--text-muted)", padding: 16 }}>Nenhum controle relacionado</td></tr>}</tbody></table>}
      </div>}
    </div>
  );
}

// ── Ficha do risco: a cadeia inteira de um risco, só leitura ─────────────────
// Processo → risco → controles → apontamentos em aberto → planos, com as situações oficiais
// (as mesmas do Painel). Responde "por que este risco continua neste grau e o que está sendo feito".
const NIVEL_G = { "Baixo": 1, "Médio": 2, "Alto": 3, "Crítico": 4 };
const ehNeutro = p => /neutro/i.test(p?.codigo || "") || /sem processo/i.test(p?.processo || "");
const COR_ST_PL = { "Em atraso": "var(--danger)", "Prazo replanejado": "var(--c-err)", "Concluído": "var(--success)", "Em andamento": "var(--c-trt)" };
function FichaRisco({ itemId, cad, painel, onClose }) {
  const ref = React.useRef(null);
  useEffect(() => {
    const volta = document.activeElement;
    ref.current?.focus();
    const eu = {}; PILHA.push(eu);                       // Esc fecha só a janela de cima
    const f = e => { if (e.key === "Escape" && PILHA[PILHA.length - 1] === eu) { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", f);
    return () => { window.removeEventListener("keydown", f); PILHA.splice(PILHA.indexOf(eu), 1); volta?.focus?.(); };
  }, []);
  const r = (cad?.riscos || []).find(x => x.item_id === String(itemId));
  const corpo = () => {
    if (!cad || !painel) return <div className="ag-skel" role="status" aria-label="Carregando">{[90, 70, 80, 60].map((w, i) => <i key={i} style={{ width: w + "%" }} />)}</div>;
    if (!r) return <div className="nota">Risco não encontrado no cadastro.</div>;
    const P = (cad.processos || []).filter(p => (r.processo_ids || []).includes(p.item_id));
    const procs = P.filter(p => !ehNeutro(p));
    const C = (cad.controles || []).filter(c => (r.controle_ids || []).includes(c.item_id));
    const A = (painel.apontamentos || []).filter(a => (a.risco_ids || []).includes(r.item_id) && a.status !== "Concluído");
    const pls = A.flatMap(a => (a.planos || []).filter(p => p.status !== "Cancelado"));
    const andamento = pls.filter(p => p.status !== "Concluído"), conc = pls.length - andamento.length;
    const atraso = andamento.filter(p => p.status === "Em atraso").length;
    const fracos = C.filter(c => ["Parcialmente efetivo", "Inefetivo", "Inexistente"].includes(c.efetividade));
    const gi = r.grau_inerente, gr = r.grau_residual, h0 = (r.historico || [])[0];
    const frase = [
      NIVEL_G[gr] < NIVEL_G[gi] ? `Residual ${gr}, abaixo do inerente (${gi})` : gi === "Baixo" ? `Residual ${gr}; o inerente já era Baixo` : `Residual ${gr || "—"}, igual ao inerente`,
      C.length ? `${C.length} controle${C.length > 1 ? "s" : ""}${fracos.length ? ` (${fracos.map(c => c.efetividade.toLowerCase()).join(", ")})` : ""}` : "nenhum controle ligado",
      A.length ? `${A.length} apontamento${A.length > 1 ? "s" : ""} em aberto${andamento.length ? `, ${andamento.length} plano${andamento.length > 1 ? "s" : ""} em andamento` : ""}${atraso ? `, ${atraso} em atraso` : ""}${conc ? `, ${conc} concluído${conc > 1 ? "s" : ""}` : ""}` : "nenhum apontamento em aberto",
    ].join(" · ");
    const G = g => <b style={{ color: GRAU_COR[g] || "inherit" }}>{g || "—"}</b>;
    const Sec = ({ t, n, children }) => <section className="fr-sec"><h3>{t}{n != null && <span>{n}</span>}</h3>{children}</section>;
    return <>
      <p className="fr-frase">{frase}.</p>
      <Sec t="Processos" n={procs.length}>
        {procs.length ? procs.map(p => <div key={p.item_id} className="fr-lin"><code>{p.codigo}</code><span>{p.processo}</span><em>{p.area}</em></div>)
          : <div className="fr-vazio">Sem processo associado.</div>}
      </Sec>
      <Sec t="Controles" n={C.length}>
        {C.length ? C.map(c => <div key={c.item_id} className="fr-lin"><code>{c.codigo}</code><span>{c.titulo}{c.chave && <i className="fr-tag">chave</i>}</span>
          <em style={{ color: c.efetividade === "Efetivo" ? "var(--success)" : c.efetividade ? "var(--c-err)" : undefined }}>{c.efetividade || "sem efetividade"}</em></div>)
          : <div className="fr-vazio">Nenhum controle ligado: o residual fica igual ao inerente.</div>}
      </Sec>
      <Sec t="Apontamentos em aberto" n={A.length}>
        {A.length ? A.map(a => <div key={a.item_id} className="fr-ap">
          <div className="fr-lin"><a href="#" onClick={e => { e.preventDefault(); onClose(); window.GrcIr && window.GrcIr("apontamentos", { item_id: String(a.item_id) }); }}><code>{a.id}</code></a>
            <span>{a.titulo}</span><em style={{ color: a.status === "Em atraso" ? "var(--danger)" : undefined }}>{a.criticidade} · {a.status}</em></div>
          {(a.planos || []).filter(p => p.status !== "Cancelado").map(p => <div key={p.id} className="fr-pl"><code>{p.id}</code>
            {p.assumido ? <span>Risco assumido · {p.status === "Em atraso" ? <b style={{ color: "var(--danger)" }}>renovação vencida em {fmtD(p.prazo_vigente)}</b> : <>renovar até {fmtD(p.prazo_vigente)}</>}</span>
              : <span><b style={{ color: COR_ST_PL[p.status] }}>{p.status}</b> · prazo {fmtD(p.prazo_vigente)}{p.repactuacoes ? ` · ${p.repactuacoes} prorrogaç${p.repactuacoes > 1 ? "ões" : "ão"}` : ""}</span>}</div>)}
          {!(a.planos || []).some(p => p.status !== "Cancelado") && <div className="fr-pl"><span>{a.categoria === "Pendente de Plano de Ação" ? "Dentro do prazo para cadastrar o plano" : "Sem plano de ação"}</span></div>}
        </div>) : <div className="fr-vazio">Nenhum apontamento em aberto.</div>}
      </Sec>
    </>;
  };
  return ReactDOM.createPortal(
    <div className="overlay sheet-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet fr" role="dialog" aria-modal="true" aria-label={r ? `${r.codigo} · ${r.titulo}` : "Ficha do risco"} tabIndex={-1} ref={ref}>
        <div className="sh-head">
          <div className="sh-top"><div className="sh-eyebrow">{r ? [r.r0, r.r1].filter(Boolean).join(" · ") : "Ficha do risco"}</div>
            <button className="sh-x" onClick={onClose} aria-label="Fechar">✕</button></div>
          {r && <><div className="sh-title" style={{ fontSize: 20 }}>{r.codigo} · {r.titulo}</div>
            <div className="fr-graus">Inerente <b style={{ color: GRAU_COR[r.grau_inerente] }}>{r.grau_inerente || "—"}</b><span>→</span>Residual <b style={{ color: GRAU_COR[r.grau_residual] }}>{r.grau_residual || "—"}</b>
              <em>{r.data_assessment ? `reavaliado em ${fmtD(r.data_assessment)}${(r.historico || [])[0]?.responsavel ? " por " + r.historico[0].responsavel.split("@")[0] : ""}` : "nunca reavaliado"}</em></div></>}
        </div>
        <div className="sh-body">{corpo()}
          {r && <div style={{ marginTop: 18 }}><button className="btn btn-ghost btn-sm" onClick={() => { onClose(); window.GrcIr && window.GrcIr("riscos", { item_id: r.item_id }); }}>Abrir no cadastro de riscos</button></div>}
        </div>
      </div>
    </div>, document.body);
}

// ── Mapa dos R1: lista que expande até os riscos ─────────────────────────────
// Sem nota inventada: ordem pelo pior grau (Crítico, Alto, Médio) e pelos atrasos.
function MapaR1({ riscos, painel, onRisco }) {
  const [tipo, setTipo] = useState("residual");
  const [aberto, setAberto] = useState(null);
  const [q, setQ] = useState("");
  const atrasoPorRisco = useMemo(() => {
    const m = {};
    (painel?.apontamentos || []).forEach(a => { if (a.status === "Em atraso") (a.risco_ids || []).forEach(r => m[r] = (m[r] || 0) + 1); });
    return m;
  }, [painel]);
  const ORD = ["Crítico", "Alto", "Médio", "Baixo"], ESC = [...ORD].reverse(); // ORD ordena a lista (pior primeiro); ESC desenha a barra
  const linhas = useMemo(() => {
    const by = {};
    riscos.forEach(r => {
      const k = r.subcategoria || "(sem R1)";
      const x = by[k] || (by[k] = { r1: k, r0: new Set(), g: {}, aps: 0, atraso: 0, itens: [] });
      const g = r["grau_" + tipo] || "—";
      x.r0.add(r.categoria); x.g[g] = (x.g[g] || 0) + 1; x.aps += r.apontamentos_abertos || 0; x.atraso += atrasoPorRisco[r.item_id] || 0; x.itens.push(r);
    });
    const peso = x => ORD.map(g => x.g[g] || 0);
    return Object.values(by).map(x => ({ ...x, r0: [...x.r0].filter(Boolean).join(" / "), n: x.itens.length,
      itens: x.itens.sort((a, b) => (NIVEL_G[b["grau_" + tipo]] || 0) - (NIVEL_G[a["grau_" + tipo]] || 0) || (b.apontamentos_abertos || 0) - (a.apontamentos_abertos || 0)) }))
      .sort((a, b) => { const pa = peso(a), pb = peso(b); for (let i = 0; i < 3; i++) if (pb[i] !== pa[i]) return pb[i] - pa[i]; return b.atraso - a.atraso || b.aps - a.aps || b.n - a.n; });
  }, [riscos, tipo, atrasoPorRisco]);
  const vis = linhas.filter(x => !q || norm(x.r1 + " " + x.r0 + " " + x.itens.map(r => r.id + " " + r.titulo).join(" ")).includes(norm(q)));
  return (
    <div className="table-card r1m">
      <div className="r1m-top">
        <input className="filter-input" placeholder="Buscar R1 ou risco" value={q} onChange={e => setQ(e.target.value)} />
        <div className="r1m-seg" role="group" aria-label="Grau">{["residual", "inerente"].map(t => <button key={t} className={tipo === t ? "on" : ""} aria-pressed={tipo === t} onClick={() => setTipo(t)}>{t === "residual" ? "Residual" : "Inerente"}</button>)}</div>
        <span className="r1m-leg">{ESC.map(g => <span key={g}><i style={{ background: GRAU_COR[g] }} />{g}</span>)}</span>
      </div>
      {vis.map(x => {
        const on = aberto === x.r1;
        return <div key={x.r1} className={`r1m-row${on ? " on" : ""}`}>
          <button className="r1m-head" aria-expanded={on} onClick={() => setAberto(on ? null : x.r1)}>
            <span className="r1m-chev" aria-hidden="true">›</span>
            <span className="r1m-nome"><b>{x.r1.replace(/^\((Top-\d+)\)\s*/, "")}</b>{/^\(Top-\d+\)/.test(x.r1) && <em>{x.r1.match(/^\((Top-\d+)\)/)[1]}</em>}<small>{x.r0}</small></span>
            <span className="r1m-bar" aria-label={ESC.filter(g => x.g[g]).map(g => `${x.g[g]} ${g}`).join(", ")}>{ESC.map(g => x.g[g] ? <i key={g} style={{ flex: x.g[g], background: GRAU_COR[g] }} /> : null)}</span>
            <span className="r1m-num">{x.n} risco{x.n > 1 ? "s" : ""}</span>
            <span className="r1m-sig">{x.aps > 0 && <span>{x.aps} apont.</span>}{x.atraso > 0 && <span className="r">{x.atraso} apont. em atraso</span>}</span>
          </button>
          {on && <div className="r1m-itens">{x.itens.map(r => <button key={r.item_id} className="r1m-it" onClick={() => onRisco(r.item_id)}>
            <code>{r.id}</code><span className="t">{r.titulo}</span>
            <span className="g"><b style={{ color: GRAU_COR[r.grau_inerente] }}>{r.grau_inerente || "—"}</b> → <b style={{ color: GRAU_COR[r.grau_residual] }}>{r.grau_residual || "—"}</b></span>
            <span className="m">{r.controles} ctrl{r.apontamentos_abertos ? ` · ${r.apontamentos_abertos} apont.` : ""}{atrasoPorRisco[r.item_id] ? <b className="r"> · {atrasoPorRisco[r.item_id]} apont. em atraso</b> : ""}</span>
          </button>)}</div>}
        </div>;
      })}
      {!vis.length && <div className="fr-vazio" style={{ padding: 20 }}>Nada encontrado.</div>}
    </div>);
}

function MatrizRiscos({ toast }) {
  const [st, reload] = useGrc("matriz");
  const VZ = { cat: "", gi: "", gr: "", fonte: "", ctrl: "", aps: "", sub: "" };
  const [f, setF] = useState(VZ);
  const [xf, setXf] = useState({ dire: "", area: "", semproc: "", top5: "" });
  const [cad] = useGrc("cadastros");          // para as tabelas completas (processos e controles relacionados)
  const [pn] = useGrc("painel");              // situações oficiais de apontamentos e planos (ficha e mapa dos R1)
  const [vis, setVis] = useState("matriz");
  const [camada, setCamada] = useState(() => localStorage.getItem("grc_matriz_camada") === "1");   // desligada por padrão
  const [ficha, setFicha] = useState(null);
  const ligarCamada = v => { setCamada(v); localStorage.setItem("grc_matriz_camada", v ? "1" : "0"); };
  const [aba, setAba] = useState("riscos");
  const [ano, setAno] = useState(String(new Date().getFullYear() - 1));
  const [cel, setCel] = useState(null);
  const [lista, setLista] = useState(null);
  const ctrlG = r => r.controles >= 3 ? "3 ou mais" : String(r.controles || 0);
  const DIMS = { cat: r => r.categoria, gi: r => r.grau_inerente || "(sem grau)", gr: r => r.grau_residual || "(sem grau)", fonte: r => r.fonte === "cadastro" ? "Cadastro (nunca reavaliado)" : "Último assessment",
    ctrl: ctrlG, aps: r => r.apontamentos_abertos > 0 ? "Com apontamento aberto" : "Sem apontamento aberto", sub: r => r.subcategoria };
  const ALL = (st.data?.riscos || []).filter(r => (!xf.dire || (r.diretorias || []).includes(xf.dire)) && (!xf.area || (r.areas || []).includes(xf.area))
    && (!xf.semproc || (xf.semproc === "Sim") === !r.processos)
    && (!xf.top5 || (r.subcategoria || "").replace("(Top-5) ", "") === xf.top5));
  const D = st.data || {};
  const P = D.processos || [];
  const avAno = P.filter(p => p.modificado && p.modificado.slice(0, 4) === ano);
  const estoque = P.filter(p => p.modificado && p.modificado.slice(0, 4) <= ano);
  const anos = [...new Set(P.map(p => (p.modificado || "").slice(0, 4)).filter(Boolean))].sort().reverse();
  const evo = D.evolucao || [];
  const evoL = (keys) => evo.map(e => ({ k: e.periodo, n: keys.reduce((s, [k]) => s + (e[k] || 0), 0), v: Object.fromEntries(keys.map(([k, l]) => [l, e[k] || 0])) }));
  const GR_EVO = [["riscos_baixo", "Baixo"], ["riscos_medio", "Médio"], ["riscos_alto", "Alto"], ["riscos_critico", "Crítico"]];
  const AP_EVO = [["ap_concluidos", "Concluídos"], ["ap_em_curso", "Em curso"]];
  const SH = D.status_hist || {};
  const shSeries = [...new Set(Object.values(SH).flatMap(o => Object.keys(o)))];
  const SH_COR = { "Concluído": "var(--success)", "Em andamento": "var(--c-trt)", "Em atraso": "var(--danger)", "Prazo reagendado": "var(--c-err)", "Prazo replanejado": "var(--c-err)" };
  const noop = () => {};
  const by = k => cross(ALL, DIMS, f, k);
  const R = by(null);
  const pick = k => v => { setF(p => ({ ...p, [k]: v })); setLista(null); };
  const setCat = pick("cat"), cat = f.cat;
  const probs = st.data?.probs || [], imps = st.data?.impactos || [];
  // As duas matrizes lado a lado (como no PBI): inerente = antes dos controles; residual = depois.
  const TIPOS = [["inerente", "Matriz inerente", "antes dos controles"], ["residual", "Matriz residual", "depois dos controles"]];
  const conta = (t, p, i) => R.filter(r => r["prob_" + t] === p && r["impacto_" + t] === i);
  const foraMatriz = R.filter(r => TIPOS.some(([t]) => !probs.includes(r["prob_" + t]) || !imps.includes(r["impacto_" + t])));
  const NIV = { "Baixo": 1, "Médio": 2, "Alto": 3, "Crítico": 4 };
  const reduziu = R.filter(r => NIV[r.grau_residual] && NIV[r.grau_inerente] && NIV[r.grau_residual] < NIV[r.grau_inerente]);
  const cob = [
    ["Riscos sem controle", R.filter(r => !r.controles)],
    ["Nunca reavaliados (valor do cadastro)", R.filter(r => r.fonte === "cadastro")],
    ["Residual Alto/Crítico com apontamento aberto", R.filter(r => ["Alto", "Crítico"].includes(r.grau_residual) && r.apontamentos_abertos > 0)],
    ["Riscos sem processo", R.filter(r => !r.processos)],
    ["Controles reduziram o grau (residual < inerente)", reduziu],
    ["Residual igual ao inerente", R.filter(r => NIV[r.grau_residual] && r.grau_residual === r.grau_inerente)],
  ];
  const maisAltos = [...R].sort((a, b) => (NIV[b.grau_residual] || 0) - (NIV[a.grau_residual] || 0) || (NIV[b.grau_inerente] || 0) - (NIV[a.grau_inerente] || 0) || b.apontamentos_abertos - a.apontamentos_abertos).slice(0, 8);
  const sel = lista || (cel ? { titulo: `${cel[0] === "inerente" ? "Inerente" : "Residual"}: ${cel[1]} × ${cel[2]}`, itens: conta(cel[0], cel[1], cel[2]) } : null);
  const Heat = ([t, titulo, sub]) => (
    <div key={t} className="table-card" style={{ padding: 16 }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>{titulo} <span style={{ fontWeight: 400, fontSize: 12, color: "var(--text-muted)" }}>· {sub}</span></div>
      <div style={{ display: "grid", gridTemplateColumns: `96px repeat(${imps.length}, 1fr)`, gap: 8 }}>
        {[...probs].reverse().map(p => (
          <React.Fragment key={p}>
            <div style={{ fontSize: 12, display: "flex", alignItems: "center", color: "var(--text-muted)" }}>{p}</div>
            {imps.map((i, ix) => {
              const its = conta(t, p, i), n = its.length, g = (MATRIZ[p] || [])[ix];
              const na = camada ? its.reduce((s, r) => s + (r.apontamentos_abertos || 0), 0) : 0;
              const on = cel && cel[0] === t && cel[1] === p && cel[2] === i;
              return <button key={i} className={`ag-heat${n ? "" : " zero"}${on ? " on" : ""}`} title={`${titulo} · ${p} × ${i}: ${n} riscos · clique para listar`} onClick={() => { setCel(on ? null : [t, p, i]); setLista(null); }}
                style={{ "--h": GRAU_COR[g] || "var(--c-neutral)" }}>
                <b>{n}</b><span>{g}</span>{na > 0 && <em className="ag-heat-ap" aria-label={`${na} apontamentos abertos`}>{na}</em>}</button>;
            })}
          </React.Fragment>))}
        <div />
        {imps.map(i => <div key={i} style={{ fontSize: 12, textAlign: "center", color: "var(--text-muted)" }}>{i}</div>)}
      </div>
      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8 }}>Linhas: probabilidade · colunas: impacto</div>
    </div>);
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", marginBottom: 14, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{R.length} riscos · valor vigente = último assessment; sem assessment, o cadastro</span>
      </div>
      {D.totais && <div className="kpi-grid">
        <Kpi label="Processos mapeados" val={D.totais.processos} cls="c-slate" />
        <Kpi label="Riscos mapeados" val={D.totais.riscos} cls="c-indigo" />
        <Kpi label="Controles mapeados" val={D.totais.controles} cls="c-blue" />
      </div>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
        <Filtros ativos={[xf.dire, xf.area, xf.semproc, xf.top5, f.sub, f.cat].filter(Boolean).length}><Sel label="Diretoria (via processo)" value={xf.dire} onChange={v => setXf(p => ({ ...p, dire: v }))} options={uniq((D.riscos || []).flatMap(r => r.diretorias || []))} />
        <Sel label="Área (via processo)" value={xf.area} onChange={v => setXf(p => ({ ...p, area: v }))} options={uniq((D.riscos || []).flatMap(r => r.areas || []))} />
        <Sel label="Top 5 Risks" value={xf.top5} onChange={v => setXf(p => ({ ...p, top5: v }))}
          options={uniq((D.riscos || []).map(r => r.subcategoria || "").filter(x => x.startsWith("(Top-5) ")).map(x => x.replace("(Top-5) ", "")))} />
        <Sel label="Subcategoria (R1)" value={f.sub} onChange={pick("sub")} options={uniq(by("sub").map(r => r.subcategoria))} />
        <Sel label="Categoria (R0)" value={f.cat} onChange={pick("cat")} options={uniq(by("cat").map(r => r.categoria))} />
        <Sel label="Sem processos?" value={xf.semproc} onChange={v => setXf(p => ({ ...p, semproc: v }))} options={["Sim", "Não"]} />
        {(xf.dire || xf.area || xf.semproc || xf.top5) && <button className="btn btn-ghost btn-sm" onClick={() => setXf({ dire: "", area: "", semproc: "", top5: "" })}>Limpar filtros</button>}</Filtros>
      </div>
      <Chips f={f} labels={{ cat: "Categoria", gi: "Grau inerente", gr: "Grau residual", fonte: "Fonte", ctrl: "Controles", aps: "Apontamentos", sub: "Subcategoria" }}
        onClear={k => pick(k)("")} onClearAll={() => { setF(VZ); setCel(null); setLista(null); }} />
      <div className="mz-vis">
        <div className="ab" role="group" aria-label="Visão">{[["matriz", "Matriz"], ["r1", "Mapa dos R1"], ["evo", "Evolução"]].map(([k, l]) =>
          <button key={k} aria-pressed={vis === k} className={vis === k ? "on" : ""} onClick={() => setVis(k)}>{l}</button>)}</div>
        {vis === "matriz" && <label className="mz-tog"><input type="checkbox" checked={camada} onChange={e => ligarCamada(e.target.checked)} /><i aria-hidden="true" />Apontamentos abertos na matriz</label>}
      </div>
      {vis === "r1" && st.data && <MapaR1 riscos={R} painel={pn.data} onRisco={setFicha} />}
      {ficha && <FichaRisco itemId={ficha} cad={cad.data} painel={pn.data} onClose={() => setFicha(null)} />}
      {vis === "matriz" && <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(380px,100%), 1fr))", gap: 14, marginBottom: 14 }}>
        {TIPOS.map(Heat)}
      </div>
      <div className="dupla igual">
        <div style={{ minWidth: 0 }}>
        <Distribuicoes id="matriz" itens={[
          ["cat", "Categoria", <BarList title="Categoria (R0)" data={contar(by("cat"), DIMS.cat)} sel={f.cat} onPick={pick("cat")} />, f.cat],
          ["gi", "Inerente", <BarList title="Grau inerente" data={contar(by("gi"), DIMS.gi, ["Crítico", "Alto", "Médio", "Baixo"])} sel={f.gi} onPick={pick("gi")}
          cor={k => GRAU_COR[k] || "var(--text-subtle)"} />, f.gi],
          ["gr", "Residual", <BarList title="Grau residual" data={contar(by("gr"), DIMS.gr, ["Crítico", "Alto", "Médio", "Baixo"])} sel={f.gr} onPick={pick("gr")}
          cor={k => GRAU_COR[k] || "var(--text-subtle)"} />, f.gr],
          ["ctrl", "Controles", <BarList title="Controles por risco" data={contar(by("ctrl"), ctrlG, ["0", "1", "2", "3 ou mais"])} sel={f.ctrl} onPick={pick("ctrl")}
          cor={k => k === "0" ? "var(--danger)" : "var(--primary)"} />, f.ctrl],
          ["fonte", "Fonte", <BarList title="Fonte do valor vigente" data={contar(by("fonte"), DIMS.fonte)} sel={f.fonte} onPick={pick("fonte")}
          cor={k => k.startsWith("Cadastro") ? "var(--warning)" : "var(--primary)"} />, f.fonte],
          ["aps", "Apontamentos", <BarList title="Apontamentos abertos" data={contar(by("aps"), DIMS.aps)} sel={f.aps} onPick={pick("aps")}
          cor={k => k.startsWith("Com") ? "var(--danger)" : "var(--primary)"} />, f.aps],
        ]} />
        <div className="table-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Valor vigente = último assessment; sem assessment, o cadastro.
            {foraMatriz.length > 0 && <> · <a href="#" onClick={e => { e.preventDefault(); setLista({ titulo: "Fora da matriz (valores vazios ou fora da tabela)", itens: foraMatriz }); setCel(null); }}>{foraMatriz.length} fora da matriz</a></>}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 14 }}>
            {cob.map(([l, it]) => <div key={l} className="kpi-card c-slate" style={{ cursor: "pointer" }} {...tecla(() => { setLista({ titulo: l, itens: it }); setCel(null); })} onClick={() => { setLista({ titulo: l, itens: it }); setCel(null); }}>
              <div className="kpi-label">{l}</div><div className="kpi-val">{it.length}</div></div>)}
          </div>
        </div>
        </div>
        <Faixa titulo={sel ? `${sel.titulo} · ${sel.itens.length}` : "Riscos com maior grau residual"} sub={sel ? "Clique num risco para ver a ficha" : "Clique numa célula da matriz ou num indicador para trocar esta lista"}
          acao={sel && <button className="btn btn-ghost btn-sm" onClick={() => { setCel(null); setLista(null); }}>Limpar</button>}>
          <div style={{ overflow: "auto", maxHeight: "60vh" }}>
            {st.data && <table className="grc-t"><thead><tr><th>Risco</th><th>Título</th><th>Inerente → Residual</th><th>Ctrl</th><th>Apont.</th></tr></thead>
              <tbody>{(sel ? sel.itens : maisAltos).map(r => <tr key={r.id} onClick={() => setFicha(r.item_id)} tabIndex={0} onKeyDown={e => { if (e.key === "Enter") setFicha(r.item_id); }} style={{ cursor: "pointer" }} title="Abrir a ficha do risco"><td className="cell-mono">{r.id}</td>
                <td className="w">{r.titulo}<div className="cell-sub">{r.categoria}{r.data_assessment ? ` · avaliado em ${fmtD(r.data_assessment)}` : " · cadastro"}</div></td>
                <td style={{ whiteSpace: "nowrap" }}><span style={{ color: GRAU_COR[r.grau_inerente] || "inherit", fontWeight: 600 }}>{r.grau_inerente || "—"}</span>
                  {" → "}<span style={{ color: GRAU_COR[r.grau_residual] || "inherit", fontWeight: 600 }}>{r.grau_residual || "—"}</span></td>
                <td className="cell-mono">{r.controles}</td><td className="cell-mono">{r.apontamentos_abertos}</td></tr>)}
                {!(sel ? sel.itens : maisAltos).length && <tr><td colSpan={5}>Nenhum risco aqui</td></tr>}</tbody></table>}
          </div>
        </Faixa>
      </div>
      <RelacaoMatriz riscos={sel ? sel.itens : R} titulo={sel ? sel.titulo : null} cad={cad.data} aba={aba} setAba={setAba} />
      </>}
      {vis === "evo" && D.processos && <>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", margin: "18px 0 10px", flexWrap: "wrap" }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginRight: 8 }}>Processos avaliados</div>
          <Sel label="Ciclo" value={ano} onChange={setAno} options={anos} all="—" />
          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Como no PBI: "avaliado no ciclo" = processo alterado pela última vez naquele ano (coluna Modificado).</span>
        </div>
        <div className="kpi-grid">
          <Kpi label="Estoque de processos" val={P.length} cls="c-slate" />
          <Kpi label={`Avaliados em ${ano}`} val={avAno.length} cls="c-indigo" />
        </div>
        <div className="grc-charts" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
          <BarList title={`Processos avaliados por diretoria (ciclo ${ano})`} data={contar(avAno, p => p.diretoria)} onPick={noop} max={10} />
          <BarList title={`Processos por diretoria (estoque até ${ano})`} data={contar(estoque, p => p.diretoria)} onPick={noop} max={10} />
        </div>
        <div style={{ fontWeight: 600, fontSize: 13, margin: "8px 0 10px" }}>Evolução (estoque ao final de cada período)</div>
        <div className="grc-charts">
          <BarList title="Processos avaliados" sub="estoque" data={evo.map(e => ({ k: e.periodo, n: e.processos }))} onPick={noop} />
          <Empilhada title="Riscos mapeados por grau inerente" linhas={evoL(GR_EVO)} series={GR_EVO.map(x => x[1])} cor={s => GRAU_COR[s]} />
          <BarList title="Controles avaliados" sub="total" data={evo.map(e => ({ k: e.periodo, n: e.controles }))} onPick={noop} />
          <Empilhada title="Apontamentos" sub="concluídos e em curso" linhas={evoL(AP_EVO)} series={AP_EVO.map(x => x[1])}
            cor={s => s === "Concluídos" ? "var(--success)" : "var(--c-trt)"} />
          <Empilhada title="Status dos apontamentos em 31/dez" sub="2023 e 2024" pct
            linhas={Object.entries(SH).map(([k, v]) => ({ k, n: Object.values(v).reduce((a, b) => a + b, 0), v }))} series={shSeries} cor={s => SH_COR[s] || "var(--text-subtle)"} />
        </div>
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: -6, marginBottom: 10 }}>2023 e 2024 vêm da planilha de histórico do PBI (valores fixos); "hoje" é calculado ao vivo das listas.</div>
      </>}
    </>
  );
}

// ── Apontamentos & Planos (3.1, 3.2) ────────────────────────────────────────
const PESO = { "Baixo": 1, "Baixa": 1, "Médio": 2, "Média": 2, "Alto": 3, "Alta": 3, "Crítico": 4, "Crítica": 4 };
const GRAU_CRIT = { "Baixo": "Baixa", "Médio": "Média", "Alto": "Alta", "Crítico": "Crítica" };
const maisGrave = gs => gs.filter(g => PESO[g]).sort((a, b) => PESO[b] - PESO[a])[0];
const hojeISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

function validarAp(f, ref, edicao, tinhaRiscos, ini) {
  const e = [];
  if (edicao && ini && ini.fechado) return { erros: ["Apontamento encerrado não pode ser editado"], grave: null };
  [["origem", "Origem"], ["titulo", "Título"], ["descricao", "Descrição"], ["criticidade", "Criticidade"], ["diretoria", "Diretoria"], ["area", "Área"]]
    .forEach(([k, l]) => { if (!String(f[k] || "").trim()) e.push(`${l} é obrigatório`); });
  if (!edicao && !f.data_abertura) e.push("Data de abertura é obrigatória");
  const origem = (ref.origens.find(o => o.id === f.origem) || {}).nome;
  if (!f.riscos.length && !ref.origens_sem_risco.includes(origem)) e.push("Relacione ao menos um risco (só Reguladores e Auditoria Externa dispensam)");
  if (edicao && tinhaRiscos && !f.riscos.length) e.push("Não é possível remover todos os riscos do apontamento");
  const mexeuRiscos = !edicao || JSON.stringify([...f.riscos].sort()) !== JSON.stringify([...(ini?.riscos || [])].sort());
  if (f.riscos.length > 1 && mexeuRiscos) e.push("Relacione apenas um risco ao apontamento (relação 1 para 1)");
  const mudouCrit = edicao && (ini?.criticidade || "") !== (f.criticidade || "");
  if (mudouCrit && !String(f.motivo || "").trim()) e.push(`Justifique a mudança de criticidade (${ini.criticidade || "—"} → ${f.criticidade || "—"})`);
  const g = maisGrave(f.riscos.map(id => (ref.riscos.find(r => r.id === id) || {}).grau_residual));
  // Na edição a trava contra o grau do risco só vale se a criticidade ou o risco mudaram.
  if ((!edicao || mudouCrit || mexeuRiscos) && f.criticidade && f.criticidade !== "Externo" && g && (PESO[f.criticidade] || 0) > PESO[g])
    e.push(`Criticidade ${f.criticidade} maior que o grau residual do risco mais grave (${g}). Reavalie o risco ou ajuste a criticidade.`);
  return { erros: e, grave: g };
}

function RiscoPicker({ riscos, value, onChange, disabled, umSo }) {
  const [q, setQ] = useState("");
  const sel = value.map(id => riscos.find(r => r.id === id) || { id, codigo: "#" + id, titulo: "" });
  const opts = q.length < 1 ? [] : riscos.filter(r => !value.includes(r.id) && norm(`${r.codigo} ${r.titulo} ${r.categoria}`).includes(norm(q))).slice(0, 12);
  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
        {sel.map(r => <span key={r.id} className="grc-chip" title={r.titulo} onClick={() => !disabled && onChange(value.filter(x => x !== r.id))}>
          <strong>{r.codigo}</strong><span style={{ color: GRAU_COR[r.grau_residual] || "var(--text-muted)" }}>{r.grau_residual || "—"}</span>{!disabled && " ✕"}</span>)}
        {!sel.length && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Nenhum risco relacionado</span>}
      </div>
      {!disabled && <div style={{ position: "relative" }}>
        <input className="filter-input" style={{ width: "100%" }} placeholder={umSo && value.length ? "Buscar outro risco para trocar" : "Buscar risco por código, título ou categoria"} value={q} onChange={e => setQ(e.target.value)} />
        {opts.length > 0 && <div style={{ position: "absolute", zIndex: 5, left: 0, right: 0, background: "var(--surface-solid)", border: "1px solid var(--border)",
          borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.12)", maxHeight: 260, overflow: "auto" }}>
          {opts.map(r => <div key={r.id} className="grc-br" style={{ gridTemplateColumns: "70px 1fr 60px" }} onClick={() => { onChange(umSo ? [r.id] : [...value, r.id]); setQ(""); }}>
            <span className="cell-mono">{r.codigo}</span><span className="l" title={r.titulo}>{r.titulo}</span>
            <span style={{ color: GRAU_COR[r.grau_residual] || "var(--text-muted)", fontSize: 11, textAlign: "right" }}>{r.grau_residual}</span></div>)}
        </div>}
      </div>}
    </div>
  );
}

function Campo({ label, children, span, dica }) {
  return (
    <div style={{ gridColumn: span ? "1 / -1" : undefined, display: "flex", flexDirection: "column", gap: 4 }}>
      <span className="field-label" style={{ margin: 0 }}>{label}</span>
      {children}
      {dica && <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{dica}</span>}
    </div>
  );
}

function FormApontamento({ ap, rf: ref, gravacao, onClose, onSaved, toast }) {
  const edicao = !!ap;
  const ini = edicao ? { titulo: ap.titulo_completo || "", descricao: ap.descricao_completa || "", origem: ap.origem_id || "", criticidade: ap.criticidade || "",
    diretoria: ap.dire_id || "", area: ap.area_id || "", top5: ap.top5 || "", riscos: ap.risco_ids || [], data_abertura: ap.abertura, motivo: "" }
    : { titulo: "", descricao: "", origem: "", criticidade: "", diretoria: "", area: "", top5: "", riscos: [], data_abertura: hojeISO(), motivo: "" };
  const [f, setF] = useState(ini);
  const [saving, setSaving] = useState(false);
  const [erroSrv, setErroSrv] = useState(null);
  const set = k => v => { setErroSrv(null); setF(p => ({ ...p, [k]: v })); };
  const { erros, grave } = validarAp(f, ref, edicao, edicao && (ap.risco_ids || []).length > 0,
    edicao ? { ...ini, fechado: !!ap.fechamento } : null);
  const mudou = JSON.stringify({ ...f, motivo: "", riscos: [...f.riscos].sort() }) !== JSON.stringify({ ...ini, motivo: "", riscos: [...ini.riscos].sort() });
  const mudouCrit = edicao && (ini.criticidade || "") !== (f.criticidade || "");
  const sugerida = GRAU_CRIT[grave];
  const prazo = f.data_abertura ? new Date(new Date(f.data_abertura + "T12:00:00").getTime() + 30 * 864e5).toISOString().slice(0, 10) : null;
  async function salvar() {
    setSaving(true);
    try {
      const r = await grcPost(edicao ? `apontamentos/${ap.item_id}` : "apontamentos", { ...f, motivo: mudouCrit ? f.motivo : "", etag: edicao ? ap.etag : null });
      onSaved(r);   // o cartão no canto mostra o progresso e o resultado
    } catch (e) { setErroSrv(e.message); }
    finally { setSaving(false); }
  };
  async function excluir() {
    if (!confirm(`Excluir ${ap.id} do SharePoint beta? Isso não pode ser desfeito.`)) return;
    setSaving(true);
    try { await grcDelete(`apontamentos/${ap.item_id}`, ap.id); onSaved({ id: ap.id, excluido: true }); }
    catch (e) { setErroSrv(e.message); }
    finally { setSaving(false); }
  }
  // Como no Power App (cadastro): ao escolher o risco, o Top 5 sugerido é a subcategoria dele sem o "(Top-5) ".
  // No cadastro novo a criticidade já vem preenchida pelo grau residual do risco (dá para trocar).
  const escolherRiscos = v => setF(p => {
    const r = ref.riscos.find(x => x.id === String(v[0])) || {};
    const r1 = (r.r1 || "").replace("(Top-5) ", "");
    const troca = !edicao && v.length && v[0] !== p.riscos[0];
    const critSug = GRAU_CRIT[r.grau_residual];
    const critAnt = GRAU_CRIT[(ref.riscos.find(x => x.id === String(p.riscos[0])) || {}).grau_residual];
    return { ...p, riscos: v, top5: troca ? (ref.top5.includes(r1) ? r1 : "") : p.top5,
      criticidade: troca && critSug && (!p.criticidade || p.criticidade === critAnt) ? critSug : p.criticidade };
  });
  const sel = (k, opts, ph) => <select className="sel-filter" style={{ width: "100%" }} value={f[k]} disabled={!gravacao} onChange={e => set(k)(e.target.value)}>
    <option value="">{ph || "Selecione"}</option>{opts.map(o => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.id} value={o.id}>{o.nome}</option>)}</select>;
  return (
    <Modal fixo oculto={saving} title={edicao ? `Editar ${ap.id}` : "Novo apontamento"} sub={edicao ? `${ap.origem} · aberto em ${fmtD(ap.abertura)}` : (AMB === "beta" ? "SharePoint beta: grava só no site de teste" : "Produção")} onClose={onClose}
      foot={<>
        {!gravacao ? <MsgLeitura />
          : erros.length > 0 && mudou ? <span style={{ fontSize: 12, color: "var(--danger)", marginRight: "auto" }}>{erros[0]}{erros.length > 1 ? ` (+${erros.length - 1})` : ""}</span>
          : <span style={{ marginRight: "auto" }} />}
        {edicao && AMB === "beta" && gravacao && <button className="btn btn-ghost" style={{ color: "var(--danger)" }} disabled={saving} onClick={excluir}>Excluir do beta</button>}
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={!gravacao || saving || !mudou || erros.length > 0} onClick={salvar}>{saving ? "Salvando…" : edicao ? "Salvar alterações" : "Criar apontamento"}</button>
      </>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Campo label={`Risco relacionado ${ref.origens_sem_risco.includes((ref.origens.find(o => o.id === f.origem) || {}).nome) ? "(opcional para esta origem)" : "*"}`} span
          dica={f.riscos.length > 1 ? "Este apontamento antigo tem mais de um risco. Para trocar, deixe um só (relação 1 para 1)." : "Um risco por apontamento. A criticidade é sugerida pelo grau residual dele."}>
          <RiscoPicker riscos={ref.riscos} value={f.riscos} onChange={escolherRiscos} disabled={!gravacao} umSo /></Campo>
        <Campo label="Criticidade *" dica={sugerida ? <>Sugerida pelo risco ({grave}): <a href="#" onClick={e => { e.preventDefault(); gravacao && set("criticidade")(sugerida); }}>{sugerida}</a></> : null}>
          {sel("criticidade", ref.criticidades)}</Campo>
        <Campo label="Origem *">{sel("origem", ref.origens)}</Campo>
        {mudouCrit && <Campo label="Motivo da mudança de criticidade *" span dica="Fica no histórico do apontamento, com quem alterou e quando.">
          <textarea className="field-textarea" disabled={!gravacao} value={f.motivo} onChange={e => set("motivo")(e.target.value)} style={{ width: "100%", minHeight: 48 }} /></Campo>}
        <Campo label="Título *" span><textarea className="field-textarea" disabled={!gravacao} value={f.titulo} onChange={e => set("titulo")(e.target.value)} style={{ width: "100%", minHeight: 48 }} /></Campo>
        <Campo label="Descrição *" span><textarea className="field-textarea" disabled={!gravacao} value={f.descricao} onChange={e => set("descricao")(e.target.value)} style={{ width: "100%", minHeight: 90 }} /></Campo>
        <Campo label="Diretoria *">{sel("diretoria", ref.diretorias)}</Campo>
        <Campo label="Área *">{sel("area", ref.areas)}</Campo>
        <Campo label="Data de abertura *" dica={edicao ? "Abertura e prazo não se editam." : `Prazo de implementação = abertura + 30 dias: ${fmtD(prazo)}. Ciclo ${(f.data_abertura || "").slice(0, 4)}.`}>
          <input type="date" className="filter-input" disabled={edicao || !gravacao} value={f.data_abertura || ""} onChange={e => set("data_abertura")(e.target.value)} /></Campo>
        <Campo label="Top 5 risk">{sel("top5", ref.top5, "—")}</Campo>
      </div>
      {mudou && erros.length > 0 && <div className="alert alert-warn" style={{ marginTop: 12, fontSize: 12.5 }}>{erros.map(e => <div key={e}>• {e}</div>)}</div>}
      {erroSrv && <div className="alert alert-warn" style={{ marginTop: 12, fontSize: 12.5 }}><strong>Não gravou:</strong> {erroSrv}</div>}
    </Modal>
  );
}

// Histórico de alterações feitas pela ferramenta (quem, quando, de → para e o motivo).
const ROT_AP = { Titulo_Apontamento: "Título", Descricao_Apontamento: "Descrição", Criticidade: "Criticidade", OrigemLookupId: "Origem",
  Diretoria_responsavel_pelo_apontLookupId: "Diretoria", Area_apontamentoLookupId: "Área", TOP_5_RISK: "Top 5", RISCOS_RELACIONADOSLookupId: "Riscos",
  Data_Fechamento: "Fechamento", Status_excecoes: "Status" };
function HistoricoAp({ id, chave, rf }) {
  const [h, setH] = useState(null);
  useEffect(() => { let vivo = true; setH(null);
    grcGet(`apontamentos/${id}/historico`).then(d => vivo && setH(d.historico || [])).catch(e => vivo && setH({ erro: e.message }));
    return () => { vivo = false; }; }, [id, chave]);
  // Códigos de cadastro viram nomes (área, origem, diretoria, risco).
  const nomes = { OrigemLookupId: rf?.origens, Diretoria_responsavel_pelo_apontLookupId: rf?.diretorias, Area_apontamentoLookupId: rf?.areas };
  const nome = (k, v) => {
    if (v == null || v === "") return "—";
    if (k === "RISCOS_RELACIONADOSLookupId") return [].concat(v).map(x => ((rf?.riscos || []).find(r => String(r.id) === String(x)) || {}).codigo || "#" + x).join(", ") || "—";
    const l = nomes[k]; return l ? ((l.find(o => String(o.id) === String(v)) || {}).nome || v) : v;
  };
  const curto = (k, v) => { const t = String(Array.isArray(v) && k !== "RISCOS_RELACIONADOSLookupId" ? v.join(", ") : nome(k, v)); return t.length > 80 ? t.slice(0, 80) + "…" : t; };
  return <>
    <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Histórico de alterações pela ferramenta</div>
    {h === null ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Carregando…</div>
      : h.erro ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{h.erro}</div>
      : !h.length ? <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Nenhuma alteração registrada.</div>
      : <table className="grc-t"><thead><tr><th>Quando</th><th>Quem</th><th>O que mudou</th><th>Motivo</th></tr></thead>
        <tbody>{h.map((x, i) => <tr key={i}><td className="cell-mono" style={{ whiteSpace: "nowrap" }}>{fmtD(x.ts)} {x.ts.slice(11, 16)}</td><td style={{ fontSize: 11.5 }}>{x.por}</td>
          <td style={{ fontSize: 12 }}>{Object.keys(x.depois).filter(k => !k.includes("@odata")).map(k => <div key={k}><strong>{ROT_AP[k] || k}</strong>: {k in x.antes ? curto(k, x.antes[k]) : "—"} → {curto(k, x.depois[k])}</div>)}</td>
          <td style={{ fontSize: 12 }}>{x.motivo || "—"}</td></tr>)}</tbody></table>}
  </>;
}

// "Editar" que trava (e diz por quê) enquanto o mesmo item está sendo gravado.
function BotaoEditar({ alvo, disabled, onClick, cls = "btn btn-primary", rotulo = "Editar" }) {
  const gravando = useGravando(alvo);
  return <button className={cls} disabled={disabled || gravando} onClick={onClick} title={gravando ? "Aguarde: este item está sendo gravado" : undefined}>{gravando ? "Gravando…" : rotulo}</button>;
}

function ApontamentosPlanos({ toast }) {
  const [st, reload] = useGrc("painel");
  const [rs, reloadRef] = useGrc("apontamentos/referencias");
  const [gs] = useGrc("status");
  const amb = useAmb();
  const [f, setF] = useState({ q: "", origem: "", crit: "", area: "", fech: "Em aberto" });
  const [det, setDet] = useState(() => (lerParam("apontamentos") || {}).item_id || null);
  const [form, setForm] = useState(null);   // null | "novo" | apontamento
  // Busca rápida / atalho de outra aba com a aba já aberta: abre o item pedido.
  useEffect(() => { const f = () => { const p = lerParam("apontamentos"); if (p && p.item_id && livre()) { setForm(null); setDet(String(p.item_id)); } };
    window.addEventListener("grc-param", f); return () => window.removeEventListener("grc-param", f); }, []);
  const A = st.data?.apontamentos || [];
  const ref = rs.data;
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const gravacao = !!gs.data?.gravacao && !st.refreshing && !st.loading;
  const rows = A.filter(a => (!f.origem || a.origem === f.origem) && (!f.crit || a.criticidade === f.crit) && (!f.area || a.area === f.area) &&
    (!f.fech || (f.fech === "Em aberto" ? !a.fechamento : !!a.fechamento)) &&
    (!f.q || norm(`${a.id} ${a.titulo} ${(a.riscos || []).join(" ")}`).includes(norm(f.q))));
  const sitPlano = p => p.status === "Cancelado" ? "Cancelado" : p.fechamento ? fmtD(p.fechamento) : "Em aberto";
  const riscosDe = a => (a.risco_ids || []).map(id => (ref?.riscos || []).find(r => r.id === id)).filter(Boolean);
  const atual = det && (A.find(a => String(a.item_id) === String(det)) || null);
  return (
    <>
      <StatusBar st={st} onReload={() => { reload(); reloadRef(); }} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {st.data && (() => { const ab = A.filter(a => !a.fechamento), cs = CRIT_ORDEM.filter(c => ab.some(a => a.criticidade === c));
        return <Faixa titulo="Apontamentos em aberto" sub="Clique numa criticidade para ver só esses">
          <div style={{ display: "flex", gap: "14px 28px", flexWrap: "wrap", alignItems: "center" }}><div className="fx-n"><b>{ab.length}</b><span>de {A.length}</span></div>
            <div className="fx-tiles regua" style={{ flex: "1 1 420px" }}>{cs.map(c => <Bloco key={c} n={ab.filter(a => a.criticidade === c).length} l={c} cor={CRIT_COR[c]} on={f.crit === c && f.fech !== "Fechado"} dim={!!f.crit}
              onClick={() => setF(p => ({ ...p, fech: "Em aberto", crit: p.crit === c && p.fech !== "Fechado" ? "" : c }))} />)}</div></div></Faixa>; })()}
      <div className="table-card">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", padding: 12 }}>
          <input className="filter-input" style={{ minWidth: 240 }} placeholder="Buscar ID, título, risco" value={f.q} onChange={e => set("q")(e.target.value)} />
          <Filtros ativos={[f.origem, f.crit, f.area, f.fech].filter(Boolean).length}><Sel label="Origem" value={f.origem} onChange={set("origem")} options={uniq(A.map(a => a.origem))} />
          <Sel label="Criticidade" value={f.crit} onChange={set("crit")} options={uniq(A.map(a => a.criticidade))} />
          <Sel label="Área" value={f.area} onChange={set("area")} options={uniq(A.map(a => a.area))} />
          <Sel label="Fechamento" value={f.fech} onChange={set("fech")} options={["Em aberto", "Fechado"]} /></Filtros>
          <span style={{ flex: 1 }} />
          <button className="btn btn-primary btn-sm" disabled={!gravacao || !ref} title={!gs.data?.gravacao ? "Produção em modo leitura: use o SharePoint beta" : ""}
            onClick={() => livre() && setForm("novo")}>+ Novo apontamento</button>
        </div>
        {st.loading && !st.data ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> : (
          <div style={{ overflow: "auto", maxHeight: "66vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>ID</th><th>Título</th><th>Origem</th><th>Crit.</th><th>Área</th><th>Abertura</th><th>Fechamento</th><th>Riscos</th><th>Planos</th></tr></thead>
              <tbody>{rows.map(a => (
                <tr key={a.item_id} onClick={() => livre() && setDet(a.item_id)} style={{ cursor: "pointer", background: a.sim ? "var(--warning-soft)" : undefined }}>
                  <td className="cell-mono">{a.id || "—"}{a.sim && <span className="badge" style={{ marginLeft: 6, fontSize: 10 }}>sim</span>}</td>
                  <td className="w"><div className="cell-name clip" title={a.titulo}>{a.titulo}</div></td>
                  <td>{a.origem}</td><td><Crit c={a.criticidade} /></td><td>{a.area}</td>
                  <td className="cell-mono">{fmtD(a.abertura)}</td><td className="cell-mono">{a.fechamento ? fmtD(a.fechamento) : "Em aberto"}</td>
                  <td className="cell-mono" style={{ fontSize: 11.5 }}>{(a.riscos || []).join(", ") || "—"}</td>
                  <td className="cell-mono">{a.planos.length}</td>
                </tr>))}
                {!rows.length && <tr><td colSpan={9} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Nenhum apontamento com esses filtros</td></tr>}
              </tbody>
            </table>
          </div>)}
        <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
          {rows.length} de {A.length} · lista de apontamentos {amb === "beta" ? "(beta)" : "ao vivo"} · mesmas regras do Power App de cadastro</div>
      </div>
      {atual && !form && <Modal title={`${atual.id} · ${atual.titulo}`} sub={`${atual.origem} · ${atual.criticidade} · ${atual.area} · ${atual.diretoria}`} onClose={() => setDet(null)}
        foot={<><span style={{ marginRight: "auto", fontSize: 12, color: "var(--text-muted)" }}>Para criar, cancelar ou concluir planos, use "Dar baixa".</span>
          <button className="btn btn-ghost" onClick={() => setDet(null)}>Fechar</button>
          {atual.fechamento ? <span className="badge" title="Apontamento encerrado não pode ser editado">Encerrado · somente leitura</span>
            : <BotaoEditar alvo={`apontamentos/${atual.item_id}`} disabled={!gravacao || !ref} onClick={() => setForm(atual)} cls="btn btn-ghost" />}
          {!atual.fechamento && <button className="btn btn-primary" onClick={() => irPara("encerramento", { item_id: atual.item_id })}>Dar baixa</button>}</>}>
        <KV items={[["Abertura", fmtD(atual.abertura)], ["Prazo", fmtD(atual.prazo)], ["Ciclo", atual.ciclo], ["Fechamento", atual.fechamento ? fmtD(atual.fechamento) : "Em aberto"],
          ["Top 5 risk", atual.top5], ["Responsável", atual.responsavel], ["Status (PBI)", <StBadge s={atual.status} />], ["RAS", atual.ras]]} />
        <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Descrição</div>
        <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{atual.descricao_completa || "—"}</div>
        <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Riscos relacionados ({(atual.risco_ids || []).length})</div>
        <table className="grc-t"><thead><tr><th>Risco</th><th>Título</th><th>Categoria</th><th>Grau residual vigente</th></tr></thead>
          <tbody>{riscosDe(atual).map(r => <tr key={r.id}><td className="cell-mono">{r.codigo}</td><td className="w">{r.titulo}</td><td>{r.categoria}</td>
            <td><span style={{ color: GRAU_COR[r.grau_residual] || "inherit", fontWeight: 600 }}>{r.grau_residual || "—"}</span></td></tr>)}
            {!(atual.risco_ids || []).length && <tr><td colSpan={4} style={{ color: "var(--text-muted)" }}>Sem risco relacionado</td></tr>}</tbody></table>
        <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Planos de ação ({atual.planos.length})</div>
        <table className="grc-t"><thead><tr><th>Plano</th><th>Descrição</th><th>Área</th><th>Prazo vigente</th><th>Situação</th><th>Repactuações</th></tr></thead>
          <tbody>{atual.planos.map(p => <tr key={p.id}><td className="cell-mono">{p.id}</td><td className="w"><div className="clip" title={p.descricao}>{p.descricao}</div></td>
            <td>{p.area}</td><td className="cell-mono">{fmtD(p.novo_prazo || p.prazo)}</td><td>{sitPlano(p)}</td><td className="cell-mono">{p.repactuacoes}</td></tr>)}
            {!atual.planos.length && <tr><td colSpan={6} style={{ color: "var(--text-muted)" }}>Sem plano de ação</td></tr>}</tbody></table>
        <HistoricoAp id={atual.item_id} chave={atual.etag} rf={ref} />
      </Modal>}
      {form && ref && <FormApontamento key={form === "novo" ? "novo" : form.item_id} ap={form === "novo" ? null : form} rf={ref} gravacao={gravacao} toast={toast}
        onClose={() => setForm(null)} onSaved={r => { setForm(null); setDet(r.excluido ? null : r.item_id); reload("salvo"); }} />}
    </>
  );
}

const wrap = C => props => <GrcBoundary><C {...props} /></GrcBoundary>;
// Navegação entre abas com um item já escolhido (window.GrcIr vem do index.html).
const irPara = (aba, p) => window.GrcIr && window.GrcIr(aba, p);
const lerParam = aba => { const p = window.GrcParam; if (p && p.aba === aba) { window.GrcParam = null; return p; } return null; };
// Peças compartilhadas com as abas de frontend/grc_cadastros.jsx (Riscos, Controles, Processos, Planos propostos).
window.GrcKit = { useParte, Filtros, Faixa, Bloco, Fluxo, Distribuicoes, Abas, useLargura, tecla, MsgLeitura, useGravando, BotaoEditar, livre, useGrc, useAmb, getAmb: () => AMB, grcGet, grcPost, StatusBar, Sel, Kpi, Modal, KV, Campo, BarList, Colunas, Chips,
  cross, contar, fmtD, uniq, norm, wrap, irPara, lerParam, GRAU_COR, MATRIZ, PESO, hojeISO, Empilhada, empilhar, Legenda, CRIT_ORDEM, CRIT_COR, Crit, StBadge, ST_COR };
window.GrcPages = {
  painel: { label: "Painel de Apontamentos", titulo: "Painel de Apontamentos", icon: "pie", grupo: "Acompanhar", ordem: 1, C: wrap(PainelApontamentos) },
  matriz: { label: "Matriz de Riscos", titulo: "Matriz de Riscos", icon: "matrix", grupo: "Acompanhar", ordem: 3, C: wrap(MatrizRiscos) },
  extensoes: { label: "Pedidos de Prazo", titulo: "Fila de Pedidos de Prazo", icon: "clock", grupo: "Filas de trabalho", ordem: 1, C: wrap(FilaExtensoes),
    // Sinal no menu: pedidos que ainda esperam avaliação, aprovação ou comitê.
    pend: { path: "extensoes", conta: d => (d.pedidos || []).filter(p => !["Aprovado", "Reprovado"].includes(p.status)).length } },
  apontamentos: { label: "Apontamentos & Planos", titulo: "Apontamentos & Planos", icon: "alert", grupo: "Cadastros", ordem: 1, C: wrap(ApontamentosPlanos) },
};
})();
