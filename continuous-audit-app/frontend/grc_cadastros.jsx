// Abas Riscos, Controles, Processos (spec v2, 3.3–3.5) e Planos propostos (3.7).
// Usa as peças de grc.jsx (window.GrcKit) e acrescenta as abas em window.GrcPages.
(function () {
if (!window.GrcKit || !window.GrcPages) return;
const { useState, useMemo } = React;
const K = window.GrcKit;
const { useGrc, useAmb, grcPost, StatusBar, Sel, Kpi, Modal, KV, Campo, BarList, Colunas, Chips, cross, contar, fmtD, uniq, norm,
  GRAU_COR, MATRIZ, PESO, hojeISO, Faixa, Bloco, Fluxo, Distribuicoes, Abas, useLargura, Empilhada, empilhar } = K;

const IMPACTOS = ["Baixo", "Médio", "Alto", "Crítico"];
const GRAUS = ["Baixo", "Médio", "Alto", "Crítico"];
const NIVEL = { "Baixo": 1, "Médio": 2, "Alto": 3, "Crítico": 4 };
const BONS = ["Efetivo", "Parcialmente efetivo"];
const grauDe = (p, i) => (MATRIZ[p] && IMPACTOS.includes(i)) ? MATRIZ[p][IMPACTOS.indexOf(i)] : "Indefinido";
const EF_COR = { "Efetivo": "var(--success)", "Parcialmente efetivo": "var(--c-amber)", "Inefetivo": "var(--danger)", "Inexistente": "var(--text-subtle)" };
const toastErr = (toast, e) => toast ? toast(e.message || String(e), "error") : alert(e.message || e);

function Grau({ g }) {
  return <span style={{ color: GRAU_COR[g] || "var(--text-muted)", fontWeight: 600 }}>{g || "—"}</span>;
}
function Ef({ e }) {
  return <span style={{ color: EF_COR[e] || "var(--text-muted)", fontWeight: 600 }}>{e || "—"}</span>;
}
const vazio = (msg, n) => <tr><td colSpan={n} style={{ textAlign: "center", padding: 16, color: "var(--text-muted)" }}>{msg}</td></tr>;
const tr = (onClick, sim, children, key) => <tr key={key} onClick={onClick} style={{ cursor: onClick ? "pointer" : undefined, background: sim ? "var(--warning-soft)" : undefined }}>{children}</tr>;
const simBadge = s => s ? <span className="badge" style={{ marginLeft: 6, fontSize: 10 }}>sim</span> : null;

// Seletor com busca e chips (processos, riscos, controles)
function Pick({ opts, value, onChange, disabled, ph }) {
  const [q, setQ] = useState("");
  const by = useMemo(() => Object.fromEntries(opts.map(o => [o.id, o])), [opts]);
  const achados = q.length < 1 ? [] : opts.filter(o => !value.includes(o.id) && norm(`${o.label} ${o.sub || ""}`).includes(norm(q))).slice(0, 12);
  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
        {value.map(id => { const o = by[id] || { label: "#" + id }; return (
          <span key={id} className="grc-chip" title={o.sub} onClick={() => !disabled && onChange(value.filter(x => x !== id))}>
            <strong>{o.label}</strong>{o.tag && <span style={{ color: o.tagCor || "var(--text-muted)" }}>{o.tag}</span>}{!disabled && " ✕"}</span>); })}
        {!value.length && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Nenhum selecionado</span>}
      </div>
      {!disabled && <div style={{ position: "relative" }}>
        <input className="filter-input" style={{ width: "100%" }} placeholder={ph || "Buscar"} value={q} onChange={e => setQ(e.target.value)} />
        {achados.length > 0 && <div style={{ position: "absolute", zIndex: 5, left: 0, right: 0, background: "var(--surface-solid)", border: "1px solid var(--border)",
          borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.12)", maxHeight: 260, overflow: "auto" }}>
          {achados.map(o => <div key={o.id} className="grc-br" style={{ gridTemplateColumns: "90px 1fr 110px" }} onClick={() => { onChange([...value, o.id]); setQ(""); }}>
            <span className="cell-mono">{o.label}</span><span className="l" title={o.sub}>{o.sub}</span>
            <span style={{ color: o.tagCor || "var(--text-muted)", fontSize: 11, textAlign: "right" }}>{o.tag}</span></div>)}
        </div>}
      </div>}
    </div>
  );
}

const S = (f, set, k, opts, dis, ph) => (
  <select className="sel-filter" style={{ width: "100%" }} value={f[k] ?? ""} disabled={dis} onChange={e => set(k)(e.target.value)}>
    <option value="">{ph || "Selecione"}</option>
    {opts.map(o => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.id} value={o.id}>{o.nome}</option>)}
  </select>);
const T = (f, set, k, dis, h = 48) => <textarea className="field-textarea" disabled={dis} value={f[k] || ""} onChange={e => set(k)(e.target.value)} style={{ width: "100%", minHeight: h }} />;
const obrig = (f, campos) => campos.filter(([k]) => !String(f[k] ?? "").trim() && !(Array.isArray(f[k]) && f[k].length)).map(([, l]) => `${l} é obrigatório`);

function Rodape({ gravacao, erros, mudou, saving, onClose, onSave, rotulo, extra }) {
  return <>
    {!gravacao ? <K.MsgLeitura />
      : erros.length > 0 && mudou ? <span style={{ fontSize: 12, color: "var(--danger)", marginRight: "auto" }}>{erros[0]}{erros.length > 1 ? ` (+${erros.length - 1})` : ""}</span>
      : saving ? <span style={{ fontSize: 12, color: "var(--primary)", marginRight: "auto" }} className="grc-pulse">Gravando no SharePoint… pode levar alguns segundos.</span>
      : <span style={{ marginRight: "auto" }}>{extra}</span>}
    <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Cancelar</button>
    <button className="btn btn-primary" disabled={!gravacao || saving || !mudou || erros.length > 0} onClick={onSave}>{saving ? "Salvando…" : rotulo}</button>
  </>;
}
const ListaErros = ({ erros, mudou }) => mudou && erros.length > 0
  ? <div className="alert alert-warn" style={{ marginTop: 12, fontSize: 12.5 }}>{erros.map(e => <div key={e}>• {e}</div>)}</div> : null;

// Grava em segundo plano: o formulário some (Modal oculto) e o cartão no canto mostra o progresso.
// Deu certo → ok(r) fecha de vez e atualiza a lista. Deu erro → o formulário volta com o que foi
// digitado e a mensagem do SharePoint (setErro, quando o formulário tem onde mostrar).
async function gravar(path, body, toast, setSaving, ok, setErro) {
  setSaving(true); setErro && setErro(null);
  try {
    const r = await grcPost(path, body);
    setSaving(false);
    ok(r);
  } catch (e) { setSaving(false); setErro ? setErro(e.message || String(e)) : null; }
}
const ErroSrv = ({ e }) => e ? <div className="alert alert-warn" style={{ marginTop: 12, fontSize: 12.5 }}><strong>Não gravou:</strong> {e}</div> : null;

// opções dos seletores a partir da visão
const optsProc = d => d.processos.map(p => ({ id: p.item_id, label: p.codigo || "#" + p.item_id, sub: `${p.macro || ""} · ${p.processo || ""}` }));
const optsRisco = d => d.riscos.map(r => ({ id: r.item_id, label: r.codigo || "#" + r.item_id, sub: r.titulo, tag: r.grau_residual, tagCor: GRAU_COR[r.grau_residual] }));
const optsCtrl = (d, ids) => d.controles.filter(c => !ids || ids.includes(c.item_id))
  .map(c => ({ id: c.item_id, label: c.codigo || "#" + c.item_id, sub: c.titulo, tag: c.efetividade, tagCor: EF_COR[c.efetividade] }));

// Anexos do controle: vão para Documentos Compartilhados/PRD_Evidencia_Controle/<C####> (mesma pasta do Power App).
const MAX_MB = 45;
const lerBase64 = file => new Promise((ok, erro) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = () => erro(new Error(`Não consegui ler ${file.name}`));
  r.readAsDataURL(file);
});
function Anexos({ value, onChange, dis }) {
  const [lendo, setLendo] = useState(false);
  const add = async files => {
    setLendo(true);
    const out = [];
    for (const f of files) {
      if (f.size > MAX_MB * 1024 * 1024) { alert(`${f.name} passa de ${MAX_MB} MB`); continue; }
      try { out.push({ nome: f.name, tam: f.size, conteudo: await lerBase64(f) }); } catch (e) { alert(e.message); }
    }
    setLendo(false);
    onChange([...(value || []), ...out]);
  };
  return <div>
    <input type="file" multiple disabled={dis || lendo} onChange={e => { add([...e.target.files]); e.target.value = ""; }} />
    {lendo && <span style={{ fontSize: 12, marginLeft: 8, color: "var(--text-muted)" }}>lendo…</span>}
    {(value || []).map((a, i) => <div key={i} style={{ fontSize: 12.5, marginTop: 4 }}>📎 {a.nome} ({(a.tam / 1048576).toFixed(1).replace(".", ",")} MB)
      {!dis && <button className="btn btn-ghost btn-sm" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</button>}</div>)}
  </div>;
}

