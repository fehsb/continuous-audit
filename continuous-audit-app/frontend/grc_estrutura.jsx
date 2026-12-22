// Aba "Estrutura" (spec Propostas/spec-estrutura-v2.md): diretorias, áreas e pessoas cruzadas com o RH,
// o detalhe de cada área (processos, controles, riscos, apontamentos, planos) e as mudanças que
// refletem em tudo: trocar dono, mover itens, renomear, mudar de diretoria, dividir, juntar, encerrar,
// inativar processo e passar as responsabilidades de quem saiu.
// Toda mudança é uma lista de linhas {tipo, item, campo, de, para} montada aqui na prévia; o servidor
// confere cada uma contra o valor atual, grava e guarda o registro (que permite desfazer).
// Princípio: o que está vivo anda, o histórico fica (apontamento concluído e plano fechado não mudam).
(function () {
if (!window.GrcKit || !window.GrcPages) return;
const { useState, useMemo } = React;
const K = window.GrcKit;
const { useGrc, grcPost, StatusBar, Modal, Campo, norm } = K;

const VIGA = s => s !== "Concluído", VIGP = s => s !== "Concluído" && s !== "Cancelado";
const NT = { area: "Área", dir: "Diretoria", proc: "Processo", ctrl: "Controle", risk: "Risco", apo: "Apontamento", plan: "Plano" };
const NOVA = "__nova";
const nd = s => norm(s).replace("center of excellence", "coe").trim();          // departamento do RH × nome da diretoria
const B = ({ k, children, title }) => <span className={`badge badge-${k}`} title={title} style={{ fontFamily: "inherit" }}>{children}</span>;
const Rodinha = () => <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div>;
const Nota = ({ children, style }) => <div style={{ fontSize: 12, color: "var(--text-muted)", ...style }}>{children}</div>;
const erro = (toast, e) => toast ? toast(e.message || String(e), "error") : alert(e.message || e);
const CSS = `.estr-grid{display:grid;grid-template-columns:minmax(300px,380px) 1fr;gap:14px;align-items:start}
.estr-list{max-height:calc(100vh - 290px);overflow:auto}.estr-it{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--border);background:none;padding:9px 12px;cursor:pointer;color:inherit;font:inherit}
.estr-it:hover{background:var(--row-hover)}.estr-it.on{background:var(--primary-soft);box-shadow:inset 3px 0 0 var(--primary)}
.estr-panel{border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--surface-alt)}
.estr-panel h4{margin:0 0 6px;font-size:12.5px;font-weight:500;color:var(--text-muted)}
.estr-kv{display:grid;grid-template-columns:92px 1fr;gap:2px 8px;font-size:12.5px}.estr-kv>span:nth-child(odd){color:var(--text-muted)}
.estr-tabs{display:flex;gap:2px;border-bottom:1px solid var(--border);margin-top:10px;overflow-x:auto}
.estr-tabs button{border:0;background:none;padding:8px 12px;color:var(--text-muted);font:inherit;font-weight:600;border-bottom:2px solid transparent;cursor:pointer;white-space:nowrap}
.estr-tabs button.on{color:var(--primary);border-bottom-color:var(--primary)}
.estr-sel{position:sticky;bottom:0;margin-top:10px;background:var(--primary);color:#fff;border-radius:10px;padding:8px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.estr-de{color:var(--danger);text-decoration:line-through;opacity:.85}.estr-para{color:var(--success);font-weight:600}
@media (max-width:900px){.estr-grid{grid-template-columns:1fr}.estr-list{max-height:300px}}`;

// ── Índices calculados no navegador a partir da leitura do servidor ─────────
function indice(d) {
  const A = Object.fromEntries(d.areas.map(a => [a.i, a])), D = Object.fromEntries(d.dirs.map(x => [x.i, x]));
  const P = Object.fromEntries(d.proc.map(p => [p.i, p])), R = Object.fromEntries(d.risk.map(r => [r.i, r]));
  const C = Object.fromEntries(d.ctrl.map(c => [c.i, c])), AP = Object.fromEntries(d.apo.map(x => [x.i, x]));
  const HR = Object.fromEntries(d.pessoas.map(p => [p.login, p]));
  const by = {};
  d.areas.forEach(a => by[a.i] = { proc: [], ctrl: [], risk: new Set(), apo: [], plan: [], dir: {} });
  const addDir = (a, x) => { if (a && x && by[a]) by[a].dir[x] = (by[a].dir[x] || 0) + 1; };
  d.proc.forEach(p => { if (by[p.a]) { by[p.a].proc.push(p); if (p.at) addDir(p.a, p.d); } });
  d.ctrl.forEach(c => by[c.a] && by[c.a].ctrl.push(c));
  d.risk.forEach(r => r.p.forEach(pid => { const a = P[pid]?.a; if (a && by[a]) by[a].risk.add(r.i); }));
  d.apo.forEach(x => { if (by[x.a]) { by[x.a].apo.push(x); if (VIGA(x.s)) addDir(x.a, x.d); } });
  d.plan.forEach(x => { if (by[x.a]) { by[x.a].plan.push(x); if (VIGP(x.s)) addDir(x.a, x.d); } });
  const dirsDe = a => Object.entries(by[a]?.dir || {}).sort((x, y) => y[1] - x[1]);
  const dirPrinc = a => dirsDe(a)[0]?.[0];
  const vig = a => { const b = by[a]; return { proc: b.proc.filter(p => p.at).length, ctrl: b.ctrl.filter(c => c.at).length, risk: b.risk.size,
    apo: b.apo.filter(x => VIGA(x.s)).length, plan: b.plan.filter(x => VIGP(x.s)).length }; };
  const tot = a => { const v = vig(a); return v.proc + v.ctrl + v.apo + v.plan; };
  const ctrlFora = c => c.at && c.p.length && !c.p.some(pid => P[pid]?.a === c.a);
  const pes = {};
  const pp = (k, base) => pes[k] || (pes[k] = { k, areas: [], dirs: [], ctrls: [], ...base });
  d.areas.forEach(a => { if (a.dono && a.at) pp(a.dono.login, { login: a.dono.login, hr: HR[a.dono.login], email: a.dono.email }).areas.push(a.i); });
  d.dirs.forEach(x => { if (x.dono && x.at) pp(x.dono.login, { login: x.dono.login, hr: HR[x.dono.login], email: x.dono.email }).dirs.push(x.i); });
  d.ctrl.forEach(c => { if (!c.o || !c.at) return; const k = c.ol || "txt:" + norm(c.o);
    pp(k, c.ol ? { login: c.ol, hr: HR[c.ol] } : { texto: c.o }).ctrls.push(c.i); });
  Object.values(pes).forEach(p => { p.textos = [...new Set(p.ctrls.map(i => C[i].o))]; });
  const achados = a => {
    const ar = A[a], out = [];
    if (!ar.at) return [["draft", "Desativada"]];
    const ds = dirsDe(a), dp = ds[0]?.[0];
    if (!ar.dono) out.push(["flagged", "Sem dono"]);
    else if (d.hr_ok && !ar.dono.achou && tot(a)) out.push(["flagged", "Dono fora do RH"]);
    if (ds.length > 1) out.push(["review", `Em ${ds.length} diretorias`]);
    if (ar.dono?.achou && dp && nd(ar.dono.depto) !== nd(D[dp].n)) out.push(["paused", "Depto do dono ≠ diretoria"]);
    const cf = by[a].ctrl.filter(ctrlFora).length;
    if (cf) out.push(["paused", `${cf} controle(s) com processo em outra área`]);
    if (!tot(a)) out.push(["draft", "Nada vigente"]);
    return out;
  };
  const cascata = (a, pid) => {
    const ctrl = by[a].ctrl.filter(c => c.at && c.p.includes(pid));
    const risk = d.risk.filter(r => r.p.includes(pid));
    const apo = by[a].apo.filter(x => VIGA(x.s) && x.p.includes(pid));
    const aps = new Set(apo.map(x => x.i));
    return { ctrl, risk, apo, plan: by[a].plan.filter(x => VIGP(x.s) && aps.has(x.ap)) };
  };
  const ativas = ex => d.areas.filter(x => x.at && x.i !== ex).sort((x, y) => x.n.localeCompare(y.n, "pt-BR"));
  return { d, A, D, P, R, C, AP, HR, by, dirsDe, dirPrinc, vig, tot, ctrlFora, pes, achados, cascata, ativas };
}
const nomeP = p => p.hr ? p.hr.nome : (p.texto || p.login);

// ── Montagem das linhas da prévia ───────────────────────────────────────────
const L = (tipo, x, campo, de, para, de_txt, para_txt, extra) => ({ tipo, item_id: x.i, rotulo: x.c || x.n, nome: x.n, campo, de, para, de_txt, para_txt, ...extra });
function linhasMover(ix, a, dest, destNome, destDir, ids, tab) {
  const { A, D, P, C, AP, d, by, cascata } = ix, an = A[a].n, out = [], vistos = new Set();
  const dn = D[destDir]?.n || "—";
  const push = (tipo, x, temDir, obs, fixo) => {
    if (vistos.has(tipo + x.i)) return; vistos.add(tipo + x.i);
    out.push(L(tipo, x, "area", x.a, dest, an, destNome, { obs, fixo }));
    if (temDir && destDir && x.d !== destDir) out.push(L(tipo, x, "diretoria", x.d || null, destDir, D[x.d]?.n || "—", dn, { obs: "acompanha a área", fixo }));
  };
  if (tab === "proc") ids.forEach(pid => { push("proc", P[pid], true, null, true); const c = cascata(a, pid);
    c.ctrl.forEach(x => push("ctrl", x, false, "ligado ao processo por risco"));
    c.apo.forEach(x => push("apo", x, true, "vigente, ligado a risco do processo"));
    c.plan.forEach(x => push("plan", x, true, "vigente, do apontamento acima")); });
  if (tab === "ctrl") ids.forEach(i => push("ctrl", C[i], false, null, true));
  if (tab === "apo") ids.forEach(i => { push("apo", AP[i], true, null, true);
    by[a].plan.filter(p => p.ap === i && VIGP(p.s)).forEach(p => push("plan", p, true, "vigente, deste apontamento")); });
  if (tab === "plan") ids.forEach(i => push("plan", d.plan.find(y => y.i === i), true, null, true));
  return out;
}
function linhasJuntar(ix, a, dest) {
  const { A, by, dirPrinc } = ix;
  const out = linhasMover(ix, a, dest, A[dest].n, dirPrinc(dest) || dirPrinc(a), by[a].proc.filter(p => p.at).map(p => p.i), "proc");
  const tem = new Set(out.map(x => x.tipo + x.item_id)), dd = dirPrinc(dest) || dirPrinc(a);
  const rest = [...by[a].ctrl.filter(c => c.at && !tem.has("ctrl" + c.i)).map(c => ["ctrl", c]),
    ...by[a].apo.filter(x => VIGA(x.s) && !tem.has("apo" + x.i)).map(x => ["apo", x]),
    ...by[a].plan.filter(x => VIGP(x.s) && !tem.has("plan" + x.i)).map(x => ["plan", x])];
  rest.forEach(([t, x]) => {
    out.push(L(t, x, "area", x.a, dest, A[a].n, A[dest].n));
    if (t !== "ctrl" && dd && x.d !== dd) out.push(L(t, x, "diretoria", x.d || null, dd, ix.D[x.d]?.n || "—", ix.D[dd]?.n, { obs: "acompanha a área" }));
  });
  return out;
}
function linhasInativar(ix, a, pids) {
  const { P, d, by } = ix, out = [], ps = new Set(pids);
  pids.forEach(pid => out.push(L("proc", P[pid], "ativo", true, false, "Sim", "Não", { fixo: true })));
  by[a].ctrl.filter(c => c.at && c.p.length && c.p.every(pid => ps.has(pid) || !P[pid]?.at))
    .forEach(c => out.push(L("ctrl", c, "ativo", true, false, "Sim", "Não", { obs: "todos os processos dele ficam inativos" })));
  d.risk.filter(r => r.at && r.p.some(pid => ps.has(pid)) && r.p.every(pid => ps.has(pid) || !P[pid]?.at))
    .forEach(r => out.push(L("risk", r, "ativo", true, false, "Sim", "Não", { obs: "todos os processos dele ficam inativos" })));
  return out;
}

// ── Peças de tela ───────────────────────────────────────────────────────────
function PessoaPicker({ pessoas, value, onChange, label }) {
  const [q, setQ] = useState("");
  const lista = useMemo(() => pessoas.filter(p => !q || norm(p.nome + " " + p.cargo + " " + p.depto).includes(norm(q))).slice(0, 40), [pessoas, q]);
  const p = value && pessoas.find(x => x.login === value);
  return <Campo label={label || "Novo dono (só funcionários da tabela do RH)"} span>
    <input className="filter-input" placeholder="Digite nome, cargo ou departamento" value={q} onChange={e => setQ(e.target.value)} />
    <div style={{ maxHeight: 170, overflow: "auto", border: "1px solid var(--border)", borderRadius: 8, marginTop: 6 }}>
      {lista.map(x => <button key={x.login} onClick={() => onChange(x.login)} className="estr-it" style={value === x.login ? { background: "var(--primary-soft)" } : null}>
        <strong>{x.nome}</strong><Nota>{x.cargo} · {x.depto || "sem departamento"}</Nota></button>)}
      {!lista.length && <Nota style={{ padding: 10 }}>Ninguém encontrado</Nota>}
    </div>
    {p && <Nota style={{ marginTop: 6 }}>Escolhido: <strong>{p.nome}</strong> · {p.cargo} · {p.depto} · gestor: {p.gestor || "—"}</Nota>}
  </Campo>;
}

function Linhas({ linhas, off, setOff }) {
  if (!linhas.length) return <Nota style={{ padding: 16, textAlign: "center" }}>Nada a alterar.</Nota>;
  const key = l => l.tipo + ":" + l.item_id + ":" + l.campo;
  return <div style={{ maxHeight: 340, overflow: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
    <table className="grc-t"><thead className="sticky"><tr><th></th><th>Item</th><th>Campo</th><th>De → Para</th></tr></thead>
      <tbody>{linhas.map(l => { const k = key(l); return <tr key={k} style={{ opacity: off.has(k) ? .45 : 1 }}>
        <td><input type="checkbox" checked={!off.has(k)} disabled={l.fixo} onChange={e => { const n = new Set(off); e.target.checked ? n.delete(k) : n.add(k); setOff(n); }} /></td>
        <td><B k="draft">{NT[l.tipo]}</B> {l.nome}<Nota>{l.tipo === "area" && l.campo === "criar" ? "novo item na lista Áreas" : l.rotulo}{l.obs ? " · " + l.obs : ""}</Nota></td>
        <td style={{ fontSize: 12 }}>{{ area: "Área", diretoria: "Diretoria", ativo: "Ativo", dono: "Dono", nome: "Nome", dono_texto: "Dono (texto)", criar: "Criar" }[l.campo]}</td>
        <td style={{ fontSize: 12.5 }}><span className="estr-de">{l.de_txt ?? "—"}</span> → <span className="estr-para">{l.para_txt ?? "—"}</span></td></tr>; })}</tbody></table></div>;
}

// Modal de mudança: parâmetros (children) + prévia + motivo + aplicar.
function Op({ title, sub, tipo, titulo, linhas, children, onClose, onDone, toast, gravacao, bloqueio, rotulo }) {
  const [off, setOff] = useState(new Set()), [motivo, setMotivo] = useState(""), [busy, setBusy] = useState(false);
  const key = l => l.tipo + ":" + l.item_id + ":" + l.campo;
  const sel = (linhas || []).filter(l => !off.has(key(l)));
  const ok = gravacao && !busy && !bloqueio && sel.length && motivo.trim().length >= 3;
  const aplicar = async () => {
    setBusy(true);
    try {
      const r = await grcPost("estrutura/aplicar", { tipo, titulo: titulo || title, motivo,
        linhas: sel.map(({ tipo, item_id, campo, de, para, rotulo, nome, de_txt, para_txt, dono }) => ({ tipo, item_id, campo, de, para, rotulo, nome, de_txt, para_txt, dono })) });
      // O cartão no canto mostra o progresso; aqui só o aviso de itens que não gravaram.
      if (r.falhas && toast) toast(`${title}: ${r.alterados} alteração(ões) gravada(s), parte não gravou${r.aviso ? " · " + r.aviso : ""}`, "error");
      onDone();
    } catch (e) { setBusy(false); }
  };
  return <Modal fixo title={title} sub={sub} onClose={onClose}
    foot={<><Nota style={{ marginRight: "auto" }}>{gravacao ? `${sel.length} alteração(ões) marcadas` : "Gravação desligada neste ambiente (use o SharePoint beta)"}</Nota>
      <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
      <button className="btn btn-primary" disabled={!ok} onClick={aplicar}>{busy ? "Gravando…" : (rotulo || "Aplicar")}</button></>}>
    {children}
    {bloqueio && <div className="alert alert-warn" style={{ margin: "8px 0" }}>{bloqueio}</div>}
    {linhas && <><div style={{ fontWeight: 600, margin: "12px 0 6px" }}>Prévia</div><Linhas linhas={linhas} off={off} setOff={setOff} /></>}
    <Campo label="Motivo (vai para o registro da mudança)" span>
      <textarea className="filter-input" rows={2} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ex.: reestruturação comunicada pela diretoria em 01/12" />
    </Campo>
  </Modal>;
}

const SelArea = ({ ix, ex, value, onChange, vazio }) => <select className="sel-filter" value={value} onChange={e => onChange(e.target.value)}>
  {vazio && <option value="">{vazio}</option>}{ix.ativas(ex).map(x => <option key={x.i} value={x.i}>{x.n}</option>)}</select>;

// ── Operações ───────────────────────────────────────────────────────────────
function OpMover({ ix, a, ids, tab, dest0, ...p }) {
  const [dest, setDest] = useState(dest0);
  const linhas = useMemo(() => linhasMover(ix, a, dest, ix.A[dest].n, ix.dirPrinc(dest), ids, tab), [dest]);
  const nr = tab === "proc" ? ix.d.risk.filter(r => r.p.some(x => ids.includes(x))).length : 0;
  return <Op {...p} title={`Mover de ${ix.A[a].n}`} tipo="Mover itens" titulo={`Mover ${linhas.filter(l => l.fixo && l.campo === "area").length} item(ns) de ${ix.A[a].n} para ${ix.A[dest].n}`} linhas={linhas}>
    <Campo label="Para a área" span><SelArea ix={ix} ex={a} value={dest} onChange={setDest} /></Campo>
    <Nota>O que você marcou vem fixo; os itens ligados vêm sugeridos e podem ser desmarcados. Itens encerrados não mudam.{nr ? ` ${nr} risco(s) seguem o processo sozinhos (risco não tem área).` : ""}</Nota>
  </Op>;
}

function OpDono({ ix, tipo, x, ...p }) {
  const sug = x.dono && !x.dono.achou ? null : x.dono?.gestor_login;
  const [login, setLogin] = useState(x.dono?.achou ? null : (x.dono?.gestor_login || null));
  const v = tipo === "area" ? ix.vig(x.i) : null;
  const linhas = login && login !== x.dono?.login ? [L(tipo, x, "dono", x.dono?.login || null, login, x.dono?.nome || x.dono?.login || "sem dono", ix.HR[login]?.nome, { fixo: true })] : [];
  return <Op {...p} title={`Trocar dono · ${x.n}`} tipo="Trocar dono" titulo={`Trocar dono de ${x.n}`} linhas={linhas} rotulo="Trocar dono"
    sub={`Hoje: ${x.dono ? (x.dono.achou ? x.dono.nome + " · " + x.dono.cargo : x.dono.login + " (não está no RH)") : "sem dono"}`}>
    {v && <Nota style={{ marginBottom: 8 }}>O dono da área responde por tudo que aponta para ela: {v.proc} processos, {v.ctrl} controles, {v.apo} apontamentos e {v.plan} planos vigentes (nenhum desses itens tem campo de pessoa próprio). Se só parte do escopo vai para outra pessoa, marque os itens e mova para a área dela, ou use Dividir.</Nota>}
    <PessoaPicker pessoas={ix.d.pessoas} value={login} onChange={setLogin} />
    {sug === undefined && null}
  </Op>;
}

function OpRenomear({ ix, tipo, x, ...p }) {
  const [nome, setNome] = useState(x.n);
  const linhas = nome.trim() && nome.trim() !== x.n ? [L(tipo, x, "nome", x.n, nome.trim(), x.n, nome.trim(), { fixo: true })] : [];
  const b = tipo === "area" ? ix.by[x.i] : null;
  return <Op {...p} title={`Renomear · ${x.n}`} tipo="Renomear" titulo={`Renomear ${x.n}`} linhas={linhas} rotulo="Renomear">
    <Campo label="Novo nome" span><input className="filter-input" value={nome} onChange={e => setNome(e.target.value)} /></Campo>
    <Nota>Quem aponta pelo vínculo passa a mostrar o nome novo sozinho{b ? `: ${b.proc.length} processos, ${b.ctrl.length} controles, ${b.apo.length} apontamentos e ${b.plan.length} planos, inclusive os encerrados` : ""}. As avaliações de risco guardam o nome da área como texto e continuam com o nome da época. O nome antigo fica no registro e a busca continua achando. Use renomear quando o escopo é o mesmo; se mudou, prefira Dividir ou Juntar.</Nota>
  </Op>;
}

function OpDiretoria({ ix, a, ...p }) {
  const [dd, setDd] = useState(ix.d.dirs.find(x => x.at && x.i !== ix.dirPrinc(a))?.i || ix.d.dirs[0].i);
  const { by, D } = ix, dn = D[dd].n;
  const linhas = useMemo(() => [...by[a].proc.filter(x => x.at && x.d !== dd).map(x => ["proc", x]), ...by[a].apo.filter(x => VIGA(x.s) && x.d !== dd).map(x => ["apo", x]),
    ...by[a].plan.filter(x => VIGP(x.s) && x.d !== dd).map(x => ["plan", x])].map(([t, x]) => L(t, x, "diretoria", x.d || null, dd, D[x.d]?.n || "—", dn)), [dd]);
  return <Op {...p} title={`Mudar de diretoria · ${ix.A[a].n}`} tipo="Mudar de diretoria" titulo={`${ix.A[a].n} passa para ${dn}`} linhas={linhas}>
    <Campo label="Nova diretoria" span><select className="sel-filter" value={dd} onChange={e => setDd(e.target.value)}>{ix.d.dirs.filter(x => x.at).map(x => <option key={x.i} value={x.i}>{x.n}</option>)}</select></Campo>
    <Nota>A lista Áreas não guarda diretoria: ela está copiada em cada processo, apontamento e plano. Mudam os processos e os itens vigentes; os encerrados continuam com a diretoria da época.</Nota>
  </Op>;
}

function OpJuntar({ ix, a, ...p }) {
  const [dest, setDest] = useState(ix.ativas(a)[0]?.i);
  const linhas = useMemo(() => [...linhasJuntar(ix, a, dest), L("area", ix.A[a], "ativo", true, false, "Sim", "Não", { fixo: true, obs: "sucessora: " + ix.A[dest].n })], [dest]);
  return <Op {...p} title={`Juntar ${ix.A[a].n} em outra área`} tipo="Juntar áreas" titulo={`${ix.A[a].n} juntada em ${ix.A[dest].n}`} linhas={linhas}
    bloqueio={!ix.d.colunas.area ? "Falta a coluna Ativa na lista Áreas deste site." : null}>
    <Campo label="Área que continua" span><SelArea ix={ix} ex={a} value={dest} onChange={setDest} /></Campo>
    <Nota>Tudo que está vivo vai para a área que continua; o histórico fica onde nasceu. No fim, {ix.A[a].n} é desativada.</Nota>
  </Op>;
}

function OpDividir({ ix, a, ...p }) {
  const procs = ix.by[a].proc.filter(x => x.at);
  const [passo, setPasso] = useState(1), [nome, setNome] = useState(""), [ex, setEx] = useState(""), [dono, setDono] = useState(null), [lado, setLado] = useState({});
  const ids = procs.filter(x => lado[x.i]).map(x => x.i);
  const linhas = useMemo(() => {
    if (passo < 3) return null;
    const destNome = ex ? ix.A[ex].n : nome.trim(), dest = ex || NOVA;
    const mov = linhasMover(ix, a, dest, destNome, ex ? (ix.dirPrinc(ex) || ix.dirPrinc(a)) : ix.dirPrinc(a), ids, "proc");
    return ex ? mov : [{ tipo: "area", item_id: NOVA, rotulo: "", nome: destNome, campo: "criar", de: null, para: destNome, dono: dono || undefined,
      de_txt: "—", para_txt: dono ? "dono: " + ix.HR[dono]?.nome : "sem dono", fixo: true }, ...mov];
  }, [passo]);
  const pode1 = ex || nome.trim().length >= 3;
  if (!procs.length) return <Modal title={`Dividir · ${ix.A[a].n}`} onClose={p.onClose}><Nota>A área não tem processos ativos. Mova os itens pelas abas de cada tipo.</Nota></Modal>;
  if (passo < 3) return <Modal title={`Dividir · ${ix.A[a].n}`} sub={`Passo ${passo} de 3`} onClose={p.onClose}
    foot={<><button className="btn btn-ghost" onClick={() => passo === 1 ? p.onClose() : setPasso(1)}>{passo === 1 ? "Cancelar" : "Voltar"}</button>
      <button className="btn btn-primary" disabled={passo === 1 ? !pode1 : !ids.length} onClick={() => setPasso(passo + 1)}>{passo === 1 ? "Próximo" : "Ver prévia"}</button></>}>
    {passo === 1 ? <>
      <Campo label="Nome da nova área" span><input className="filter-input" value={nome} disabled={!!ex} onChange={e => setNome(e.target.value)} placeholder={`Ex.: ${ix.A[a].n} — Operações`} /></Campo>
      <Campo label="Ou mandar parte para uma área que já existe" span><SelArea ix={ix} ex={a} value={ex} onChange={setEx} vazio="— criar nova —" /></Campo>
      {!ex && <PessoaPicker pessoas={ix.d.pessoas} value={dono} onChange={setDono} label="Dono da nova área (opcional)" />}
    </> : <>
      <Nota style={{ marginBottom: 8 }}>Escolha o lado de cada processo. Controles, apontamentos e planos vigentes ligados a ele vão junto (dá para ajustar na prévia).</Nota>
      <table className="grc-t"><thead><tr><th>Processo</th><th>Fica</th><th>Vai para {ex ? ix.A[ex].n : nome}</th></tr></thead>
        <tbody>{procs.map(x => <tr key={x.i}><td><strong>{x.n}</strong><Nota>{x.c}</Nota></td>
          <td><input type="radio" checked={!lado[x.i]} onChange={() => setLado({ ...lado, [x.i]: false })} /></td>
          <td><input type="radio" checked={!!lado[x.i]} onChange={() => setLado({ ...lado, [x.i]: true })} /></td></tr>)}</tbody></table>
    </>}
  </Modal>;
  return <Op {...p} title={`Dividir · ${ix.A[a].n}`} sub="Passo 3 de 3: prévia" tipo="Dividir área" titulo={`${ix.A[a].n} dividida: ${ids.length} processo(s) para ${ex ? ix.A[ex].n : nome.trim()}`} linhas={linhas} />;
}

function OpEncerrar({ ix, a, ...p }) {
  const { A, by, vig, tot, d } = ix, v = vig(a), vivo = tot(a) > 0;
  const [dest, setDest] = useState(ix.ativas(a)[0]?.i), [modo, setModo] = useState("mover");
  const linhas = useMemo(() => {
    const fim = L("area", A[a], "ativo", true, false, "Sim", "Não", { fixo: true, obs: dest ? "sucessora: " + A[dest].n : null });
    if (!vivo) return [fim];
    if (modo === "mover") return [...linhasJuntar(ix, a, dest), fim];
    const pids = by[a].proc.filter(x => x.at).map(x => x.i);
    const out = linhasInativar(ix, a, pids), tem = new Set(out.map(x => x.tipo + x.item_id));
    by[a].ctrl.filter(c => c.at && !tem.has("ctrl" + c.i)).forEach(c => out.push(L("ctrl", c, "ativo", true, false, "Sim", "Não", { fixo: true })));
    by[a].apo.filter(x => VIGA(x.s)).forEach(x => out.push(L("apo", x, "area", x.a, dest, A[a].n, A[dest].n, { fixo: true, obs: "apontamento vivo muda de área (ou é encerrado no fluxo normal)" })));
    by[a].plan.filter(x => VIGP(x.s)).forEach(x => out.push(L("plan", x, "area", x.a, dest, A[a].n, A[dest].n, { fixo: true, obs: "ou cancelado pelo fluxo de exceções" })));
    return [...out, fim];
  }, [dest, modo]);
  const falta = [!d.colunas.area && "Áreas", modo === "inativar" && vivo && !d.colunas.proc && "Processos", modo === "inativar" && vivo && !d.colunas.ctrl && "Controles",
    modo === "inativar" && vivo && !d.colunas.risk && "Riscos"].filter(Boolean);
  return <Op {...p} title={`Encerrar · ${A[a].n}`} tipo="Encerrar área" titulo={`Encerrar ${A[a].n}`} linhas={linhas}
    bloqueio={falta.length ? `Falta a coluna Ativa na(s) lista(s) ${falta.join(", ")} deste site.` : null}>
    {vivo ? <>
      <Nota style={{ marginBottom: 8 }}>Ainda há itens vivos: {v.proc} processos, {v.ctrl} controles, {v.apo} apontamentos e {v.plan} planos. Cada um precisa de um destino; o histórico fica na área.</Nota>
      <Campo label="O que acontece com processos e controles" span><select className="sel-filter" value={modo} onChange={e => setModo(e.target.value)}>
        <option value="mover">Vão para outra área (como juntar)</option><option value="inativar">Deixam de valer (inativar processos, controles e riscos só deles)</option></select></Campo>
      <Campo label={modo === "mover" ? "Área que recebe" : "Área que recebe os apontamentos e planos vivos"} span><SelArea ix={ix} ex={a} value={dest} onChange={setDest} /></Campo>
    </> : <>
      <Nota style={{ marginBottom: 8 }}>Nada vigente aponta para esta área. Ela sai das listas de escolha, mas continua em relatórios, filtros e no histórico.</Nota>
      <Campo label="Área sucessora (opcional, só registro)" span><SelArea ix={ix} ex={a} value={dest || ""} onChange={setDest} vazio="Nenhuma" /></Campo>
    </>}
  </Op>;
}

function OpAtivo({ ix, a, tab, ids, para, ...p }) {
  const { P, C, d } = ix;
  const linhas = useMemo(() => para ? ids.map(i => tab === "proc" ? P[i] : C[i]).map(x => L(tab, x, "ativo", false, true, "Não", "Sim", { fixo: true }))
    : tab === "proc" ? linhasInativar(ix, a, ids) : ids.map(i => L("ctrl", C[i], "ativo", true, false, "Sim", "Não", { fixo: true })), []);
  const col = d.colunas[tab];
  return <Op {...p} title={`${para ? "Reativar" : "Inativar"} ${tab === "proc" ? "processos" : "controles"}`} tipo={para ? "Reativar" : "Inativar"}
    titulo={`${para ? "Reativar" : "Inativar"} ${ids.length} ${tab === "proc" ? "processo(s)" : "controle(s)"} de ${ix.A[a].n}`} linhas={linhas}
    bloqueio={!col ? `Falta a coluna Ativa na lista ${tab === "proc" ? "Processos" : "Controles"} deste site.` : null}>
    {!para && tab === "proc" && <Nota>Controles e riscos só deixam de valer quando todos os processos ligados a eles ficam inativos; os compartilhados com outros processos continuam. Apontamentos e planos não mudam.</Nota>}
  </Op>;
}

function OpPassar({ ix, pes, ...p }) {
  const g = pes.hr?.gestor && ix.d.pessoas.find(x => norm(x.nome) === norm(pes.hr.gestor));
  const [login, setLogin] = useState(g?.login || null);
  const novo = login && ix.HR[login];
  const linhas = !novo ? [] : [
    ...pes.areas.map(i => L("area", ix.A[i], "dono", pes.login, login, nomeP(pes), novo.nome)),
    ...pes.dirs.map(i => L("dir", ix.D[i], "dono", pes.login, login, nomeP(pes), novo.nome)),
    ...pes.ctrls.map(i => { const c = ix.C[i]; return L("ctrl", c, "dono_texto", c.o, novo.nome, c.o, novo.nome, { obs: "área " + (ix.A[c.a]?.n || "—") }); })];
  return <Op {...p} title={`Passar responsabilidades de ${nomeP(pes)}`} tipo="Passar responsabilidades" titulo={`Responsabilidades de ${nomeP(pes)} para ${novo?.nome || "…"}`} linhas={linhas}>
    <Nota style={{ marginBottom: 8 }}>Desmarque o que não deve ir para esta pessoa e repita depois para quem recebe o resto.{g ? " O gestor no RH vem sugerido." : ""} No controle, o dono é texto: grava o nome como está no RH.</Nota>
    <PessoaPicker pessoas={ix.d.pessoas.filter(x => x.login !== pes.login)} value={login} onChange={setLogin} label="Quem assume" />
  </Op>;
}

function OpDesfazer({ m, onClose, onDone, toast, gravacao }) {
  const [motivo, setMotivo] = useState(""), [busy, setBusy] = useState(false);
  const ir = async () => {
    setBusy(true);
    try { const r = await grcPost(`estrutura/mudancas/${m.id}/desfazer`, { motivo });
      if (r.falhas && toast) toast(`Desfeita em parte: ${r.alterados} alteração(ões)${r.aviso ? " · " + r.aviso : ""}`, "error"); onDone(); }
    catch (e) { setBusy(false); }
  };
  return <Modal title={`Desfazer · ${m.titulo}`} onClose={onClose} foot={<><button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
    <button className="btn btn-primary" disabled={!gravacao || busy || motivo.trim().length < 3} onClick={ir}>{busy ? "Gravando…" : "Desfazer"}</button></>}>
    <Nota>Grava de volta o valor de antes de cada item que esta mudança alterou. Se algum item mudou depois, nada é gravado e o app diz qual. Área criada não é apagada: fica desativada.</Nota>
    <Campo label="Motivo" span><textarea className="filter-input" rows={2} value={motivo} onChange={e => setMotivo(e.target.value)} /></Campo>
  </Modal>;
}

// ── Detalhes ────────────────────────────────────────────────────────────────
function Dono({ x }) {
  if (!x) return <Nota>Sem dono na lista.</Nota>;
  if (!x.achou) return <div className="estr-kv"><span>Na lista</span><span>{x.email}</span><span>RH</span><span><B k="flagged">Não está na tabela de funcionários</B></span></div>;
  return <div className="estr-kv"><span>Nome</span><span><strong>{x.nome}</strong></span><span>Cargo</span><span>{x.cargo}</span>
    <span>Depto (RH)</span><span>{x.depto || "—"}</span><span>Gestor</span><span>{x.gestor || "—"}</span><span>Na lista</span><span style={{ fontSize: 12, color: "var(--text-muted)" }}>{x.email}</span></div>;
}

function DetArea({ ix, a, abrir, gravacao }) {
  const { A, D, by, vig, dirsDe, dirPrinc, achados, cascata, d, P, HR } = ix;
  const ar = A[a], v = vig(a), ds = dirsDe(a), dp = dirPrinc(a), soma = ds.reduce((s, x) => s + x[1], 0);
  const [tab, setTab] = useState("proc"), [hist, setHist] = useState(false), [marc, setMarc] = useState(new Set()), [dest, setDest] = useState("");
  const mk = (i, on) => { const n = new Set(marc); on ? n.add(i) : n.delete(i); setMarc(n); };
  const trocaTab = t => { setTab(t); setMarc(new Set()); };
  const ck = (i, pode = true) => <td>{pode && ar.at ? <input type="checkbox" checked={marc.has(i)} onChange={e => mk(i, e.target.checked)} /> : null}</td>;
  const desab = !gravacao ? "Gravação desligada neste ambiente" : null;
  const cls = s => s === "Em atraso" ? "flagged" : (s === "Concluído" || s === "Cancelado") ? "draft" : "paused";
  const marcados = [...marc];
  const inat = tab === "proc" ? marcados.filter(i => P[i] && !P[i].at) : tab === "ctrl" ? marcados.filter(i => ix.C[i] && !ix.C[i].at) : [];
  const ativosMarc = marcados.filter(i => !inat.includes(i));
  let corpo;
  if (tab === "proc") corpo = by[a].proc.filter(x => hist || x.at);
  if (tab === "ctrl") corpo = by[a].ctrl.filter(x => hist || x.at);
  if (tab === "risk") corpo = [...by[a].risk].map(i => ix.R[i]).filter(r => hist || r.at);
  if (tab === "apo") corpo = by[a].apo.filter(x => hist || VIGA(x.s));
  if (tab === "plan") corpo = by[a].plan.filter(x => hist || VIGP(x.s));
  const Ina = ({ x }) => x.at === false ? <> <B k="draft">inativo</B></> : null;
  return <div>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
      <div><div style={{ fontSize: 19, fontWeight: 700 }}>{ar.n}</div>
        <Nota>{ar.c} · lista Áreas, item {ar.i}{ar.ant?.length ? ` · antes: ${ar.ant.join(", ")}` : ""}</Nota>
        <div style={{ marginTop: 6, display: "flex", gap: 4, flexWrap: "wrap" }}>{achados(a).map(([k, t]) => <B key={t} k={k}>{t}</B>)}{!achados(a).length && <B k="active">Em ordem</B>}</div></div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} title={desab || undefined}>
        {ar.at ? <>
          <button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "dono", tipo: "area", x: ar })}>Trocar dono</button>
          <button className="btn btn-ghost btn-sm" disabled={!gravacao || !d.renomear} title={!d.renomear ? "Renomear em Produção será liberado depois de conferir os fluxos que usam o nome da área" : undefined} onClick={() => abrir({ op: "renomear", tipo: "area", x: ar })}>Renomear</button>
          <button className="btn btn-ghost btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "diretoria", a })}>Mudar de diretoria</button>
          <button className="btn btn-ghost btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "dividir", a })}>Dividir</button>
          <button className="btn btn-ghost btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "juntar", a })}>Juntar em outra</button>
          <button className="btn btn-danger btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "encerrar", a })}>Encerrar</button>
        </> : <button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "reativar", a })}>Reativar área</button>}
      </div>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10, margin: "12px 0" }}>
      <div className="estr-panel"><h4>Dono: lista × RH</h4><Dono x={ar.dono} />
        {ar.dono?.achou && dp && <div className={`alert ${nd(ar.dono.depto) === nd(D[dp].n) ? "" : "alert-warn"}`} style={{ marginTop: 8, fontSize: 12.5 }}>
          {nd(ar.dono.depto) === nd(D[dp].n) ? "O departamento do dono no RH bate com a diretoria da área."
            : <>O RH põe o dono em <strong>{ar.dono.depto}</strong>; os itens da área estão em <strong>{D[dp].n}</strong>. Pode ser área que mudou de diretoria ou dono emprestado.</>}</div>}
      </div>
      <div className="estr-panel"><h4>Diretoria (deduzida dos itens vivos)</h4>
        {ds.length ? ds.map(([x, n]) => <div key={x} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}><span>{D[x]?.n || "?"}</span><Nota>{n} de {soma} itens</Nota></div>)
          : <Nota>Nenhum item vivo aponta diretoria.</Nota>}
        <Nota style={{ marginTop: 6 }}>A lista Áreas não tem campo de diretoria: cada processo, apontamento e plano guarda a sua.</Nota>
      </div>
    </div>
    <div className="estr-tabs" role="tablist">
      {[["proc", "Processos", v.proc], ["ctrl", "Controles", v.ctrl], ["risk", "Riscos", v.risk], ["apo", "Apontamentos", v.apo], ["plan", "Planos", v.plan]].map(([k, t, n]) =>
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => trocaTab(k)}>{t} <span className="badge badge-draft" style={{ fontFamily: "inherit" }}>{n}</span></button>)}
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "8px 0", flexWrap: "wrap" }}>
      <label style={{ fontSize: 12.5, color: "var(--text-muted)", display: "flex", gap: 6, alignItems: "center" }}>
        <input type="checkbox" checked={hist} onChange={e => setHist(e.target.checked)} /> Mostrar também {tab === "apo" || tab === "plan" ? "os encerrados (histórico)" : "os inativos"}</label>
      <Nota>{tab === "risk" ? "Riscos não têm área: seguem os processos a que estão ligados." : ar.at ? "Marque itens para movê-los ou inativá-los." : "Área desativada: reative para mexer nos itens."}</Nota>
    </div>
    <div style={{ maxHeight: 420, overflow: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
      {!corpo.length ? <Nota style={{ padding: 24, textAlign: "center" }}>Nada aqui{hist ? "" : " que esteja vigente"}.</Nota> :
      <table className="grc-t"><thead className="sticky"><tr>{tab !== "risk" && <th></th>}
        {tab === "proc" && <><th>Processo</th><th>Diretoria no item</th><th>Ligados</th></>}
        {tab === "ctrl" && <><th>Controle</th><th>Dono (texto)</th><th>Processos dos riscos</th></>}
        {tab === "risk" && <><th>Risco</th><th>Processos</th></>}
        {(tab === "apo" || tab === "plan") && <><th>{tab === "apo" ? "Apontamento" : "Plano"}</th><th>Situação</th><th>Diretoria no item</th></>}
      </tr></thead><tbody>
        {tab === "proc" && corpo.map(x => { const c = cascata(a, x.i); return <tr key={x.i}>{ck(x.i)}<td><strong>{x.n}</strong><Ina x={x} /><Nota>{x.c}{x.m ? " · " + x.m : ""}</Nota></td>
          <td>{D[x.d]?.n || "—"}</td><td><Nota>{c.ctrl.length} ctrl · {c.risk.length} riscos · {c.apo.length} apont. e {c.plan.length} planos vigentes</Nota></td></tr>; })}
        {tab === "ctrl" && corpo.map(x => { const pa = [...new Set(x.p.map(pid => P[pid]?.a))]; return <tr key={x.i}>{ck(x.i)}<td><strong>{x.n}</strong><Ina x={x} /><Nota>{x.c}</Nota></td>
          <td style={{ fontSize: 12.5 }}>{x.o ? <>{x.ol ? <B k="active">RH</B> : <B k="review" title="O nome não casa com ninguém da tabela do RH">não casa</B>} {x.o}</> : "—"}</td>
          <td>{x.p.length ? pa.map(y => y === a ? <B key={y} k="active">esta área</B> : <B key={y} k="paused">{A[y]?.n || "?"}</B>) : <Nota>sem risco ligado</Nota>}</td></tr>; })}
        {tab === "risk" && corpo.map(r => <tr key={r.i}><td><strong>{r.n}</strong><Ina x={r} /><Nota>{r.c}</Nota></td>
          <td><Nota>{r.p.map(pid => (P[pid]?.n || pid) + (P[pid]?.a !== a ? ` (${A[P[pid]?.a]?.n || "?"})` : "")).join("; ")}</Nota></td></tr>)}
        {(tab === "apo" || tab === "plan") && corpo.map(x => { const viva = tab === "apo" ? VIGA(x.s) : VIGP(x.s); return <tr key={x.i}>{ck(x.i, viva)}
          <td><strong>{x.n}</strong><Nota>{x.c}{tab === "plan" && x.ap ? " · do apontamento " + (ix.AP[x.ap]?.c || "") : ""}</Nota></td>
          <td><B k={cls(x.s)}>{x.s || "—"}</B></td><td>{D[x.d]?.n || "—"}</td></tr>; })}
      </tbody></table>}
    </div>
    {marc.size > 0 && tab !== "risk" && <div className="estr-sel">
      <strong>{marc.size} marcado(s)</strong>
      {ativosMarc.length > 0 && <><span>Mover para</span><SelArea ix={ix} ex={a} value={dest} onChange={setDest} vazio="Escolha a área…" />
        <button className="btn btn-sm" style={{ background: "#fff", color: "var(--primary)" }} disabled={!gravacao || !dest}
          onClick={() => abrir({ op: "mover", a, ids: ativosMarc, tab, dest0: dest })}>Ver prévia</button></>}
      {(tab === "proc" || tab === "ctrl") && ativosMarc.length > 0 && <button className="btn btn-sm" style={{ background: "transparent", color: "#fff", border: "1px solid #fff8" }} disabled={!gravacao}
        onClick={() => abrir({ op: "ativo", a, tab, ids: ativosMarc, para: false })}>Inativar</button>}
      {inat.length > 0 && <button className="btn btn-sm" style={{ background: "transparent", color: "#fff", border: "1px solid #fff8" }} disabled={!gravacao}
        onClick={() => abrir({ op: "ativo", a, tab, ids: inat, para: true })}>Reativar {inat.length}</button>}
      <button className="btn btn-sm" style={{ background: "transparent", color: "#fff", marginLeft: "auto" }} onClick={() => setMarc(new Set())}>Limpar</button>
    </div>}
  </div>;
}

function DetDir({ ix, x, abrir, ir, gravacao }) {
  const as = ix.d.areas.filter(a => a.at && ix.by[a.i].dir[x.i]).sort((p, q) => ix.by[q.i].dir[x.i] - ix.by[p.i].dir[x.i]);
  const n = ix.d.pessoas.filter(p => nd(p.depto) === nd(x.n)).length;
  return <div>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div><div style={{ fontSize: 19, fontWeight: 700 }}>{x.n}</div><Nota>{x.c} · lista Diretorias, item {x.i}{x.ant?.length ? ` · antes: ${x.ant.join(", ")}` : ""}</Nota></div>
      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => abrir({ op: "dono", tipo: "dir", x })}>Trocar dono</button>
        <button className="btn btn-ghost btn-sm" disabled={!gravacao || !ix.d.renomear} onClick={() => abrir({ op: "renomear", tipo: "dir", x })}>Renomear</button></div>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10, margin: "12px 0" }}>
      <div className="estr-panel"><h4>Dono: lista × RH</h4><Dono x={x.dono} /></div>
      <div className="estr-panel"><h4>No RH</h4><div className="estr-kv"><span>Pessoas</span><span>{n} no departamento correspondente</span></div>
        <Nota style={{ marginTop: 6 }}>O departamento do RH corresponde à diretoria: é o que permite comparar o dono de cada área com a diretoria onde a área está.</Nota></div>
    </div>
    <div style={{ fontWeight: 600, margin: "8px 0" }}>Áreas com itens vivos nesta diretoria ({as.length})</div>
    <div style={{ maxHeight: 420, overflow: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
      <table className="grc-t"><thead className="sticky"><tr><th>Área</th><th>Itens aqui</th><th>Diretoria principal</th><th>Dono</th></tr></thead>
        <tbody>{as.map(a => { const dp = ix.dirPrinc(a.i); return <tr key={a.i} style={{ cursor: "pointer" }} onClick={() => ir("areas", a.i)}>
          <td><strong>{a.n}</strong></td><td>{ix.by[a.i].dir[x.i]}</td><td>{dp === x.i ? <B k="active">esta</B> : <B k="review">{ix.D[dp]?.n}</B>}</td>
          <td>{a.dono?.nome || a.dono?.login || "—"} {a.dono && !a.dono.achou && ix.d.hr_ok ? <B k="flagged">fora do RH</B> : a.dono?.achou && nd(a.dono.depto) !== nd(x.n) ? <B k="paused">{a.dono.depto}</B> : null}</td></tr>; })}</tbody></table>
    </div>
  </div>;
}

function DetPessoa({ ix, p, abrir, gravacao }) {
  const h = p.hr;
  return <div>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div><div style={{ fontSize: 19, fontWeight: 700 }}>{nomeP(p)}</div><Nota>{p.email || p.login || "nome escrito no controle"}{p.textos?.length ? " · no controle: " + p.textos.join(", ") : ""}</Nota></div>
      <button className="btn btn-primary btn-sm" disabled={!gravacao || !(p.areas.length || p.dirs.length || p.ctrls.length)} onClick={() => abrir({ op: "passar", pes: p })}>Passar responsabilidades</button>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10, margin: "12px 0" }}>
      <div className="estr-panel"><h4>RH</h4>{h ? <div className="estr-kv"><span>Cargo</span><span>{h.cargo}</span><span>Depto</span><span>{h.depto || "—"}</span><span>Gestor</span><span>{h.gestor || "—"}</span></div>
        : <><B k="flagged">Não está na tabela de funcionários</B><Nota style={{ marginTop: 6 }}>Saiu da empresa, ou o nome no controle está escrito diferente do RH.</Nota></>}</div>
      <div className="estr-panel"><h4>Responde por</h4><div className="estr-kv"><span>Áreas</span><span>{p.areas.length}</span><span>Diretorias</span><span>{p.dirs.length}</span><span>Controles</span><span>{p.ctrls.length} (dono escrito no controle)</span></div></div>
    </div>
    {p.areas.length > 0 && <><div style={{ fontWeight: 600, margin: "8px 0" }}>Áreas</div>
      <table className="grc-t"><tbody>{p.areas.map(a => { const v = ix.vig(a); return <tr key={a}><td><strong>{ix.A[a].n}</strong></td><td><Nota>{v.proc} proc · {v.ctrl} ctrl · {v.apo} apont · {v.plan} planos vigentes</Nota></td></tr>; })}</tbody></table></>}
    {p.dirs.length > 0 && <><div style={{ fontWeight: 600, margin: "8px 0" }}>Diretorias</div><Nota>{p.dirs.map(x => ix.D[x].n).join(", ")}</Nota></>}
    {p.ctrls.length > 0 && <><div style={{ fontWeight: 600, margin: "12px 0 8px" }}>Controles em que é o dono (texto) · {p.ctrls.length}</div>
      <div style={{ maxHeight: 360, overflow: "auto", border: "1px solid var(--border)", borderRadius: 10 }}><table className="grc-t"><tbody>
        {p.ctrls.map(i => { const c = ix.C[i]; return <tr key={i}><td><strong>{c.n}</strong><Nota>{c.c} · área {ix.A[c.a]?.n || "—"} · escrito "{c.o}"</Nota></td></tr>; })}</tbody></table></div></>}
  </div>;
}

