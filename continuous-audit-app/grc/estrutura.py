"""Aba Estrutura: diretorias, áreas e pessoas, e as mudanças que refletem em processos, controles,
riscos, apontamentos e planos (spec Propostas/spec-estrutura-v2.md).

Leitura (visao): todos os itens com a área, a diretoria e a situação de cada um, cruzados com a tabela
de funcionários do RH. Gravação (aplicar): uma mudança é uma lista de linhas {tipo, item, campo, de, para}
montada na prévia da tela. O servidor confere cada linha contra o valor atual (se mudou depois da prévia,
nada é gravado), grava e guarda a mudança inteira no log (lista ESTRUTURA_MUDANCA), nos dois ambientes,
o que permite desfazer. Nada é apagado: área, processo, controle e risco deixam de valer pela coluna
Sim/Não `Ativa` (vazio = Sim), criada à mão no SharePoint (a credencial do app não cria colunas).

Princípios: o que está vivo anda, o histórico fica (a tela só sugere mover itens vigentes); dono é
sempre alguém da tabela do RH.
"""
import copy
import json
import os
import time
import uuid
from collections import Counter, defaultdict
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from . import rules, service as S, sharepoint as sp
from .apontamentos import Invalido

L_PROC = "PROCESSOS"
COL = "Ativa"
MUDANCA = "ESTRUTURA_MUDANCA"
NOVA = "__nova"
HR_TABELA = os.getenv("GRC_HR_TABLE", "compliance.cerc_data.tb_hr_employees")
HR_ARQUIVO = os.getenv("GRC_HR_FILE")                 # teste local: JSON com as linhas da tabela
LOG_ARQUIVO = os.getenv("GRC_LOG_FILE")               # teste local: registro de mudanças num arquivo JSON-lines
# Renomear em Produção só depois de conferir que nenhum fluxo/Power App filtra área pelo nome (decisão 1 da spec).
RENOMEAR_PRD = os.getenv("GRC_ESTRUTURA_RENOMEAR_PRD", "0") == "1"

# tipo → (lista, {campo lógico: coluna no SharePoint})
CAMPOS = {
    "area": (S.L_AREAS, {"dono": "Responsavel_AreaLookupId", "nome": "Area", "ativo": COL}),
    "dir": (S.L_DIRET, {"dono": "Responsavel_DiretoriaLookupId", "nome": "Diretoria", "ativo": COL}),
    "proc": (L_PROC, {"area": "AREA_PROCESSOLookupId", "diretoria": "DIRETORIA_PROCESSOLookupId", "ativo": COL}),
    "ctrl": (S.L_CONTROLES, {"area": "AREA_CONTROLELookupId", "ativo": COL, "dono_texto": "OWNER_CONTROLE"}),
    "risk": (S.L_RISCOS, {"ativo": COL}),
    "apo": (S.L_APONT, {"area": "Area_apontamentoLookupId", "diretoria": "Diretoria_responsavel_pelo_apontLookupId"}),
    "plan": (S.L_PLANOS, {"area": "AREA_PLANO_DE_ACAOLookupId", "diretoria": "DIRETORIA_PLANO_DE_ACAOLookupId"}),
}
NOME_TIPO = {"area": "Área", "dir": "Diretoria", "proc": "Processo", "ctrl": "Controle", "risk": "Risco",
             "apo": "Apontamento", "plan": "Plano"}
COD = {"area": "Area_ID", "dir": "Diretoria_ID", "proc": "PROCESSO_ID", "ctrl": "CONTROLE_ID", "risk": "RISCO_ID",
       "apo": "Apontamento_ID", "plan": "PLANO_DE_ACAO_ID"}

_hr = {"ts": 0.0, "v": None}


def funcionarios() -> dict:
    """{ok, erro, lista}: pessoas da tabela de funcionários (cache de 1 h; falha vale 1 min)."""
    hit = _hr["v"]
    if hit and time.time() - _hr["ts"] < (3600 if hit["ok"] else 60):
        return hit
    try:
        if HR_ARQUIVO:
            rows = json.load(open(HR_ARQUIVO, encoding="utf-8"))
        else:
            import db
            rows = db.query(f"SELECT CorporateEmail AS email, EmployeeName AS nome, JobTitle AS cargo, "
                            f"ManagerName AS gestor, EmploymentStatus AS situacao, DepartmentName AS depto "
                            f"FROM {HR_TABELA} WHERE CorporateEmail IS NOT NULL")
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