// ── Formulário de controle (3.4) ───────────────────────────────────────────
function CamposControle({ f, set, R, edicao, gravacao, d, comRiscos }) {
  const dis = !gravacao;
  // "Inexistente" só existe na reavaliação do risco; no cadastro do controle não é opção.
  const opcoes = k => k === "efetividade" ? (R.efetividade || []).filter(e => e !== "Inexistente") : R[k];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      <Campo label="Título *" span>{T(f, set, "titulo", dis)}</Campo>
      <Campo label="Descrição *" span>{T(f, set, "descricao", dis, 80)}</Campo>
      <Campo label="Objetivo *" span>{T(f, set, "objetivo", dis)}</Campo>
      <Campo label="Área *">{S(f, set, "area", R.areas, dis)}</Campo>
      <Campo label="Tags">{S(f, set, "tags", R.tags, dis, "—")}</Campo>
      {[["efetividade", "Efetividade"], ["frequencia", "Frequência"], ["tipologia", "Tipologia"], ["operacionalizacao", "Operacionalização"]].map(([k, l]) =>
        <Campo key={k} label={`${l} *`} dica={edicao ? "Muda só pela reavaliação do risco" : null}>{S(f, set, k, edicao ? R[k] : opcoes(k), dis || edicao)}</Campo>)}
      <Campo label="REG ID" dica="Preencher no formato REG_xxx">{<input className="filter-input" disabled={dis} placeholder="REG_xxx" title="Preencher no formato REG_xxx" value={f.reg_id || ""} onChange={e => set("reg_id")(e.target.value)} />}</Campo>
      <Campo label="Controle-chave"><label style={{ fontSize: 13 }}><input type="checkbox" disabled={dis} checked={!!f.chave} onChange={e => set("chave")(e.target.checked)} /> Sim</label></Campo>
      <Campo label="Evidências (texto)" span>{T(f, set, "evidencias", dis)}</Campo>
      <Campo label="Anexar evidências" span dica={`Até ${MAX_MB} MB por arquivo. Vão para a pasta do controle em Documentos Compartilhados (${K.getAmb() === "beta" ? "BETA" : "PRD"}_Evidencia_Controle/C####), como no Power App.`}>
        <Anexos value={f.anexos} onChange={set("anexos")} dis={dis} /></Campo>
      {comRiscos && <Campo label="Riscos relacionados *" span><Pick opts={optsRisco(d)} value={f.riscos} onChange={set("riscos")} disabled={dis} ph="Buscar risco" /></Campo>}
    </div>
  );
}
const ctrlVazio = { titulo: "", descricao: "", objetivo: "", area: "", tags: "", efetividade: "", frequencia: "", tipologia: "", operacionalizacao: "",
  reg_id: "", chave: false, evidencias: "", riscos: [], anexos: [] };
const OBRIG_CTRL = [["area", "Área"], ["titulo", "Título"], ["descricao", "Descrição"], ["objetivo", "Objetivo"]];
const ATRIB = [["efetividade", "Efetividade"], ["frequencia", "Frequência"], ["tipologia", "Tipologia"], ["operacionalizacao", "Operacionalização"]];

function FormControle({ c, d, riscoIni, gravacao, onClose, onSaved, toast }) {
  const edicao = !!c;
  const ini = edicao ? { titulo: c.titulo || "", descricao: c.descricao || "", objetivo: c.objetivo || "", area: c.area_id || "", tags: c.tags || "",
    efetividade: c.efetividade || "", frequencia: c.frequencia || "", tipologia: c.tipologia || "", operacionalizacao: c.operacionalizacao || "",
    reg_id: c.reg_id || "", chave: !!c.chave, evidencias: c.evidencias || "", riscos: c.risco_ids || [], anexos: [] }
    : { ...ctrlVazio, riscos: Array.isArray(riscoIni) ? [...riscoIni] : riscoIni ? [riscoIni] : [] };
  const [f, setF] = useState(ini);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState(null);           // resposta do SharePoint quando a gravação falha
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const erros = [...obrig(f, OBRIG_CTRL.concat(edicao ? [] : ATRIB)), ...(f.riscos.length ? [] : ["Relacione ao menos um risco"])];
  const leve = x => ({ ...x, riscos: [...x.riscos].sort(), anexos: (x.anexos || []).map(a => a.nome + a.tam) });   // sem o conteúdo dos arquivos
  const mudou = useMemo(() => JSON.stringify(leve(f)) !== JSON.stringify(leve(ini)), [f]);
  return (
    <Modal fixo oculto={saving} title={edicao ? `Editar ${c.codigo}` : "Novo controle"} sub={edicao ? c.area : "O ID (C + ID do item + 1000) é gravado na criação"} onClose={onClose}
      foot={<Rodape gravacao={gravacao} erros={erros} mudou={mudou} saving={saving} onClose={onClose} rotulo={edicao ? "Salvar alterações" : "Criar controle"}
        onSave={() => gravar(edicao ? `controles/${c.item_id}` : "controles", { ...f, etag: edicao ? c.etag : null }, toast, setSaving, res => onSaved(res, f), setErro)} />}>
      <CamposControle f={f} set={set} R={d.ref} edicao={edicao} gravacao={gravacao} d={d} comRiscos />
      <ListaErros erros={erros} mudou={mudou} />
      <ErroSrv e={erro} />
    </Modal>
  );
}

// ── Formulário de risco (3.3) ──────────────────────────────────────────────
const ROT_RISCO = { titulo: "Título do Risco", descricao: "Descrição", r0: "Categoria R0", r1: "Subcategoria R1", processos: "Processos relacionados" };
function FormRisco({ r, d, procIni, gravacao, onClose, onSaved, toast }) {
  const edicao = !!r, R = d.ref;
  const ini = edicao ? { titulo: r.titulo || "", descricao: r.descricao || "", r0: r.r0 || "", r1: r.r1_id || "", processos: r.processo_ids || [] }
    : { titulo: "", descricao: "", r0: "", r1: "", processos: procIni ? [procIni] : [], prob_inerente: "", impacto_inerente: "",
        prob_residual: "", impacto_residual: "", mitigacao: "", controles: [], controle_novo: { ...ctrlVazio } };
  const [f, setF] = useState(ini);
  const [conf, setConf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState(null);           // resposta do SharePoint quando a gravação falha
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const ctrls = Object.fromEntries(d.controles.map(c => [c.item_id, c]));
  const efs = f.mitigacao === "existente" ? f.controles.map(id => (ctrls[id] || {}).efetividade) : f.mitigacao === "novo" ? [f.controle_novo.efetividade] : [];
  const liberado = efs.some(e => BONS.includes(e));
  // sem controle bom, o residual fica travado igual ao inerente (R3.3)
  const ff = edicao || liberado ? f : { ...f, prob_residual: f.prob_inerente, impacto_residual: f.impacto_inerente };
  const gi = grauDe(ff.prob_inerente, ff.impacto_inerente), gr = grauDe(ff.prob_residual, ff.impacto_residual);
  let erros = obrig(ff, [["titulo", "Título"], ["descricao", "Descrição"], ["r0", "Categoria R0"], ["r1", "Subcategoria R1"]]);
  if (!ff.processos.length) erros.push("Relacione ao menos um processo");
  if (!edicao) {
    erros = erros.concat(obrig(ff, [["prob_inerente", "Probabilidade inerente"], ["impacto_inerente", "Impacto inerente"],
      ["prob_residual", "Probabilidade residual"], ["impacto_residual", "Impacto residual"]]));
    if (!ff.mitigacao) erros.push("Escolha a mitigação");
    if (ff.mitigacao === "existente" && !ff.controles.length) erros.push("Selecione ao menos um controle existente");
    if (NIVEL[gi] && NIVEL[gr] && NIVEL[gr] > NIVEL[gi]) erros.push(`Grau residual (${gr}) não pode ser maior que o inerente (${gi})`);
    if (ff.mitigacao === "novo") erros = erros.concat(obrig(ff.controle_novo, OBRIG_CTRL.concat(ATRIB)).map(e => "Novo controle: " + e));
  }
  const nv = v => Array.isArray(v) ? [...v].sort() : String(v ?? "").trim();
  const diff = edicao ? Object.keys(ini).filter(k => JSON.stringify(nv(f[k])) !== JSON.stringify(nv(ini[k]))) : [];
  const semArq = x => ({ ...x, controle_novo: x.controle_novo && { ...x.controle_novo, anexos: (x.controle_novo.anexos || []).map(a => a.nome + a.tam) } });
  const mudou = edicao ? diff.length > 0 : JSON.stringify(semArq(f)) !== JSON.stringify(semArq(ini));
  const salvar = () => gravar(edicao ? `riscos/${r.item_id}` : "riscos", { ...ff, etag: edicao ? r.etag : null }, toast, setSaving, onSaved, e => { setErro(e); setConf(false); });
  // Mudar a categoria R0 muda a baixa dos apontamentos abertos em que este é o 1º risco:
  // com Conformidade, "Assumir o risco" não aparece.
  const ehConf = x => x === "Conformidade";
  const apsR0 = edicao ? d.apontamentos.filter(a => a.aberto && a.risco_ids[0] === r.item_id) : [];
  const avisoR0 = edicao && f.r0 !== ini.r0 && ehConf(f.r0) !== ehConf(ini.r0) && apsR0.length
    ? `Atenção: com a categoria ${f.r0}, a opção "Assumir o risco" ${ehConf(f.r0) ? "deixa de aparecer" : "passa a aparecer"} na baixa de ${apsR0.map(a => a.codigo).join(", ")}.` : null;
  const dis = !gravacao;
  const setCN = k => v => setF(p => ({ ...p, controle_novo: { ...p.controle_novo, [k]: v } }));
  return (
    <Modal fixo oculto={saving} title={edicao ? `Editar ${r.codigo}` : "Novo risco"} sub={edicao ? "Grau, probabilidade e impacto mudam só pela reavaliação do risco" : "O ID (R + ID do item + 1000) é gravado na criação"}
      onClose={onClose}
      foot={conf ? <>
        <span style={{ marginRight: "auto", fontSize: 12.5 }}>Confirma a alteração de: {diff.map(k => <strong key={k} style={{ marginRight: 8 }}>✔ {ROT_RISCO[k]}</strong>)}</span>
        <button className="btn btn-ghost" onClick={() => setConf(false)}>Voltar</button>
        <button className="btn btn-primary" disabled={saving} onClick={salvar}>{saving ? "Salvando…" : "Confirmar"}</button></>
        : <Rodape gravacao={gravacao} erros={erros} mudou={mudou} saving={saving} onClose={onClose} rotulo={edicao ? "Revisar alterações" : "Criar risco"}
          onSave={edicao ? () => setConf(true) : salvar} />}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Campo label="Processos relacionados *" span><Pick opts={optsProc(d)} value={f.processos} onChange={set("processos")} disabled={dis} ph="Buscar processo por ID, macroprocesso ou nome" /></Campo>
        <Campo label="Título *" span>{T(f, set, "titulo", dis)}</Campo>
        <Campo label="Descrição *" span>{T(f, set, "descricao", dis, 80)}</Campo>
        <Campo label="Categoria R0 *">{S(f, set, "r0", R.r0, dis)}</Campo>
        <Campo label="Subcategoria R1 *">{S(f, set, "r1", R.r1, dis)}</Campo>
      </div>
      {edicao && avisoR0 && <div className="alert alert-warn" style={{ marginTop: 10, fontSize: 12.5 }}>{avisoR0}</div>}
      {!edicao && <>
        <div style={{ margin: "16px 0 8px", fontWeight: 600 }}>Mitigação</div>
        {[["nenhum", "Não se aplica – prosseguir sem controle"], ["existente", "Sim – selecionar controle existente"], ["novo", "Sim – formalizar novo controle"]].map(([k, l]) =>
          <label key={k} style={{ display: "block", fontSize: 13, marginBottom: 4 }}><input type="radio" disabled={dis} checked={f.mitigacao === k} onChange={() => set("mitigacao")(k)} /> {l}</label>)}
        {f.mitigacao === "existente" && <div style={{ marginTop: 8 }}><Pick opts={optsCtrl(d)} value={f.controles} onChange={set("controles")} disabled={dis} ph="Buscar controle (mostra a efetividade vigente)" /></div>}
        {f.mitigacao === "novo" && <div style={{ marginTop: 10, padding: 12, border: "1px solid var(--border)", borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 8 }}>O controle é criado junto com o risco e já fica ligado a ele.</div>
          <CamposControle f={f.controle_novo} set={setCN} R={R} gravacao={gravacao} d={d} /></div>}
        <div style={{ margin: "16px 0 8px", fontWeight: 600 }}>Probabilidade e impacto</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: 12, alignItems: "end" }}>
          <Campo label="Probabilidade inerente *">{S(f, set, "prob_inerente", R.probs, dis)}</Campo>
          <Campo label="Impacto inerente *">{S(f, set, "impacto_inerente", R.impactos, dis)}</Campo>
          <Campo label="Grau inerente"><Grau g={gi === "Indefinido" ? null : gi} /></Campo>
          <Campo label="Probabilidade residual *">{S(ff, set, "prob_residual", R.probs, dis || !liberado)}</Campo>
          <Campo label="Impacto residual *">{S(ff, set, "impacto_residual", R.impactos, dis || !liberado)}</Campo>
          <Campo label="Grau residual"><Grau g={gr === "Indefinido" ? null : gr} /></Campo>
        </div>
        {f.mitigacao && !liberado && <div className="alert alert-warn" style={{ marginTop: 10, fontSize: 12.5 }}><Icon name="alert" size={13} style={{verticalAlign:"-2px",marginRight:5}}/>{R.aviso_sem_controle} O residual fica igual ao inerente.</div>}
      </>}
      <ListaErros erros={erros} mudou={mudou} />
      <ErroSrv e={erro} />
    </Modal>
  );
}

