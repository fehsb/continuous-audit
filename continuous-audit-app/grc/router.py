"""Rotas /api/grc/* (spec v2, A3). Leitura ao vivo pelo Graph.

Gravação: só com GRC_WRITE_ENABLED=1 (padrão: desligada). Enquanto o GESTAO e o
F3 estiverem em uso em PRD, gravar pela ferramenta duplicaria a decisão e o e-mail.
"""
import json
import os
from datetime import date, datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Header, HTTPException
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from . import apontamentos, cache, cadastros, diligencia, encerramento, estrutura, rules, saude, service, sharepoint as sp

router = APIRouter(prefix="/api/grc")
WRITE_ENABLED = os.getenv("GRC_WRITE_ENABLED", "0") == "1"
# Fila de Planos propostos (3.7): em PRD só depois do ajuste do F1 (P2 = a). Sem o ajuste, a
# aprovação pendente no Teams continua viva e uma resposta lá regrava o cadastro e duplica o plano.
PLANOS_PRD = os.getenv("GRC_PLANOS_FILA_PRD", "0") == "1"


AMBIENTES = ("prd", "beta")


def _email(x_forwarded_email: Optional[str]) -> str:
    return x_forwarded_email or os.getenv("DEV_EMAIL", "dev@local")


def _amb(amb: Optional[str]) -> str:
    if (amb or "prd") not in AMBIENTES:
        raise HTTPException(400, "Ambiente inválido")
    return amb or "prd"


def _pode_gravar(amb: str) -> None:
    if amb == "prd" and not WRITE_ENABLED:
        raise HTTPException(423, "Gravação desligada em Produção: use o ambiente SharePoint beta para testar.")


def _wrap(amb, user, fn, *a):
    """Roda fn no ambiente pedido (dentro da thread) e traduz os erros do Graph."""
    t1, t2 = sp.MODO.set(amb), sp.USUARIO.set(user or "")
    try:
        return fn(*a)
    except sp.NotConfigured as e:
        raise HTTPException(503, str(e))
    except sp.ConflictError as e:
        raise HTTPException(409, str(e))
    except apontamentos.Invalido as e:
        raise HTTPException(400, "; ".join(e.erros))
    except sp.GraphError as e:
        raise HTTPException(502, f"SharePoint respondeu {e.status}: {str(e)[:300]}")
    finally:
        sp.MODO.reset(t1)
        sp.USUARIO.reset(t2)


@router.get("/status")
async def grc_status(amb: Optional[str] = None):
    amb = _amb(amb)
    st = await run_in_threadpool(_wrap, amb, "", sp.status)
    st["gravacao"] = WRITE_ENABLED or amb == "beta"
    st["gravacao_prd"] = WRITE_ENABLED
    st["gravacao_planos"] = (WRITE_ENABLED and PLANOS_PRD) or amb == "beta"
    st["amb"] = amb
    return st


def _fila():
    return service.fila_extensoes("")


_AQUECER = {"painel": service.painel, "matriz": service.matriz, "extensoes": _fila,
            "cadastros": lambda: cadastros.visao(), "planos": lambda: cadastros.fila_planos(),
            "diligencia": diligencia.base, "estrutura": estrutura.visao,
            "saude": lambda: _saude(sp.MODO.get())}


def _no_amb(amb, fn):
    def rodar():
        t = sp.MODO.set(amb)
        try:
            return fn()
        finally:
            sp.MODO.reset(t)
    return rodar


# Aquece o beta primeiro (é a tela padrão) e depois a Produção.
cache.warm({f"{a}:{k}": _no_amb(a, fn) for a in ("beta", "prd") for k, fn in _AQUECER.items()})


def _fresh_sp():
    for l in service.LISTAS_TELAS + cadastros.LISTAS:
        sp.invalidate(l)


def _cached(amb, key, fn, fresh):
    if fresh:
        _fresh_sp()
    return cache.get(f"{amb}:{key}", fn, fresh)


def _ler(amb, key, fn, fresh):
    return run_in_threadpool(_wrap, amb, "", _cached, amb, key, fn, fresh)


@router.get("/painel")
async def grc_painel(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "painel", service.painel, fresh)


def _dt(v, nome):
    if not v:
        return None
    try:
        return date.fromisoformat(v[:10])
    except ValueError:
        raise HTTPException(400, f"Data inválida em {nome}: {v}")


