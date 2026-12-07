"""Baixa de apontamentos: a mesma tela do app de encerramento do Power Apps.

Fluxo: escolher o que fazer (só planos, parcial, total ou assumir o risco) → confirmar →
cancelar/concluir/criar planos → controles dos riscos → evidência → salvar → reavaliar o risco.
Regras em rules.py (montar_baixa, validar_baixa, prazo_plano_novo...). Toda gravação devolve
`gravacoes` [(lista, item, antes, depois)] para o log de auditoria.
"""
import base64
import re
from collections import defaultdict
from datetime import date
from typing import Optional

from . import rules, service as S, sharepoint as sp
from .apontamentos import Invalido, _iso

PASTA_EVID = "PRD_Evidencia_Baixa_Apontamentos"
DECISOES = [rules.DEC_PLANOS, rules.DEC_PARCIAL, rules.DEC_TOTAL, rules.DEC_ASSUMIR]


def _st(s) -> str:
    return (s or "").strip().lower()


def _cancelado(p: dict) -> bool:
    return _st(p.get("Status_excecoes")) == _st(rules.CANC)


def _obs_tela(p: dict) -> str:
    """Na tela, a observação do plano é a de exceções (é ela que o app de encerramento mostra)."""
    return p.get("Observacoes_excecoes") or ""


def _aberto_na_lista(a: dict, pls: list) -> bool:
    """Regra da galeria do app: sem data de fechamento, com ID e (sem plano ou com plano aberto não cancelado)."""
    if a.get("Data_Fechamento") or not a.get("Apontamento_ID"):
        return False
    return not pls or any(not p.get("DATA_FECHAMENTO") and not _cancelado(p) for p in pls)


def lista() -> dict:
    S._prefetch(S.L_AREAS, S.L_DIRET, S.L_ORIGEM, S.L_APONT, S.L_PLANOS)
    ref = S.referencias()
    por_ap = defaultdict(list)
    for p in sp.items(S.L_PLANOS):
        if S._lk(p, "Apontamento_ID"):
            por_ap[S._lk(p, "Apontamento_ID")].append(p)
    out = []
    for a in sp.items(S.L_APONT):
        pls = por_ap.get(str(a["_id"]), [])
        if not _aberto_na_lista(a, pls):
            continue
        out.append({
            "item_id": str(a["_id"]), "id": a.get("Apontamento_ID"), "titulo": a.get("Titulo_Apontamento"),
            "origem": ref["origens"].get(S._lk(a, "Origem") or ""), "criticidade": a.get("Criticidade"),
            "area": (ref["areas"].get(S._lk(a, "Area_apontamento") or "") or {}).get("nome"),
            "diretoria": (ref["diretorias"].get(S._lk(a, "Diretoria_responsavel_pelo_apont") or "") or {}).get("nome"),
            "abertura": S._d(rules.to_date(a.get("Data_Abertura"))),
            "planos_abertos": sum(1 for p in pls if not p.get("DATA_FECHAMENTO") and not _cancelado(p)),
            "planos": len(pls), "sim": bool(a.get("_sim")),
        })
    out.sort(key=lambda x: (int(re.sub(r"\D", "", x["id"] or "") or 0), int(x["item_id"])), reverse=True)
    return {"hoje": S.hoje().isoformat(), "apontamentos": out, "decisoes": DECISOES}


def _carregar(item_id: str, fresh: bool = False) -> tuple:
    S._prefetch(S.L_AREAS, S.L_DIRET, S.L_ORIGEM, S.L_APONT, S.L_PLANOS, S.L_EXT, S.L_RISCOS, S.L_ASSESS, S.L_CONTROLES)
    a = next((x for x in sp.items(S.L_APONT, fresh=fresh) if str(x["_id"]) == str(item_id)), None)
    if not a:
        raise Invalido(["Apontamento não encontrado"])
    pls = [p for p in sp.items(S.L_PLANOS, fresh=fresh) if S._lk(p, "Apontamento_ID") == str(item_id)]
    pls.sort(key=lambda p: int(p["_id"]))
    exts = [e for e in sp.items(S.L_EXT) if S._lk(e, "APONTAMENTO_ID") == str(item_id)]
    return a, pls, exts