// ── Reavaliação (3.3, R3.6): grava um ASSESSMENTS novo ─────────────────────
// doEncerramento: aberta pela baixa de apontamento (no Power App, quando chega o riscoId); só então vale
// a trava "com controle Efetivo o residual precisa cair".
function FormReavaliar({ r, d, gravacao, onClose, onSaved, toast, doEncerramento }) {
  const R = d.ref;
  const [novos, setNovos] = useState([]);                       // controles criados aqui (voltam pré-selecionados)
  const ctrls = d.controles.filter(c => r.controle_ids.includes(c.item_id)).concat(novos);
  const ini = { data: hojeISO(), area_resp: "", prob_inerente: r.prob_inerente || "", impacto_inerente: r.impacto_inerente || "",
    prob_residual: r.prob_residual || "", impacto_residual: r.impacto_residual || "", controle: "", controle_inexistente: false,
    efetividade: "", frequencia: "", tipologia: "", operacionalizacao: "", do_encerramento: !!doEncerramento };
  const [f, setF] = useState(ini);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState(null);           // resposta do SharePoint quando a gravação falha
  const [criando, setCriando] = useState(false);
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const escolher = (id, lista) => { const c = (lista || ctrls).find(x => x.item_id === id) || {};   // valores iniciais = vigentes do controle
    setF(p => ({ ...p, controle: id, efetividade: c.efetividade || "", frequencia: c.frequencia || "", tipologia: c.tipologia || "", operacionalizacao: c.operacionalizacao || "" })); };
  const ctrlNovo = novos.some(c => c.item_id === f.controle);   // controle recém-criado: atributos são os do cadastro
  const efOpts = f.controle_inexistente ? ["Inexistente"] : (R.efetividade || []).filter(e => e !== "Inexistente");
  const inerenteMudou = f.prob_inerente !== (r.prob_inerente || "") || f.impacto_inerente !== (r.impacto_inerente || "");
  const gi = grauDe(f.prob_inerente, f.impacto_inerente), gr = grauDe(f.prob_residual, f.impacto_residual);
  let erros = obrig(f, [["data", "Data do assessment"], ["area_resp", "Área responsável"], ["prob_inerente", "Probabilidade inerente"],
    ["impacto_inerente", "Impacto inerente"], ["prob_residual", "Probabilidade residual"], ["impacto_residual", "Impacto residual"], ["efetividade", "Efetividade"]]);
  if (!f.controle_inexistente && !f.controle) erros.push("Escolha o controle avaliado ou marque 'controle inexistente'");
  if (!f.controle_inexistente && f.efetividade && f.efetividade !== "Inexistente")
    erros = erros.concat(obrig(f, [["tipologia", "Tipologia"], ["frequencia", "Frequência"], ["operacionalizacao", "Operacionalização"]]));
  const k4 = ["prob_inerente", "impacto_inerente", "prob_residual", "impacto_residual"];
  if (k4.every(k => f[k] === (r[k] || ""))) erros.push("Nada mudou: altere probabilidade ou impacto para registrar a reavaliação");
  const G = NIVEL[gr], U = NIVEL[r.grau_residual], ef = f.efetividade;
  if (NIVEL[gi] && G && G > NIVEL[gi]) erros.push(`Grau residual (${gr}) não pode ser maior que o inerente (${gi})`);
  if (G && U) {
    if (ef === "Efetivo" && G > U) erros.push("O grau residual não pode aumentar quando o controle é Efetivo.");
    if (["Inefetivo", "Inexistente"].includes(ef) && G < U) erros.push(`O grau residual não pode ser reduzido quando o controle é ${ef}.`);
    if (doEncerramento && ef === "Efetivo" && r.grau_residual !== "Baixo" && G >= U) erros.push("O grau residual deve ser reduzido quando o controle é Efetivo.");
  }
  const dis = !gravacao;
  const semAtrib = f.controle_inexistente || f.efetividade === "Inexistente";
  // Apontamentos abertos deste risco que ficariam com criticidade acima do novo grau residual.
  const acima = NIVEL[gr] ? d.apontamentos.filter(a => a.aberto && a.risco_ids.includes(r.item_id) && a.criticidade !== "Externo"
    && (PESO[a.criticidade] || 0) > NIVEL[gr]) : [];
  return (
    <Modal fixo oculto={saving} title={`Reavaliar ${r.codigo}`} sub={`Grava um assessment novo; o risco não é alterado. Vigente: inerente ${r.grau_inerente || "—"}, residual ${r.grau_residual || "—"} (${r.fonte === "assessment" ? "assessment de " + fmtD(r.data_assessment) : "cadastro"})`}
      onClose={onClose}
      foot={<Rodape gravacao={gravacao} erros={erros} mudou={true} saving={saving} onClose={onClose} rotulo="Registrar reavaliação"
        onSave={() => gravar(`riscos/${r.item_id}/reavaliar`, f, toast, setSaving, onSaved, setErro)} />}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: 12, alignItems: "end" }}>
        <Campo label="Data do assessment *"><input type="date" className="filter-input" disabled={dis} value={f.data} onChange={e => set("data")(e.target.value)} /></Campo>
        <Campo label="Área responsável *">{S(f, set, "area_resp", R.area_resp, dis)}</Campo>
        <span />
        <Campo label="Probabilidade inerente *">{S(f, set, "prob_inerente", R.probs, dis)}</Campo>
        <Campo label="Impacto inerente *">{S(f, set, "impacto_inerente", R.impactos, dis)}</Campo>
        <Campo label="Grau inerente"><Grau g={gi === "Indefinido" ? null : gi} /></Campo>
        <Campo label="Probabilidade residual *">{S(f, set, "prob_residual", R.probs, dis)}</Campo>
        <Campo label="Impacto residual *">{S(f, set, "impacto_residual", R.impactos, dis)}</Campo>
        <Campo label="Grau residual"><Grau g={gr === "Indefinido" ? null : gr} /></Campo>
      </div>
      {inerenteMudou && <div className="alert alert-warn" style={{ marginTop: 10, fontSize: 12.5 }}><Icon name="alert" size={13} style={{verticalAlign:"-2px",marginRight:5}}/>A prob/impacto inerente foram alterados em relação à última avaliação. Verifique se a alteração está correta antes de prosseguir!</div>}
      <div style={{ margin: "16px 0 8px", fontWeight: 600, display: "flex", alignItems: "center", gap: 10 }}>Controle avaliado
        {gravacao && <button className="btn btn-ghost" style={{ marginLeft: "auto", fontSize: 12 }} onClick={() => setCriando(true)}>+ Novo controle</button>}</div>
      <label style={{ fontSize: 13 }}><input type="checkbox" disabled={dis} checked={f.controle_inexistente}
        onChange={e => setF(p => ({ ...p, controle_inexistente: e.target.checked, controle: "", efetividade: e.target.checked ? "Inexistente" : "",
          frequencia: "", tipologia: "", operacionalizacao: "" }))} /> Controle inexistente</label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 10 }}>
        {!f.controle_inexistente && <Campo label="Controle *" span>
          <select className="sel-filter" style={{ width: "100%" }} disabled={dis} value={f.controle} onChange={e => escolher(e.target.value)}>
            <option value="">{ctrls.length ? "Selecione" : "Este risco não tem controle relacionado: crie um ou marque 'Controle inexistente'"}</option>
            {ctrls.map(c => <option key={c.item_id} value={c.item_id}>{c.codigo} · {(c.titulo || "").slice(0, 90)} ({c.efetividade || "—"})</option>)}
          </select></Campo>}
        <Campo label="Efetividade *" dica={ctrlNovo ? "Do cadastro do controle novo" : null}>{S(f, set, "efetividade", efOpts, dis || f.controle_inexistente || ctrlNovo)}</Campo>
        {!semAtrib && <>
          <Campo label="Frequência *">{S(f, set, "frequencia", R.frequencia_assess, dis || ctrlNovo)}</Campo>
          <Campo label="Tipologia *">{S(f, set, "tipologia", R.tipologia, dis || ctrlNovo)}</Campo>
          <Campo label="Operacionalização *">{S(f, set, "operacionalizacao", R.operacionalizacao, dis || ctrlNovo)}</Campo></>}
      </div>
      {acima.length > 0 && <div className="alert alert-warn" style={{ marginTop: 10, fontSize: 12.5 }}>
        <Icon name="alert" size={13} style={{verticalAlign:"-2px",marginRight:5}}/>Com o residual {gr}, {acima.length === 1 ? "este apontamento aberto fica" : "estes apontamentos abertos ficam"} com criticidade acima do grau do risco:{" "}
        {acima.map(a => `${a.codigo} (${a.criticidade})`).join(", ")}. A criticidade não muda sozinha: se for o caso, ajuste no apontamento (pede justificativa e fica no histórico).</div>}
      {doEncerramento && <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 10 }}>Reavaliação da baixa de apontamento: com controle Efetivo, o grau residual precisa cair (exceto se já for Baixo).</div>}
      <ListaErros erros={erros} mudou={true} />
      <ErroSrv e={erro} />
      {criando && <FormControle d={d} riscoIni={[r.item_id]} gravacao={gravacao} toast={toast} onClose={() => setCriando(false)}
        onSaved={(res, fc) => { const c = { item_id: String(res.item_id), codigo: res.id, titulo: fc.titulo, efetividade: fc.efetividade,
          frequencia: fc.frequencia, tipologia: fc.tipologia, operacionalizacao: fc.operacionalizacao };
          const lista = [...ctrls, c]; setNovos(n => [...n, c]); setCriando(false); setF(p => ({ ...p, controle_inexistente: false })); escolher(c.item_id, lista); }} />}
    </Modal>
  );
}