def _diligencia(amb, fresh, q):
    b = _cached(amb, "diligencia", diligencia.base, fresh)
    pad = diligencia.padrao(b["hoje"])
    d2 = q["d2"] or pad["d2"]
    d1 = q["d1"] or pad["d1"]
    if d1 > d2:
        raise HTTPException(400, "A data inicial do comparativo precisa ser anterior à final.")
    r = diligencia.calcular(b, d1, d2, q["corte"] or pad["corte"], q["f"],
                            q["ini"] or pad["conc_ini"], q["fim"] or pad["conc_fim"])
    r["_cache"] = b["_cache"]
    return r


@router.get("/diligencia")
async def grc_diligencia(fresh: bool = False, amb: Optional[str] = None, d1: Optional[str] = None, d2: Optional[str] = None,
                         corte: Optional[str] = None, ini: Optional[str] = None, fim: Optional[str] = None,
                         origem: Optional[str] = None, diretoria: Optional[str] = None, area: Optional[str] = None,
                         criticidade: Optional[str] = None):
    """Página "Diligência com Apontamentos" do PBI, com as mesmas datas e filtros."""
    amb = _amb(amb)
    q = {"d1": _dt(d1, "d1"), "d2": _dt(d2, "d2"), "corte": _dt(corte, "corte"), "ini": _dt(ini, "ini"), "fim": _dt(fim, "fim"),
         "f": {"origem": origem, "diretoria": diretoria, "area": area, "criticidade": criticidade}}
    return await run_in_threadpool(_wrap, amb, "", _diligencia, amb, fresh, q)