def _pasta(origem: Optional[str], codigo: str) -> str:
    sub = "Auditoria Interna" if "auditoria" in _st(origem) else "Riscos e Controles Internos"
    return f"{PASTA_EVID}/{sub}/{codigo}"


def detalhe(item_id: str) -> dict:
    a, pls, exts = _carregar(item_id)
    ref = S.referencias()
    por_risco = defaultdict(list)
    for x in sp.items(S.L_ASSESS):
        if S._lk(x, "RISCO_AVALIADO"):
            por_risco[S._lk(x, "RISCO_AVALIADO")].append(x)
    riscos_by = S._by_id(sp.items(S.L_RISCOS))
    rids = S._multi(a, "RISCOS_RELACIONADOS")
    riscos = []
    for rid in rids:
        r = riscos_by.get(rid)
        if not r:
            continue
        v = rules.risco_vigente(r, por_risco.get(rid, []))
        riscos.append({"item_id": rid, "codigo": r.get("RISCO_ID"), "titulo": r.get("TITULO_RISCO"), "r0": r.get("CATEGORIA_RISCO_R0"),
                       "grau_inerente": v["grau_inerente"], "grau_residual": v["grau_residual"]})
    primeiro = riscos_by.get(rids[0]) if rids else None
    np_plano = S._novo_prazo_por_plano(exts)
    origem = ref["origens"].get(S._lk(a, "Origem") or "")
    planos = []
    for p in pls:
        fech = rules.to_date(p.get("DATA_FECHAMENTO"))
        planos.append({
            "item_id": str(p["_id"]), "etag": p.get("_etag"), "codigo": p.get("PLANO_DE_ACAO_ID"),
            "descricao": p.get("DESCRICAO_PLANO_DE_ACAO"), "status": p.get("Status_excecoes") or "",
            "fech": S._d(fech), "obs": _obs_tela(p), "observacoes": p.get("Observacoes") or "",
            "abertura": S._d(rules.to_date(p.get("DATA_ABERTURA"))),
            "prazo": S._d(np_plano.get(str(p["_id"])) or rules.to_date(p.get("PRAZO_IMPLEMENTACAO"))),
            "area": (ref["areas"].get(S._lk(p, "AREA_PLANO_DE_ACAO") or "") or {}).get("nome"),
            "travado": rules.plano_travado(p.get("Status_excecoes"), fech), "sim": bool(p.get("_sim")),
        })
    return {
        "hoje": S.hoje().isoformat(),
        "apontamento": {
            "item_id": str(a["_id"]), "etag": a.get("_etag"), "id": a.get("Apontamento_ID"), "titulo": a.get("Titulo_Apontamento"),
            "descricao": a.get("Descricao_Apontamento"), "criticidade": a.get("Criticidade"), "origem": origem,
            "area_id": S._lk(a, "Area_apontamento"), "dire_id": S._lk(a, "Diretoria_responsavel_pelo_apont"),
            "area": (ref["areas"].get(S._lk(a, "Area_apontamento") or "") or {}).get("nome"),
            "diretoria": (ref["diretorias"].get(S._lk(a, "Diretoria_responsavel_pelo_apont") or "") or {}).get("nome"),
            "abertura": S._d(rules.to_date(a.get("Data_Abertura"))), "fechamento": S._d(rules.to_date(a.get("Data_Fechamento"))),
        },
        "planos": planos, "riscos": riscos, "risco_ids": rids,
        "decisoes": rules.decisoes_baixa((primeiro or {}).get("CATEGORIA_RISCO_R0"), a.get("Criticidade"), bool(rids)),
        "pasta_evidencias": _pasta(origem, a.get("Apontamento_ID") or str(a["_id"])),
        "obs_substituicao": rules.OBS_SUBSTITUICAO, "obs_assuncao": rules.OBS_ASSUNCAO,
        "max_evidencia_mb": sp.EVID_MAX // (1024 * 1024),
    }


def _data(v) -> Optional[date]:
    return date.fromisoformat(str(v)[:10]) if v else None


def _nome_arquivo(nome: str) -> str:
    return re.sub(r'[\\/:*?"<>|#%]+', "_", (nome or "evidencia").strip())[:180] or "evidencia"