// ── Aba Riscos ─────────────────────────────────────────────────────────────
function useCad() { return useGrc("cadastros"); }
function useGravacao(st) { const [gs] = useGrc("status"); return [!!gs.data?.gravacao && !st.refreshing && !st.loading, gs]; }
// Carregando: linhas-esqueleto com brilho (mostram que a lista está vindo, no lugar onde ela vai aparecer).
function Rodinha() { return <div className="ag-skel table-card" role="status" aria-label="Carregando">{[92, 78, 85, 64, 88, 70].map((w, i) => <i key={i} style={{ width: w + "%" }} />)}</div>; }

function DetalheRisco({ r, d, gravacao, onClose, onEdit, onReav, onCtrl }) {
  const ct = d.controles.filter(c => r.controle_ids.includes(c.item_id));
  const ap = d.apontamentos.filter(a => r.apontamento_ids.includes(a.item_id));
  const pr = d.processos.filter(p => r.processo_ids.includes(p.item_id));
  return (
    <Modal title={`${r.codigo} · ${(r.titulo || "").slice(0, 120)}`} sub={`${r.r0 || "—"} · ${r.r1 || "—"}`} onClose={onClose}
      foot={<>
        <button className="btn btn-ghost" style={{ marginRight: "auto" }} onClick={onClose}>Fechar</button>
        <button className="btn btn-ghost" disabled={!gravacao} onClick={onCtrl}>+ Controle para este risco</button>
        <K.BotaoEditar alvo={`riscos/${r.item_id}`} cls="btn btn-ghost" rotulo="Reavaliar" disabled={!gravacao} onClick={onReav} />
        <K.BotaoEditar alvo={`riscos/${r.item_id}`} disabled={!gravacao} onClick={onEdit} /></>}>
      <KV items={[["Grau inerente", <Grau g={r.grau_inerente} />], ["Grau residual", <Grau g={r.grau_residual} />],
        ["Prob. × impacto inerente", `${r.prob_inerente || "—"} × ${r.impacto_inerente || "—"}`], ["Prob. × impacto residual", `${r.prob_residual || "—"} × ${r.impacto_residual || "—"}`],
        ["Valor vigente", r.fonte === "assessment" ? `assessment de ${fmtD(r.data_assessment)}` : "cadastro (sem assessment)"], ["Processos", pr.length]]} />
      <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Descrição</div>
      <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{r.descricao || "—"}</div>
      <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Processos ({pr.length})</div>
      <table className="grc-t"><tbody>{pr.map(p => <tr key={p.item_id}><td className="cell-mono">{p.codigo}</td><td>{p.macro}</td><td className="w">{p.processo}</td><td>{p.area}</td></tr>)}
        {!pr.length && vazio("Sem processo", 4)}</tbody></table>
      <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Controles ({ct.length})</div>
      <table className="grc-t"><thead><tr><th>Controle</th><th>Título</th><th>Efetividade vigente</th><th>Área</th></tr></thead>
        <tbody>{ct.map(c => <tr key={c.item_id}><td className="cell-mono">{c.codigo}</td><td className="w">{c.titulo}</td><td><Ef e={c.efetividade} /></td><td>{c.area}</td></tr>)}
          {!ct.length && vazio("Sem controle relacionado", 4)}</tbody></table>
      <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Apontamentos ({ap.length})</div>
      <table className="grc-t"><tbody>{ap.map(a => <tr key={a.item_id}><td className="cell-mono">{a.codigo}</td><td className="w">{a.titulo}</td><td><K.Crit c={a.criticidade} /></td>
        <td>{a.aberto ? "Em aberto" : fmtD(a.fechamento)}</td></tr>)}{!ap.length && vazio("Sem apontamento", 4)}</tbody></table>
      <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Reavaliações ({r.historico.length})</div>
      <table className="grc-t"><thead><tr><th>Data</th><th>Inerente</th><th>Residual</th><th>Controle</th><th>Efetividade</th><th>Responsável</th></tr></thead>
        <tbody>{r.historico.map(h => <tr key={h.item_id} style={{ background: h.sim ? "var(--warning-soft)" : undefined }}><td className="cell-mono">{fmtD(h.data)}</td>
          <td><Grau g={h.grau_inerente} /></td><td><Grau g={h.grau_residual} /></td><td className="cell-mono">{h.controle || "—"}</td><td><Ef e={h.efetividade} /></td>
          <td style={{ fontSize: 11.5 }}>{h.responsavel || "—"}</td></tr>)}{!r.historico.length && vazio("Nenhuma reavaliação", 6)}</tbody></table>
    </Modal>
  );
}

const LBL_R = { r0: "Categoria", r1: "Subcategoria", gi: "Inerente", gr: "Residual", ctrl: "Controles", proc: "Processo" };
function Riscos({ toast }) {
  const [st, reload] = useCad();
  const [gravacao] = useGravacao(st);
  const amb = useAmb();
  const [f, setF] = useState({ q: "", r0: "", r1: "", gi: "", gr: "", ctrl: "", proc: "" });
  const [sel, setSel] = useState(() => (K.lerParam("riscos") || {}).item_id || null);   // aberto por outra tela
  const [modo, setModo] = useState(null);     // "novo" | "editar" | "reavaliar" | "controle"
  React.useEffect(() => { const f = () => { const p = K.lerParam("riscos"); if (p && p.item_id && K.livre()) { setSel(String(p.item_id)); setModo(null); } };
    window.addEventListener("grc-param", f); return () => window.removeEventListener("grc-param", f); }, []);
  const d = st.data;
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const temCtrl = r => r.controle_ids.length ? "Com controle" : "Sem controle";
  const dims = { r0: r => r.r0, r1: r => r.r1, gi: r => r.grau_inerente, gr: r => r.grau_residual, ctrl: temCtrl };
  const base = d ? d.riscos.filter(r => !f.q || norm(`${r.codigo} ${r.titulo}`).includes(norm(f.q))) : [];
  const rows = cross(base, dims, f);
  const r = sel && d ? d.riscos.find(x => x.item_id === sel) : null;
  const fim = x => { setModo(null); setSel(x.item_id || sel); reload("salvo"); };
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {!d ? <Rodinha /> : <>
        <div className="dupla">
          <Faixa titulo="O que os controles estão segurando" sub="Clique num grau para ver só esses riscos">
            <Fluxo titulo="Grau inerente vigente" sub="antes dos controles" data={contar(cross(base, dims, f, "gi"), dims.gi, GRAUS).filter(x => GRAUS.includes(x.k))} sel={f.gi} onPick={set("gi")} />
            <Fluxo titulo="Grau residual vigente" sub="depois dos controles" data={contar(cross(base, dims, f, "gr"), dims.gr, GRAUS).filter(x => GRAUS.includes(x.k))} sel={f.gr} onPick={set("gr")} />
          </Faixa>
          <Distribuicoes id="riscos" itens={[
            ["r0", "Categoria", <BarList title="Categoria R0" sub="riscos" data={contar(cross(base, dims, f, "r0"), dims.r0)} sel={f.r0} onPick={set("r0")} />, f.r0],
            ["r1", "Subcategoria", <BarList title="Subcategoria R1" sub="riscos" data={contar(cross(base, dims, f, "r1"), dims.r1)} sel={f.r1} onPick={set("r1")} max={6} />, f.r1],
            ["ctrl", "Mitigação", <BarList title="Mitigação" sub="controle relacionado" data={contar(cross(base, dims, f, "ctrl"), dims.ctrl)} sel={f.ctrl} onPick={set("ctrl")}
              cor={k => k === "Sem controle" ? "var(--danger)" : "var(--success)"} />, f.ctrl],
          ]} />
        </div>
        <Chips f={f} labels={LBL_R} onClear={k => set(k)("")} onClearAll={() => setF({ ...f, r0: "", r1: "", gi: "", gr: "", ctrl: "" })} />
        <div className="table-card">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", padding: 12 }}>
            <input className="filter-input" style={{ minWidth: 260 }} placeholder="Buscar ID ou título" value={f.q} onChange={e => set("q")(e.target.value)} />
            <span style={{ flex: 1 }} />
            <button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => { if (!K.livre()) return; setSel(null); setModo("novo"); }}>+ Novo risco</button>
          </div>
          <div style={{ overflow: "auto", maxHeight: "60vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>Risco</th><th>Título</th><th>R0</th><th>R1</th><th>Inerente</th><th>Residual</th><th>Vigente</th><th>Proc.</th><th>Ctrl.</th><th>Apont.</th></tr></thead>
              <tbody>{rows.slice(0, 400).map(x => tr(() => { if (!K.livre()) return; setSel(x.item_id); setModo(null); }, x.sim, <>
                <td className="cell-mono">{x.codigo}{simBadge(x.sim)}</td><td className="w"><div className="clip" title={x.titulo}>{x.titulo}</div></td>
                <td>{x.r0}</td><td><div className="clip" style={{ maxWidth: 180 }} title={x.r1}>{x.r1}</div></td>
                <td><Grau g={x.grau_inerente} /></td><td><Grau g={x.grau_residual} /></td>
                <td className="cell-mono" style={{ fontSize: 11 }}>{x.fonte === "assessment" ? fmtD(x.data_assessment) : "cadastro"}</td>
                <td className="cell-mono">{x.processo_ids.length}</td><td className="cell-mono">{x.controle_ids.length}</td><td className="cell-mono">{x.apontamento_ids.length}</td></>, x.item_id))}
                {!rows.length && vazio("Nenhum risco com esses filtros", 10)}</tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
            {rows.length} de {d.riscos.length}{rows.length > 400 ? " (mostrando 400)" : ""} · RISCOS + ASSESSMENTS {amb === "beta" ? "(beta)" : "ao vivo"} · filtros pelo valor vigente</div>
        </div>
        {r && !modo && <DetalheRisco r={r} d={d} gravacao={gravacao} onClose={() => setSel(null)} onEdit={() => setModo("editar")}
          onReav={() => setModo("reavaliar")} onCtrl={() => setModo("controle")} />}
        {modo === "novo" && <FormRisco d={d} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={fim} />}
        {modo === "editar" && r && <FormRisco r={r} d={d} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={fim} />}
        {modo === "reavaliar" && r && <FormReavaliar r={r} d={d} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={fim} />}
        {modo === "controle" && r && <FormControle d={d} riscoIni={r.item_id} gravacao={gravacao} toast={toast} onClose={() => setModo(null)}
          onSaved={() => { setModo(null); reload("salvo"); }} />}
      </>}
    </>
  );
}

