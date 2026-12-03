"""Rotas /api/grc/* (spec v2, A3). Leitura ao vivo pelo Graph.

Gravação: só com GRC_WRITE_ENABLED=1 (padrão: desligada). Enquanto o GESTAO e o
F3 estiverem em uso em PRD, gravar pela ferramenta duplicaria a decisão e o e-mail.
"""
import json
import os
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from . import cache, rules, service, sharepoint as sp

router = APIRouter(prefix="/api/grc")
WRITE_ENABLED = os.getenv("GRC_WRITE_ENABLED", "0") == "1"


def _email(x_forwarded_email: Optional[str]) -> str:
    return x_forwarded_email or os.getenv("DEV_EMAIL", "dev@local")


def _wrap(fn, *a):
    try:
        return fn(*a)
    except sp.NotConfigured as e:
        raise HTTPException(503, str(e))
    except sp.GraphError as e:
        raise HTTPException(502, f"SharePoint respondeu {e.status}: {str(e)[:300]}")


@router.get("/status")
async def grc_status():
    st = await run_in_threadpool(sp.status)
    st["gravacao"] = WRITE_ENABLED
    return st


def _fila():
    return service.fila_extensoes("")


cache.warm({"painel": service.painel, "matriz": service.matriz, "extensoes": _fila})


def _fresh_sp():
    for l in service.LISTAS_TELAS:
        sp.invalidate(l)


def _cached(key, fn, fresh):
    if fresh:
        _fresh_sp()
    return cache.get(key, fn, fresh)


@router.get("/painel")
async def grc_painel(fresh: bool = False):
    return await run_in_threadpool(_wrap, _cached, "painel", service.painel, fresh)


@router.get("/extensoes")
async def grc_extensoes(fresh: bool = False, x_forwarded_email: Optional[str] = Header(None)):
    fila = await run_in_threadpool(_wrap, _cached, "extensoes", _fila, fresh)
    return service.com_permissao(fila, _email(x_forwarded_email))


@router.get("/matriz")
async def grc_matriz(fresh: bool = False):
    return await run_in_threadpool(_wrap, _cached, "matriz", service.matriz, fresh)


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
                    "s": sp.SITE_PATH, "l": lista, "i": str(item),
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
    aviso = _audit(user, service.L_REQ, item_id, antes, campos)
    if campos.get("AprovacaoGestor") == "Solicitação Aprovada":            # R6.6
        aviso = _criar_extensao(item_id, user) or aviso
    cache.invalidate("painel", "extensoes")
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
    return _audit(user, service.L_EXT, r.get("id"), {}, campos)


@router.post("/extensoes/{item_id}/decisao")
async def grc_decisao(item_id: str, body: DecisaoIn, x_forwarded_email: Optional[str] = Header(None)):
    if not WRITE_ENABLED:
        raise HTTPException(423, "Gravação desligada: a ferramenta está em modo leitura até a virada do GESTAO (fase F3).")
    return await run_in_threadpool(_wrap, _decidir, item_id, body, _email(x_forwarded_email))
