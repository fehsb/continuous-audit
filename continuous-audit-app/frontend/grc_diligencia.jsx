// Aba "Diligência": réplica da página "Diligência com Apontamentos" do PBI
// "[PRD] Dashboard Apontamentos de Riscos". O cálculo é do servidor (grc/diligencia.py);
// aqui só datas, filtros e desenho. Usa as peças de grc.jsx (window.GrcKit).
(function () {
if (!window.GrcKit || !window.GrcPages) return;
const { useState, useMemo } = React;
const K = window.GrcKit;
const { useGrc, StatusBar, Sel, Modal, KV, fmtD, norm, Empilhada, Legenda, StBadge, CRIT_COR, Faixa, Abas } = K;

const ST5 = [["conc", "Concluído"], ["and", "Em andamento"], ["atr_cp", "Em atraso c/ plano"], ["atr_sp", "Em atraso s/ plano"], ["repl", "Prazo replanejado"]];
const ST5_COR = { "Concluído": "var(--success)", "Em andamento": "var(--c-trt)", "Em atraso c/ plano": "var(--danger)",
  "Em atraso s/ plano": "var(--c-crit)", "Prazo replanejado": "var(--c-err)" };
const PRAZO_COR = { "Dentro do prazo": "var(--success)", "Fora do prazo": "var(--danger)" };
const AGING_COR = { "Até 30 dias": "var(--c-amber)", "Entre 30 a 90 dias": "var(--c-per)", "Entre 30 e 90 dias": "var(--c-per)", "Acima de 90 dias": "var(--danger)" };
const RAS_COR = { "Dentro dos limites da RAS": "var(--success)", "Dentro do Prazo estendido (com aprovação)": "var(--c-trt)",
  "Acima dos limites da RAS": "var(--danger)", "Plano de ação em atraso": "var(--c-err)" };
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const triRot = s => `${MES[+s.slice(5, 7) - 1]}/${s.slice(2, 4)}`;
const pc = (x, casas = 0) => x == null ? "—" : `${(100 * x).toFixed(casas).replace(".", ",")}%`;
const sinal = n => n > 0 ? `+${n}` : `${n}`;
const pp = x => { const v = Math.round(1000 * x) / 10; return `${v > 0 ? "+" : ""}${String(v).replace(".", ",")} p.p.`; };

function DataIn({ label, value, onChange }) {
  return (
    <div className="filter-group">
      <span className="filter-label">{label}</span>
      <input type="date" className="filter-input" style={{ width: 140 }} value={value || ""} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

// Cartão do comparativo: número grande + linha de apoio
function Cartao({ titulo, valor, extra, rodape, bomQuandoCai }) {
  const n = parseInt(valor, 10);
  const cor = !n ? "var(--text)" : (n < 0) === !!bomQuandoCai ? "var(--success)" : "var(--danger)";
  return (
    <div className="grc-ch" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{titulo}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontSize: 26, fontWeight: 700, color: cor, fontFamily: "var(--mono)" }}>{valor}</span>
        {extra && <span style={{ fontSize: 12, color: "var(--text)" }}>{extra}</span>}
      </div>
      {rodape && <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{rodape}</div>}
    </div>
  );
}

// Colunas por trimestre (empilhadas) com o percentual escrito embaixo — um só eixo.
function ColTri({ title, sub, pontos, series, cor, pctKey, pctLabel }) {
  const top = Math.max(1, ...pontos.map(p => series.reduce((s, [k]) => s + (p[k] || 0), 0)));
  return (
    <div className="grc-ch">
      <h4>{title}<small>{sub}</small></h4>
      <Legenda series={series.map(s => s[1]).concat(pctLabel ? [] : [])} cor={l => cor(l)} />
      <div className="grc-cols" style={{ height: 150 }}>
        {pontos.map(p => {
          const tot = series.reduce((s, [k]) => s + (p[k] || 0), 0);
          return (
            <div key={p.data} className="grc-col" style={{ cursor: "default" }}
              title={`${fmtD(p.data)}: ${series.map(([k, l]) => `${l} ${p[k] || 0}`).join(" · ")} · ${pctLabel} ${pc(p[pctKey])}`}>
              <span className="v">{tot || ""}</span>
              <span className="grc-colst" style={{ height: `${(tot / top) * 100}%` }}>
                {series.map(([k, l]) => <span key={k} style={{ height: `${tot ? (100 * (p[k] || 0)) / tot : 0}%`, background: cor(l) }} />)}
              </span>
              <span className="x">{triRot(p.data)}</span>
              <span className="x" style={{ fontFamily: "var(--mono)", color: "var(--text)" }}>{pc(p[pctKey])}</span>
            </div>);
        })}
      </div>
      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>Linha de baixo: {pctLabel}</div>
    </div>
  );
}

function Tile({ label, val, cor }) {
  return <div style={{ textAlign: "center", padding: "8px 10px", borderRadius: 10, border: "1px solid var(--border)", minWidth: 96 }}>
    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{label}</div>
    <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "var(--mono)", color: cor || "var(--text)" }}>{val}</div></div>;
}

