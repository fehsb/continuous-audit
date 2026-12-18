// Saúde do cadastro: o que está incompleto, incoerente ou fora da regra, numa tela só.
// Só lê e aponta (grc/saude.py); a correção é feita na tela de sempre, pelo atalho de cada item.
(function () {
const K = window.GrcKit;
const { useState } = React;
const AREAS = [["riscos", "Riscos"], ["apontamentos", "Apontamentos e planos"], ["controles", "Controles"], ["processos", "Processos"]];
const TIPO = { regra: ["Fere regra", "var(--danger)"], atencao: ["Atenção", "var(--c-err)"], organizacao: ["Organização", "var(--text-subtle)"] };
const ABA = { risco: "riscos", controle: "controles", processo: "processos", apontamento: "apontamentos", plano: "apontamentos" };
const MAX = 60;

function abrir(it) {
  const id = it.tipo === "plano" ? it.ap_item_id : it.item_id;
  if (id && window.GrcIr) window.GrcIr(ABA[it.tipo], { item_id: String(id) });
}
const Chip = ({ it }) => it.tipo === "par"
  ? <span className="sd-par"><Chip it={it.itens[0]} /><i>×</i><Chip it={it.itens[1]} /></span>
  : <button className="sd-chip" onClick={() => abrir(it)} disabled={!(it.tipo === "plano" ? it.ap_item_id : it.item_id)}
      title={it.tipo === "plano" ? "Abre o apontamento deste plano" : "Abrir"}>{it.codigo || "—"}</button>;

function Linha({ c }) {
  const [on, setOn] = useState(false), [todos, setTodos] = useState(false);
  const itens = todos ? c.itens : c.itens.slice(0, MAX);
  return (
    <div className={`sd-row${on ? " on" : ""}`}>
      <button className="sd-head" aria-expanded={on} onClick={() => setOn(!on)}>
        <i className="sd-dot" style={{ background: TIPO[c.tipo][1] }} title={TIPO[c.tipo][0]} aria-label={TIPO[c.tipo][0]} />
        <span className="sd-tt">{c.titulo}</span>
        <span className="sd-n">{c.n}</span>
        <span className="sd-chev" aria-hidden="true">›</span>
      </button>
      {on && <div className="sd-body">
        <p>{c.explica}</p>
        <div className="sd-chips">{itens.map((it, i) => <Chip key={i} it={it} />)}</div>
        {c.itens.length > MAX && !todos && <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setTodos(true)}>Mostrar todos ({c.itens.length})</button>}
      </div>}
    </div>);
}

function Saude({ toast }) {
  const [st, reload] = K.useGrc("saude");
  const V = st.data?.verificacoes || [];
  const com = V.filter(c => c.n), sem = V.filter(c => !c.n);
  const conta = t => com.filter(c => c.tipo === t).reduce((s, c) => s + c.n, 0);
  return (
    <>
      <K.StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {!st.data && !st.err && <div className="ag-skel table-card" role="status" aria-label="Carregando">{[92, 78, 85, 64].map((w, i) => <i key={i} style={{ width: w + "%" }} />)}</div>}
      {st.data && <>
        <div className="sd-top">
          <div className="sd-sum"><b>{com.length}</b> de {V.length} verificações têm itens para olhar</div>
          <div className="sd-leg">{Object.entries(TIPO).map(([k, [l, cor]]) => <span key={k}><i className="sd-dot" style={{ background: cor }} />{l} <b>{conta(k)}</b></span>)}</div>
        </div>
        <div className="sd-grid">
          {AREAS.map(([a, nome]) => { const cs = com.filter(c => c.area === a); if (!cs.length) return null;
            return <section key={a} className="table-card sd-card"><h3>{nome}</h3>{cs.map(c => <Linha key={c.id} c={c} />)}</section>; })}
        </div>
        {sem.length > 0 && <p className="sd-ok">Sem ocorrência: {sem.map(c => c.titulo.toLowerCase()).join(" · ")}.</p>}
        <p className="sd-ok">Números da base inteira, sem filtro. Situações de apontamentos e planos seguem a regra do Painel. Esta tela só mostra; nada é alterado aqui.</p>
      </>}
    </>);
}

const novo = { ...window.GrcPages };
novo.saude = { label: "Saúde do cadastro", titulo: "Saúde do cadastro", icon: "check", grupo: "Acompanhar", ordem: 4, C: K.wrap(Saude) };
window.GrcPages = novo;
})();