# ── Registro de mudanças (tb_grc_audit_log, lista ESTRUTURA_MUDANCA) ───────
def _tabela() -> str:
    return f"{os.getenv('CA_CATALOG', 'compliance')}.{os.getenv('CA_SCHEMA', 'continuous_audit')}.tb_grc_audit_log"


def _registrar(mid: str, rec: dict) -> None:
    try:
        _gravar_registro(mid, rec)
    finally:                                      # mesmo com erro: a gravação pode ter chegado ao banco
        _mud["n"] += 1
        _mud["v"].clear()


def _gravar_registro(mid: str, rec: dict) -> None:
    ts = datetime.now(ZoneInfo("America/Sao_Paulo")).replace(tzinfo=None)
    if LOG_ARQUIVO:
        with open(LOG_ARQUIVO, "a", encoding="utf-8") as f:
            f.write(json.dumps({"ts": ts.isoformat(), "user_email": sp.USUARIO.get(), "site": sp.site_path(),
                                "item_id": mid, "depois": rec}, ensure_ascii=False, default=str) + "\n")
        return
    import db
    t = _tabela()
    db.execute(f"CREATE TABLE IF NOT EXISTS {t} (ts TIMESTAMP, user_email STRING, site STRING, "
               f"lista STRING, item_id STRING, antes STRING, depois STRING)")
    db.execute(f"INSERT INTO {t} VALUES (:ts, :u, :s, :l, :i, :a, :d)",
               {"ts": ts, "u": sp.USUARIO.get(), "s": sp.site_path(), "l": MUDANCA, "i": mid, "a": "{}",
                "d": json.dumps(rec, ensure_ascii=False, default=str)})


# O registro só muda quando o próprio app grava, então fica em memória e não religa o warehouse a cada
# releitura da tela. _registrar() descarta; a validade de 1 h é só uma garantia extra.
_mud = {"n": 0, "v": {}}          # n sobe a cada gravação; v: site -> (hora, lista)


def mudancas(fresh: bool = False) -> list:
    """Mudanças do site atual, a mais recente primeiro (a última versão gravada de cada uma)."""
    site, n = sp.site_path(), _mud["n"]
    hit = _mud["v"].get(site)
    if hit and not fresh and time.time() - hit[0] < 3600:
        return copy.deepcopy(hit[1])
    out = _ler_mudancas()
    if out is None:                               # falha na leitura: mantém o que já se sabia
        return copy.deepcopy(hit[1]) if hit else []
    if n == _mud["n"]:                            # ninguém gravou durante a leitura
        _mud["v"][site] = (time.time(), copy.deepcopy(out))
    return out


def _ler_mudancas():
    try:
        if LOG_ARQUIVO:
            rows = [json.loads(l) for l in open(LOG_ARQUIVO, encoding="utf-8") if l.strip()] if os.path.exists(LOG_ARQUIVO) else []
            rows = [r for r in rows if r["site"] == sp.site_path()]
        else:
            import db
            rows = db.query(f"SELECT ts, user_email, item_id, depois FROM {_tabela()} WHERE lista = :l AND site = :s ORDER BY ts",
                            {"l": MUDANCA, "s": sp.site_path()})
    except Exception:  # noqa: BLE001
        return None
    ult = {}
    for r in rows:
        d = r["depois"] if isinstance(r["depois"], dict) else json.loads(r["depois"] or "{}")
        ult[str(r["item_id"])] = {**d, "id": str(r["item_id"]), "ts": str(r["ts"])[:19], "user": r["user_email"]}
    desfeitas = {m.get("desfaz"): m["id"] for m in ult.values() if m.get("desfaz")}
    out = [{**m, "desfeita_por": desfeitas.get(m["id"])} for m in ult.values()]
    return sorted(out, key=lambda m: m["ts"], reverse=True)


