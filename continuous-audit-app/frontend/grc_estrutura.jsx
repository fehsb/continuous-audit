// Aba "Estrutura": dono de áreas e diretorias, coluna Ativa e saúde dos cadastros.
// O cálculo é do servidor (grc/estrutura.py + rules.py); aqui só filtros, assistentes e desenho.
// Só considera o que está vigente: apontamento não concluído, plano nem concluído nem cancelado;
// processos e controles sempre contam.
(function () {
if (!window.GrcKit || !window.GrcPages) return;
const { useState, useMemo } = React;
const K = window.GrcKit;
const { useGrc, grcPost, StatusBar, Modal, KV, Campo, Kpi, norm } = K;

const SIT = {
  dono: ["Dono ausente", "var(--danger)"],
  processo: ["Sem processo mapeado", "var(--c-amber)"],
  nada: ["Nada vigente", "var(--c-trt)"],
  ok: ["Em ordem", "var(--success)"],
  desativada: ["Desativada", "var(--text-subtle)"],
};
const DICA_SIT = {
  dono: "Tem item vigente e o responsável não está na tabela de funcionários",
  processo: "Tem item vigente, mas nenhum processo aponta para a área",
  nada: "Nenhum item vigente: candidata a desativar",
  ok: "Responsável na tabela e itens mapeados",
  desativada: "Fora das listas de escolha das telas novas",
};
const Chip = ({ s }) => {
  const [t, c] = SIT[s] || [s, "var(--text-muted)"];
  return <span className="badge" style={{ color: c, border: `1px solid color-mix(in srgb,${c} 28%,transparent)`, background: `color-mix(in srgb,${c} 10%,transparent)` }}>{t}</span>;
};
const Rodinha = () => <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div>;
const vazio = (msg, n) => <tr><td colSpan={n} style={{ textAlign: "center", padding: 16, color: "var(--text-muted)" }}>{msg}</td></tr>;
const erro = (toast, e) => toast ? toast(e.message || String(e), "error") : alert(e.message || e);
const num = n => n ? n : <span style={{ color: "var(--text-subtle)" }}>–</span>;

function Resp({ r }) {
  if (!r.email) return <span style={{ color: "var(--text-muted)" }}>sem responsável</span>;
  if (!r.achou) return <><div>{r.login}</div><div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>não está na tabela de funcionários</div></>;
  return <><div>{r.nome}</div><div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{r.cargo}</div></>;
}

// ── Assistente: trocar o dono ───────────────────────────────────────────────
function TrocarDono({ tipo, it, d, onClose, onSaved, toast, gravacao }) {
  const [q, setQ] = useState(""), [login, setLogin] = useState(null), [motivo, setMotivo] = useState(""), [busy, setBusy] = useState(false);
  const lista = useMemo(() => d.pessoas.filter(p => !q || norm(p.nome + " " + p.cargo).includes(norm(q))).slice(0, 40), [d, q]);
  const p = login && d.pessoas.find(x => x.login === login);
  const v = it.vigentes, tot = Object.values(v).reduce((a, b) => a + b, 0);
  const ok = p && motivo.trim().length >= 3 && gravacao && !busy;
  const gravar = async () => {
    setBusy(true);
    try {
      const r = await grcPost(`estrutura/${tipo}/${it.item_id}/dono`, { etag: it.etag, login, motivo });
      toast && toast(`Responsável de ${it.nome} trocado${K.getAmb() === "sim" ? " (simulação)" : ""}${r.aviso ? " · " + r.aviso : ""}`);
      onSaved();
    } catch (e) { erro(toast, e); setBusy(false); }
  };
  const hoje = it.responsavel;
  return (
    <Modal title={`Trocar o dono: ${it.nome}`} sub={`Hoje: ${hoje.achou ? hoje.nome + " · " + hoje.cargo : (hoje.login || "sem responsável") + (hoje.email ? " (não está na tabela)" : "")}`} onClose={onClose}
      foot={<><button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={!ok} onClick={gravar}>{busy ? "Gravando…" : "Confirmar troca"}</button></>}>
      {it.situacao === "dono" && <div className="alert alert-warn">O responsável atual não consta na tabela de funcionários e há itens vigentes sob ele. Escolha quem assume.</div>}
      <Campo label="Novo dono (só funcionários da tabela)" span>
        <input className="filter-input" placeholder="Digite o nome ou o cargo" value={q} onChange={e => setQ(e.target.value)} autoFocus />
        <div style={{ maxHeight: 200, overflow: "auto", border: "1px solid var(--border)", borderRadius: 8, marginTop: 6 }}>
          {lista.map(x => <button key={x.login} onClick={() => setLogin(x.login)} className="btn btn-ghost"
            style={{ display: "block", width: "100%", textAlign: "left", borderRadius: 0, borderBottom: "1px solid var(--border)", background: login === x.login ? "var(--primary-soft, rgba(99,102,241,.12))" : undefined }}>
            <strong>{x.nome}</strong><div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{x.cargo}</div></button>)}
          {!lista.length && <div style={{ padding: 10, color: "var(--text-muted)" }}>Ninguém encontrado</div>}
        </div>
      </Campo>
      {p && <div className="alert" style={{ marginTop: 10, fontSize: 12.5 }}>
        <strong>{p.nome}</strong> · {p.cargo}<br />Gestor direto: <strong>{p.gestor || "sem gestor na tabela"}</strong>
        {it.diretoria && <><br />Diretoria da área pelos processos: <strong>{it.diretoria}</strong></>}
        <div style={{ color: "var(--text-muted)" }}>O vínculo com o gestor é pelo nome: serve de apoio, não bloqueia a troca.</div></div>}
      <div style={{ margin: "12px 0 6px", fontWeight: 600 }}>O que está vigente {tipo === "areas" ? "nesta área" : "nesta diretoria"}{tot ? "" : ": nada"}</div>
      <KV items={[["Processos", v.proc || 0], ...(v.ctrl !== undefined ? [["Controles", v.ctrl]] : []), ["Apontamentos", v.apont || 0], ["Planos", v.plano || 0]]} />
      <Campo label="Motivo (vai para o histórico)" span>
        <textarea className="filter-input" rows={2} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ex.: responsável anterior saiu da empresa" />
      </Campo>
      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>Grava só o campo de responsável que já existe na lista. Itens já criados continuam apontando para {tipo === "areas" ? "a área" : "a diretoria"} e passam a mostrar o novo dono sem outra alteração.</div>
    </Modal>
  );
}

// ── Assistente: ativar, desativar, marcar ──────────────────────────────────
function Revisar({ tipo, it, d, onClose, onSaved, toast, gravacao }) {
  const temCol = d.coluna_ativa[tipo];
  const [acao, setAcao] = useState(it.ativa ? (it.situacao === "nada" ? "desativar" : "desativar") : "reativar");
  const [motivo, setMotivo] = useState(""), [suc, setSuc] = useState(""), [conf, setConf] = useState(false), [busy, setBusy] = useState(false);
  const tot = Object.values(it.vigentes).reduce((a, b) => a + b, 0);
  const ativar = acao === "desativar" || acao === "reativar";
  const ok = gravacao && !busy && motivo.trim().length >= 3 && (!ativar || temCol) && (acao !== "desativar" || !tot || conf);
  const gravar = async () => {
    setBusy(true);
    try {
      const r = ativar
        ? await grcPost(`estrutura/${tipo}/${it.item_id}/ativa`, { etag: it.etag, ativa: acao === "reativar", motivo, sucessora: suc, confirmar_vigentes: conf })
        : await grcPost(`estrutura/areas/${it.item_id}/marca`, { marca: acao, motivo });
      toast && toast(`${it.nome}: registrado${K.getAmb() === "sim" ? " (simulação)" : ""}${r.aviso ? " · " + r.aviso : ""}`);
      onSaved();
    } catch (e) { erro(toast, e); setBusy(false); }
  };
  const opcoes = it.ativa
    ? [["desativar", "Desativar", "Some das listas de escolha das telas novas; continua nos relatórios e no histórico. Pode ser reativada."],
       ...(tipo === "areas" ? [["revisada", "Manter ativa (já revisei)", "Área nova ou ainda sem uso. Deixa de aparecer como candidata a desativar."],
                              ["sem_processo", "Não tem processo por natureza", "Ex.: área que só executa controles. Sai da fila de mapeamento."]] : [])]
    : [["reativar", "Reativar", "Volta para as listas de escolha."]];
  return (
    <Modal title={`${it.ativa ? "Revisar" : "Reativar"}: ${it.nome}`} sub={it.ativa ? SIT[it.situacao]?.[0] : "Desativada"} onClose={onClose}
      foot={<><button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className={`btn ${acao === "desativar" ? "btn-danger" : "btn-primary"}`} disabled={!ok} onClick={gravar}>{busy ? "Gravando…" : "Confirmar"}</button></>}>
      {!temCol && ativar && <div className="alert alert-warn">A coluna Sim/Não <strong>Ativa</strong> ainda não existe na lista de {tipo === "areas" ? "Áreas" : "Diretorias"}. Crie a coluna (valor padrão Sim) no SharePoint para poder {acao === "reativar" ? "reativar" : "desativar"}.</div>}
      <div style={{ margin: "4px 0 6px", fontWeight: 600 }}>O que ainda está vigente</div>
      <KV items={[["Processos", it.vigentes.proc || 0], ...(it.vigentes.ctrl !== undefined ? [["Controles", it.vigentes.ctrl]] : []), ["Apontamentos", it.vigentes.apont || 0], ["Planos", it.vigentes.plano || 0]]} />
      {it.sugestao && <div className="alert" style={{ marginTop: 10, fontSize: 12.5 }}>Os controles desta área ligam a riscos cujos processos estão cadastrados em <strong>{it.sugestao}</strong>. É provável que os processos estejam sob outro nome de área; reaponte-os pela aba Processos (assistente de alinhamento).</div>}
      <div style={{ margin: "12px 0 6px", fontWeight: 600 }}>O que fazer</div>
      {opcoes.map(([k, t, dica]) => <label key={k} style={{ display: "flex", gap: 10, padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8, marginBottom: 6, cursor: "pointer" }}>
        <input type="radio" checked={acao === k} onChange={() => setAcao(k)} /><span><strong>{t}</strong><div style={{ fontSize: 12, color: "var(--text-muted)" }}>{dica}</div></span></label>)}
      {acao === "desativar" && tipo === "areas" && <Campo label="Área sucessora (opcional, só registra)" span>
        <select className="sel-filter" value={suc} onChange={e => setSuc(e.target.value)}><option value="">Nenhuma</option>
          {d.areas.filter(a => a.ativa && a.item_id !== it.item_id).map(a => <option key={a.item_id} value={a.nome}>{a.nome}</option>)}</select></Campo>}
      {acao === "desativar" && tipo === "diretorias" && it.areas.length > 0 && <div className="alert alert-warn">Ainda há áreas ativas nesta diretoria: {it.areas.join(", ")}. Desative-as antes.</div>}
      {acao === "desativar" && tot > 0 && <label style={{ display: "flex", gap: 8, margin: "8px 0", fontSize: 12.5 }}>
        <input type="checkbox" checked={conf} onChange={e => setConf(e.target.checked)} />
        <span>Há {tot} itens vigentes. Confirmo que eles terminam onde estão; nada é movido nem apagado.</span></label>}
      <Campo label="Motivo (vai para o histórico)" span>
        <textarea className="filter-input" rows={2} value={motivo} onChange={e => setMotivo(e.target.value)} />
      </Campo>
    </Modal>
  );
}

// ── Tela ────────────────────────────────────────────────────────────────────
function Estrutura({ toast }) {
  const [st, reload] = useGrc("estrutura");
  const [gs] = useGrc("status");
  const gravacao = !!gs.data?.gravacao && !st.refreshing && !st.loading;
  const [aba, setAba] = useState("areas"), [f, setF] = useState(""), [q, setQ] = useState("");
  const [dono, setDono] = useState(null), [rev, setRev] = useState(null);
  const d = st.data;
  const lista = !d ? [] : (aba === "areas" ? d.areas : d.diretorias);
  const rows = lista.filter(x => (!f || x.situacao === f) && (!q || norm(`${x.nome} ${x.diretoria || ""} ${x.responsavel.nome || x.responsavel.login || ""}`).includes(norm(q))));
  const cont = k => lista.filter(x => x.situacao === k).length;
  const salvo = () => { setDono(null); setRev(null); reload(); };
  const tipo = aba;
  const it = x => ({ ...x });
  return (
    <>
      <StatusBar st={st} onReload={reload} toast={toast} />
      {st.err && <div className="alert alert-warn">{st.err}</div>}
      {!d ? <Rodinha /> : <>
        {!d.hr_ok && <div className="alert alert-warn">A tabela de funcionários não respondeu ({d.hr_erro}). Sem ela não há veredito de dono ausente e a troca de dono fica indisponível.</div>}
        {(!d.coluna_ativa.areas || !d.coluna_ativa.diretorias) && <div className="alert" style={{ fontSize: 12.5 }}>
          Falta criar a coluna Sim/Não <strong>Ativa</strong> (padrão Sim) na lista de {[!d.coluna_ativa.areas && "Áreas", !d.coluna_ativa.diretorias && "Diretorias"].filter(Boolean).join(" e ")}. Até lá dá para trocar o dono, mas não desativar.</div>}
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[["areas", "Áreas"], ["diretorias", "Diretorias"]].map(([k, l]) => <button key={k} className={`btn btn-sm ${aba === k ? "btn-primary" : "btn-ghost"}`} onClick={() => { setAba(k); setF(""); }}>{l}</button>)}
        </div>
        <div className="kpi-grid">
          {(aba === "areas" ? ["dono", "processo", "nada", "ok", "desativada"] : ["dono", "ok", "desativada"]).map(k =>
            <Kpi key={k} label={`${SIT[k][0]}`} val={cont(k)} cls={k === "dono" ? "danger" : k === "ok" ? "success" : ""} active={f === k} onClick={() => setF(f === k ? "" : k)} />)}
        </div>
        {f && <div style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "0 0 8px" }}>{DICA_SIT[f]}</div>}
        <div className="table-card">
          <div style={{ display: "flex", gap: 10, padding: 12 }}>
            <input className="filter-input" style={{ minWidth: 260 }} placeholder={`Buscar ${aba === "areas" ? "área, diretoria ou responsável" : "diretoria ou responsável"}`} value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div style={{ overflow: "auto", maxHeight: "62vh" }}>
            <table className="grc-t">
              <thead className="sticky"><tr><th>{aba === "areas" ? "Área" : "Diretoria"}</th>{aba === "areas" && <th>Diretoria</th>}<th>Responsável</th>
                <th title="Processos">Proc.</th>{aba === "areas" && <th title="Controles">Contr.</th>}<th title="Apontamentos vigentes">Apont.</th>{aba === "areas" && <th title="Planos vigentes">Planos</th>}<th>Situação</th><th></th></tr></thead>
              <tbody>{rows.map(x => <tr key={x.item_id} style={{ background: x.sim ? "var(--warning-soft)" : undefined }}>
                <td><strong>{x.nome}</strong></td>{aba === "areas" && <td>{x.diretoria || "—"}</td>}
                <td><Resp r={x.responsavel} /></td>
                <td className="cell-mono">{num(x.vigentes.proc)}</td>{aba === "areas" && <td className="cell-mono">{num(x.vigentes.ctrl)}</td>}
                <td className="cell-mono">{num(x.vigentes.apont)}</td>{aba === "areas" && <td className="cell-mono">{num(x.vigentes.plano)}</td>}
                <td><Chip s={x.situacao} />{x.marca && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{x.marca === "revisada" ? "revisada" : "sem processo por natureza"}</div>}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className={`btn btn-sm ${x.situacao === "dono" ? "btn-primary" : "btn-ghost"}`} disabled={!gravacao || !x.ativa} onClick={() => setDono(it(x))}>Trocar dono</button>{" "}
                  <button className="btn btn-ghost btn-sm" disabled={!gravacao} onClick={() => setRev(it(x))}>{x.ativa ? (x.situacao === "nada" || x.situacao === "processo" ? "Revisar" : "Desativar") : "Reativar"}</button>
                </td></tr>)}
                {!rows.length && vazio("Nada com esses filtros", 9)}</tbody>
            </table>
          </div>
          <div style={{ padding: "8px 13px", fontSize: 11, color: "var(--text-muted)", borderTop: "1px solid var(--border)" }}>
            {rows.length} de {lista.length} · Proc., Contr., Apont. e Planos mostram só o que está vigente (apontamento não concluído; plano nem concluído nem cancelado; processos e controles sempre contam).</div>
        </div>
        {dono && <TrocarDono tipo={tipo} it={dono} d={d} gravacao={gravacao} onClose={() => setDono(null)} onSaved={salvo} toast={toast} />}
        {rev && <Revisar tipo={tipo} it={rev} d={d} gravacao={gravacao} onClose={() => setRev(null)} onSaved={salvo} toast={toast} />}
      </>}
    </>
  );
}

const novo = { ...window.GrcPages };
novo.estrutura = { label: "Estrutura", titulo: "Estrutura: donos de áreas e diretorias", icon: "users", grupo: "Cadastros", ordem: 9, C: K.wrap(Estrutura),
  pend: { path: "estrutura", conta: d => (d.areas || []).filter(a => a.situacao === "dono").length + (d.diretorias || []).filter(a => a.situacao === "dono").length } };
window.GrcPages = novo;
})();