function DetMud({ m, abrir, gravacao }) {
  const linhas = m.linhas || [];
  return <div>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div><div style={{ fontSize: 19, fontWeight: 700 }}>{m.titulo}</div>
        <Nota>{m.tipo} · {m.ts?.replace("T", " ")} · {m.user || "—"}</Nota>
        <div style={{ marginTop: 6, fontSize: 13 }}>Motivo: {m.motivo}</div>
        <div style={{ marginTop: 6, display: "flex", gap: 4 }}>{m.desfeita_por ? <B k="draft">Desfeita</B> : null}{m.falhas ? <B k="flagged">{m.falhas} falha(s)</B> : null}{m.desfaz ? <B k="paused">Desfaz outra mudança</B> : null}</div></div>
      <button className="btn btn-ghost btn-sm" disabled={!gravacao || !!m.desfeita_por || !linhas.some(l => l.ok)} onClick={() => abrir({ op: "desfazer", m })}>Desfazer…</button>
    </div>
    <div style={{ maxHeight: 460, overflow: "auto", border: "1px solid var(--border)", borderRadius: 10, marginTop: 12 }}>
      <table className="grc-t"><thead className="sticky"><tr><th>Item</th><th>Campo</th><th>Antes</th><th>Depois</th><th></th></tr></thead>
        <tbody>{linhas.map((l, i) => <tr key={i}><td><B k="draft">{NT[l.tipo]}</B> {l.nome || l.rotulo}<Nota>{l.cod || l.rotulo}</Nota></td><td style={{ fontSize: 12 }}>{l.campo}</td>
          <td style={{ fontSize: 12.5 }}>{l.de_txt ?? String(l.de ?? "—")}</td><td style={{ fontSize: 12.5 }}>{l.para_txt ?? String(l.para ?? "—")}</td>
          <td>{l.ok ? <B k="active">gravado</B> : l.erro ? <B k="flagged" title={l.erro}>falhou</B> : <B k="review">pendente</B>}</td></tr>)}</tbody></table></div>
  </div>;
}