// ── Aba Controles ──────────────────────────────────────────────────────────
const LBL_C = { ef: "Efetividade", area: "Área", freq: "Frequência", tip: "Tipologia", op: "Operacionalização" };
function Controles({ toast }) {
  const [st, reload] = useCad();
  const [gravacao] = useGravacao(st);
  const [f, setF] = useState({ q: "", ef: "", area: "", freq: "", tip: "", op: "" });
  const [sel, setSel] = useState(() => (K.lerParam("controles") || {}).item_id || null);   // aberto por outra tela
  const [modo, setModo] = useState(null);
  React.useEffect(() => { const f = () => { const p = K.lerParam("controles"); if (p && p.item_id && K.livre()) { setSel(String(p.item_id)); setModo(null); } };
    window.addEventListener("grc-param", f); return () => window.removeEventListener("grc-param", f); }, []);
  const d = st.data;
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const dims = { ef: c => c.efetividade, area: c => c.area, freq: c => c.frequencia, tip: c => c.tipologia, op: c => c.operacionalizacao };
  const base = d ? d.controles.filter(c => !f.q || norm(`${c.codigo} ${c.titulo}`).includes(norm(f.q))) : [];
  const rows = cross(base, dims, f);
  const c = sel && d ? d.controles.find(x => x.item_id === sel) : null;
  const rk = d ? Object.fromEntries(d.riscos.map(r => [r.item_id, r])) : {};
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {!d ? <Rodinha /> : <>
        <div className="dupla">
          {(() => { const efs = contar(cross(base, dims, f, "ef"), dims.ef, d.ref.efetividade), pa = empilhar(cross(base, dims, f, "area"), dims.area, dims.ef, d.ref.efetividade);
            return <Faixa titulo="Quais áreas têm controle que funciona" sub="Efetividade vigente, pela última avaliação. Clique para filtrar.">
              <div className="fx-tiles" style={{ marginBottom: 14 }}>{efs.map(x => <Bloco key={x.k} n={x.n} l={x.k} cor={EF_COR[x.k]} on={f.ef === x.k} dim={!!f.ef} onClick={() => set("ef")(f.ef === x.k ? "" : x.k)} />)}</div>
              <Empilhada title="Área" sub="controles por efetividade" linhas={pa.linhas} series={pa.series} cor={k => EF_COR[k] || "var(--c-neutral)"} sel={f.area} onPick={set("area")} max={6} />
            </Faixa>; })()}
          <Distribuicoes id="controles" itens={[
            ["freq", "Frequência", <BarList title="Frequência" sub="vigente" data={contar(cross(base, dims, f, "freq"), dims.freq)} sel={f.freq} onPick={set("freq")} max={6} />, f.freq],
            ["tip", "Tipologia", <BarList title="Tipologia" sub="vigente" data={contar(cross(base, dims, f, "tip"), dims.tip)} sel={f.tip} onPick={set("tip")} />, f.tip],
            ["op", "Operacionalização", <BarList title="Operacionalização" sub="vigente" data={contar(cross(base, dims, f, "op"), dims.op)} sel={f.op} onPick={set("op")} />, f.op],
          ]} />
        </div>
        <Chips f={f} labels={LBL_C} onClear={k => set(k)("")} onClearAll={() => setF({ ...f, ef: "", area: "", freq: "", tip: "", op: "" })} />
        <div className="table-card">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", padding: 12 }}>
            <input className="filter-input" style={{ minWidth: 260 }} placeholder="Buscar ID ou título" value={f.q} onChange={e => set("q")(e.target.value)} />
            <span style={{ flex: 1 }} />
            <button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => { if (!K.livre()) return; setSel(null); setModo("novo"); }}>+ Novo controle</button>
          </div>
          <div style={{ overflow: "auto", maxHeight: "60vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>Controle</th><th>Título</th><th>Área</th><th>Efetividade</th><th>Frequência</th><th>Tipologia</th><th>Operacion.</th><th>Chave</th><th>Riscos</th></tr></thead>
              <tbody>{rows.slice(0, 400).map(x => tr(() => { if (!K.livre()) return; setSel(x.item_id); setModo(null); }, x.sim, <>
                <td className="cell-mono">{x.codigo}{simBadge(x.sim)}</td><td className="w"><div className="clip" title={x.titulo}>{x.titulo}</div></td>
                <td>{x.area}</td><td><Ef e={x.efetividade} /></td><td>{x.frequencia}</td><td>{x.tipologia}</td><td>{x.operacionalizacao}</td>
                <td>{x.chave ? "Sim" : ""}</td><td className="cell-mono" style={{ fontSize: 11.5 }}>{x.risco_ids.map(i => (rk[i] || {}).codigo).filter(Boolean).slice(0, 4).join(", ")}{x.risco_ids.length > 4 ? "…" : ""}</td></>, x.item_id))}
                {!rows.length && vazio("Nenhum controle com esses filtros", 9)}</tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
            {rows.length} de {d.controles.length}{rows.length > 400 ? " (mostrando 400)" : ""} · atributos pelo último assessment do controle</div>
        </div>
        {c && !modo && <Modal title={`${c.codigo} · ${(c.titulo || "").slice(0, 120)}`} sub={`${c.area || "—"}${c.chave ? " · controle-chave" : ""}${c.tags ? " · " + c.tags : ""}`}
          onClose={() => setSel(null)} foot={<><button className="btn btn-ghost" style={{ marginRight: "auto" }} onClick={() => setSel(null)}>Fechar</button>
            <K.BotaoEditar alvo={`controles/${c.item_id}`} disabled={!gravacao} onClick={() => setModo("editar")} /></>}>
          <KV items={[["Efetividade", <Ef e={c.efetividade} />], ["Frequência", c.frequencia], ["Tipologia", c.tipologia], ["Operacionalização", c.operacionalizacao],
            ["Valor vigente", c.fonte === "assessment" ? `assessment de ${fmtD(c.data_assessment)}` : "cadastro"], ["REG ID", c.reg_id]]} />
          {[["Descrição", c.descricao], ["Objetivo", c.objetivo], ["Evidências", c.evidencias]].map(([l, v]) => <React.Fragment key={l}>
            <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>{l}</div><div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{v || "—"}</div></React.Fragment>)}
          <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Riscos relacionados ({c.risco_ids.length})</div>
          <table className="grc-t"><tbody>{c.risco_ids.map(i => rk[i]).filter(Boolean).map(r => <tr key={r.item_id}><td className="cell-mono">{r.codigo}</td>
            <td className="w">{r.titulo}</td><td><Grau g={r.grau_residual} /></td></tr>)}{!c.risco_ids.length && vazio("Sem risco", 3)}</tbody></table>
        </Modal>}
        {modo === "novo" && <FormControle d={d} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={x => { setModo(null); setSel(x.item_id); reload("salvo"); }} />}
        {modo === "editar" && c && <FormControle c={c} d={d} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={() => { setModo(null); reload("salvo"); }} />}
      </>}
    </>
  );
}