@router.get("/extensoes")
async def grc_extensoes(fresh: bool = False, amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    amb = _amb(amb)
    fila = await _ler(amb, "extensoes", _fila, fresh)
    return service.com_permissao(fila, _email(x_forwarded_email))


@router.get("/matriz")
async def grc_matriz(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "matriz", service.matriz, fresh)


@router.get("/apontamentos/referencias")
async def grc_ap_ref(amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "apref", apontamentos.referencias, False)


class ApontamentoIn(BaseModel):
    etag: Optional[str] = None
    titulo: str = ""
    descricao: str = ""
    origem: Optional[str] = None
    criticidade: Optional[str] = None
    data_abertura: Optional[str] = None
    diretoria: Optional[str] = None
    area: Optional[str] = None
    top5: Optional[str] = None
    riscos: list = []
    motivo: Optional[str] = None         # justificativa: obrigatória ao mudar a criticidade


def _salvar_ap(item_id, body: ApontamentoIn, user, amb):
    ref = cache.get(f"{amb}:apref", apontamentos.referencias)    # referências em cache (rápido)
    r = apontamentos.salvar(item_id, body.model_dump(), body.etag, ref)
    antes, depois = r.pop("antes"), r.pop("depois")
    # Histórico do apontamento (quem, quando, antes → depois, motivo) nos dois ambientes; a coluna
    # site separa o beta da Produção.
    if amb == "prd":
        aviso = _audit(user, service.L_APONT, r["item_id"], antes, depois)
    else:   # no beta o registro vai em segundo plano: não atrasa a gravação nem mostra falha do banco
        import contextvars
        import threading
        ctx = contextvars.copy_context()
        threading.Thread(target=ctx.run, args=(_audit, user, service.L_APONT, r["item_id"], antes, depois), daemon=True).start()
        aviso = None
    cache.invalidate(f"{amb}:painel", f"{amb}:extensoes", f"{amb}:matriz", f"{amb}:diligencia", f"{amb}:cadastros", f"{amb}:saude")
    return {**r, "aviso": aviso}


@router.post("/apontamentos")
async def grc_ap_criar(body: ApontamentoIn, amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    amb = _amb(amb)
    _pode_gravar(amb)
    u = _email(x_forwarded_email)
    return await run_in_threadpool(_wrap, amb, u, _salvar_ap, None, body, u, amb)


def _excluir_ap(item_id: str, amb: str):
    sp.delete_item(service.L_APONT, item_id)
    cache.invalidate(*[f"{amb}:{k}" for k in TODAS])
    return {"ok": True, "id": item_id}


@router.delete("/apontamentos/{item_id}")
async def grc_ap_excluir(item_id: str, amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    amb = _amb(amb)
    if amb != "beta":
        raise HTTPException(423, "Exclusão só é permitida no SharePoint beta")
    return await run_in_threadpool(_wrap, amb, _email(x_forwarded_email), _excluir_ap, item_id, amb)


def _historico_ap(item_id: str) -> list:
    import db
    t = f"{os.getenv('CA_CATALOG', 'compliance')}.{os.getenv('CA_SCHEMA', 'continuous_audit')}.tb_grc_audit_log"
    try:
        rows = db.query(f"SELECT ts, user_email, antes, depois FROM {t} WHERE site = :s AND lista = :l AND item_id = :i "
                        f"ORDER BY ts DESC LIMIT 100", {"s": sp.site_path(), "l": service.L_APONT, "i": str(item_id)})
    except Exception as e:  # noqa: BLE001  tabela ainda não existe: sem histórico
        if "TABLE_OR_VIEW_NOT_FOUND" in str(e):
            return []
        raise HTTPException(502, f"Histórico indisponível: {type(e).__name__}")
    out = []
    for r in rows:
        try:
            a, d = json.loads(r.get("antes") or "{}"), json.loads(r.get("depois") or "{}")
        except ValueError:
            a, d = {}, {}
        out.append({"ts": str(r.get("ts") or "")[:16], "por": r.get("user_email"), "antes": a, "depois": d,
                    "motivo": d.pop("_motivo", None)})
    return out


@router.get("/apontamentos/{item_id}/historico")
async def grc_ap_historico(item_id: str, amb: Optional[str] = None):
    amb = _amb(amb)
    return {"historico": await run_in_threadpool(_wrap, amb, "", _historico_ap, item_id)}


@router.post("/apontamentos/{item_id}")
async def grc_ap_editar(item_id: str, body: ApontamentoIn, amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    amb = _amb(amb)
    _pode_gravar(amb)
    if not body.etag:
        raise HTTPException(400, "eTag obrigatório na edição")
    u = _email(x_forwarded_email)
    return await run_in_threadpool(_wrap, amb, u, _salvar_ap, item_id, body, u, amb)


class DecisaoIn(BaseModel):
    etag: str
    viabilidade: Optional[str] = None
    recomendacao: Optional[str] = None
    decisao: Optional[str] = None        # "Solicitação Aprovada" | "Solicitação Recusada"
    comentario: Optional[str] = None


def _audit(user: str, lista: str, item: str, antes: dict, depois: dict) -> Optional[str]:
    try:
        import db
        t = f"{os.getenv('CA_CATALOG', 'compliance')}.{os.getenv('CA_SCHEMA', 'continuous_audit')}.tb_grc_audit_log"
        db.execute(f"CREATE TABLE IF NOT EXISTS {t} (ts TIMESTAMP, user_email STRING, site STRING, "
                   f"lista STRING, item_id STRING, antes STRING, depois STRING)")
        db.execute(f"INSERT INTO {t} VALUES (:ts, :u, :s, :l, :i, :a, :d)",
                   {"ts": datetime.now(ZoneInfo("America/Sao_Paulo")).replace(tzinfo=None), "u": user,
                    "s": sp.site_path(), "l": lista, "i": str(item),
                    "a": json.dumps(antes, ensure_ascii=False, default=str),
                    "d": json.dumps(depois, ensure_ascii=False, default=str)})
        return None
    except Exception as e:  # noqa: BLE001
        return f"gravado, mas o log de auditoria falhou: {type(e).__name__}"


def _decidir(item_id: str, body: DecisaoIn, user: str) -> dict:
    fila = service.fila_extensoes(user)["pedidos"]
    ped = next((p for p in fila if str(p["item_id"]) == str(item_id)), None)
    if not ped:
        raise HTTPException(404, "Pedido não encontrado")
    campos = {}
    if body.viabilidade is not None or body.recomendacao is not None:      # R6.3
        if ped["aprovador"] in ("CORI", "COAUD", "Auto Aprovado"):
            raise HTTPException(400, "Este pedido não passa pela avaliação do GRC")
        if ped["viabilidade"] or ped["recomendacao"]:
            raise HTTPException(400, "A avaliação já foi gravada e não pode ser alterada")
        if not (body.viabilidade or "").strip() or not (body.recomendacao or "").strip():
            raise HTTPException(400, "Viabilidade e recomendação são obrigatórias")
        campos.update({"ViabilidadenoPrazo": body.viabilidade.strip(), "Recomendacao": body.recomendacao.strip()})
    if body.decisao is not None:                                           # R6.4
        if body.decisao not in ("Solicitação Aprovada", "Solicitação Recusada"):
            raise HTTPException(400, "Decisão inválida")
        if ped["decisao"]:
            raise HTTPException(400, "Este pedido já tem decisão")
        if not ped["pode_decidir"]:
            raise HTTPException(403, "Só o responsável da área (Auditoria Interna ou Riscos e Compliance) decide")
        campos.update({"AprovacaoGestor": body.decisao, "ComentarioGestor": (body.comentario or "").strip()})
    if not campos:
        raise HTTPException(400, "Nada para gravar")
    antes = {k: ped.get(k) for k in ("viabilidade", "recomendacao", "decisao", "comentario")}
    sp.update_item(service.L_REQ, item_id, campos, body.etag)
    beta_ = sp.MODO.get() == "beta"
    aviso = None if beta_ else _audit(user, service.L_REQ, item_id, antes, campos)
    if campos.get("AprovacaoGestor") == "Solicitação Aprovada":            # R6.6
        aviso = _criar_extensao(item_id, user) or aviso
    cache.invalidate(*[f"{sp.MODO.get()}:{k}" for k in ("painel", "extensoes", "diligencia", "saude")])
    return {"ok": True, "aviso": aviso}


def _criar_extensao(item_id: str, user: str) -> Optional[str]:
    req = next(r for r in sp.items(service.L_REQ, fresh=True) if str(r["_id"]) == str(item_id))
    ap_id, pl_id = service._lk(req, "Apontamento_ID"), service._lk(req, "PLANO_DE_ACAO_ID")
    novo = rules.to_date(req.get("PrazoDesejado"))
    for e in sp.items(service.L_EXT, fresh=True):                          # evita duplicar (E27)
        if service._lk(e, "PLANO_DE_ACAO_ID") == pl_id and rules.to_date(e.get("NOVO_PRAZO")) == novo:
            return "extensão já existia para este plano e data; nada criado"
    ap = next((a for a in sp.items(service.L_APONT) if str(a["_id"]) == ap_id), {})
    campos = {"APONTAMENTO_IDLookupId": int(ap_id), "PLANO_DE_ACAO_IDLookupId": int(pl_id),
              "NOVO_PRAZO": req.get("PrazoDesejado"),
              "DATA_ACORDO_NOVO_PRAZO": service.hoje().isoformat() + "T03:00:00Z"}
    if service._lk(ap, "Diretoria_responsavel_pelo_apont"):
        campos["DIRETORIA_RESPONSAVELLookupId"] = int(service._lk(ap, "Diretoria_responsavel_pelo_apont"))
    r = sp.create_item(service.L_EXT, campos)
    return None if sp.MODO.get() == "beta" else _audit(user, service.L_EXT, r.get("id"), {}, campos)


@router.post("/extensoes/{item_id}/decisao")
async def grc_decisao(item_id: str, body: DecisaoIn, amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    amb = _amb(amb)
    _pode_gravar(amb)
    u = _email(x_forwarded_email)
    return await run_in_threadpool(_wrap, amb, u, _decidir, item_id, body, u)


# ── Riscos, Controles, Processos (3.3–3.5) e Planos propostos (3.7) ─────────
TODAS = ("painel", "extensoes", "matriz", "apref", "cadastros", "planos", "diligencia", "encerramento", "estrutura", "saude")


@router.get("/cadastros")
async def grc_cadastros(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "cadastros", cadastros.visao, fresh)


def _saude(amb, fresh=False):
    """Saúde do cadastro: calculada a partir das mesmas visões (cadastros e Painel) que as telas usam.
    Atualizar: esvazia as listas do SharePoint uma vez só e recalcula as duas visões."""
    if fresh:
        _fresh_sp()
    return saude.calcular(cache.get(f"{amb}:cadastros", cadastros.visao, fresh), cache.get(f"{amb}:painel", service.painel, fresh))


@router.get("/saude")
async def grc_saude(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await run_in_threadpool(_wrap, amb, "", lambda: cache.get(f"{amb}:saude", lambda: _saude(amb, fresh), fresh))


@router.get("/planos-propostos")
async def grc_planos(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "planos", cadastros.fila_planos, fresh)


def _gravar(user, amb, fn, *a):
    """Roda a gravação, registra o log (só PRD) e invalida as telas."""
    r = fn(*a)
    avisos = [r.get("aviso")] if r.get("aviso") else []
    if amb == "prd":
        for lista, item, antes, depois in r.get("gravacoes") or []:
            av = _audit(user, lista, item, antes, depois)
            if av and av not in avisos:
                avisos.append(av)
    for k in TODAS:
        cache.invalidate(f"{amb}:{k}")
    _reaquecer(amb)
    r = {k: v for k, v in r.items() if k != "gravacoes"}
    return {**r, "ok": True, "aviso": "; ".join(avisos) or None}


def _reaquecer(amb):
    """Recalcula a visão de cadastros logo depois de gravar, em segundo plano: a tela e a próxima
    gravação não esperam a releitura de todas as listas (era o que deixava a criação lenta)."""
    cache.warm({f"{amb}:cadastros": _no_amb(amb, cadastros.visao)})


def _vis(amb):
    return cache.get(f"{amb}:cadastros", cadastros.visao)


async def _post(amb, x_email, fn, *a, planos=False):
    amb = _amb(amb)
    _pode_gravar(amb)
    if planos and amb == "prd" and not PLANOS_PRD:
        raise HTTPException(423, "A fila de Planos propostos só grava em Produção depois do ajuste do fluxo de "
                                 "cadastro de plano de ação. Use o ambiente SharePoint beta para testar.")
    u = _email(x_email)
    return await run_in_threadpool(_wrap, amb, u, _gravar, u, amb, fn, *a)


@router.post("/riscos")
async def grc_risco_criar(body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    return await _post(amb, x_forwarded_email, lambda: cadastros.salvar_risco(None, body, _vis(_amb(amb))))


@router.post("/riscos/{item_id}")
async def grc_risco_editar(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    if not body.get("etag"):
        raise HTTPException(400, "eTag obrigatório na edição")
    return await _post(amb, x_forwarded_email, lambda: cadastros.salvar_risco(item_id, body, _vis(_amb(amb))))


@router.post("/riscos/{item_id}/reavaliar")
async def grc_risco_reavaliar(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    u = _email(x_forwarded_email)
    return await _post(amb, x_forwarded_email, lambda: cadastros.reavaliar_risco(item_id, body, u, _vis(_amb(amb))))


@router.post("/controles")
async def grc_ctrl_criar(body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    return await _post(amb, x_forwarded_email, lambda: cadastros.salvar_controle(None, body))


@router.post("/controles/{item_id}")
async def grc_ctrl_editar(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    if not body.get("etag"):
        raise HTTPException(400, "eTag obrigatório na edição")
    return await _post(amb, x_forwarded_email, lambda: cadastros.salvar_controle(item_id, body))


@router.post("/processos")
async def grc_proc_criar(body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    return await _post(amb, x_forwarded_email, lambda: cadastros.salvar_processo(None, body, _vis(_amb(amb))))


@router.post("/processos/{item_id}")
async def grc_proc_editar(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    if not body.get("etag"):
        raise HTTPException(400, "eTag obrigatório na edição")
    return await _post(amb, x_forwarded_email, lambda: cadastros.salvar_processo(item_id, body, _vis(_amb(amb))))


@router.post("/processos/{item_id}/alinhar")
async def grc_proc_alinhar(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    # a cascata é recalculada com o dado atual (o processo acabou de mudar de área)
    return await _post(amb, x_forwarded_email,
                       lambda: cadastros.alinhar_area(item_id, body, cache.get(f"{_amb(amb)}:cadastros", cadastros.visao, True)))


@router.post("/planos-propostos/{item_id}/decisao")
async def grc_plano_decidir(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    if not body.get("etag"):
        raise HTTPException(400, "eTag obrigatório")
    u = _email(x_forwarded_email)
    return await _post(amb, x_forwarded_email, lambda: cadastros.decidir_plano(item_id, body, u), planos=True)


# ── Estrutura: diretorias, áreas, pessoas e mudanças (spec estrutura v2) ─────
@router.get("/estrutura")
async def grc_estrutura(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "estrutura", estrutura.visao, fresh)


@router.post("/estrutura/aplicar")
async def grc_estr_aplicar(body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    return await _post(amb, x_forwarded_email, lambda: estrutura.aplicar(body))


@router.post("/estrutura/mudancas/{mid}/desfazer")
async def grc_estr_desfazer(mid: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    return await _post(amb, x_forwarded_email, lambda: estrutura.desfazer(mid, body))


# ── Baixa de apontamentos (app de encerramento) ─────────────────────────────
@router.get("/encerramento")
async def grc_enc_lista(fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    return await _ler(amb, "encerramento", encerramento.lista, fresh)


@router.get("/encerramento/{item_id}")
async def grc_enc_detalhe(item_id: str, fresh: bool = False, amb: Optional[str] = None):
    amb = _amb(amb)
    if fresh:
        _fresh_sp()
    return await run_in_threadpool(_wrap, amb, "", encerramento.detalhe, item_id)


@router.post("/encerramento/{item_id}")
async def grc_enc_salvar(item_id: str, body: dict = Body(...), amb: Optional[str] = None, x_forwarded_email: Optional[str] = Header(None)):
    return await _post(amb, x_forwarded_email, lambda: encerramento.salvar(item_id, body))
