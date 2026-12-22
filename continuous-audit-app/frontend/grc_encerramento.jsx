// Aba "Baixa de Apontamentos": a tela do app de encerramento do Power Apps.
// Escolher o que fazer → confirmar → mexer nos planos → controles → evidência → salvar →
// reavaliar o grau do risco. As travas e mensagens repetem as do Power App; o servidor
// (grc/encerramento.py + rules.py) confere tudo de novo antes de gravar.
(function () {
if (!window.GrcKit || !window.GrcPages) return;
const { useState, useMemo } = React;
const K = window.GrcKit;
const { useGrc, grcPost, StatusBar, Sel, Modal, KV, Campo, fmtD, norm, uniq, hojeISO, CRIT_COR, GRAU_COR, Faixa } = K;

const DEC_PLANOS = "Apenas cadastrar/cancelar planos de ação";
const DEC_PARCIAL = "Concluir parte do apontamento (encerramento parcial)";
const DEC_TOTAL = "Concluir todo o apontamento (encerramento total)";
const DEC_ASSUMIR = "Assumir o risco";
const CANC = "Cancelado", ASSUM = "Risco assumido";
const st = s => (s || "").trim().toLowerCase();
const isCanc = s => st(s) === st(CANC), isAssum = s => st(s) === st(ASSUM);
const DICA = {
  [DEC_PLANOS]: "Cadastre planos novos ou cancele planos existentes. Nenhum plano é concluído e o apontamento continua aberto.",
  [DEC_PARCIAL]: "Conclua um ou mais planos (data de fechamento) e mantenha ao menos um em aberto. Evidência obrigatória.",
  [DEC_TOTAL]: "Todos os planos ficam concluídos ou cancelados; o apontamento é encerrado com a maior data de fechamento. Evidência obrigatória.",
  [DEC_ASSUMIR]: "Os planos em aberto são cancelados e um plano novo com status 'Risco assumido' registra a deliberação (prazo = 1 ano, para reavaliar). Evidência obrigatória.",
};
const toastErr = (toast, e) => toast ? toast(e.message || String(e), "error") : alert(e.message || e);
const lerBase64 = file => new Promise((ok, erro) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = () => erro(new Error(`Não consegui ler ${file.name}`));
  r.readAsDataURL(file);
});
const mb = n => (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";

// ── Regras da tela (as mesmas de rules.montar_baixa / validar_baixa) ───────
function montar(det, decisao, mud, novos, hoje) {
  const linhas = det.planos.map(p => {
    const trav = !!p.fech || isCanc(p.status);
    let f = { ...p, novo: false, status_orig: p.status, fech_orig: p.fech, obs_orig: p.obs, trav };
    if (decisao === DEC_ASSUMIR && !trav && !isAssum(p.status)) f = { ...f, status: CANC, fech: hoje, auto: true };
    const m = mud[p.item_id] || {};
    if ("status" in m) f = { ...f, status: m.status, fech: isCanc(m.status) ? hoje : null };
    if ("fech" in m) f = { ...f, fech: m.fech || null };
    if ("obs" in m) f = { ...f, obs: m.obs };
    f.travaStatus = trav || (decisao === DEC_ASSUMIR && !isAssum(p.status)) || isAssum(f.status);
    f.travaFech = trav || decisao === DEC_PLANOS || isCanc(f.status) || isAssum(f.status);
    f.travaObs = trav || (p.obs || "").trim() === det.obs_substituicao || (decisao === DEC_ASSUMIR && !isAssum(p.status));
    return f;
  });
  const extra = novos.map((n, i) => ({ item_id: "novo" + i, idx: i, novo: true, codigo: "(novo)", descricao: n.descricao,
    status: decisao === DEC_ASSUMIR ? ASSUM : "", fech: decisao === DEC_ASSUMIR || decisao === DEC_PLANOS ? null : n.fech || null,
    obs: decisao === DEC_ASSUMIR ? det.obs_assuncao : det.obs_substituicao, status_orig: "", fech_orig: null,
    prazo: n.prazo, area: n.area_nome, travaStatus: true, travaFech: decisao === DEC_PLANOS || decisao === DEC_ASSUMIR, travaObs: true }));
  return linhas.concat(extra);
}
function validar(decisao, final, nEvid, nCancOrig) {
  const ativo = p => !isCanc(p.status);
  const aberto = final.some(p => ativo(p) && !p.fech), fechado = final.some(p => ativo(p) && p.fech);
  const fechadoNovo = final.some(p => ativo(p) && p.fech && !p.fech_orig);
  const adicionado = final.some(p => p.novo), cancelou = final.filter(p => isCanc(p.status)).length > nCancOrig;
  const e = [];
  if (decisao === DEC_PLANOS) {
    if (!final.length) e.push("Cadastre ao menos 1 plano de ação para prosseguir.");
    else if (!aberto) e.push("É necessário manter ao menos 1 plano de ação ativo (sem status Cancelado).");
    else if (!(adicionado || cancelou)) e.push("Realize ao menos uma alteração: cadastre um novo plano ou cancele um existente.");
  } else if (decisao === DEC_PARCIAL) {
    if (!fechadoNovo) e.push("Conclua ao menos 1 plano de ação preenchendo a Data de Fechamento.");
    else if (!aberto) e.push("É necessário manter ao menos 1 plano de ação em aberto (sem status Cancelado).");
  } else if (decisao === DEC_TOTAL) {
    if (!fechado) e.push("Ao menos 1 plano deve estar concluído com Data de Fechamento (sem status Cancelado).");
    else if (aberto) e.push("Todos os planos devem estar encerrados (com Data de Fechamento ou status Cancelado).");
  } else if (decisao === DEC_ASSUMIR) {
    if (!final.some(p => isAssum(p.status))) e.push("Crie um novo plano de ação com o Status Exceções preenchido com 'Risco assumido'.");
  }
  if ([DEC_PARCIAL, DEC_TOTAL, DEC_ASSUMIR].includes(decisao) && nEvid < 1) e.push("Anexe a evidência (obrigatória nesta opção).");
  return e;
}

// ── Janela "Criar plano de ação" ───────────────────────────────────────────
function NovoPlano({ det, d, decisao, hoje, onClose, onOk }) {
  const ap = det.apontamento;
  const [f, setF] = useState({ descricao: "", diretoria: ap.dire_id || "", area: ap.area_id || "", data_abertura: hoje, prazo: "", observacoes: "", fech: "" });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const comPrazo = decisao === DEC_PLANOS || decisao === DEC_PARCIAL;
  const comFech = decisao === DEC_PARCIAL || decisao === DEC_TOTAL;
  const req = [["descricao", "Descrição"], ["diretoria", "Diretoria"], ["area", "Área"], ["data_abertura", "Data de abertura"]].concat(comPrazo ? [["prazo", "Prazo de implementação"]] : []);
  const erros = req.filter(([k]) => !String(f[k] || "").trim()).map(([, l]) => `${l} é obrigatório`);
  if (f.fech && f.fech > hoje) erros.push("A data de fechamento não pode ser futura");
  const selR = (k, opts) => <select className="sel-filter" style={{ width: "100%" }} value={f[k]} onChange={e => set(k)(e.target.value)}>
    <option value="">Selecione</option>{opts.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select>;
  const prazoAuto = decisao === DEC_ASSUMIR ? "Hoje + 1 ano (prazo para reavaliar o risco e renovar a deliberação)"
    : decisao === DEC_TOTAL ? "O maior prazo entre os planos e as extensões do apontamento (sem nenhum, a data de abertura)" : null;
  return (
    <Modal fixo title="Criar plano de ação" sub={`${ap.id} · ${decisao}`} onClose={onClose}
      foot={<>
        {erros.length > 0 && <span style={{ fontSize: 12, color: "var(--danger)", marginRight: "auto" }}>{erros[0]}</span>}
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={erros.length > 0} onClick={() => onOk({ ...f,
          area_nome: (d.ref.areas.find(a => a.id === f.area) || {}).nome, prazo: comPrazo ? f.prazo : null, fech: comFech ? f.fech || null : null })}>Incluir na baixa</button></>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Campo label="Descrição *" span><textarea className="field-textarea" style={{ width: "100%", minHeight: 80 }} value={f.descricao} onChange={e => set("descricao")(e.target.value)} /></Campo>
        <Campo label="Diretoria *">{selR("diretoria", d.ref.diretorias)}</Campo>
        <Campo label="Área *">{selR("area", d.ref.areas)}</Campo>
        <Campo label="Data de abertura *"><input type="date" className="filter-input" value={f.data_abertura} onChange={e => set("data_abertura")(e.target.value)} /></Campo>
        {comPrazo ? <Campo label="Prazo de implementação *"><input type="date" className="filter-input" value={f.prazo} onChange={e => set("prazo")(e.target.value)} /></Campo>
          : <Campo label="Prazo de implementação">{<span style={{ fontSize: 12, color: "var(--text-muted)" }}>{prazoAuto}</span>}</Campo>}
        {comFech && <Campo label="Data de fechamento" dica="Preencha se o plano já foi concluído (plano de substituição)"><input type="date" className="filter-input" max={hoje} value={f.fech} onChange={e => set("fech")(e.target.value)} /></Campo>}
        {decisao === DEC_ASSUMIR && <Campo label="Status">{ASSUM}</Campo>}
        <Campo label="Observações" span><textarea className="field-textarea" style={{ width: "100%", minHeight: 48 }} value={f.observacoes} onChange={e => set("observacoes")(e.target.value)} /></Campo>
        <Campo label="Observação de exceção (automática)" span><span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {decisao === DEC_ASSUMIR ? det.obs_assuncao : det.obs_substituicao}</span></Campo>
      </div>
    </Modal>
  );
}

// ── Detalhe de um apontamento ──────────────────────────────────────────────
function Baixa({ id, cad, cadReload, gravacao, toast, onBack, onDone, sujo }) {
  const [sd, reloadDet] = useGrc(`encerramento/${id}`);
  const det = sd.data;
  const d = cad.data;
  const [decisao, setDecisao] = useState("");
  const [confirmada, setConfirmada] = useState(false);
  const [mud, setMud] = useState({});
  const [novos, setNovos] = useState([]);
  const [evid, setEvid] = useState([]);
  const [saving, setSaving] = useState(false);
  const [janela, setJanela] = useState(null);     // "plano" | {ctrl} | {reav}
  const [res, setRes] = useState(null);
  const [reavaliados, setReavaliados] = useState({});
  // avisa a lista ao lado que há algo começado e ainda não salvo nesta baixa
  React.useEffect(() => { sujo.current = confirmada && !res; return () => { sujo.current = false; }; }, [confirmada, res]);
  if (!det || !d) return sd.err ? <div className="alert alert-warn">{sd.err}</div> : <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div>;
  const hoje = det.hoje, ap = det.apontamento;
  const final = confirmada ? montar(det, decisao, mud, novos, hoje) : [];
  const nCancOrig = det.planos.filter(p => isCanc(p.status)).length;
  const erros = confirmada ? validar(decisao, final, evid.length, nCancOrig) : [];
  if (final.some(p => p.fech && p.fech > hoje && !p.fech_orig)) erros.push("A data de fechamento não pode ser futura");
  const mexer = (pid, campo, v) => setMud(m => { const atual = { ...(m[pid] || {}), [campo]: v };
    if (campo === "status") delete atual.fech;          // trocar o status redefine a data (Cancelado = hoje; outro = vazia)
    return { ...m, [pid]: atual }; });
  const ctrls = d.controles.filter(c => c.risco_ids.some(r => det.risco_ids.includes(r)));
  const riscosCad = det.risco_ids.map(rid => d.riscos.find(r => r.item_id === rid)).filter(Boolean);

  const anexar = async files => {
    const out = [];
    for (const f of files) {
      if (f.size > det.max_evidencia_mb * 1024 * 1024) { toast && toast(`${f.name} passa de ${det.max_evidencia_mb} MB`, "error"); continue; }
      try { out.push({ nome: f.name, tam: f.size, conteudo: await lerBase64(f) }); } catch (e) { toastErr(toast, e); }
    }
    setEvid(v => v.concat(out));
  };
  const salvar = async () => {
    const mudancas = {};
    Object.entries(mud).forEach(([pid, m]) => { mudancas[pid] = m; });
    setSaving(true);
    try {
      const r = await grcPost(`encerramento/${id}`, { decisao, mudancas, novos: novos.map(({ area_nome, ...n }) => n),
        evidencias: evid.map(({ nome, conteudo }) => ({ nome, conteudo })), etags: Object.fromEntries(det.planos.map(p => [p.item_id, p.etag])) });
      setRes(r); cadReload(); onDone();          // progresso e resultado no cartão do canto
    } catch (e) { /* o erro fica no cartão do canto; a tela continua com tudo preenchido */ }
    finally { setSaving(false); }
  };

  if (res) {
    return (
      <div className="grc-ch" style={{ maxWidth: 900 }}>
        <h4>Baixa registrada · {res.id}<small>{res.decisao}</small></h4>
        <KV items={[["Planos criados", res.planos_criados.join(", ") || "—"], ["Planos alterados", res.planos_alterados.join(", ") || "—"],
          ["Evidências", res.evidencias.length ? `${res.evidencias.length} arquivo(s) em ${res.pasta}` : "—"],
          ["Apontamento", res.fechamento ? `Encerrado em ${fmtD(res.fechamento)}` : "Continua aberto"]]} />
        {res.reavaliar.length > 0 && <>
          <div style={{ margin: "16px 0 6px", fontWeight: 600 }}>Reavaliar o grau do risco</div>
          <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 8 }}>Como no Power App, depois da baixa total ou parcial o risco do apontamento é reavaliado. Com controle Efetivo, o grau residual precisa cair (exceto se já for Baixo).</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {res.reavaliar.map(x => { const r = d.riscos.find(y => y.item_id === x.item_id);
              return <button key={x.item_id} className={`btn ${reavaliados[x.item_id] ? "btn-ghost" : "btn-primary"}`} disabled={!r || !gravacao}
                onClick={() => setJanela({ reav: r })}>{reavaliados[x.item_id] ? <Icon name="check" size={12} /> : null}Reavaliar {x.codigo}{r ? ` (residual ${r.grau_residual || "—"})` : ""}</button>; })}
          </div></>}
        <div style={{ marginTop: 16, display: "flex", gap: 8 }}><button className="btn btn-ghost" onClick={onBack}>Voltar à lista</button>
          <button className="btn btn-ghost" onClick={() => K.irPara("apontamentos", { item_id: String(id) })}>Ver o apontamento</button></div>
        {janela?.reav && <K.FormReavaliar r={janela.reav} d={d} gravacao={gravacao} toast={toast} doEncerramento
          onClose={() => setJanela(null)} onSaved={() => { setReavaliados(v => ({ ...v, [janela.reav.item_id]: true })); setJanela(null); cadReload(); }} />}
      </div>
    );
  }

  const opcoesStatus = decisao === DEC_ASSUMIR ? ["", CANC, ASSUM] : ["", CANC];
  return (
    <>
      {(() => { const semPl = erros.filter(e => !/evid/i.test(e)).length, fase = !confirmada ? 0 : semPl ? 1 : erros.length ? 3 : 4;
        return <Faixa titulo={ap.titulo} sub={ap.id} acao={<><button className="btn btn-ghost btn-sm" onClick={onBack}>← Lista</button>
          <button className="btn btn-ghost btn-sm" onClick={() => { reloadDet(); cadReload(); }}>Recarregar</button></>}>
          <ol className="fx-ps">{["O que fazer", "Planos", "Controles (opcional)", "Evidência", "Salvar"].map((l, i) => <li key={l} className={i === fase ? "on" : i < fase ? "ok" : ""} aria-current={i === fase ? "step" : undefined}>{i + 1}. {l}</li>)}</ol></Faixa>; })()}
      <div className="grc-ch" style={{ marginBottom: 12 }}>
        <KV items={[["Criticidade", <span style={{ color: CRIT_COR[ap.criticidade], fontWeight: 600 }}>{ap.criticidade}</span>], ["Origem", ap.origem],
          ["Diretoria", ap.diretoria], ["Área", ap.area], ["Abertura", fmtD(ap.abertura)],
          ["Riscos", det.riscos.map(r => `${r.codigo} (${r.grau_residual || "—"})`).join(", ") || "Sem risco associado"]]} />
        <div style={{ fontSize: 12.5, marginTop: 8, whiteSpace: "pre-wrap", maxHeight: 120, overflow: "auto" }}>{ap.descricao}</div>
      </div>

      <div className="grc-ch" style={{ marginBottom: 12 }}>
        <h4>1. O que fazer com o apontamento<small>{confirmada ? "escolha confirmada" : "escolha e confirme"}</small></h4>
        <div className="esc">{det.decisoes.map(o => (
          <label key={o} className={decisao === o ? "on" : confirmada ? "off" : ""}>
            <input type="radio" name="dec" disabled={confirmada} checked={decisao === o} onChange={() => setDecisao(o)} /><span>{o}<small>{DICA[o]}</small></span>
          </label>))}</div>
        {det.decisoes.length < 4 && <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
          "Assumir o risco" não aparece: {!det.riscos.length ? "o apontamento não tem risco associado" : ap.criticidade === "Crítica" ? "a criticidade é Crítica" : "o primeiro risco é de Conformidade"}.</div>}
        {!confirmada && <button className="btn btn-primary" style={{ marginTop: 8 }} disabled={!decisao || !gravacao}
          onClick={() => setConfirmada(true)}>Confirmar escolha</button>}
        {confirmada && <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }}
          onClick={() => { if (confirm("Descartar o que foi feito nesta baixa e escolher de novo?")) { setConfirmada(false); setMud({}); setNovos([]); setEvid([]); } }}>Recomeçar</button>}
      </div>

      {confirmada && <>
        <div className="grc-ch" style={{ marginBottom: 12 }}>
          <h4>2. Planos de ação<small>{final.length} plano(s)</small></h4>
          {decisao === DEC_ASSUMIR && <div className="alert alert-warn" style={{ fontSize: 12.5 }}>Os planos em aberto foram cancelados automaticamente (data de hoje). Crie o plano novo com status "Risco assumido".</div>}
          <div style={{ overflowX: "auto" }}>
            <table className="tbl"><thead><tr><th>Plano</th><th>Descrição</th><th>Área</th><th>Prazo</th><th>Status de exceção</th><th>Data de fechamento</th><th>Observação</th><th /></tr></thead>
              <tbody>{final.map(p => (
                <tr key={p.item_id} style={{ background: p.novo ? "var(--warning-soft)" : undefined }}>
                  <td className="cell-mono">{p.trav ? <Icon name="lock" size={11} style={{verticalAlign:"-2px",marginRight:5}}/> : null}{p.codigo}</td>
                  <td style={{ minWidth: 260, maxWidth: 380, fontSize: 12 }} title={p.descricao}>{(p.descricao || "").slice(0, 160)}</td>
                  <td style={{ fontSize: 12 }}>{p.area}</td>
                  <td className="cell-mono">{p.prazo ? fmtD(p.prazo) : p.novo ? "calculado" : "—"}</td>
                  <td>{p.travaStatus ? <span style={{ fontSize: 12 }}>{p.status || "—"}</span>
                    : <select className="sel-filter" value={p.status} onChange={e => mexer(p.item_id, "status", e.target.value)}>
                      {opcoesStatus.map(o => <option key={o} value={o}>{o || "—"}</option>)}</select>}</td>
                  <td>{p.travaFech ? <span className="cell-mono">{p.fech ? fmtD(p.fech) : "—"}</span>
                    : p.novo ? <input type="date" className="filter-input" max={hoje} value={p.fech || ""} onChange={e => setNovos(ns => ns.map((n, i) => i === p.idx ? { ...n, fech: e.target.value || null } : n))} />
                    : <input type="date" className="filter-input" max={hoje} value={p.fech || ""} onChange={e => mexer(p.item_id, "fech", e.target.value || null)} />}</td>
                  <td>{p.travaObs ? <span style={{ fontSize: 11.5, color: "var(--text-muted)" }} title={p.obs}>{(p.obs || "—").slice(0, 70)}</span>
                    : <input className="filter-input" style={{ width: 200 }} value={p.obs || ""} onChange={e => mexer(p.item_id, "obs", e.target.value)} />}</td>
                  <td>{p.novo ? <button className="btn btn-ghost btn-sm" onClick={() => setNovos(ns => ns.filter((_, i) => i !== p.idx))}><Icon name="x" size={15}/></button>
                    : mud[p.item_id] ? <button className="btn btn-ghost btn-sm" title="Desfazer" onClick={() => setMud(m => { const c = { ...m }; delete c[p.item_id]; return c; })}>↺</button> : null}</td>
                </tr>))}
                {!final.length && <tr><td colSpan={8} style={{ color: "var(--text-muted)", textAlign: "center" }}>Sem plano de ação</td></tr>}</tbody></table>
          </div>
          <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setJanela("plano")}>+ Novo plano</button>
        </div>

        <div className="grc-ch" style={{ marginBottom: 12 }}>
          <h4>3. Controles dos riscos do apontamento<small>{ctrls.length} controle(s) · opcional</small></h4>
          <table className="tbl"><thead><tr><th>Controle</th><th>Título</th><th>Área</th><th>Efetividade</th><th /></tr></thead>
            <tbody>{ctrls.map(c => <tr key={c.item_id} style={{ background: c.sim ? "var(--warning-soft)" : undefined }}>
              <td className="cell-mono">{c.codigo}</td><td style={{ fontSize: 12 }}>{c.titulo}</td><td style={{ fontSize: 12 }}>{c.area}</td><td>{c.efetividade || "—"}</td>
              <td><button className="btn btn-ghost btn-sm" disabled={!gravacao} onClick={() => setJanela({ ctrl: c })}>Editar</button></td></tr>)}
              {!ctrls.length && <tr><td colSpan={5} style={{ color: "var(--text-muted)", textAlign: "center" }}>{det.risco_ids.length ? "Nenhum controle relacionado aos riscos" : "Apontamento sem risco"}</td></tr>}</tbody></table>
          {det.risco_ids.length > 0 && <button className="btn btn-ghost" style={{ marginTop: 8 }} disabled={!gravacao} onClick={() => setJanela({ ctrl: null })}>+ Novo controle</button>}
        </div>

        <div className="grc-ch" style={{ marginBottom: 12 }}>
          <h4>4. Evidência<small>{decisao === DEC_PLANOS ? "opcional" : "obrigatória"} · até {det.max_evidencia_mb} MB por arquivo</small></h4>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>Vai para Documentos Compartilhados/{det.pasta_evidencias}, com o nome "{hoje.slice(0, 4)}-{ap.id}-arquivo" (a mesma pasta do fluxo atual).</div>
          <input type="file" multiple onChange={e => { anexar([...e.target.files]); e.target.value = ""; }} />
          {evid.map((f, i) => <div key={i} style={{ fontSize: 12.5, marginTop: 4 }}><Icon name="clip" size={12} style={{verticalAlign:"-2px",marginRight:5}}/>{f.nome} ({mb(f.tam)}) <button className="btn btn-ghost btn-sm" onClick={() => setEvid(v => v.filter((_, j) => j !== i))}><Icon name="x" size={15}/></button></div>)}
        </div>

        {erros.length > 0 && <div className="alert alert-warn" style={{ fontSize: 12.5, marginBottom: 10 }}>
          <strong>Para salvar, falta:</strong>{[...new Set(erros)].map(e => <div key={e}>• {e}</div>)}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {erros.length === 0 && gravacao && <span style={{ fontSize: 12.5, color: "var(--success)" }}><Icon name="check" size={13} style={{verticalAlign:"-2px",marginRight:5}}/>Tudo pronto para salvar.</span>}
          {!gravacao && <K.MsgLeitura />}
          <span style={{ flex: 1 }} />
          <button className="btn btn-primary" disabled={!gravacao || saving || erros.length > 0} onClick={salvar}>{saving ? "Salvando…" : "Salvar baixa"}</button>
        </div>
      </>}

      {janela === "plano" && <NovoPlano det={det} d={d} decisao={decisao} hoje={hoje} onClose={() => setJanela(null)}
        onOk={n => { setNovos(ns => ns.concat(n)); setJanela(null); }} />}
      {janela && typeof janela === "object" && "ctrl" in janela && <K.FormControle c={janela.ctrl || undefined} d={d} riscoIni={det.risco_ids} gravacao={gravacao} toast={toast}
        onClose={() => setJanela(null)} onSaved={() => { setJanela(null); cadReload(); }} />}
    </>
  );
}

