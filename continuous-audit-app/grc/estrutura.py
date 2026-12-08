"""Aba Estrutura: dono de áreas e diretorias, coluna Ativa e saúde dos cadastros.

Regras puras em rules.py (chave_pessoa, situacao_estrutura). Aqui: leitura das listas
AREAS/DIRETORIAS, cruzamento com a tabela de funcionários e as gravações. Toda gravação
devolve `gravacoes` [(lista, item, antes, depois)] para o log de auditoria (só em PRD).

- Responsável: grava só Responsavel_AreaLookupId / Responsavel_DiretoriaLookupId (campos que já existiam).
- Ativa: coluna Sim/Não criada à mão no SharePoint (a credencial do app não cria colunas). Vazio = Ativa.
- Marcas ("sem processo por natureza", "revisada"): ficam no log de auditoria (lista ESTRUTURA_MARCA).
"""
import json
import os
import time
from collections import Counter, defaultdict
from typing import Optional

from . import rules, service as S, sharepoint as sp
from .apontamentos import Invalido

L_PROC = "PROCESSOS"
COL = "Ativa"
MARCA = "ESTRUTURA_MARCA"
HR_TABELA = os.getenv("GRC_HR_TABLE", "compliance.cerc_data.tb_hr_employees")
HR_ARQUIVO = os.getenv("GRC_HR_FILE")                 # teste local: JSON com as linhas da tabela
TIPOS = {"areas": (S.L_AREAS, "Area", "Responsavel_AreaLookupId"),
         "diretorias": (S.L_DIRET, "Diretoria", "Responsavel_DiretoriaLookupId")}

_hr = {"ts": 0.0, "v": None}


def funcionarios() -> dict:
    """{ok, erro, lista}: pessoas da tabela de funcionários (cache de 10 min; falha vale 1 min)."""
    hit = _hr["v"]
    if hit and time.time() - _hr["ts"] < (600 if hit["ok"] else 60):
        return hit
    try:
        if HR_ARQUIVO:
            rows = json.load(open(HR_ARQUIVO, encoding="utf-8"))
        else:
            import db
            rows = db.query(f"SELECT CorporateEmail AS email, EmployeeName AS nome, JobTitle AS cargo, "
                            f"ManagerName AS gestor, EmploymentStatus AS situacao FROM {HR_TABELA} "
                            f"WHERE CorporateEmail IS NOT NULL")
        uni = {}
        for r in rows:                                    # a mesma pessoa pode ter dois vínculos: fica o ativo (ou o primeiro)
            k = rules.chave_pessoa(r.get("email"))
            if k and (k not in uni or (uni[k].get("situacao") != "ATIVO" and r.get("situacao") == "ATIVO")):
                uni[k] = {**r, "login": k}
        v = {"ok": True, "erro": None, "lista": list(uni.values())}
    except Exception as e:  # noqa: BLE001
        v = {"ok": False, "erro": f"{type(e).__name__}: {str(e)[:160]}", "lista": []}
    _hr["v"], _hr["ts"] = v, time.time()
    return v


def _titulo(s) -> str:
    return " ".join(w.capitalize() if len(w) > 2 else w.lower() for w in (s or "").split())


def tem_coluna(lista: str) -> bool:
    hit = sp._cache.get(("__ativa__", sp.site_path(), lista))
    if hit and time.time() - hit[0] < 300:
        return hit[1]
    try:
        r = sp._call("GET", f"{sp.GRAPH}/sites/{sp.site_id()}/lists/{sp.list_id(lista)}/columns?$select=name")["value"]
        ok = any(c.get("name") == COL for c in r)
    except sp.GraphError:
        ok = False
    sp._cache[("__ativa__", sp.site_path(), lista)] = (time.time(), ok)
    return ok


def _ativa(item: dict) -> bool:
    return item.get(COL) is not False             # vazio ou ausente conta como Sim


def marcas() -> dict:
    """item_id → marca mais recente ('sem_processo' | 'revisada'), lida do log de auditoria."""
    try:
        import db
        t = f"{os.getenv('CA_CATALOG', 'compliance')}.{os.getenv('CA_SCHEMA', 'continuous_audit')}.tb_grc_audit_log"
        rows = db.query(f"SELECT item_id, depois FROM {t} WHERE lista = :l AND site = :s ORDER BY ts",
                        {"l": MARCA, "s": sp.site_path()})
        out = {}
        for r in rows:
            out[str(r["item_id"])] = (json.loads(r["depois"] or "{}") or {}).get("marca")
        return out
    except Exception:  # noqa: BLE001
        return {}