def salvar(item_id: str, b: dict) -> dict:
    """Ordem do app: cria os planos novos → atualiza os planos mexidos → grava as evidências →
    na baixa total, grava a Data_Fechamento do apontamento."""
    decisao = b.get("decisao")
    if decisao not in DECISOES:
        raise Invalido(["Escolha o que fazer com o apontamento"])
    a, pls, exts = _carregar(item_id, fresh=True)
    ref = S.referencias()
    rids = S._multi(a, "RISCOS_RELACIONADOS")
    riscos_by = S._by_id(sp.items(S.L_RISCOS))
    primeiro = riscos_by.get(rids[0]) if rids else None
    if decisao not in rules.decisoes_baixa((primeiro or {}).get("CATEGORIA_RISCO_R0"), a.get("Criticidade"), bool(rids)):
        raise Invalido(["'Assumir o risco' não é permitido para este apontamento (risco de Conformidade, criticidade Crítica ou sem risco)"])
    if a.get("Data_Fechamento"):
        raise Invalido(["Este apontamento já está encerrado"])
    h = S.hoje()
    etags = {str(p["_id"]): p.get("_etag") for p in pls}
    for pid, et in (b.get("etags") or {}).items():
        if pid in etags and et and et != etags[pid]:
            raise Invalido(["Algum plano mudou desde que a tela foi aberta. Recarregue e refaça as alterações."])

    base = [{"id": str(p["_id"]), "codigo": p.get("PLANO_DE_ACAO_ID"), "status": p.get("Status_excecoes") or "",
             "fech": rules.to_date(p.get("DATA_FECHAMENTO")), "obs": _obs_tela(p)} for p in pls]
    mud = {}
    for pid, m in (b.get("mudancas") or {}).items():
        mm = {}
        if "status" in m:
            mm["status"] = m["status"] or ""
        if "fech" in m:
            mm["fech"] = _data(m["fech"])
        if "obs" in m:
            mm["obs"] = m["obs"] or ""
        mud[str(pid)] = mm
    novos_in = b.get("novos") or []
    erros = []
    for i, n in enumerate(novos_in):
        erros += [f"Plano novo {i + 1}: {e}" for e in rules.validar_plano_baixa(n, decisao)]
    final, e2 = rules.montar_baixa(decisao, base, mud, [{"fech": _data(n.get("fech"))} for n in novos_in], h)
    evid = b.get("evidencias") or []
    erros += e2 + rules.validar_baixa(decisao, final, len(evid), sum(1 for p in base if _st(p["status"]) == _st(rules.CANC)))
    for p in final:
        if p["fech"] and p["fech"] > h and "fech" in p["mudou"]:
            erros.append("A data de fechamento não pode ser futura")
            break
    blobs = []
    for ev in evid:
        try:
            conteudo = base64.b64decode(ev.get("conteudo") or "", validate=True)
        except (ValueError, TypeError):
            erros.append(f"Arquivo {ev.get('nome')} inválido")
            continue
        if not conteudo:
            erros.append(f"Arquivo {ev.get('nome')} vazio")
        elif len(conteudo) > sp.EVID_MAX:
            erros.append(f"O arquivo {ev.get('nome')} passa de {sp.EVID_MAX // (1024 * 1024)} MB")
        blobs.append((_nome_arquivo(ev.get("nome")), conteudo))
    if erros:
        raise Invalido(list(dict.fromkeys(erros)))

    gravacoes, criados = [], []
    np_ap = [rules.to_date(e.get("NOVO_PRAZO")) for e in exts]
    np_ap = max([d for d in np_ap if d], default=None)
    max_prazo = max([d for d in (rules.to_date(p.get("PRAZO_IMPLEMENTACAO")) for p in pls) if d], default=None)
    obs_padrao = rules.OBS_ASSUNCAO if decisao == rules.DEC_ASSUMIR else rules.OBS_SUBSTITUICAO
    # 1) planos novos
    for f in (x for x in final if x["novo"]):
        n = novos_in[f["idx"]]
        abertura = _data(n.get("data_abertura")) or h
        prazo = rules.prazo_plano_novo(decisao, _data(n.get("prazo")), abertura, max_prazo, np_ap, h)
        campos = {"Apontamento_IDLookupId": int(item_id), "DESCRICAO_PLANO_DE_ACAO": str(n["descricao"]).strip(),
                  "DIRETORIA_PLANO_DE_ACAOLookupId": int(n["diretoria"]), "AREA_PLANO_DE_ACAOLookupId": int(n["area"]),
                  "DATA_ABERTURA": _iso(abertura.isoformat()), "PRAZO_IMPLEMENTACAO": _iso(prazo.isoformat()),
                  "Observacoes_excecoes": obs_padrao}
        if f["status"]:
            campos["Status_excecoes"] = f["status"]
        if f["fech"]:
            campos["DATA_FECHAMENTO"] = _iso(f["fech"].isoformat())
        if str(n.get("observacoes") or "").strip():
            campos["Observacoes"] = str(n["observacoes"]).strip()
        r = sp.create_item(S.L_PLANOS, campos, lambda i: {"PLANO_DE_ACAO_ID": rules.id_plano(i)})
        cod = rules.id_plano(r["id"])
        criados.append(cod)
        gravacoes.append((S.L_PLANOS, str(r["id"]), {}, {**campos, "PLANO_DE_ACAO_ID": cod}))
    # 2) planos mexidos (status, data e observação)
    por_id = {str(p["_id"]): p for p in pls}
    alterados = []
    for f in (x for x in final if not x["novo"] and x["mudou"]):
        p = por_id[f["id"]]
        campos, antes = {}, {}
        if "status" in f["mudou"]:
            campos["Status_excecoes"], antes["Status_excecoes"] = f["status"] or None, p.get("Status_excecoes")
        if "fech" in f["mudou"]:
            campos["DATA_FECHAMENTO"] = _iso(f["fech"].isoformat()) if f["fech"] else None
            antes["DATA_FECHAMENTO"] = p.get("DATA_FECHAMENTO")
        if "obs" in f["mudou"]:
            col = "Observacoes_excecoes" if _st(f["status"]) in (_st(rules.CANC), _st(rules.ASSUM)) else "Observacoes"
            campos[col], antes[col] = (f["obs"] or None), p.get(col)
        sp.update_item(S.L_PLANOS, f["id"], campos, p.get("_etag"))
        alterados.append(p.get("PLANO_DE_ACAO_ID"))
        gravacoes.append((S.L_PLANOS, f["id"], antes, campos))
    # 3) evidências na biblioteca (mesma pasta e nome do fluxo que move os anexos)
    origem = ref["origens"].get(S._lk(a, "Origem") or "")
    cod_ap = a.get("Apontamento_ID") or str(a["_id"])
    pasta = _pasta(origem, cod_ap)
    arquivos = []
    for nome, conteudo in blobs:
        r = sp.upload_file(pasta, f"{h.year}-{cod_ap}-{nome}", conteudo)
        arquivos.append(r.get("nome") or nome)
        gravacoes.append(("Documentos Compartilhados", pasta, {}, {"arquivo": f"{h.year}-{cod_ap}-{nome}", "bytes": len(conteudo)}))
    # 4) baixa total: data de fechamento do apontamento
    fechamento = None
    if decisao == rules.DEC_TOTAL:
        fechamento = rules.fechamento_apontamento(final)
        if fechamento:
            sp.update_item(S.L_APONT, item_id, {"Data_Fechamento": _iso(fechamento.isoformat())}, None)
            gravacoes.append((S.L_APONT, str(item_id), {"Data_Fechamento": a.get("Data_Fechamento")},
                              {"Data_Fechamento": _iso(fechamento.isoformat())}))
    reavaliar = decisao in (rules.DEC_PARCIAL, rules.DEC_TOTAL) and bool(rids)
    return {"ok": True, "item_id": str(item_id), "id": cod_ap, "decisao": decisao, "planos_criados": criados,
            "planos_alterados": alterados, "evidencias": arquivos, "pasta": pasta, "fechamento": S._d(fechamento),
            "reavaliar": [{"item_id": rid, "codigo": (riscos_by.get(rid) or {}).get("RISCO_ID")} for rid in rids] if reavaliar else [],
            "gravacoes": gravacoes}