// ── Aba Processos ──────────────────────────────────────────────────────────
function FormProcesso({ p, d, gravacao, onClose, onSaved, toast, onAlinhar, inicial }) {
  const edicao = !!p, R = d.ref;
  const ini = edicao ? { macro: p.macro || "", processo: p.processo || "", descricao: p.descricao || "", area: p.area_id || "", diretoria: p.dire_id || "", riscos: [] }
    : { macro: "", processo: "", descricao: "", area: "", diretoria: "", riscos: [] };
  const [f, setF] = useState(inicial || ini);
  const [novoMacro, setNovoMacro] = useState(false);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState(null);           // resposta do SharePoint quando a gravação falha
  const set = k => v => setF(p_ => ({ ...p_, [k]: v }));
  const erros = obrig(f, [["macro", "Macroprocesso"], ["processo", "Título do processo"], ["descricao", "Descrição"], ["area", "Área"], ["diretoria", "Diretoria"]]);
  const mudou = JSON.stringify(f) !== JSON.stringify(ini);
  const mudaArea = edicao && (f.area !== ini.area || f.diretoria !== ini.diretoria);
  const dis = !gravacao;
  return (
    <Modal fixo oculto={saving} title={edicao ? `Editar ${p.codigo}` : "Novo processo"} sub={edicao ? "Mudar área ou diretoria abre o assistente para alinhar controles, apontamentos e planos abertos" : "O ID (GRCPR- + ID do item − 1) é gravado na criação"}
      onClose={onClose}
      foot={<Rodape gravacao={gravacao} erros={erros} mudou={mudou} saving={saving} onClose={onClose}
        rotulo={edicao ? (mudaArea ? "Revisar vinculados e salvar" : "Salvar alterações") : "Criar processo"}
        onSave={() => mudaArea && onAlinhar ? onAlinhar({ ...f, etag: p.etag })
          : gravar(edicao ? `processos/${p.item_id}` : "processos", { ...f, etag: edicao ? p.etag : null }, toast, setSaving, onSaved, setErro)} />}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Campo label="Macroprocesso *" span dica={!edicao && <label><input type="checkbox" disabled={dis} checked={novoMacro} onChange={e => { setNovoMacro(e.target.checked); set("macro")(""); }} /> Novo macroprocesso</label>}>
          {(novoMacro || edicao) ? <input className="filter-input" disabled={dis} value={f.macro} onChange={e => set("macro")(e.target.value)} />
            : S(f, set, "macro", R.macros, dis)}</Campo>
        <Campo label="Título do processo *" span>{T(f, set, "processo", dis)}</Campo>
        <Campo label="Descrição * (5W2H)" span>{T(f, set, "descricao", dis, 90)}</Campo>
        <Campo label="Área *">{S(f, set, "area", R.areas, dis)}</Campo>
        <Campo label="Diretoria *">{S(f, set, "diretoria", R.diretorias, dis)}</Campo>
        {!edicao && <Campo label="Riscos (opcional: recebem este processo)" span><Pick opts={optsRisco(d)} value={f.riscos} onChange={set("riscos")} disabled={dis} ph="Buscar risco" /></Campo>}
      </div>
      <ListaErros erros={erros} mudou={mudou} />
      <ErroSrv e={erro} />
    </Modal>
  );
}

// Assistente de alinhamento: roda ANTES de gravar. No fim grava o processo e os itens marcados juntos;
// fechar (✕) volta ao formulário sem gravar nada. Vêm marcados só os itens que estão na área antiga do processo.
function Alinhar({ p, cas, corpo, areaAntiga, gravacao, onClose, onDone, toast }) {
  const passos = [["controles", "Controles dos riscos do processo", "Área do controle"], ["apontamentos", "Apontamentos abertos desses riscos", "Área e diretoria"],
    ["planos", "Planos abertos desses apontamentos", "Área e diretoria"]];
  const [i, setI] = useState(0);
  const daAntiga = l => l.filter(x => String(x.area_id || "") === String(areaAntiga || "")).map(x => x.item_id);
  const [marc, setMarc] = useState({ controles: daAntiga(cas.controles), apontamentos: daAntiga(cas.apontamentos), planos: daAntiga(cas.planos) });
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState(null);           // resposta do SharePoint quando a gravação falha
  const [k, titulo, oque] = passos[i];
  const itens = cas[k];
  const tog = id => setMarc(m => ({ ...m, [k]: m[k].includes(id) ? m[k].filter(x => x !== id) : [...m[k], id] }));
  const total = marc.controles.length + marc.apontamentos.length + marc.planos.length;
  return (
    <Modal fixo oculto={saving} title={`Alinhar área: ${p.codigo}`} sub={`Passo ${i + 1} de 3 · ${titulo} · ${oque} passa a ser a do processo (${p.area} / ${p.diretoria})`} onClose={onClose}
      foot={<>
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--text-muted)" }}>{saving ? "Gravando no SharePoint…" : `${total} itens marcados nos 3 passos · nada é gravado até o fim (✕ volta ao formulário)`}</span>
        {i > 0 && <button className="btn btn-ghost" disabled={saving} onClick={() => setI(i - 1)}>Voltar</button>}
        <button className="btn btn-ghost" disabled={!gravacao || saving} title="Grava só a nova área do processo; controles, apontamentos e planos ficam como estão"
          onClick={() => gravar(`processos/${p.item_id}`, corpo, toast, setSaving, onDone, setErro)}>Salvar só o processo</button>
        {i < 2 ? <button className="btn btn-primary" onClick={() => setI(i + 1)}>Próximo</button>
          : <button className="btn btn-primary" disabled={!gravacao || saving} onClick={() => gravar(`processos/${p.item_id}`, { ...corpo, alinhar: marc }, toast, setSaving, onDone, setErro)}>
            {saving ? "Gravando…" : `Salvar processo e alinhar ${total} itens`}</button>}</>}>
      <div style={{ display: "flex", gap: 10, marginBottom: 8 }}>
        <a href="#" onClick={e => { e.preventDefault(); setMarc(m => ({ ...m, [k]: itens.map(x => x.item_id) })); }}>marcar todos</a>
        <a href="#" onClick={e => { e.preventDefault(); setMarc(m => ({ ...m, [k]: [] })); }}>desmarcar todos</a>
      </div>
      <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>Vêm marcados os que estão na área antiga do processo; os de outra área (em laranja) ficam desmarcados.</div>
      <table className="grc-t"><thead><tr><th></th><th>Item</th><th>Descrição</th><th>Área atual</th>{k !== "controles" && <th>Diretoria atual</th>}</tr></thead>
        <tbody>{itens.map(x => <tr key={x.item_id} onClick={() => tog(x.item_id)} style={{ cursor: "pointer" }}>
          <td><input type="checkbox" readOnly checked={marc[k].includes(x.item_id)} /></td><td className="cell-mono">{x.codigo}</td>
          <td className="w"><div className="clip" title={x.titulo || x.descricao}>{x.titulo || x.descricao}</div></td>
          <td style={{ color: String(x.area_id || "") === String(areaAntiga || "") ? undefined : "var(--warning)" }}>{x.area || "—"}</td>
          {k !== "controles" && <td>{x.diretoria || "—"}</td>}</tr>)}
          {!itens.length && vazio("Nada a alinhar neste passo", 5)}</tbody></table>
      <ErroSrv e={erro} />
    </Modal>
  );
}

// Mapa: macroprocesso → processo → riscos, controles e apontamentos ligados, sem abrir janela.
function MapaProcessos({ d, base, dims, f, setMacro, onAbrir, onRisco, gravacao }) {
  const macros = contar(cross(base, dims, f, "macro"), dims.macro), lista = cross(base, dims, f);
  const [foco, setFoco] = useState(null);
  const p = lista.find(x => x.item_id === foco) || lista[0];
  const lig = useMemo(() => { if (!p) return null;
    const rs = d.riscos.filter(r => r.processo_ids.includes(p.item_id)), rid = new Set(rs.map(r => r.item_id));
    return { rs, cs: d.controles.filter(c => c.risco_ids.some(x => rid.has(x))), as: d.apontamentos.filter(a => a.aberto && a.risco_ids.some(x => rid.has(x))) }; }, [p, d]);
  const graus = Object.fromEntries(d.riscos.map(r => [r.item_id, r.grau_residual]));
  const COR_G = { "Baixo": "#6ee7c0", "Médio": "#fde38a", "Alto": "#ff5c66", "Crítico": "#b07cff", "Efetivo": "#6ee7c0", "Parcialmente efetivo": "#fde38a", "Inefetivo": "#ff8ba0", "Inexistente": "#ff8ba0",
    "Baixa": "#6ee7c0", "Média": "#fde38a", "Alta": "#ff5c66", "Crítica": "#b07cff" };
  const Col = ({ t, itens }) => <div><h5>{t} ({itens.length})</h5>{itens.map(x => <p key={x.id}><i style={{ "--c": COR_G[x.c] || "#c3cfea" }} /><span>{x.t}<small>{x.id} · {x.c || "—"}</small></span></p>)}
    {!itens.length && <p>Nenhum</p>}</div>;
  return <div className="mp">
    <div className="ld-l" data-lista><h4>Macroprocessos</h4>
      <button type="button" className={`ld-i${!f.macro ? " on" : ""}`} aria-pressed={!f.macro} onClick={() => setMacro("")}><b>Todos</b><small>{cross(base, dims, f, "macro").length} processos</small></button>
      {macros.map(m => <button key={m.k} type="button" className={`ld-i${f.macro === m.k ? " on" : ""}`} aria-pressed={f.macro === m.k} onClick={() => setMacro(m.k)}><b>{m.k}</b><small>{m.n} processo{m.n === 1 ? "" : "s"}</small></button>)}</div>
    <div className="ld-l" data-lista><h4>Processos</h4>
      {lista.slice(0, 200).map(x => { const altos = x.risco_ids.filter(i => ["Alto", "Crítico"].includes(graus[i])).length;
        return <button key={x.item_id} type="button" className={`ld-i${p && p.item_id === x.item_id ? " on" : ""}`} aria-pressed={!!p && p.item_id === x.item_id} onClick={() => setFoco(x.item_id)}><b>{x.processo}</b>
          <small>{x.codigo} · {x.risco_ids.length} risco{x.risco_ids.length === 1 ? "" : "s"}{altos ? `, ${altos} alto${altos === 1 ? "" : "s"}` : ""}</small></button>; })}
      {lista.length > 200 && <p style={{ fontSize: 12, padding: "6px 12px", color: "var(--text-muted)" }}>Mostrando 200 de {lista.length}. Use a busca para achar os outros.</p>}
      {!lista.length && <p style={{ fontSize: 12.5, padding: "6px 12px", color: "var(--text-muted)" }}>Nenhum processo com esses filtros</p>}</div>
    {p && lig && <Faixa titulo={p.processo} sub={`${p.codigo} · ${p.area || "—"} · ${p.diretoria || "—"}`} acao={<>
      <button className="btn btn-primary btn-sm" onClick={() => onAbrir(p.item_id)}>Abrir processo</button>
      <button className="btn btn-ghost btn-sm" disabled={!gravacao} onClick={() => onRisco(p.item_id)}>+ Risco para este processo</button></>}>
      <div className="mp-c"><Col t="Riscos" itens={lig.rs.map(r => ({ id: r.codigo, t: r.titulo, c: r.grau_residual }))} />
        <Col t="Controles" itens={lig.cs.map(c => ({ id: c.codigo, t: c.titulo, c: c.efetividade }))} />
        <Col t="Apontamentos abertos" itens={lig.as.map(a => ({ id: a.codigo, t: a.titulo, c: a.criticidade }))} /></div></Faixa>}
  </div>;
}