# ── Leitura ─────────────────────────────────────────────────────────────────
def _status():
    """Situação de cada apontamento e plano, com as regras do painel de apontamentos."""
    h = S.hoje()
    aponts, planos, exts = sp.items(S.L_APONT), sp.items(S.L_PLANOS), sp.items(S.L_EXT)
    np_plano = S._novo_prazo_por_plano(exts)
    cancelados = {str(p["_id"]) for p in planos if p.get("Status_excecoes") == "Cancelado"}
    novos = defaultdict(list)
    for e in exts:
        d = rules.to_date(e.get("NOVO_PRAZO"))
        if d and S._lk(e, "PLANO_DE_ACAO_ID") not in cancelados:
            novos[S._lk(e, "APONTAMENTO_ID")].append(d)
    st_pl, por_ap = {}, defaultdict(list)
    for p in planos:
        st = rules.status_plano(p, np_plano.get(str(p["_id"])), h)
        st_pl[str(p["_id"])] = st["status"]
        por_ap[S._lk(p, "Apontamento_ID")].append(st)
    st_ap = {}
    for a in aponts:
        aid = str(a["_id"])
        st_ap[aid] = rules.status_apontamento(a, por_ap.get(aid, []), max(novos[aid]) if novos.get(aid) else None, h)["status"]
    return st_ap, st_pl


def vig_apo(s) -> bool:
    return s != "Concluído"


def vig_plan(s) -> bool:
    return s not in ("Concluído", "Cancelado")


def _base() -> dict:
    """Itens de todas as listas, no formato compacto da tela."""
    S._prefetch(S.L_APONT, S.L_PLANOS, S.L_EXT, L_PROC, S.L_CONTROLES, S.L_AREAS, S.L_DIRET, S.L_RISCOS)
    hr = funcionarios()
    pessoas = hr["lista"]
    por_login = {p["login"]: p for p in pessoas}
    por_nome = {(p.get("nome") or "").strip().lower(): p for p in pessoas}
    users = sp.users_by_lookup_id()
    st_ap, st_pl = _status()
    lk = S._lk

    def dono(item, campo):
        email = users.get(str(item.get(campo) or ""), "")
        if not email:
            return None
        p = por_login.get(rules.chave_pessoa(email))
        g = por_nome.get(((p or {}).get("gestor") or "").strip().lower())
        return {"email": email, "login": rules.chave_pessoa(email), "achou": bool(p),
                "nome": _titulo(p["nome"]) if p else None, "cargo": _titulo(p.get("cargo")) if p else None,
                "depto": (p or {}).get("depto"), "gestor": _titulo(p.get("gestor")) if p and p.get("gestor") else None,
                "gestor_login": g["login"] if g else None}

    riscos = sp.items(S.L_RISCOS)
    rp = {str(r["_id"]): S._multi(r, "PROCESSOS_RELACIONADOS") for r in riscos}

    def procs_de(item):
        return sorted({pid for rid in S._multi(item, "RISCOS_RELACIONADOS") for pid in rp.get(rid, [])})

    casa = {}

    def dono_ctrl(txt):
        t = (txt or "").strip()
        if t and t not in casa:
            p = rules.casa_nome(t, pessoas)
            casa[t] = p["login"] if p else None
        return casa.get(t)

    return {
        "hr": hr,
        "areas": [{"i": str(a["_id"]), "c": a.get("Area_ID"), "n": a.get("Area"), "at": _ativa(a),
                   "dono": dono(a, "Responsavel_AreaLookupId")} for a in sp.items(S.L_AREAS)],
        "dirs": [{"i": str(d["_id"]), "c": d.get("Diretoria_ID"), "n": d.get("Diretoria"), "at": _ativa(d),
                  "dono": dono(d, "Responsavel_DiretoriaLookupId")} for d in sp.items(S.L_DIRET)],
        "proc": [{"i": str(p["_id"]), "c": p.get("PROCESSO_ID"), "n": p.get("PROCESSO"), "m": p.get("MACRO_PROCESSO"),
                  "a": lk(p, "AREA_PROCESSO"), "d": lk(p, "DIRETORIA_PROCESSO"), "at": _ativa(p)} for p in sp.items(L_PROC)],
        "ctrl": [{"i": str(c["_id"]), "c": c.get("CONTROLE_ID"), "n": c.get("TITULO_CONTROLE"), "a": lk(c, "AREA_CONTROLE"),
                  "o": (c.get("OWNER_CONTROLE") or "").strip(), "ol": dono_ctrl(c.get("OWNER_CONTROLE")), "p": procs_de(c),
                  "at": _ativa(c)} for c in sp.items(S.L_CONTROLES)],
        "risk": [{"i": str(r["_id"]), "c": r.get("RISCO_ID"), "n": r.get("TITULO_RISCO"), "p": rp[str(r["_id"])],
                  "at": _ativa(r)} for r in riscos],
        "apo": [{"i": str(a["_id"]), "c": a.get("Apontamento_ID"), "n": a.get("Titulo_Apontamento"), "a": lk(a, "Area_apontamento"),
                 "d": lk(a, "Diretoria_responsavel_pelo_apont"), "s": st_ap.get(str(a["_id"])), "cr": a.get("Criticidade"),
                 "p": procs_de(a)} for a in sp.items(S.L_APONT)],
        "plan": [{"i": str(p["_id"]), "c": p.get("PLANO_DE_ACAO_ID"), "n": (p.get("DESCRICAO_PLANO_DE_ACAO") or "")[:160],
                  "a": lk(p, "AREA_PLANO_DE_ACAO"), "d": lk(p, "DIRETORIA_PLANO_DE_ACAO"), "s": st_pl.get(str(p["_id"])),
                  "ap": lk(p, "Apontamento_ID")} for p in sp.items(S.L_PLANOS)],
    }