def _vigentes():
    """Itens vigentes por área e por diretoria, com as mesmas regras de status do painel de apontamentos."""
    S._prefetch(S.L_APONT, S.L_PLANOS, S.L_EXT, L_PROC, S.L_CONTROLES, S.L_AREAS, S.L_DIRET, S.L_RISCOS)
    h = S.hoje()
    aponts, planos, exts = sp.items(S.L_APONT), sp.items(S.L_PLANOS), sp.items(S.L_EXT)
    np_plano = S._novo_prazo_por_plano(exts)
    cancelados = {str(p["_id"]) for p in planos if p.get("Status_excecoes") == "Cancelado"}
    novos = defaultdict(list)
    for e in exts:
        d = rules.to_date(e.get("NOVO_PRAZO"))
        if d and S._lk(e, "PLANO_DE_ACAO_ID") not in cancelados:
            novos[S._lk(e, "APONTAMENTO_ID")].append(d)
    por_ap = defaultdict(list)
    por_area, por_dir = defaultdict(Counter), defaultdict(Counter)
    for p in planos:
        st = rules.status_plano(p, np_plano.get(str(p["_id"])), h)
        por_ap[S._lk(p, "Apontamento_ID")].append(st)
        if st["status"] not in ("Concluído", "Cancelado"):
            por_area[S._lk(p, "AREA_PLANO_DE_ACAO")]["plano"] += 1
            por_dir[S._lk(p, "DIRETORIA_PLANO_DE_ACAO")]["plano"] += 1
    for a in aponts:
        aid = str(a["_id"])
        st = rules.status_apontamento(a, por_ap.get(aid, []), max(novos[aid]) if novos.get(aid) else None, h)
        if st["status"] != "Concluído":
            por_area[S._lk(a, "Area_apontamento")]["apont"] += 1
            por_dir[S._lk(a, "Diretoria_responsavel_pelo_apont")]["apont"] += 1
    procs = sp.items(L_PROC)
    for p in procs:                                   # processos e controles não têm data de fim: sempre vigentes
        por_area[S._lk(p, "AREA_PROCESSO")]["proc"] += 1
        por_dir[S._lk(p, "DIRETORIA_PROCESSO")]["proc"] += 1
    ctrls = sp.items(S.L_CONTROLES)
    for c in ctrls:
        por_area[S._lk(c, "AREA_CONTROLE")]["ctrl"] += 1
    return por_area, por_dir, procs, ctrls


def _sugestao_area(area_id: str, ctrls: list, riscos: dict, proc_area: dict, nomes: dict) -> Optional[str]:
    """Controle → risco → processo: em que outra área estão os processos dos riscos dos controles desta área."""
    cont = Counter()
    for c in ctrls:
        if S._lk(c, "AREA_CONTROLE") != area_id:
            continue
        for rid in S._multi(c, "RISCOS_RELACIONADOS"):
            for pid in S._multi(riscos.get(rid) or {}, "PROCESSOS_RELACIONADOS"):
                a = proc_area.get(pid)
                if a and a != area_id:
                    cont[a] += 1
    return nomes.get(cont.most_common(1)[0][0]) if cont else None