const LBL_P = { dire: "Diretoria", area: "Área", macro: "Macroprocesso" };
function Processos({ toast }) {
  const [st, reload] = useCad();
  const [gravacao] = useGravacao(st);
  const [f, setF] = useState({ q: "", dire: "", area: "", macro: "" });
  const [sel, setSel] = useState(() => (K.lerParam("processos") || {}).item_id || null);   // aberto por outra tela
  const [modo, setModo] = useState(null);
  React.useEffect(() => { const f = () => { const p = K.lerParam("processos"); if (p && p.item_id && K.livre()) { setSel(String(p.item_id)); setModo(null); } };
    window.addEventListener("grc-param", f); return () => window.removeEventListener("grc-param", f); }, []);
  const [vis, setVis] = useState("mapa");
  const [alinhar, setAlinhar] = useState(null);        // corpo do formulário à espera do assistente
  const [alinharVolta, setAlinharVolta] = useState(null); // o que foi digitado, para voltar ao formulário
  const [verFech, setVerFech] = useState(false);
  const d = st.data;
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const dims = { dire: p => p.diretoria, area: p => p.area, macro: p => p.macro };
  const base = d ? d.processos.filter(p => !f.q || norm(`${p.codigo} ${p.macro} ${p.processo}`).includes(norm(f.q))) : [];
  const rows = cross(base, dims, f);
  const p = sel && d ? d.processos.find(x => x.item_id === sel) : null;
  // cascata (R5.4): processo → riscos → controles → apontamentos → planos
  const cas = useMemo(() => {
    if (!p || !d) return null;
    const rs = d.riscos.filter(r => r.processo_ids.includes(p.item_id)), rid = new Set(rs.map(r => r.item_id));
    const cs = d.controles.filter(c => c.risco_ids.some(x => rid.has(x)));
    const as = d.apontamentos.filter(a => a.risco_ids.some(x => rid.has(x)) && (verFech || a.aberto)), aid = new Set(as.map(a => a.item_id));
    const ps = d.planos.filter(x => aid.has(x.ap_id) && (verFech || x.aberto));
    return { rs, cs, as, ps };
  }, [p, d, verFech]);
  const salvo = x => { setModo(null); setAlinhar(null); setSel(x.item_id); reload("salvo"); };
  // Cascata aberta do processo para o assistente (mesma do servidor: controles, apontamentos e planos abertos).
  const casAberta = useMemo(() => {
    if (!p || !d) return null;
    const rid = new Set(d.riscos.filter(r => r.processo_ids.includes(p.item_id)).map(r => r.item_id));
    const controles = d.controles.filter(c => c.risco_ids.some(x => rid.has(x)));
    const apontamentos = d.apontamentos.filter(a => a.aberto && a.risco_ids.some(x => rid.has(x)));
    const aid = new Set(apontamentos.map(a => a.item_id));
    return { controles, apontamentos, planos: d.planos.filter(x => x.aberto && aid.has(x.ap_id)) };
  }, [p, d]);
  const sec = (t, n) => <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>{t} ({n})</div>;
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {!d ? <Rodinha /> : <>
        <div className="barra"><Abas rotulo="Visão" valor={vis} onChange={setVis} itens={[["mapa", "Mapa"], ["lista", "Lista"]]} />
          {vis === "mapa" && <><input className="filter-input" style={{ flex: "0 1 320px" }} placeholder="Buscar ID, macroprocesso ou processo" value={f.q} onChange={e => set("q")(e.target.value)} />
            <span style={{ flex: 1 }} /><button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => { if (!K.livre()) return; setSel(null); setModo("novo"); }}>+ Novo processo</button></>}</div>
        {vis === "mapa" && <MapaProcessos d={d} base={base} dims={dims} f={f} setMacro={set("macro")} onAbrir={id => { if (!K.livre()) return; setSel(id); setModo(null); }}
          onRisco={id => { if (!K.livre()) return; setSel(id); setModo("risco"); }} gravacao={gravacao} />}
        {vis === "lista" && <Distribuicoes id="processos" itens={[
          ["dire", "Diretoria", <BarList title="Diretoria" sub="processos" data={contar(cross(base, dims, f, "dire"), dims.dire)} sel={f.dire} onPick={set("dire")} />, f.dire],
          ["area", "Área", <BarList title="Área" sub="processos" data={contar(cross(base, dims, f, "area"), dims.area)} sel={f.area} onPick={set("area")} max={6} />, f.area],
          ["macro", "Macroprocesso", <BarList title="Macroprocesso" sub="processos" data={contar(cross(base, dims, f, "macro"), dims.macro)} sel={f.macro} onPick={set("macro")} max={6} />, f.macro],
        ]} />}
        <Chips f={f} labels={LBL_P} onClear={k => set(k)("")} onClearAll={() => setF({ ...f, dire: "", area: "", macro: "" })} />
        {vis === "lista" && <div className="table-card">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", padding: 12 }}>
            <input className="filter-input" style={{ minWidth: 260 }} placeholder="Buscar ID, macroprocesso ou processo" value={f.q} onChange={e => set("q")(e.target.value)} />
            <span style={{ flex: 1 }} />
            <button className="btn btn-primary btn-sm" disabled={!gravacao} onClick={() => { if (!K.livre()) return; setSel(null); setModo("novo"); }}>+ Novo processo</button>
          </div>
          <div style={{ overflow: "auto", maxHeight: "60vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>Processo</th><th>Macroprocesso</th><th>Nome</th><th>Área</th><th>Diretoria</th><th>Riscos</th></tr></thead>
              <tbody>{rows.slice(0, 400).map(x => tr(() => { if (!K.livre()) return; setSel(x.item_id); setModo(null); }, x.sim, <>
                <td className="cell-mono">{x.codigo}{simBadge(x.sim)}</td><td><div className="clip" style={{ maxWidth: 220 }} title={x.macro}>{x.macro}</div></td>
                <td className="w"><div className="clip" title={x.processo}>{x.processo}</div></td><td>{x.area}</td><td>{x.diretoria}</td>
                <td className="cell-mono">{x.risco_ids.length}</td></>, x.item_id))}
                {!rows.length && vazio("Nenhum processo com esses filtros", 6)}</tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>{rows.length} de {d.processos.length}{rows.length > 400 ? " (mostrando 400)" : ""}</div>
        </div>}
        {p && cas && !modo && !alinhar && <Modal title={`${p.codigo} · ${(p.processo || "").slice(0, 120)}`} sub={`${p.macro} · ${p.area} · ${p.diretoria}`} onClose={() => setSel(null)}
          foot={<><label style={{ marginRight: "auto", fontSize: 12 }}><input type="checkbox" checked={verFech} onChange={e => setVerFech(e.target.checked)} /> mostrar apontamentos e planos fechados</label>
            <button className="btn btn-ghost" disabled={!gravacao} onClick={() => setModo("risco")}>+ Risco para este processo</button>
            <K.BotaoEditar alvo={`processos/${p.item_id}`} disabled={!gravacao} onClick={() => setModo("editar")} /></>}>
          <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{p.descricao || "—"}</div>
          {sec("Riscos", cas.rs.length)}
          <table className="grc-t"><tbody>{cas.rs.map(r => <tr key={r.item_id}><td className="cell-mono">{r.codigo}</td><td className="w">{r.titulo}</td><td><Grau g={r.grau_residual} /></td></tr>)}
            {!cas.rs.length && vazio("Sem risco", 3)}</tbody></table>
          {sec("Controles desses riscos", cas.cs.length)}
          <table className="grc-t"><tbody>{cas.cs.map(c => <tr key={c.item_id}><td className="cell-mono">{c.codigo}</td><td className="w">{c.titulo}</td><td><Ef e={c.efetividade} /></td><td>{c.area}</td></tr>)}
            {!cas.cs.length && vazio("Sem controle", 4)}</tbody></table>
          {sec(verFech ? "Apontamentos desses riscos" : "Apontamentos abertos desses riscos", cas.as.length)}
          <table className="grc-t"><tbody>{cas.as.map(a => <tr key={a.item_id}><td className="cell-mono">{a.codigo}</td><td className="w">{a.titulo}</td><td>{a.area}</td>
            <td>{a.aberto ? "Em aberto" : fmtD(a.fechamento)}</td></tr>)}{!cas.as.length && vazio("Nenhum", 4)}</tbody></table>
          {sec(verFech ? "Planos desses apontamentos" : "Planos abertos desses apontamentos", cas.ps.length)}
          <table className="grc-t"><tbody>{cas.ps.map(x => <tr key={x.item_id}><td className="cell-mono">{x.codigo}</td><td className="w"><div className="clip" title={x.descricao}>{x.descricao}</div></td>
            <td>{x.area}</td><td className="cell-mono">{fmtD(x.prazo_vigente)}</td><td>{x.situacao === "Em aberto" || x.situacao === "Cancelado" ? x.situacao : fmtD(x.situacao)}</td></tr>)}
            {!cas.ps.length && vazio("Nenhum", 5)}</tbody></table>
        </Modal>}
        {modo === "novo" && <FormProcesso d={d} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={salvo} />}
        {modo === "editar" && p && !alinhar && <FormProcesso p={p} d={d} gravacao={gravacao} toast={toast} onClose={() => { setModo(null); setAlinharVolta(null); }} onSaved={salvo}
          inicial={alinharVolta} onAlinhar={corpo => { setAlinharVolta(corpo); setAlinhar(corpo); }} />}
        {modo === "risco" && p && <FormRisco d={d} procIni={p.item_id} gravacao={gravacao} toast={toast} onClose={() => setModo(null)} onSaved={() => { setModo(null); reload("salvo"); }} />}
        {alinhar && p && casAberta && <Alinhar p={{ ...p, area: (d.ref.areas.find(a => a.id === alinhar.area) || {}).nome, diretoria: (d.ref.diretorias.find(a => a.id === alinhar.diretoria) || {}).nome }}
          cas={casAberta} corpo={alinhar} areaAntiga={p.area_id} gravacao={gravacao} toast={toast} onClose={() => setAlinhar(null)}
          onDone={x => { setAlinharVolta(null); salvo(x); }} />}
      </>}
    </>
  );
}