// ── Lista: apontamentos que o app de encerramento mostra ───────────────────
function Encerramento({ toast }) {
  const [st, reload] = useGrc("encerramento");
  const [cad, cadReload] = useGrc("cadastros");
  const [gs] = useGrc("status");
  const gravacao = !!gs.data?.gravacao && !st.refreshing && !cad.refreshing;
  const [sel, setSel] = useState(() => (K.lerParam("encerramento") || {}).item_id || null);
  React.useEffect(() => { const f = () => { const p = K.lerParam("encerramento"); if (p && p.item_id) setSel(p.item_id); };
    window.addEventListener("grc-param", f); return () => window.removeEventListener("grc-param", f); }, []);
  const [f, setF] = useState({ origem: "", crit: "", area: "", q: "" });
  const rows = st.data?.apontamentos || [];
  const vis = useMemo(() => rows.filter(a => (!f.origem || a.origem === f.origem) && (!f.crit || a.criticidade === f.crit)
    && (!f.area || a.area === f.area) && (!f.q || norm(`${a.id} ${a.titulo}`).includes(norm(f.q)))), [rows, f]);
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const sujo = React.useRef(false);
  const trocar = id => { if (id === sel) return; if (sujo.current && !confirm("Esta baixa ainda não foi salva. Sair dela e descartar o que foi feito?")) return; setSel(id); };
  return (
    <>
      <StatusBar st={st} onReload={() => { reload(); cadReload(); }} toast={toast} />
      {sel ? <div className="ld">
        <div className="ld-l" data-lista aria-label="Apontamentos em aberto"><input className="filter-input" style={{ width: "100%", marginBottom: 6 }} placeholder="Buscar ID ou título" value={f.q} onChange={e => set("q")(e.target.value)} />
          {vis.map(a => <button key={a.item_id} type="button" className={`ld-i${String(a.item_id) === String(sel) ? " on" : ""}`} aria-pressed={String(a.item_id) === String(sel)} onClick={() => trocar(a.item_id)}>
            <small>{a.id} · {a.criticidade} · {a.area}</small><b>{a.titulo}</b></button>)}</div>
        <div className="ld-d" key={sel}><Baixa id={sel} cad={cad} cadReload={cadReload} gravacao={gravacao} toast={toast} sujo={sujo}
          onBack={() => trocar(null)} onDone={reload} /></div></div>
      : <>
        <div className="filters" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
          <K.Filtros ativos={[f.origem, f.crit, f.area].filter(Boolean).length}><Sel label="Origem" value={f.origem} onChange={set("origem")} options={uniq(rows.map(a => a.origem))} />
          <Sel label="Criticidade" value={f.crit} onChange={set("crit")} options={uniq(rows.map(a => a.criticidade))} />
          <Sel label="Área" value={f.area} onChange={set("area")} options={uniq(rows.map(a => a.area))} /></K.Filtros>
          <input className="filter-input" placeholder="Buscar ID ou título" value={f.q} onChange={e => set("q")(e.target.value)} style={{ width: 240 }} />
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{vis.length} apontamento(s) em aberto</span>
        </div>
        {st.loading && !st.data ? <div className="loading" style={{ padding: 30 }}><div className="spinner" /></div> :
        <div className="table-card" style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>ID</th><th>Título</th><th>Origem</th><th>Criticidade</th><th>Área</th><th>Abertura</th><th>Planos abertos</th></tr></thead>
          <tbody>{vis.map(a => <tr key={a.item_id} style={{ cursor: "pointer", background: a.sim ? "var(--warning-soft)" : undefined }} onClick={() => setSel(a.item_id)}>
            <td className="cell-mono">{a.id}</td><td className="w" style={{ fontSize: 13, minWidth: 320, fontWeight: 500 }}>{a.titulo}</td><td style={{ fontSize: 12 }}>{a.origem}</td>
            <td style={{ color: CRIT_COR[a.criticidade], fontWeight: 600 }}>{a.criticidade}</td><td style={{ fontSize: 12 }}>{a.area}</td>
            <td className="cell-mono">{fmtD(a.abertura)}</td><td className="cell-mono">{a.planos_abertos} de {a.planos}</td></tr>)}
            {!vis.length && <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: 16 }}>Nenhum apontamento em aberto com esses filtros</td></tr>}</tbody></table></div>}
      </>}
    </>
  );
}

Object.assign(window.GrcPages, {
  encerramento: { label: "Baixa de Apontamentos", titulo: "Baixa de Apontamentos", icon: "archive", grupo: "Filas de trabalho", ordem: 3, C: K.wrap(Encerramento) },
});
})();