function Ciclo({ titulo, c, onDire }) {
  const linhas = c.linhas.map(l => ({ k: l.diretoria, n: l.total, v: Object.fromEntries(ST5.map(([k, lb]) => [lb, l[k]])) }));
  const prazo = c.linhas.filter(l => l.dentro + l.fora).map(l => ({ k: l.diretoria, n: l.dentro + l.fora, v: { "Dentro do prazo": l.dentro, "Fora do prazo": l.fora } }));
  const df = c.dentro + c.fora;
  return (
    <>
      <div style={{ fontWeight: 600, fontSize: 13, margin: "6px 0 8px" }}>{titulo}</div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.5fr) auto minmax(0,1fr)", gap: 12, marginBottom: 14, alignItems: "start" }}>
        <Empilhada title="Status dos apontamentos por diretoria" sub="clique para filtrar a diretoria" linhas={linhas}
          series={ST5.map(s => s[1])} cor={s => ST5_COR[s]} onPick={onDire} max={10} />
        <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 8 }}>
          <Tile label="Total CERC" val={c.total} /><Tile label="Concluídos" val={c.concluidos} cor="var(--success)" />
          <Tile label="Em atraso" val={c.em_atraso} cor="var(--danger)" />
        </div>
        <Empilhada title="Concluídos dentro e fora do prazo" sub={df ? `CERC: ${pc(c.dentro / df)} dentro · ${pc(c.fora / df)} fora` : ""}
          linhas={prazo} series={["Dentro do prazo", "Fora do prazo"]} cor={s => PRAZO_COR[s]} pct max={10} />
      </div>
    </>
  );
}

function TabPct({ title, sub, cols, linhas, cel, total, rodape }) {
  return (
    <div className="grc-ch" style={{ overflow: "auto" }}>
      <h4>{title}<small>{sub}</small></h4>
      <table className="grc-t"><thead><tr><th>Diretoria</th>{cols.map(c => <th key={c} style={{ textAlign: "right" }}>{c}</th>)}</tr></thead>
        <tbody>{linhas.map(l => <tr key={l.diretoria}><td>{l.diretoria}</td>{cols.map(c => <td key={c} className="cell-mono" style={{ textAlign: "right" }}>{cel(l, c)}</td>)}</tr>)}
          {total && <tr style={{ fontWeight: 700 }}><td>Total</td>{cols.map(c => <td key={c} className="cell-mono" style={{ textAlign: "right" }}>{total(c)}</td>)}</tr>}
          {!linhas.length && <tr><td colSpan={cols.length + 1} style={{ color: "var(--text-muted)" }}>Sem dados no período</td></tr>}</tbody></table>
      {rodape && <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>{rodape}</div>}
    </div>
  );
}

const corPct = v => v == null ? "inherit" : v >= .3 ? "var(--danger)" : v >= .15 ? "var(--c-err)" : "var(--text)";