// ── Fila "Planos propostos" (3.7) ──────────────────────────────────────────
const COR_ST = { "Em análise": "var(--warning)", "Aprovado": "var(--success)", "Reprovado": "var(--danger)" };
function PlanosPropostos({ toast }) {
  const [st, reload] = useGrc("planos-propostos");
  const [gs] = useGrc("status");
  const amb = useAmb();
  const [f, setF] = useState({ q: "", status: "Em análise", alerta: "" });
  const [sel, setSel] = useState(null);
  const [com, setCom] = useState("");
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState(null);           // resposta do SharePoint quando a gravação falha
  const C = st.data?.cadastros || [];
  const pode = !!gs.data?.gravacao_planos && !st.refreshing && !st.loading;
  const alerta = c => c.aviso ? "Apontamento não confere" : (c.plano && c.plano !== "ok") ? c.plano : null;
  const rows = C.filter(c => (!f.status || c.status === f.status) && (!f.alerta || alerta(c)) &&
    (!f.q || norm(`${c.apontamento} ${c.descricao} ${c.area} ${c.solicitante}`).includes(norm(f.q))));
  const [parte, maisPl] = K.useParte(rows, JSON.stringify(f));
  const c = sel && C.find(x => x.item_id === sel);
  const conta = s => C.filter(x => x.status === s).length;
  const decidir = dec => gravar(`planos-propostos/${c.item_id}/decisao`, { etag: c.etag, decisao: dec, comentario: com }, toast, setSaving,
    () => { setSel(null); setCom(""); reload("salvo"); }, setErro);
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {amb === "prd" && gs.data && !gs.data.gravacao_planos && <div className="alert" style={{ marginBottom: 14, fontSize: 12.5, background: "var(--surface)", border: "1px solid var(--border)" }}>
        <strong>Decidir pela ferramenta fica travado em Produção até o ajuste do fluxo de cadastro de plano de ação no Power Automate.</strong> Hoje esse fluxo ainda manda a aprovação pelo Teams.
        Se o app também decidir, uma resposta tardia no Teams regrava o cadastro e o plano sai duplicado. Para testar a fila, use o SharePoint beta.</div>}
      {amb === "beta" && <div className="alert" style={{ marginBottom: 14, fontSize: 12.5, background: "var(--surface)", border: "1px solid var(--border)" }}>
        No SharePoint beta a decisão grava só no site de teste. Em Produção, depois do ajuste, é o fluxo de cadastro de plano que cria o plano e manda o e-mail ao solicitante quando o status vira Aprovado ou Reprovado.</div>}
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {st.data && <Faixa titulo={conta("Em análise") ? `${conta("Em análise")} plano(s) esperando o aceite do GRC` : "Nenhum plano esperando o GRC agora"} sub="Planos de ação que as áreas sugeriram. Clique numa situação para trocar a lista.">
        <div className="fx-tiles">
          <Bloco n={conta("Em análise")} l="Em análise" cor="var(--c-err)" on={f.status === "Em análise" && !f.alerta} dim onClick={() => setF({ ...f, status: "Em análise", alerta: "" })} />
          <Bloco n={conta("Aprovado")} l="Aprovados" cor="var(--c-ok)" on={f.status === "Aprovado" && !f.alerta} dim onClick={() => setF({ ...f, status: "Aprovado", alerta: "" })} />
          <Bloco n={conta("Reprovado")} l="Reprovados" cor="var(--c-slate)" on={f.status === "Reprovado"} dim onClick={() => setF({ ...f, status: "Reprovado", alerta: "" })} />
          <Bloco n={C.filter(alerta).length} l="Para conferir" cor="var(--c-new)" on={!!f.alerta} dim onClick={() => setF({ ...f, status: "", alerta: "1" })} />
        </div></Faixa>}
      <div className="barra">
        <input className="filter-input" style={{ flex: "0 1 380px" }} placeholder="Buscar apontamento, descrição, área, solicitante" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />
        <Sel label="Status" value={f.status} onChange={v => setF({ ...f, status: v })} options={["Em análise", "Aprovado", "Reprovado"]} />
      </div>
      {st.loading && !st.data ? <Rodinha /> : <>
        <div className="fila g">{parte.map(x => { const al = alerta(x);
          return <button key={x.item_id} type="button" data-abrir className={`fc${al ? " al" : ""}`} onClick={() => { if (!K.livre()) return; setSel(x.item_id); setCom(""); setErro(null); }}>
            <div className="fc-l"><span className="badge" style={{ color: COR_ST[x.status], background: `color-mix(in srgb,${COR_ST[x.status]} 11%,transparent)` }}>{x.status}</span><span className="sp" /><span>enviado em {fmtD(x.criado)}</span></div>
            <h5>{x.descricao}</h5><small>Responde a {x.apontamento}{x.ap_titulo ? ` · ${x.ap_titulo.slice(0, 90)}` : ""}</small>
            <div className="fc-m"><span><em>Área</em>{x.area || "—"}</span><span><em>Prazo</em>{fmtD(x.prazo)}</span><span style={{ overflowWrap: "anywhere" }}><em>Solicitante</em>{x.solicitante || "—"}</span></div>
            <div style={{ marginTop: 10, fontSize: 12.5, color: al ? "var(--danger)" : "var(--text-muted)" }}><small>Conferência: </small>{al || (x.plano === "ok" ? x.planos_ids.join(", ") : "—")}</div>
          </button>; })}
          {!rows.length && <div className="fc" style={{ cursor: "default", textAlign: "center", color: "var(--text-muted)" }}>Nenhum cadastro com esses filtros</div>}</div>
        {maisPl && <div style={{ marginBottom: 10 }}>{maisPl}</div>}
        <div style={{ padding: "0 6px", fontSize: 12, color: "var(--text-muted)" }}>
          {rows.length} de {C.length} · CADASTRO_PLANOS_DE_ACAO · "Conferência" compara cada aprovado com os planos do apontamento (mesma descrição)</div>
      </>}
      {c && <Modal fixo oculto={saving} title={`Plano proposto para ${c.apontamento}`} sub={`${c.status} · enviado em ${fmtD(c.criado)} por ${c.solicitante || "—"}`} onClose={() => setSel(null)}
        foot={c.status !== "Em análise" ? <button className="btn btn-ghost" onClick={() => setSel(null)}>Fechar</button> : <>
          {!pode ? <span style={{ marginRight: "auto", fontSize: 12, color: "var(--text-muted)" }}>{amb === "prd" ? "Travado em Produção até o ajuste do fluxo de cadastro de plano." : "Aguarde a atualização terminar."}</span>
            : <span style={{ marginRight: "auto", fontSize: 12, color: "var(--text-muted)" }}>Reprovar exige justificativa.</span>}
          <button className="btn btn-ghost" disabled={!pode || saving || !com.trim()} onClick={() => decidir("Reprovado")}>Reprovar</button>
          <button className="btn btn-primary" disabled={!pode || saving} onClick={() => decidir("Aprovado")}>{saving ? "Gravando…" : "Aprovar"}</button></>}>
        {c.aviso && <div className="alert alert-warn" style={{ fontSize: 12.5 }}><Icon name="alert" size={13} style={{verticalAlign:"-2px",marginRight:5}}/>{c.aviso}</div>}
        <KV items={[["Apontamento", c.ap_titulo ? `${c.apontamento} · ${c.ap_titulo.slice(0, 80)}` : c.apontamento], ["Criticidade", <K.Crit c={c.ap_criticidade} />], ["Área", c.area], ["Diretoria", c.diretoria],
          ["Abertura", fmtD(c.abertura)], ["Prazo", fmtD(c.prazo)], ["Decidido por", c.aprovado_por], ["Plano gerado", c.plano === "ok" ? c.planos_ids.join(", ") : c.plano]]} />
        <div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Descrição do plano</div>
        <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>{c.descricao || "—"}</div>
        {c.observacoes && <><div style={{ margin: "14px 0 6px", fontWeight: 600 }}>Observações</div><div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{c.observacoes}</div></>}
        {c.status === "Em análise" && <Campo label="Comentário (obrigatório para reprovar; vai no e-mail)" span>
          <textarea className="field-textarea" disabled={!pode} value={com} onChange={e => setCom(e.target.value)} style={{ width: "100%", minHeight: 70, marginTop: 12 }} /></Campo>}
        <ErroSrv e={erro} />
      </Modal>}
    </>
  );
}

Object.assign(window.GrcKit, { FormControle, FormReavaliar, Pick, Grau, Ef, Rodape, ListaErros, gravar, obrigCampos: obrig, Rodinha });

Object.assign(window.GrcPages, {
  riscos: { label: "Riscos", titulo: "Riscos", icon: "shield", grupo: "Cadastros", ordem: 2, C: K.wrap(Riscos) },
  controles: { label: "Controles", titulo: "Controles", icon: "sliders", grupo: "Cadastros", ordem: 3, C: K.wrap(Controles) },
  processos: { label: "Processos", titulo: "Processos", icon: "flow", grupo: "Cadastros", ordem: 4, C: K.wrap(Processos) },
  planos: { label: "Planos propostos", titulo: "Fila de Planos propostos", icon: "route", grupo: "Filas de trabalho", ordem: 2, C: K.wrap(PlanosPropostos),
    pend: { path: "planos-propostos", conta: d => (d.cadastros || []).filter(c => c.status === "Em análise").length } },
});
})();