def visao() -> dict:
    b = _base()
    hr = b.pop("hr")
    muds = mudancas()
    anteriores = defaultdict(list)                    # nome antigo de área/diretoria renomeada (para a busca)
    for m in muds:
        if m.get("desfeita_por"):
            continue
        for l in m.get("linhas") or []:
            if l.get("ok") and l.get("campo") == "nome" and l.get("de"):
                anteriores[f"{l['tipo']}:{l['item_id']}"].append(l["de"])
    for t in ("areas", "dirs"):
        for x in b[t]:
            x["ant"] = anteriores.get(f"{'area' if t == 'areas' else 'dir'}:{x['i']}", [])
    amb_beta = sp.MODO.get() == "beta"
    return {
        "site": sp.site_path(), "hr_ok": hr["ok"], "hr_erro": hr["erro"],
        "colunas": {t: tem_coluna(CAMPOS[t][0]) for t in ("area", "dir", "proc", "ctrl", "risk")},
        "renomear": amb_beta or RENOMEAR_PRD,
        "pessoas": sorted(({"login": p["login"], "nome": _titulo(p.get("nome")), "cargo": _titulo(p.get("cargo")),
                            "depto": p.get("depto"), "gestor": _titulo(p.get("gestor")), "email": (p.get("email") or "").lower()}
                           for p in hr["lista"] if p["login"]), key=lambda p: p["nome"]),
        "mudancas": [{k: m.get(k) for k in ("id", "ts", "user", "tipo", "titulo", "motivo", "linhas", "desfaz", "desfeita_por", "falhas")}
                     for m in muds[:200]],
        **b,
    }


# ── Gravação ────────────────────────────────────────────────────────────────
def _motivo(b: dict) -> str:
    m = " ".join((b.get("motivo") or "").split())
    if len(m) < 3:
        raise Invalido(["Informe o motivo (vai para o registro da mudança)"])
    return m


def _atual(tipo: str, campo: str, item: dict, users: dict):
    col = CAMPOS[tipo][1][campo]
    if campo == "ativo":
        return _ativa(item)
    if campo == "dono":
        e = users.get(str(item.get(col) or ""), "")
        return rules.chave_pessoa(e) or None
    if col.endswith("LookupId"):
        v = item.get(col)
        return str(v) if v not in (None, "") else None
    return (item.get(col) or "").strip() or None