function Diligencia({ toast }) {
  const [q, setQ] = useState({ corte: "", d1: "", d2: "", ini: "", fim: "", origem: "", diretoria: "", area: "", criticidade: "" });
  const qs = Object.entries(q).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const [st, reload] = useGrc("diligencia" + (qs ? "?" + qs : ""));
  const [t, setT] = useState({ q: "", status: "", ras: "", plano: "" });
  const [sel, setSel] = useState(null);
  const [vis, setVis] = useState("comp");
  const d = st.data;
  const set = k => v => setQ(p => ({ ...p, [k]: v }));
  const op = d?.opcoes || {};
  const tab = useMemo(() => (d?.tabela || []).filter(a =>
    (!t.status || a.status === t.status) && (!t.ras || (a.ras || "").includes(t.ras)) &&
    (!t.plano || (t.plano === "Sim") === a.tem_plano) &&
    (!t.q || norm(`${a.id} ${a.titulo}`).includes(norm(t.q)))), [d, t]);
  const k = d?.kpis;
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
        <K.Filtros ativos={Object.values(q).filter(Boolean).length}><DataIn label="Data de corte (início)" value={q.corte || d?.corte} onChange={set("corte")} />
        <DataIn label="Comparar de" value={q.d1 || d?.d1} onChange={set("d1")} />
        <DataIn label="até" value={q.d2 || d?.d2} onChange={set("d2")} />
        <Sel label="Origem" value={q.origem} onChange={set("origem")} options={op.origem || []} />
        <Sel label="Diretoria" value={q.diretoria} onChange={set("diretoria")} options={op.diretoria || []} />
        <Sel label="Área" value={q.area} onChange={set("area")} options={op.area || []} />
        <Sel label="Criticidade" value={q.criticidade} onChange={set("criticidade")} options={op.criticidade || []} />
        {qs && <button className="btn btn-ghost btn-sm" onClick={() => setQ({ corte: "", d1: "", d2: "", ini: "", fim: "", origem: "", diretoria: "", area: "", criticidade: "" })}>Limpar</button>}</K.Filtros>
      </div>
      {st.loading && !d ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> : d && <>
        <Faixa titulo={`Comparativo de apontamentos: ${fmtD(d.d1)} vs ${fmtD(d.d2)}`} sub="O que mudou na carteira entre as duas datas">
        <div className="dl-c">
          <Cartao titulo="Apontamentos concluídos no período" valor={sinal(k.concluidos)} extra={`${k.concluidos_fora} fora do prazo`}
            rodape={`${pp(k.pp_concluidos)} de concluídos em relação ao ciclo anterior`} />
          <Cartao titulo="Apontamentos em atraso" valor={sinal(k.atraso)} bomQuandoCai
            extra={k.pct_atraso == null ? "" : `${k.pct_atraso > 0 ? "+" : ""}${pc(k.pct_atraso, 1)} em relação ao ciclo anterior`}
            rodape={`${pp(k.pp_atraso)} em atraso em relação ao ciclo anterior`} />
          <Cartao titulo="Sem plano de ação" valor={sinal(k.sem_plano)} bomQuandoCai rodape={`${pp(k.pp_sem_plano)} sem plano em relação ao ciclo anterior`} />
          <Cartao titulo="Com prazo replanejado" valor={sinal(k.replanejados)} bomQuandoCai rodape="variação entre as duas datas" />
        </div></Faixa>
        <div style={{ marginBottom: 14 }}><Abas rotulo="Análise" valor={vis} onChange={setVis} itens={[["comp", "Trimestres e ciclos"], ["conc", "Concluídos"], ["ras", "Status RAS"], ["rel", `Relação (${tab.length})`]]} /></div>
        {vis === "comp" && <>
        <div className="grc-charts" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
          <ColTri title="Apontamentos em atraso por trimestre" sub="foto no 1º dia de cada trimestre" pontos={d.trimestres}
            series={[["atraso", "Em atraso"]]} cor={() => "var(--danger)"} pctKey="pct_atraso" pctLabel="% em atraso sobre o total em aberto" />
          <ColTri title="Concluídos por trimestre" sub="fechados nos 3 meses anteriores a cada ponto" pontos={d.trimestres}
            series={[["dentro", "Dentro do prazo"], ["fora", "Fora do prazo"]]} cor={l => PRAZO_COR[l]} pctKey="pct_fora" pctLabel="% concluídos fora do prazo" />
        </div>
        <Ciclo titulo={`Ciclo mais recente (de ${fmtD(d.corte)} a ${fmtD(d.d2)})`} c={d.ciclo_atual} onDire={set("diretoria")} />
        <Ciclo titulo={`Ciclo anterior (de ${fmtD(d.corte)} a ${fmtD(d.d1)})`} c={d.ciclo_anterior} onDire={set("diretoria")} />
        </>}

        {vis === "conc" && <><div style={{ display: "flex", gap: 10, alignItems: "flex-end", margin: "8px 0 10px", flexWrap: "wrap" }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginRight: 8 }}>Diligência dos concluídos · período de conclusão</div>
          <DataIn label="de" value={q.ini || d.conc_ini} onChange={set("ini")} />
          <DataIn label="até" value={q.fim || d.conc_fim} onChange={set("fim")} />
        </div>
        <div className="grc-charts" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))" }}>
          <TabPct title="% concluídos fora do prazo" sub="por criticidade, sobre o total concluído da diretoria"
            cols={[...K.CRIT_ORDEM.filter(c => d.fora_prazo.criticidades.includes(c)), "Total"]} linhas={d.fora_prazo.linhas}
            cel={(l, c) => { const v = c === "Total" ? l.total : l[c]; return <span style={{ color: corPct(v), fontWeight: c === "Total" ? 700 : 400 }}>{v == null ? "" : pc(v)}</span>; }}
            total={c => c === "Total" ? pc(d.fora_prazo.total) : ""} />
          <TabPct title="% concluídos com entrega parcial" sub="entre os concluídos fora do prazo" cols={["% entrega parcial"]}
            linhas={d.entrega_parcial.linhas} cel={l => pc(l.pct)} total={() => pc(d.entrega_parcial.total)}
            rodape="Entrega parcial: concluído fora do prazo, com mais de um plano de ação e pelo menos um plano concluído dentro do prazo." />
          <TabPct title={'Aging dos "Altos" concluídos fora do prazo'} sub="dias de atraso na conclusão" cols={[...d.aging_altos.buckets, "Total"]}
            linhas={d.aging_altos.linhas} cel={(l, c) => (c === "Total" ? l.total : l[c]) || ""}
            total={c => d.aging_altos.linhas.reduce((s, l) => s + (c === "Total" ? l.total : l[c]), 0)} />
        </div></>}

        {vis === "ras" && <div className="grc-charts" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
          <Empilhada title="Aging dos apontamentos abertos acima da RAS" sub="dias além do limite da RAS"
            linhas={d.aging_ras.linhas.map(l => ({ k: l.diretoria, n: l.total, v: Object.fromEntries(d.aging_ras.buckets.map(b => [b, l[b]])) }))}
            series={d.aging_ras.buckets} cor={s => AGING_COR[s]} onPick={set("diretoria")} sel={q.diretoria} />
          <Empilhada title="% concluídos por diretoria e status RAS" sub={`fechados de ${fmtD(d.corte)} a ${fmtD(d.d2)}`} pct
            linhas={d.ras_concluidos.linhas.map(l => ({ k: l.diretoria, n: l.total, v: Object.fromEntries(d.ras_concluidos.grupos.map(g => [g, l[g]])) }))}
            series={d.ras_concluidos.grupos.filter(g => d.ras_concluidos.linhas.some(l => l[g]))} cor={s => RAS_COR[s]} onPick={set("diretoria")} sel={q.diretoria} />
        </div>}

        {vis === "rel" && <div className="table-card">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", padding: "10px 13px", flexWrap: "wrap", borderBottom: "1px solid var(--border)" }}>
            <div style={{ fontWeight: 600, marginRight: 8 }}>Relação de apontamentos · status RAS</div>
            <K.Filtros ativos={[t.status, t.ras, t.plano].filter(Boolean).length}><Sel label="Status" value={t.status} onChange={v => setT(p => ({ ...p, status: v }))} options={["Em atraso", "Prazo replanejado", "Em andamento", "Concluído"]} />
            <Sel label="Status RAS" value={t.ras} onChange={v => setT(p => ({ ...p, ras: v }))} options={["Dentro dos limites da RAS", "Prazo estendido", "Acima dos limites da RAS", "Plano de ação em atraso"]} />
            <Sel label="Tem plano?" value={t.plano} onChange={v => setT(p => ({ ...p, plano: v }))} options={["Sim", "Não"]} /></K.Filtros>
            <input className="filter-input" style={{ minWidth: 220 }} placeholder="Título ou ID do apontamento" value={t.q} onChange={e => setT(p => ({ ...p, q: e.target.value }))} />
          </div>
          <div style={{ overflow: "auto", maxHeight: "60vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>ID</th><th>Origem</th><th>Crit.</th><th>Título</th><th>Diretoria</th><th>Área</th><th>Abertura</th>
                <th>Extensões</th><th>Atraso (dias)</th><th>Status</th><th>Status RAS</th><th>Desvio RAS (dias)</th></tr></thead>
              <tbody>{tab.map(a => (
                <tr key={a.id} onClick={() => setSel(a)} style={{ cursor: "pointer" }}>
                  <td className="cell-mono">{a.id}</td><td>{a.origem}</td>
                  <td><span style={{ color: CRIT_COR[a.criticidade] || "inherit", fontWeight: 600 }}>{a.criticidade}</span></td>
                  <td className="w"><div className="cell-name clip" title={a.titulo}>{a.titulo}</div></td>
                  <td>{a.diretoria}</td><td>{a.area}</td><td className="cell-mono">{fmtD(a.abertura)}</td>
                  <td className="cell-mono">{a.extensoes || ""}</td>
                  <td className="cell-mono" style={{ color: a.tempo > 0 ? "var(--danger)" : "inherit" }}>{a.tempo ?? "—"}</td>
                  <td><StBadge s={a.status} /></td>
                  <td style={{ fontSize: 12, color: RAS_COR[a.ras && a.ras.includes("Prazo estendido") ? "Dentro do Prazo estendido (com aprovação)" : a.ras] || "inherit" }}>{a.ras}</td>
                  <td className="cell-mono" style={{ color: typeof a.desvio === "number" && a.desvio > 0 ? "var(--danger)" : "inherit" }}>{a.desvio ?? "—"}</td>
                </tr>))}
                {!tab.length && <tr><td colSpan={12} style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>Nenhum apontamento com esses filtros</td></tr>}</tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
            {tab.length} de {d.n} · regras da página "Diligência com Apontamentos" do PBI (dataset 861dbd6b) · concluído = Data de Fechamento gravada no apontamento · hoje {fmtD(d.hoje)}</div>
        </div>}
      </>}
      {sel && <Modal title={`${sel.id} · ${sel.titulo}`} sub={`${sel.origem} · ${sel.criticidade} · ${sel.area}`} onClose={() => setSel(null)}>
        <KV items={[["Status", <StBadge s={sel.status} />], ["Status RAS", sel.ras], ["Desvio RAS (dias)", sel.desvio], ["Atraso (dias)", sel.tempo],
          ["Abertura", fmtD(sel.abertura)], ["Extensões de prazo", sel.extensoes], ["Tem plano de ação", sel.tem_plano ? "Sim" : "Não"], ["Diretoria", sel.diretoria]]} />
      </Modal>}
    </>
  );
}

// Diligência logo depois do Painel, como no PBI
const antes = window.GrcPages, novo = {};
Object.keys(antes).forEach(k => {
  novo[k] = antes[k];
  if (k === "painel") novo.diligencia = { label: "Diligência", titulo: "Diligência com Apontamentos", icon: "radar", grupo: "Acompanhar", ordem: 2, C: K.wrap(Diligencia) };
});
if (!novo.diligencia) novo.diligencia = { label: "Diligência", titulo: "Diligência com Apontamentos", icon: "radar", grupo: "Acompanhar", ordem: 2, C: K.wrap(Diligencia) };
window.GrcPages = novo;
})();