def visao() -> dict:
    hr = funcionarios()
    por_login = {p["login"]: p for p in hr["lista"] if p["login"]}
    por_nome = {(p.get("nome") or "").strip().lower(): p for p in hr["lista"]}
    users = sp.users_by_lookup_id()
    por_area, por_dir, procs, ctrls = _vigentes()
    mc = marcas()
    nomes_area = {str(a["_id"]): a.get("Area") for a in sp.items(S.L_AREAS)}
    nomes_dir = {str(d["_id"]): d.get("Diretoria") for d in sp.items(S.L_DIRET)}
    riscos = {str(r["_id"]): r for r in sp.items(S.L_RISCOS)}
    proc_area = {str(p["_id"]): S._lk(p, "AREA_PROCESSO") for p in procs}
    dir_pred = defaultdict(Counter)
    for p in procs:
        dir_pred[S._lk(p, "AREA_PROCESSO")][S._lk(p, "DIRETORIA_PROCESSO")] += 1

    def resp(item, campo):
        email = users.get(str(item.get(campo) or ""), "")
        p = por_login.get(rules.chave_pessoa(email)) if email else None
        gestor = por_nome.get(((p or {}).get("gestor") or "").strip().lower())
        return {"email": email, "achou": bool(p), "login": rules.chave_pessoa(email),
                "nome": _titulo(p["nome"]) if p else None, "cargo": _titulo(p["cargo"]) if p else None,
                "gestor": _titulo(p["gestor"]) if p and p.get("gestor") else None,
                "gestor_login": gestor["login"] if gestor else None}

    areas = []
    for a in sp.items(S.L_AREAS):
        aid = str(a["_id"])
        v = dict(por_area.get(aid, {}))
        proc, outros = v.get("proc", 0), v.get("ctrl", 0) + v.get("apont", 0) + v.get("plano", 0)
        r = resp(a, "Responsavel_AreaLookupId")
        marca = mc.get(aid)
        sit = rules.situacao_estrutura(ativa=_ativa(a), achou=r["achou"], hr_ok=hr["ok"], proc=proc, outros=outros, marca=marca)
        top = dir_pred[aid].most_common(1)
        areas.append({
            "item_id": aid, "etag": a.get("_etag"), "sim": bool(a.get("_sim")), "codigo": a.get("Area_ID"),
            "nome": a.get("Area"), "ativa": _ativa(a), "responsavel": r, "marca": marca,
            "diretoria": nomes_dir.get(top[0][0]) if top else None,
            "vigentes": {"proc": proc, "ctrl": v.get("ctrl", 0), "apont": v.get("apont", 0), "plano": v.get("plano", 0)},
            "situacao": sit,
            "sugestao": _sugestao_area(aid, ctrls, riscos, proc_area, nomes_area) if sit == "processo" else None,
        })
    diretorias = []
    for d in sp.items(S.L_DIRET):
        did = str(d["_id"])
        v = dict(por_dir.get(did, {}))
        r = resp(d, "Responsavel_DiretoriaLookupId")
        diretorias.append({
            "item_id": did, "etag": d.get("_etag"), "sim": bool(d.get("_sim")), "codigo": d.get("Diretoria_ID"),
            "nome": d.get("Diretoria"), "ativa": _ativa(d), "responsavel": r,
            "vigentes": {"proc": v.get("proc", 0), "apont": v.get("apont", 0), "plano": v.get("plano", 0)},
            "areas": sorted(a["nome"] for a in areas if a["diretoria"] == d.get("Diretoria") and a["ativa"]),
            "situacao": rules.situacao_diretoria(ativa=_ativa(d), achou=r["achou"], hr_ok=hr["ok"]),
        })
    contagem = Counter(a["situacao"] for a in areas)
    pessoas = sorted(({"login": p["login"], "nome": _titulo(p["nome"]), "cargo": _titulo(p.get("cargo")),
                       "gestor": _titulo(p.get("gestor")), "email": (p.get("email") or "").lower()}
                      for p in hr["lista"] if p["login"]), key=lambda p: p["nome"])
    return {"site": sp.site_path(), "hr_ok": hr["ok"], "hr_erro": hr["erro"],
            "coluna_ativa": {"areas": tem_coluna(S.L_AREAS), "diretorias": tem_coluna(S.L_DIRET)},
            "areas": sorted(areas, key=lambda a: (a["nome"] or "").lower()), "diretorias": diretorias, "pessoas": pessoas,
            "resumo": {k: contagem.get(k, 0) for k in ("dono", "processo", "nada", "ok", "desativada")}}


# ── Gravações ───────────────────────────────────────────────────────────────
def _motivo(b: dict) -> str:
    m = " ".join((b.get("motivo") or "").split())
    if len(m) < 3:
        raise Invalido(["Informe o motivo (vai para o histórico)"])
    return m


def _item(tipo: str, item_id: str):
    if tipo not in TIPOS:
        raise Invalido(["Tipo inválido"])
    lista = TIPOS[tipo][0]
    it = next((i for i in sp.items(lista, fresh=True) if str(i["_id"]) == str(item_id)), None)
    if not it:
        raise Invalido(["Item não encontrado"])
    return lista, it