def _lookup_pessoa(login: str, email: str, users: dict) -> str:
    cand = [i for i, e in users.items() if rules.chave_pessoa(e) == login]
    if not cand:
        raise Invalido([f"{login} ainda não aparece na lista de usuários do site do SharePoint, então o app não consegue "
                        "gravá-la como dona. Peça para a pessoa abrir o site uma vez, ou faça esta troca direto na lista."])
    pref = [i for i in cand if users[i] == (email or "").lower()]
    return (pref or cand)[0]


def _ordem(l: dict) -> int:
    """Cria e reativa primeiro, move no meio, desativa por último."""
    if l["campo"] == "criar":
        return 0
    if l["campo"] == "ativo":
        return 1 if l["para"] else 9
    return {"area": 2, "dir": 2, "proc": 3, "ctrl": 4, "risk": 5, "apo": 6, "plan": 7}[l["tipo"]]


def aplicar(b: dict) -> dict:
    motivo = _motivo(b)
    tipo_op = (b.get("tipo") or "Mudança").strip()[:60]
    titulo = (b.get("titulo") or tipo_op).strip()[:200]
    linhas = [dict(l) for l in (b.get("linhas") or [])]
    if not linhas:
        raise Invalido(["Nenhuma alteração marcada"])
    if len(linhas) > 3000:
        raise Invalido(["Mudança grande demais: divida em partes"])
    hr = funcionarios()
    pessoas = {p["login"]: p for p in hr["lista"]}
    users = sp.users_by_lookup_id()
    listas = {t: {str(i["_id"]): i for i in sp.items(CAMPOS[t][0], fresh=True)} for t in CAMPOS}
    beta = sp.MODO.get() == "beta"
    desf = bool(b.get("desfaz"))
    erros, ok = [], []
    novas = [l for l in linhas if l.get("campo") == "criar"]
    if len(novas) > 1:
        raise Invalido(["Só uma área nova por mudança"])
    reativadas = {str(l.get("item_id")) for l in linhas if l.get("tipo") == "area" and l.get("campo") == "ativo" and l.get("para") is True}

    def area_ok(aid):
        return aid == NOVA and novas or (aid in listas["area"] and (_ativa(listas["area"][aid]) or aid in reativadas))

    for l in linhas:
        t, campo, iid = l.get("tipo"), l.get("campo"), str(l.get("item_id") or "")
        l["item_id"] = iid
        rot = f"{NOME_TIPO.get(t, t)} {l.get('rotulo') or iid}"
        if t not in CAMPOS or (campo not in CAMPOS[t][1] and not (t == "area" and campo == "criar")):
            erros.append(f"{rot}: alteração não permitida ({campo})")
            continue
        if campo == "criar":
            nome = " ".join(str(l.get("para") or "").split())
            if len(nome) < 3:
                erros.append("Informe o nome da nova área")
            elif any(rules.valor_igual(a.get("Area"), nome) for a in listas["area"].values()):
                erros.append(f"Já existe uma área chamada {nome}")
            if l.get("dono") and l["dono"] not in pessoas:
                erros.append("O dono da nova área precisa estar na tabela de funcionários")
            l["para"] = nome
            ok.append(l)
            continue
        item = listas[t].get(iid)
        if not item:
            erros.append(f"{rot}: não encontrado")
            continue
        l["cod"] = item.get(COD[t])
        if campo == "ativo" and not tem_coluna(CAMPOS[t][0]):
            erros.append(f"A coluna Sim/Não 'Ativa' ainda não existe na lista {CAMPOS[t][0]} deste site")
            continue
        if campo == "nome" and not (beta or RENOMEAR_PRD):
            erros.append("Renomear em Produção ainda não foi liberado (falta conferir os fluxos que usam o nome)")
            continue
        atual = _atual(t, campo, item, users)
        if not rules.valor_igual(atual, l.get("de")):
            erros.append(f"{rot}: mudou depois da prévia (agora: {atual if atual is not None else 'vazio'}). Recarregue e refaça.")
            continue
        para = l.get("para")
        if rules.valor_igual(atual, para):
            continue                                      # nada a fazer
        if desf and campo != "ativo":                     # desfazer devolve o valor da época, mesmo de quem saiu do RH
            if campo == "dono" and para and not any(rules.chave_pessoa(e) == para for e in users.values()):
                erros.append(f"{rot}: {para} não está mais na lista de usuários do site")
            else:
                l["de"] = atual
                ok.append(l)
            continue
        if campo == "area" and not area_ok(str(para)):
            erros.append(f"{rot}: a área de destino não existe ou está desativada")
        elif campo == "diretoria" and not (str(para) in listas["dir"] and _ativa(listas["dir"][str(para)])):
            erros.append(f"{rot}: a diretoria de destino não existe ou está desativada")
        elif campo == "dono" and (para not in pessoas):
            erros.append(f"{rot}: o novo dono precisa estar na tabela de funcionários")
        elif campo == "nome" and (len(" ".join(str(para or "").split())) < 3 or any(
                rules.valor_igual(x.get(CAMPOS[t][1]["nome"]), para) for k, x in listas[t].items() if k != iid)):
            erros.append(f"{rot}: nome vazio ou já usado por outro item")
        elif campo == "dono_texto" and len(str(para or "").strip()) < 3:
            erros.append(f"{rot}: informe o nome do dono")
        elif campo == "ativo" and not isinstance(para, bool):
            erros.append(f"{rot}: valor inválido")
        else:
            l["de"] = atual
            ok.append(l)
    if not erros:
        erros += _checar_desativacoes(ok, listas)
    if erros:
        raise Invalido(erros[:8] + ([f"(+{len(erros) - 8})"] if len(erros) > 8 else []))
    if not ok:
        raise Invalido(["Nada a mudar: tudo já está como na prévia"])

    mid = uuid.uuid4().hex[:12]
    rec = {"tipo": tipo_op, "titulo": titulo, "motivo": motivo, "desfaz": b.get("desfaz"), "estado": "gravando", "linhas": ok}
    try:
        _registrar(mid, rec)                              # sem registro não há desfazer: não grava nada
    except Exception as e:  # noqa: BLE001
        raise Invalido([f"Não consegui abrir o registro da mudança ({type(e).__name__}); nada foi gravado."])

    gravacoes, falhas, nova_id = [], [], None
    for l in sorted(ok, key=_ordem):
        t, campo = l["tipo"], l["campo"]
        lista, cols = CAMPOS[t]
        try:
            if campo == "criar":
                campos = {"Area": l["para"]}
                if l.get("dono"):
                    campos["Responsavel_AreaLookupId"] = int(_lookup_pessoa(l["dono"], pessoas[l["dono"]].get("email"), users))
                r = sp.create_item(lista, campos, id_campos=lambda i: {"Area_ID": f"GRCDP_{i}"})
                nova_id = str(r["id"])
                l.update(ok=True, novo_id=nova_id, cod=f"GRCDP_{nova_id}")
                gravacoes.append((lista, nova_id, {}, {**campos, "Area_ID": f"GRCDP_{nova_id}", "mudanca": mid}))
                continue
            para = l["para"]
            if campo == "area" and str(para) == NOVA:
                if not nova_id:
                    raise Invalido(["a área nova não foi criada"])
                para = l["para"] = nova_id
            col = cols[campo]
            if campo == "dono":
                valor = int(_lookup_pessoa(para, (pessoas.get(para) or {}).get("email"), users)) if para else None
            elif col.endswith("LookupId"):
                valor = int(para) if para is not None else None
            elif campo == "ativo":
                valor = bool(para)
            else:
                valor = " ".join(str(para).split())
            sp.update_item(lista, l["item_id"], {col: valor}, listas[t][l["item_id"]].get("_etag"))
            l["ok"] = True
            gravacoes.append((lista, l["item_id"], {col: l.get("de")}, {col: valor, "mudanca": mid}))
        except (sp.GraphError, Invalido) as e:
            l["ok"], l["erro"] = False, str(getattr(e, "erros", None) or e)[:200]
            falhas.append(f"{NOME_TIPO[t]} {l.get('cod') or l['item_id']}: {l['erro']}")
    rec.update(estado="parcial" if falhas else "feita", falhas=len(falhas))
    aviso = None
    try:
        _registrar(mid, rec)
    except Exception as e:  # noqa: BLE001
        aviso = f"gravado, mas o registro final da mudança falhou ({type(e).__name__})"
    n = sum(1 for l in ok if l.get("ok"))
    if falhas and not n:
        raise Invalido(falhas[:5])
    avisos = [a for a in (aviso, ("; ".join(falhas[:4]) + (f" (+{len(falhas) - 4})" if len(falhas) > 4 else "")) if falhas else None) if a]
    return {"item_id": mid, "id": titulo, "alterados": n, "falhas": len(falhas), "aviso": "; ".join(avisos) or None,
            "gravacoes": gravacoes}