// ── Tela ────────────────────────────────────────────────────────────────────
// Sem área escolhida: quem está em cada diretoria (a diretoria principal, deduzida dos itens vivos).
function QuadroAreas({ ix, itens, onAbrir }) {
  const g = {}; itens.forEach(a => { const k = ix.dirPrinc(a.i) || ""; (g[k] = g[k] || []).push(a); });
  const ks = Object.keys(g).sort((x, y) => !x - !y || g[y].length - g[x].length);
  return <><Nota style={{ marginBottom: 10 }}>Áreas por diretoria. Clique numa área para ver o detalhe e fazer mudanças.</Nota>
    <div className="eo" data-lista>{ks.map(k => <div key={k || "-"}><h4>{k ? ix.D[k]?.n : "Sem diretoria"}<small>{g[k].length} área{g[k].length === 1 ? "" : "s"}</small></h4>
      {g[k].map(a => { const ac = ix.achados(a.i), v = ix.vig(a.i);
        return <button key={a.i} type="button" onClick={() => onAbrir(a.i)}><b>{a.n}</b><small>{a.dono?.nome || a.dono?.login || "sem dono"}</small><small>{v.proc} proc · {v.ctrl} ctrl · {v.apo} apont</small>
          {ac[0] && <span style={{ display: "inline-block", marginTop: 6 }}><B k={ac[0][0]}>{ac[0][1]}</B></span>}</button>; })}</div>)}</div>
    {!itens.length && <Nota style={{ padding: 24, textAlign: "center" }}>Nada com esse filtro.</Nota>}</>;
}