def _lookup_pessoa(login: str, email: str) -> str:
    users = sp.users_by_lookup_id()
    cand = [i for i, e in users.items() if rules.chave_pessoa(e) == login]
    if not cand:
        raise Invalido(["Esta pessoa ainda não aparece na lista de usuários do site do SharePoint, então o app não consegue "
                        "gravá-la como responsável. Peça para ela abrir o site uma vez, ou faça esta troca direto na lista."])
    pref = [i for i in cand if users[i] == (email or "").lower()]
    return (pref or cand)[0]


def trocar_dono(tipo: str, item_id: str, b: dict) -> dict:
    lista, atual = _item(tipo, item_id)
    campo = TIPOS[tipo][2]
    motivo = _motivo(b)
    login = rules.chave_pessoa(b.get("login"))
    hr = funcionarios()
    p = next((x for x in hr["lista"] if x["login"] == login), None)
    if not hr["ok"]:
        raise Invalido(["A tabela de funcionários não está disponível agora; não dá para conferir a pessoa."])
    if not p:
        raise Invalido(["Escolha uma pessoa da tabela de funcionários"])
    users = sp.users_by_lookup_id()
    antes_email = users.get(str(atual.get(campo) or ""), "")
    if rules.chave_pessoa(antes_email) == login:
        raise Invalido(["Esta pessoa já é a responsável"])
    lid = _lookup_pessoa(login, p.get("email"))
    sp.update_item(lista, item_id, {campo: int(lid)}, b.get("etag"))
    return {"item_id": item_id, "id": atual.get(TIPOS[tipo][1]),
            "gravacoes": [(lista, item_id, {"responsavel": antes_email or None},
                           {"responsavel": (p.get("email") or "").lower(), "motivo": motivo})]}


def alterar_ativa(tipo: str, item_id: str, b: dict) -> dict:
    lista, atual = _item(tipo, item_id)
    ativa = bool(b.get("ativa"))
    motivo = _motivo(b)
    if not tem_coluna(lista):
        raise Invalido([f"A coluna Sim/Não 'Ativa' ainda não existe na lista {lista}. Crie a coluna (padrão Sim) no SharePoint e tente de novo."])
    if ativa == _ativa(atual):
        raise Invalido(["Nada mudou"])
    if not ativa:
        v = visao()
        if tipo == "diretorias":
            nome = atual.get("Diretoria")
            bloq = [a["nome"] for a in v["areas"] if a["diretoria"] == nome and a["ativa"]]
            if bloq:
                raise Invalido([f"Esta diretoria ainda tem áreas ativas: {', '.join(bloq[:5])}{'…' if len(bloq) > 5 else ''}. Desative as áreas antes."])
        else:
            a = next(x for x in v["areas"] if x["item_id"] == str(item_id))
            n = sum(a["vigentes"].values())
            if n and not b.get("confirmar_vigentes"):
                raise Invalido([f"Há {n} itens vigentes nesta área (processos, controles, apontamentos e planos). "
                                "Confirme que eles terminam onde estão; nada é movido nem apagado."])
    sp.update_item(lista, item_id, {COL: ativa}, b.get("etag"))
    depois = {COL: ativa, "motivo": motivo}
    if (b.get("sucessora") or "").strip():
        depois["sucessora"] = b["sucessora"].strip()
    return {"item_id": item_id, "id": atual.get(TIPOS[tipo][1]),
            "gravacoes": [(lista, item_id, {COL: _ativa(atual)}, depois)]}


def marcar(item_id: str, b: dict) -> dict:
    lista, atual = _item("areas", item_id)
    marca = b.get("marca")
    if marca not in ("sem_processo", "revisada"):
        raise Invalido(["Marca inválida"])
    motivo = _motivo(b)
    aviso = "Beta: a marca não foi gravada (ela fica só no log de auditoria de Produção)." if sp.MODO.get() == "beta" else None
    return {"item_id": item_id, "id": atual.get("Area"), "aviso": aviso,
            "gravacoes": [(MARCA, item_id, {}, {"marca": marca, "motivo": motivo, "area": atual.get("Area")})]}