def _checar_desativacoes(linhas: list, listas: dict) -> list:
    """Área só desativa sem nada vivo nela depois da mudança; diretoria, sem área ativa que tenha itens nela."""
    erros = []
    sai = defaultdict(set)                     # (tipo) → itens que saem da área (movidos ou inativados)
    for l in linhas:
        if l["campo"] in ("area", "ativo") and l["tipo"] in ("proc", "ctrl", "apo", "plan", "risk"):
            sai[l["tipo"]].add(l["item_id"])
    desativa_area = {l["item_id"] for l in linhas if l["tipo"] == "area" and l["campo"] == "ativo" and l["para"] is False}
    if desativa_area:
        st_ap, st_pl = _status()
        for aid in desativa_area:
            vivos = Counter()
            for t, campo, vivo in (("proc", "AREA_PROCESSOLookupId", lambda i: _ativa(i)),
                                   ("ctrl", "AREA_CONTROLELookupId", lambda i: _ativa(i)),
                                   ("apo", "Area_apontamentoLookupId", lambda i: vig_apo(st_ap.get(str(i["_id"])))),
                                   ("plan", "AREA_PLANO_DE_ACAOLookupId", lambda i: vig_plan(st_pl.get(str(i["_id"]))))):
                for k, it in listas[t].items():
                    if str(it.get(campo) or "") == aid and vivo(it) and k not in sai[t]:
                        vivos[{"proc": "processos", "ctrl": "controles", "apo": "apontamentos", "plan": "planos"}[t]] += 1
            if vivos:
                nome = listas["area"][aid].get("Area")
                erros.append(f"A área {nome} ainda teria itens vivos ({', '.join(f'{v} {k}' for k, v in vivos.items())}): "
                             "dê um destino a eles antes de desativar")
    for l in linhas:
        if l["tipo"] == "dir" and l["campo"] == "ativo" and l["para"] is False:
            did = l["item_id"]
            usam = set()
            for t, ca, cd in (("proc", "AREA_PROCESSOLookupId", "DIRETORIA_PROCESSOLookupId"),):
                for k, it in listas[t].items():
                    if str(it.get(cd) or "") == did and _ativa(it) and k not in sai[t]:
                        a = str(it.get(ca) or "")
                        if a in listas["area"] and _ativa(listas["area"][a]) and a not in desativa_area:
                            usam.add(listas["area"][a].get("Area"))
            if usam:
                erros.append(f"A diretoria ainda tem processos de áreas ativas: {', '.join(sorted(usam)[:5])}")
    return erros


def desfazer(mid: str, b: dict) -> dict:
    m = next((x for x in mudancas(fresh=True) if x["id"] == mid), None)
    if not m:
        raise Invalido(["Mudança não encontrada"])
    if m.get("desfeita_por"):
        raise Invalido(["Esta mudança já foi desfeita"])
    linhas = rules.reverter(m.get("linhas"))
    if not linhas:
        raise Invalido(["Nada desta mudança foi gravado, então não há o que desfazer"])
    for l in linhas:
        for k in ("ok", "erro", "novo_id"):
            l.pop(k, None)
    return aplicar({"tipo": "Desfazer", "titulo": f"Desfazer: {m.get('titulo')}", "motivo": b.get("motivo"),
                    "desfaz": mid, "linhas": linhas})