const FA = { todas: "Todas", dono: "Dono fora do RH", multi: "Em mais de 1 diretoria", depto: "Depto do dono ≠ diretoria", ctrl: "Controle fora do processo", nada: "Nada vigente", inativas: "Desativadas" };
const FP = { todas: "Todas", fora: "Fora do RH", donos: "Donos de área ou diretoria", texto: "Só no texto do controle" };

function Estrutura({ toast }) {
  const [st, reload] = useGrc("estrutura");
  const [gs] = useGrc("status");
  const gravacao = !!gs.data?.gravacao && !st.refreshing && !st.loading;
  const [view, setView] = useState("areas"), [sel, setSel] = useState(null), [q, setQ] = useState(""), [f, setF] = useState("todas"), [fd, setFd] = useState("");
  const [op, setOp] = useState(null);
  const d = st.data;
  const ix = useMemo(() => d && d.areas ? indice(d) : null, [d]);
  const ir = (v, k) => { setView(v); setSel(k || null); setQ(""); setF("todas"); };
  const fa = (a, k) => { const t = ix.achados(a.i).map(x => x[1]);
    return k === "todas" ? a.at : k === "inativas" ? !a.at : a.at && ((k === "dono" && t.some(x => x === "Dono fora do RH" || x === "Sem dono")) || (k === "multi" && t.some(x => x.startsWith("Em ")))
      || (k === "depto" && t.includes("Depto do dono ≠ diretoria")) || (k === "ctrl" && t.some(x => x.includes("controle(s)"))) || (k === "nada" && t.includes("Nada vigente"))); };
  const fp = (p, k) => k === "todas" || (k === "fora" && !p.hr) || (k === "donos" && (p.areas.length || p.dirs.length)) || (k === "texto" && !p.areas.length && !p.dirs.length);
  const feito = () => { setOp(null); reload(); };
  const pp = { toast, gravacao, onClose: () => setOp(null), onDone: feito };
  if (!d || !ix) return <><StatusBar st={st} onReload={reload} toast={toast} />{st.err && <div className="alert alert-warn">{st.err}</div>}<Rodinha /></>;
  const qn = norm(q);
  let itens = [];
  if (view === "areas") itens = d.areas.filter(a => fa(a, f) && (!fd || ix.by[a.i].dir[fd]) && (!qn || norm([a.n, ...(a.ant || []), a.dono?.nome, a.dono?.login].join(" ")).includes(qn)))
    .sort((x, y) => x.n.localeCompare(y.n, "pt-BR"));
  if (view === "dirs") itens = d.dirs.filter(x => !qn || norm(x.n + " " + (x.dono?.nome || "")).includes(qn));
  if (view === "pessoas") itens = Object.values(ix.pes).filter(p => fp(p, f) && (!qn || norm(nomeP(p) + " " + (p.textos || []).join(" ")).includes(qn))).sort((x, y) => nomeP(x).localeCompare(nomeP(y), "pt-BR"));
  if (view === "mud") itens = d.mudancas.filter(m => !qn || norm(m.titulo + " " + m.motivo).includes(qn));
  const views = [["areas", "Áreas", d.areas.filter(a => a.at).length], ["dirs", "Diretorias", d.dirs.length], ["pessoas", "Pessoas", Object.keys(ix.pes).length], ["mud", "Mudanças", d.mudancas.length]];
  const sA = view === "areas" && sel && ix.A[sel], sD = view === "dirs" && sel && ix.D[sel], sP = view === "pessoas" && sel && ix.pes[sel], sM = view === "mud" && sel && d.mudancas.find(m => m.id === sel);
  const faltam = ["area", "dir", "proc", "ctrl", "risk"].filter(t => !d.colunas[t]).map(t => ({ area: "Áreas", dir: "Diretorias", proc: "Processos", ctrl: "Controles", risk: "Riscos" }[t]));
  return <>
    <style>{CSS}</style>
    <StatusBar st={st} onReload={reload} toast={toast} />
    {st.err && <div className="alert alert-warn">{st.err}</div>}
    {!d.hr_ok && <div className="alert alert-warn">A tabela de funcionários não respondeu ({d.hr_erro}). Sem ela não há confronto com o RH e a troca de dono fica indisponível.</div>}
    {faltam.length > 0 && <div className="alert" style={{ fontSize: 12.5 }}>Falta a coluna Sim/Não <strong>Ativa</strong> (padrão Sim) em {faltam.join(", ")} neste site. Até lá não dá para desativar ou inativar itens dessas listas; mover e trocar dono funcionam.</div>}
    <Nota style={{ marginBottom: 10 }}>Bases: lista <strong>Áreas</strong> ({d.areas.length}), lista <strong>Diretorias</strong> ({d.dirs.length}) e tabela de funcionários do RH ({d.pessoas.length} pessoas), no site {d.site}.</Nota>
    <div style={{ marginBottom: 12 }}><K.Abas rotulo="Ver" valor={view} onChange={v => ir(v)} itens={views.map(([k, t, n]) => [k, `${t} ${n}`])} /></div>
    <div className="estr-grid">
      <div className="table-card" style={{ margin: 0 }}>
        <div style={{ padding: 10, borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="filter-input" placeholder="Buscar por nome" value={q} onChange={e => setQ(e.target.value)} />
          {view === "areas" && <select className="sel-filter" value={fd} onChange={e => setFd(e.target.value)}><option value="">Todas as diretorias</option>{d.dirs.map(x => <option key={x.i} value={x.i}>{x.n}</option>)}</select>}
          {(view === "areas" || view === "pessoas") && <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {Object.entries(view === "areas" ? FA : FP).map(([k, t]) => { const n = view === "areas" ? d.areas.filter(a => fa(a, k)).length : Object.values(ix.pes).filter(p => fp(p, k)).length;
              return <button key={k} className={`btn btn-sm ${f === k ? "btn-primary" : "btn-ghost"}`} style={{ fontSize: 12, padding: "2px 9px" }} onClick={() => setF(k)}>{t} <span style={{ opacity: .95 }}>{n}</span></button>; })}
          </div>}
        </div>
        <div className="estr-list">
          {view === "areas" && itens.map(a => { const ac = ix.achados(a.i), v = ix.vig(a.i), dp = ix.dirPrinc(a.i);
            return <button key={a.i} className={`estr-it${sel === a.i ? " on" : ""}`} onClick={() => setSel(a.i)}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6, fontWeight: 600 }}><span>{a.n}</span>{ac[0] ? <B k={ac[0][0]}>{ac[0][1]}</B> : <B k="active">Em ordem</B>}</div>
              <Nota>{dp ? ix.D[dp]?.n : "sem diretoria"} · {a.dono?.nome || a.dono?.login || "sem dono"}</Nota>
              <Nota>{v.proc} proc · {v.ctrl} ctrl · {v.apo} apont · {v.plan} planos vigentes</Nota></button>; })}
          {view === "dirs" && itens.map(x => <button key={x.i} className={`estr-it${sel === x.i ? " on" : ""}`} onClick={() => setSel(x.i)}>
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}><span>{x.n}</span>{!x.at ? <B k="draft">Desativada</B> : x.dono?.achou || !d.hr_ok ? <B k="active">Dono no RH</B> : <B k="flagged">Dono fora do RH</B>}</div>
            <Nota>{x.dono?.nome || x.dono?.login || "sem dono"} · {d.areas.filter(a => a.at && ix.dirPrinc(a.i) === x.i).length} áreas</Nota></button>)}
          {view === "pessoas" && itens.map(p => <button key={p.k} className={`estr-it${sel === p.k ? " on" : ""}`} onClick={() => setSel(p.k)}>
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}><span>{nomeP(p)}</span>{p.hr ? <B k="active">No RH</B> : <B k="flagged">Fora do RH</B>}</div>
            <Nota>{p.hr ? `${p.hr.cargo} · ${p.hr.depto || ""}` : "nome só aparece como texto ou e-mail"}</Nota>
            <Nota>{p.areas.length} área(s) · {p.dirs.length} diretoria(s) · {p.ctrls.length} controle(s)</Nota></button>)}
          {view === "mud" && itens.map(m => <button key={m.id} className={`estr-it${sel === m.id ? " on" : ""}`} onClick={() => setSel(m.id)}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 6, fontWeight: 600 }}><span>{m.titulo}</span>{m.desfeita_por ? <B k="draft">Desfeita</B> : m.falhas ? <B k="flagged">Parcial</B> : <B k="active">{(m.linhas || []).filter(l => l.ok).length} itens</B>}</div>
            <Nota>{m.ts?.slice(0, 16).replace("T", " ")} · {m.user}</Nota></button>)}
          {!itens.length && <Nota style={{ padding: 24, textAlign: "center" }}>{view === "mud" ? "Nenhuma mudança registrada neste site ainda." : "Nada com esse filtro."}</Nota>}
        </div>
      </div>
      <div className="table-card" style={{ margin: 0, padding: 16 }}>
        {sA ? <DetArea key={sA.i} ix={ix} a={sA.i} abrir={setOp} gravacao={gravacao} />
          : sD ? <DetDir ix={ix} x={sD} abrir={setOp} ir={ir} gravacao={gravacao} />
          : sP ? <DetPessoa ix={ix} p={sP} abrir={setOp} gravacao={gravacao} />
          : sM ? <DetMud m={sM} abrir={setOp} gravacao={gravacao} />
          : view === "areas" ? <QuadroAreas ix={ix} itens={itens} onAbrir={setSel} />
          : <Nota style={{ padding: 30, textAlign: "center" }}>Escolha {view === "dirs" ? "uma diretoria" : view === "pessoas" ? "uma pessoa" : "uma mudança"} na lista para ver o detalhe.</Nota>}
      </div>
    </div>
    {op?.op === "mover" && <OpMover ix={ix} {...op} {...pp} />}
    {op?.op === "dono" && <OpDono ix={ix} {...op} {...pp} />}
    {op?.op === "renomear" && <OpRenomear ix={ix} {...op} {...pp} />}
    {op?.op === "diretoria" && <OpDiretoria ix={ix} {...op} {...pp} />}
    {op?.op === "juntar" && <OpJuntar ix={ix} {...op} {...pp} />}
    {op?.op === "dividir" && <OpDividir ix={ix} {...op} {...pp} />}
    {op?.op === "encerrar" && <OpEncerrar ix={ix} {...op} {...pp} />}
    {op?.op === "ativo" && <OpAtivo ix={ix} {...op} {...pp} />}
    {op?.op === "reativar" && <Op {...pp} title={`Reativar · ${ix.A[op.a].n}`} tipo="Reativar área" titulo={`Reativar ${ix.A[op.a].n}`}
      linhas={[L("area", ix.A[op.a], "ativo", false, true, "Não", "Sim", { fixo: true })]}><Nota>A área volta às listas de escolha.</Nota></Op>}
    {op?.op === "passar" && <OpPassar ix={ix} {...op} {...pp} />}
    {op?.op === "desfazer" && <OpDesfazer {...op} {...pp} />}
  </>;
}

const novo = { ...window.GrcPages };
novo.estrutura = { label: "Estrutura", titulo: "Estrutura: diretorias, áreas e pessoas", icon: "users", grupo: "Cadastros", ordem: 9, C: K.wrap(Estrutura),
  // Sinal no menu: áreas ativas cujo dono não está no RH e que ainda têm algo vivo.
  pend: { path: "estrutura", conta: d => { if (!d.hr_ok || !d.areas) return 0; const ix = indice(d);
    return d.areas.filter(a => ix.achados(a.i).some(([, t]) => t === "Dono fora do RH" || t === "Sem dono")).length; } } };
window.GrcPages = novo;
})();
