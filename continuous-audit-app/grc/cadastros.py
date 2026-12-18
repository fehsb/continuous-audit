"""Abas Riscos, Controles e Processos (spec v2, 3.3–3.5) e fila de Planos propostos (3.7).

Regras em rules.py; aqui só a leitura das listas e a montagem das gravações. Toda gravação
devolve `gravacoes` [(lista, item, antes, depois)] para o log de auditoria (só em PRD).
"""
import base64
import re
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo
from typing import Optional

from . import rules, service as S, sharepoint as sp
from .apontamentos import Invalido, _iso

L_PROC = "PROCESSOS"
L_R1 = "SUBCATEGORIA_RISCOS_R1"
L_CAD = "CADASTRO_PLANOS_DE_ACAO"
LISTAS = (L_PROC, L_R1, L_CAD)
MULTI = "Collection(Edm.Int32)"


def _ints(xs) -> list:
    return [int(x) for x in (xs or [])]


def _txt(v) -> str:
    return (v or "").strip()


def _find(name: str, item_id) -> dict:
    it = next((i for i in sp.items(name) if str(i["_id"]) == str(item_id)), None)
    if not it:
        raise Invalido([f"Item {item_id} não encontrado em {name}"])
    return it


def _hist(a: dict, ctrl_cod: dict) -> dict:
    return {"item_id": a["_id"], "data": S._d(rules.to_date(a.get("DATA_ASSESSMENT"))),
            "prob_inerente": a.get("ATUAL_PROBABILIDADE_INERENTE_R2"), "impacto_inerente": a.get("ATUAL_IMPACTO_INERENTE_R2"),
            "grau_inerente": a.get("ATUAL_GRAU_INERENTE_R2"), "prob_residual": a.get("ATUAL_PROBABILIDADE_RESIDUAL_R2"),
            "impacto_residual": a.get("ATUAL_IMPACTO_RESIDUAL_R2"), "grau_residual": a.get("ATUAL_GRAU_RESIDUAL_R2"),
            "efetividade": a.get("ATUAL_EFETIVIDADE_CONTROLE"), "controle": ctrl_cod.get(S._lk(a, "CONTROLE_AVALIADO") or ""),
            "responsavel": a.get("RESPONSAVEL_GRC_ASSESSMENT_EMAIL"), "area": a.get("AREA_RESPONSAVEL_ASSESSMENT"),
            "sim": bool(a.get("_sim"))}


def _ordem(cod: Optional[str]) -> int:
    return int(re.sub(r"\D", "", cod or "") or 0)


# ── Leitura: tudo o que as três abas e o detalhe em cascata precisam ────────
def visao() -> dict:
    S._prefetch(L_PROC, L_R1, S.L_RISCOS, S.L_CONTROLES, S.L_ASSESS, S.L_APONT, S.L_PLANOS, S.L_EXT,
                S.L_AREAS, S.L_DIRET)
    ref = S.referencias()
    area = lambda i: (ref["areas"].get(i or "") or {}).get("nome")        # noqa: E731
    dire = lambda i: (ref["diretorias"].get(i or "") or {}).get("nome")   # noqa: E731
    procs, riscos, ctrls = sp.items(L_PROC), sp.items(S.L_RISCOS), sp.items(S.L_CONTROLES)
    assess, aponts, planos = sp.items(S.L_ASSESS), sp.items(S.L_APONT), sp.items(S.L_PLANOS)
    r1 = {str(x["_id"]): x.get("SUBCATEGORIA_RISCO_R1") for x in sp.items(L_R1)}
    ctrl_cod = {str(c["_id"]): c.get("CONTROLE_ID") for c in ctrls}
    a_risco, a_ctrl = defaultdict(list), defaultdict(list)
    for a in assess:
        if S._lk(a, "RISCO_AVALIADO"):
            a_risco[S._lk(a, "RISCO_AVALIADO")].append(a)
        if S._lk(a, "CONTROLE_AVALIADO"):
            a_ctrl[S._lk(a, "CONTROLE_AVALIADO")].append(a)
    riscos_do_proc, ctrls_do_risco, aps_do_risco = defaultdict(list), defaultdict(list), defaultdict(list)
    for r in riscos:
        for p in S._multi(r, "PROCESSOS_RELACIONADOS"):
            riscos_do_proc[p].append(str(r["_id"]))
    for c in ctrls:
        for r in S._multi(c, "RISCOS_RELACIONADOS"):
            ctrls_do_risco[r].append(str(c["_id"]))
    for a in aponts:
        for r in S._multi(a, "RISCOS_RELACIONADOS"):
            aps_do_risco[r].append(str(a["_id"]))
    np_plano = S._novo_prazo_por_plano(sp.items(S.L_EXT))

    out_c = []
    for c in ctrls:
        cid = str(c["_id"])
        v = rules.controle_vigente(c, a_ctrl.get(cid, []))
        out_c.append({
            "item_id": cid, "etag": c.get("_etag"), "sim": bool(c.get("_sim")), "codigo": c.get("CONTROLE_ID"),
            "titulo": c.get("TITULO_CONTROLE"), "descricao": c.get("DESCRICAO_CONTROLE"), "objetivo": c.get("OBJETIVO_CONTROLE"),
            "area_id": S._lk(c, "AREA_CONTROLE"), "area": area(S._lk(c, "AREA_CONTROLE")),
            "chave": bool(c.get("CONTROLE_CHAVE")), "tags": c.get("TAGS_CONTROLE"), "reg_id": c.get("REG_ID_TEXT"),
            "evidencias": c.get("EVIDENCIAS_CONTROLE"), "risco_ids": S._multi(c, "RISCOS_RELACIONADOS"),
            "efetividade": v["efetividade"], "frequencia": v["frequencia"], "tipologia": v["tipologia"],
            "operacionalizacao": v["operacionalizacao"], "fonte": v["fonte"], "data_assessment": S._d(v["data"]),
        })
    out_r = []
    for r in riscos:
        rid = str(r["_id"])
        v = rules.risco_vigente(r, a_risco.get(rid, []))
        hist = sorted((_hist(a, ctrl_cod) for a in a_risco.get(rid, [])),
                      key=lambda h: (h["data"] or "", int(h["item_id"])), reverse=True)
        out_r.append({
            "item_id": rid, "etag": r.get("_etag"), "sim": bool(r.get("_sim")), "codigo": r.get("RISCO_ID"),
            "titulo": r.get("TITULO_RISCO"), "descricao": r.get("DESCRICAO_RISCO_R2"), "r0": r.get("CATEGORIA_RISCO_R0"),
            "r1_id": S._lk(r, "SUBCATEGORIA_RISCO_R1"), "r1": r1.get(S._lk(r, "SUBCATEGORIA_RISCO_R1") or ""),
            "processo_ids": S._multi(r, "PROCESSOS_RELACIONADOS"), "controle_ids": ctrls_do_risco.get(rid, []),
            "apontamento_ids": aps_do_risco.get(rid, []), "fonte": v["fonte"], "data_assessment": S._d(v["data"]),
            **{k: v[k] for k in ("prob_inerente", "impacto_inerente", "grau_inerente", "prob_residual",
                                 "impacto_residual", "grau_residual")},
            "historico": hist,
        })
    out_p = []
    for p in procs:
        pid = str(p["_id"])
        out_p.append({
            "item_id": pid, "etag": p.get("_etag"), "sim": bool(p.get("_sim")), "codigo": p.get("PROCESSO_ID"),
            "macro": p.get("MACRO_PROCESSO"), "processo": p.get("PROCESSO"), "descricao": p.get("DESCRICAO_PROCESSO"),
            "area_id": S._lk(p, "AREA_PROCESSO"), "area": area(S._lk(p, "AREA_PROCESSO")),
            "dire_id": S._lk(p, "DIRETORIA_PROCESSO"), "diretoria": dire(S._lk(p, "DIRETORIA_PROCESSO")),
            "risco_ids": riscos_do_proc.get(pid, []),
        })
    out_a = [{"item_id": str(a["_id"]), "codigo": a.get("Apontamento_ID"), "titulo": a.get("Titulo_Apontamento"),
              "aberto": not a.get("Data_Fechamento"), "fechamento": S._d(rules.to_date(a.get("Data_Fechamento"))),
              "criticidade": a.get("Criticidade"), "risco_ids": S._multi(a, "RISCOS_RELACIONADOS"),
              "area_id": S._lk(a, "Area_apontamento"), "area": area(S._lk(a, "Area_apontamento")),
              "dire_id": S._lk(a, "Diretoria_responsavel_pelo_apont"), "diretoria": dire(S._lk(a, "Diretoria_responsavel_pelo_apont"))}
             for a in aponts]
    out_pl = []
    for p in planos:
        cancel = p.get("Status_excecoes") == "Cancelado"
        fech = rules.to_date(p.get("DATA_FECHAMENTO"))
        out_pl.append({"item_id": str(p["_id"]), "codigo": p.get("PLANO_DE_ACAO_ID"), "ap_id": S._lk(p, "Apontamento_ID"),
                       "descricao": (p.get("DESCRICAO_PLANO_DE_ACAO") or "")[:300], "aberto": not fech and not cancel,
                       "situacao": "Cancelado" if cancel else (S._d(fech) if fech else "Em aberto"),          # R2.2
                       "assumido": rules._st(p.get("Status_excecoes")) == rules._st(rules.ASSUM),
                       "prazo_vigente": S._d(np_plano.get(str(p["_id"])) or rules.to_date(p.get("PRAZO_IMPLEMENTACAO"))),  # R2.1
                       "area_id": S._lk(p, "AREA_PLANO_DE_ACAO"), "area": area(S._lk(p, "AREA_PLANO_DE_ACAO")),
                       "dire_id": S._lk(p, "DIRETORIA_PLANO_DE_ACAO"), "diretoria": dire(S._lk(p, "DIRETORIA_PLANO_DE_ACAO"))})
    for lst in (out_r, out_c, out_p):
        lst.sort(key=lambda x: (_ordem(x["codigo"]), int(x["item_id"])))
    ordena = lambda d: sorted(({"id": k, "nome": v} for k, v in d.items() if v), key=lambda x: x["nome"])  # noqa: E731
    ch = sp.choices
    return {
        "site": sp.site_path(), "riscos": out_r, "controles": out_c, "processos": out_p, "apontamentos": out_a, "planos": out_pl,
        "ref": {
            "areas": ordena({k: v["nome"] for k, v in ref["areas"].items()}),
            "diretorias": ordena({k: v["nome"] for k, v in ref["diretorias"].items()}),
            "r1": ordena(r1), "r0": ch(S.L_RISCOS, "CATEGORIA_RISCO_R0"),
            "probs": rules.PROBS, "impactos": rules.IMPACTOS,
            "efetividade": ch(S.L_CONTROLES, "EFETIVIDADE_CONTROLE"), "frequencia": ch(S.L_CONTROLES, "FREQUENCIA_CONTROLE"),
            "tipologia": ch(S.L_CONTROLES, "TIPOLOGIA_CONTROLE"), "operacionalizacao": ch(S.L_CONTROLES, "OPERACIONALIZACAO_CONTROLE"),
            "tags": ch(S.L_CONTROLES, "TAGS_CONTROLE"), "frequencia_assess": _freq_assess(),
            "area_resp": ch(S.L_ASSESS, "AREA_RESPONSAVEL_ASSESSMENT"),
            "macros": sorted({_txt(p.get("MACRO_PROCESSO")) for p in procs if _txt(p.get("MACRO_PROCESSO"))}),
            "aviso_sem_controle": rules.AVISO_SEM_CONTROLE,
        },
    }


def _freq_assess() -> list:
    """Frequências da reavaliação: as do cadastro de controle (que tem Quinzenal) + as da ASSESSMENTS,
    na ordem do cadastro. Sem isso, um controle Quinzenal abria a reavaliação com a frequência vazia."""
    ctrl, ass = sp.choices(S.L_CONTROLES, "FREQUENCIA_CONTROLE"), sp.choices(S.L_ASSESS, "ATUAL_FREQUENCIA_CONTROLE")
    return ctrl + [f for f in ass if f not in ctrl]


def _prob(lista: str, coluna: str, valor):
    """Grava a probabilidade com a grafia que a coluna da lista aceita ("Muito alta" × "Muito Alta")."""
    return rules.opcao_da_lista(valor, sp.choices(lista, coluna))


def _mudancas(antes: dict, novo: dict) -> dict:
    norm = lambda v: sorted(str(x) for x in v) if isinstance(v, list) else (None if v in ("", None) else str(v))  # noqa: E731
    return {k: v for k, v in novo.items() if not k.endswith("@odata.type") and norm(antes.get(k)) != norm(v)}


def _sem_tipo(campos: dict) -> dict:
    return {k: v for k, v in campos.items() if not k.endswith("@odata.type")}


# ── Riscos (3.3) ────────────────────────────────────────────────────────────
def _campos_risco_texto(b: dict) -> dict:
    return {"TITULO_RISCO": _txt(b.get("titulo")), "DESCRICAO_RISCO_R2": _txt(b.get("descricao")),
            "CATEGORIA_RISCO_R0": b.get("r0"), "SUBCATEGORIA_RISCO_R1LookupId": int(b["r1"]),
            "PROCESSOS_RELACIONADOSLookupId@odata.type": MULTI, "PROCESSOS_RELACIONADOSLookupId": _ints(b.get("processos"))}


def _campos_controle(b: dict, riscos: list, com_atributos: bool) -> dict:
    c = {"AREA_CONTROLELookupId": int(b["area"]), "TITULO_CONTROLE": _txt(b.get("titulo")),
         "DESCRICAO_CONTROLE": _txt(b.get("descricao")), "OBJETIVO_CONTROLE": _txt(b.get("objetivo")),
         "CONTROLE_CHAVE": bool(b.get("chave")), "TAGS_CONTROLE": b.get("tags") or None,
         "REG_ID_TEXT": _txt(b.get("reg_id")) or None, "EVIDENCIAS_CONTROLE": _txt(b.get("evidencias")) or None,
         "RISCOS_RELACIONADOSLookupId@odata.type": MULTI, "RISCOS_RELACIONADOSLookupId": _ints(riscos)}
    if com_atributos:
        c.update({"EFETIVIDADE_CONTROLE": b.get("efetividade"), "FREQUENCIA_CONTROLE": b.get("frequencia"),
                  "TIPOLOGIA_CONTROLE": b.get("tipologia"), "OPERACIONALIZACAO_CONTROLE": b.get("operacionalizacao")})
    return c


def _criar(name: str, campos: dict, id_fn) -> tuple:
    """Cria sem os campos vazios (o Graph recusa null em alguns tipos na criação)."""
    campos = {k: v for k, v in campos.items() if v is not None}
    r = sp.create_item(name, campos, lambda i: {id_fn[0]: id_fn[1](i)})
    cod = id_fn[1](r["id"])
    return str(r["id"]), cod, (name, str(r["id"]), {}, {**_sem_tipo(campos), id_fn[0]: cod})


def _acrescentar(name: str, item: dict, campo: str, novo_id: str) -> tuple:
    """Acrescenta novo_id a um multi-lookup, mantendo os que já existem (If-Match do próprio item)."""
    atuais = S._multi(item, campo)
    if novo_id in atuais:
        return None
    lista = _ints(atuais + [novo_id])
    sp.update_item(name, item["_id"], {f"{campo}LookupId@odata.type": MULTI, f"{campo}LookupId": lista}, item.get("_etag"))
    return (name, str(item["_id"]), {f"{campo}LookupId": _ints(atuais)}, {f"{campo}LookupId": lista})


def salvar_risco(item_id: Optional[str], b: dict, vis: dict) -> dict:
    if item_id is not None:                                                       # R3.5
        erros = rules.validar_risco_edicao(b)
        if erros:
            raise Invalido(erros)
        atual = _find(S.L_RISCOS, item_id)
        novo = _campos_risco_texto(b)
        antes = {"TITULO_RISCO": atual.get("TITULO_RISCO"), "DESCRICAO_RISCO_R2": atual.get("DESCRICAO_RISCO_R2"),
                 "CATEGORIA_RISCO_R0": atual.get("CATEGORIA_RISCO_R0"),
                 "SUBCATEGORIA_RISCO_R1LookupId": S._lk(atual, "SUBCATEGORIA_RISCO_R1"),
                 "PROCESSOS_RELACIONADOSLookupId": S._multi(atual, "PROCESSOS_RELACIONADOS")}
        mudou = _mudancas(antes, novo)
        if not mudou:
            raise Invalido(["Nada mudou"])
        sp.update_item(S.L_RISCOS, item_id, novo, b.get("etag"))
        return {"item_id": item_id, "id": atual.get("RISCO_ID"),
                "gravacoes": [(S.L_RISCOS, item_id, {k: antes.get(k) for k in mudou}, mudou)]}

    # R3.3 / R3.4 criação
    ctrls = {c["item_id"]: c for c in vis["controles"]}
    mit = b.get("mitigacao")
    if mit == "existente":
        efs = [(ctrls.get(str(c)) or {}).get("efetividade") for c in b.get("controles") or []]
    elif mit == "novo":
        efs = [(b.get("controle_novo") or {}).get("efetividade")]
    else:
        efs = []
    erros = rules.validar_risco_novo(b, rules.residual_liberado(efs))
    blobs_novo = []
    if mit == "novo":
        erros += ["Novo controle: " + e for e in rules.validar_controle(b.get("controle_novo") or {}, via_risco=True)]
        blobs_novo, e_arq = _ler_anexos((b.get("controle_novo") or {}).get("anexos"))
        erros += ["Novo controle: " + e for e in e_arq]
    if erros:
        raise Invalido(erros)
    gi, gr = rules.grau(b["prob_inerente"], b["impacto_inerente"]), rules.grau(b["prob_residual"], b["impacto_residual"])
    campos = {**_campos_risco_texto(b),
              "PROBABILIDADE_INERENTE_R2": _prob(S.L_RISCOS, "PROBABILIDADE_INERENTE_R2", b["prob_inerente"]),
              "IMPACTO_INERENTE_R2": b["impacto_inerente"],
              "PROBABILIDADE_RESIDUAL_R2": _prob(S.L_RISCOS, "PROBABILIDADE_RESIDUAL_R2", b["prob_residual"]),
              "IMPACTO_RESIDUAL_R2": b["impacto_residual"],
              "GRAU_INERENTE_R2": gi, "GRAU_RESIDUAL_R2": gr}
    rid, cod, g = _criar(S.L_RISCOS, campos, ("RISCO_ID", rules.id_risco))
    grav, avisos = [g], []
    if mit == "existente":
        for cid in b.get("controles") or []:
            try:
                x = _acrescentar(S.L_CONTROLES, _find(S.L_CONTROLES, cid), "RISCOS_RELACIONADOS", rid)
                if x:
                    grav.append(x)
            except sp.GraphError as e:
                avisos.append(f"risco criado, mas não foi possível ligar ao controle {ctrls.get(str(cid), {}).get('codigo')}: {e}")
    elif mit == "novo":
        _, ccod, g2 = _criar(S.L_CONTROLES, _campos_controle(b["controle_novo"], [rid], True), ("CONTROLE_ID", rules.id_controle))
        grav.append(g2)
        ga, av = _anexar(ccod, blobs_novo)
        grav += ga
        if av:
            avisos.append(av)
        cod = f"{cod} (+ controle {ccod})"
    return {"item_id": rid, "id": cod, "gravacoes": grav, "aviso": "; ".join(avisos) or None}


def reavaliar_risco(item_id: str, b: dict, user: str, vis: dict) -> dict:
    """R3.6: grava um ASSESSMENTS novo; nunca altera RISCOS."""
    r = next((x for x in vis["riscos"] if x["item_id"] == str(item_id)), None)
    if not r:
        raise Invalido(["Risco não encontrado"])
    erros = rules.validar_reavaliacao(b, r, bool(b.get("do_encerramento")))
    if b.get("controle") and str(b["controle"]) not in r["controle_ids"]:
        erros.append("O controle escolhido não está relacionado a este risco")
    if erros:
        raise Invalido(erros)
    gi, gr = rules.grau(b["prob_inerente"], b["impacto_inerente"]), rules.grau(b["prob_residual"], b["impacto_residual"])
    campos = {"RISCO_AVALIADOLookupId": int(item_id), "DATA_ASSESSMENT": _iso(b["data"]),
              "RESPONSAVEL_GRC_ASSESSMENT_EMAIL": user, "AREA_RESPONSAVEL_ASSESSMENT": b["area_resp"],
              "ATUAL_PROBABILIDADE_INERENTE_R2": _prob(S.L_ASSESS, "ATUAL_PROBABILIDADE_INERENTE_R2", b["prob_inerente"]),
              "ATUAL_IMPACTO_INERENTE_R2": b["impacto_inerente"],
              "ATUAL_PROBABILIDADE_RESIDUAL_R2": _prob(S.L_ASSESS, "ATUAL_PROBABILIDADE_RESIDUAL_R2", b["prob_residual"]),
              "ATUAL_IMPACTO_RESIDUAL_R2": b["impacto_residual"],
              "ATUAL_GRAU_INERENTE_R2": gi, "ATUAL_GRAU_RESIDUAL_R2": gr, "ATUAL_EFETIVIDADE_CONTROLE": b["efetividade"]}
    if not b.get("controle_inexistente") and b.get("controle"):
        campos["CONTROLE_AVALIADOLookupId"] = int(b["controle"])
        if b["efetividade"] != "Inexistente":
            campos.update({"ATUAL_FREQUENCIA_CONTROLE": b.get("frequencia"), "ATUAL_TIPOLOGIA_CONTROLE": b.get("tipologia"),
                           "ATUAL_OPERACIONALIZACAO_CONTROLE": b.get("operacionalizacao")})
    res = sp.create_item(S.L_ASSESS, campos)
    return {"item_id": item_id, "id": r["codigo"], "grau_residual": gr,
            "gravacoes": [(S.L_ASSESS, str(res["id"]), {}, campos)]}


# ── Controles (3.4) ─────────────────────────────────────────────────────────
def _pasta_controle(cod: str) -> str:
    """Mesma pasta do Power App: Documentos Compartilhados/PRD_Evidencia_Controle/<C####> (no beta, BETA_…)."""
    return f"{'BETA' if sp.MODO.get() == 'beta' else 'PRD'}_Evidencia_Controle/{cod}"


def _ler_anexos(arquivos: list) -> tuple:
    """[(nome, bytes)] e erros. Os arquivos chegam em base64, como na baixa de apontamento."""
    blobs, erros = [], []
    for a in arquivos or []:
        try:
            conteudo = base64.b64decode(a.get("conteudo") or "", validate=True)
        except (ValueError, TypeError):
            erros.append(f"Arquivo {a.get('nome')} inválido")
            continue
        if not conteudo:
            erros.append(f"Arquivo {a.get('nome')} vazio")
        elif len(conteudo) > sp.EVID_MAX:
            erros.append(f"O arquivo {a.get('nome')} passa de {sp.EVID_MAX // (1024 * 1024)} MB")
        else:
            nome = re.sub(r'[\\/:*?"<>|#%]+', "_", (a.get("nome") or "evidencia").strip())[:150] or "evidencia"
            blobs.append((nome, conteudo))
    return blobs, erros


def _anexar(cod: str, blobs: list) -> tuple:
    """Grava os anexos na pasta do controle, nome "aaaa_mm-C####-arquivo" (padrão do Power App).
    Devolve (gravacoes, aviso). Falha num arquivo não desfaz o controle: vira aviso."""
    pasta, grav, falhas = _pasta_controle(cod), [], []
    pref = datetime.now(ZoneInfo("America/Sao_Paulo")).strftime("%Y_%m")
    for nome, conteudo in blobs:
        try:
            sp.upload_file(pasta, f"{pref}-{cod}-{nome}", conteudo)
            grav.append(("Documentos Compartilhados", pasta, {}, {"arquivo": f"{pref}-{cod}-{nome}", "bytes": len(conteudo)}))
        except sp.GraphError as e:
            falhas.append(f"{nome}: {str(e)[:120]}")
    return grav, (f"controle gravado, mas não foi possível anexar: {'; '.join(falhas)}" if falhas else None)


def salvar_controle(item_id: Optional[str], b: dict) -> dict:
    edicao = item_id is not None
    erros = rules.validar_controle(b, edicao=edicao)
    blobs, e_arq = _ler_anexos(b.get("anexos"))
    erros += e_arq
    if erros:
        raise Invalido(erros)
    riscos = [str(x) for x in b.get("riscos") or []]
    if not edicao:
        cid, cod, g = _criar(S.L_CONTROLES, _campos_controle(b, riscos, True), ("CONTROLE_ID", rules.id_controle))
        ga, aviso = _anexar(cod, blobs)
        return {"item_id": cid, "id": cod, "gravacoes": [g] + ga, "aviso": aviso,
                "pasta": _pasta_controle(cod) if blobs else None}
    atual = _find(S.L_CONTROLES, item_id)
    novo = _campos_controle(b, riscos, False)                                     # R4.2: atributos só por reavaliação
    antes = {"AREA_CONTROLELookupId": S._lk(atual, "AREA_CONTROLE"), "TITULO_CONTROLE": atual.get("TITULO_CONTROLE"),
             "DESCRICAO_CONTROLE": atual.get("DESCRICAO_CONTROLE"), "OBJETIVO_CONTROLE": atual.get("OBJETIVO_CONTROLE"),
             "CONTROLE_CHAVE": bool(atual.get("CONTROLE_CHAVE")), "TAGS_CONTROLE": atual.get("TAGS_CONTROLE"),
             "REG_ID_TEXT": atual.get("REG_ID_TEXT"), "EVIDENCIAS_CONTROLE": atual.get("EVIDENCIAS_CONTROLE"),
             "RISCOS_RELACIONADOSLookupId": S._multi(atual, "RISCOS_RELACIONADOS")}
    mudou = _mudancas(antes, novo)
    if not mudou and not blobs:
        raise Invalido(["Nada mudou"])
    grav = []
    if mudou:
        campos = {k: v for k, v in novo.items() if k in mudou or (k.endswith("@odata.type") and k.split("@")[0] in mudou)}
        sp.update_item(S.L_CONTROLES, item_id, campos, b.get("etag"))
        grav.append((S.L_CONTROLES, item_id, {k: antes.get(k) for k in mudou}, mudou))
    cod = atual.get("CONTROLE_ID") or rules.id_controle(item_id)
    ga, aviso = _anexar(cod, blobs)
    return {"item_id": item_id, "id": cod, "gravacoes": grav + ga, "aviso": aviso}


# ── Processos (3.5) ─────────────────────────────────────────────────────────
def cascata(proc_id: str, vis: dict) -> dict:
    """R5.3/R5.4: riscos do processo → controles → apontamentos abertos → planos abertos."""
    rids = {r["item_id"] for r in vis["riscos"] if proc_id in r["processo_ids"]}
    ctrls = [c for c in vis["controles"] if rids & set(c["risco_ids"])]
    aps = [a for a in vis["apontamentos"] if a["aberto"] and rids & set(a["risco_ids"])]
    ap_ids = {a["item_id"] for a in aps}
    pls = [p for p in vis["planos"] if p["aberto"] and p["ap_id"] in ap_ids]
    return {"riscos": sorted(rids), "controles": ctrls, "apontamentos": aps, "planos": pls}


def salvar_processo(item_id: Optional[str], b: dict, vis: dict) -> dict:
    erros = rules.validar_processo(b)
    if erros:
        raise Invalido(erros)
    campos = {"MACRO_PROCESSO": _txt(b.get("macro")), "PROCESSO": _txt(b.get("processo")),
              "DESCRICAO_PROCESSO": _txt(b.get("descricao")), "AREA_PROCESSOLookupId": int(b["area"]),
              "DIRETORIA_PROCESSOLookupId": int(b["diretoria"])}
    if item_id is None:                                                           # R5.1
        pid, cod, g = _criar(L_PROC, campos, ("PROCESSO_ID", rules.id_processo))
        grav, avisos = [g], []
        for rid in b.get("riscos") or []:
            try:
                x = _acrescentar(S.L_RISCOS, _find(S.L_RISCOS, rid), "PROCESSOS_RELACIONADOS", pid)
                if x:
                    grav.append(x)
            except sp.GraphError as e:
                avisos.append(f"processo criado, mas não foi possível ligar o risco {rid}: {e}")
        return {"item_id": pid, "id": cod, "gravacoes": grav, "aviso": "; ".join(avisos) or None}
    atual = _find(L_PROC, item_id)
    antes = {"MACRO_PROCESSO": atual.get("MACRO_PROCESSO"), "PROCESSO": atual.get("PROCESSO"),
             "DESCRICAO_PROCESSO": atual.get("DESCRICAO_PROCESSO"), "AREA_PROCESSOLookupId": S._lk(atual, "AREA_PROCESSO"),
             "DIRETORIA_PROCESSOLookupId": S._lk(atual, "DIRETORIA_PROCESSO")}
    mudou = _mudancas(antes, campos)
    if not mudou:
        raise Invalido(["Nada mudou"])
    sp.update_item(L_PROC, item_id, {k: campos[k] for k in mudou}, b.get("etag"))   # R5.2 (só o que mudou)
    out = {"item_id": item_id, "id": atual.get("PROCESSO_ID"),
           "gravacoes": [(L_PROC, item_id, {k: antes.get(k) for k in mudou}, mudou)]}
    # R5.3: o assistente roda ANTES de gravar e manda os itens marcados junto ("alinhar"); assim a
    # área do processo e a dos vinculados mudam na mesma gravação (fechar o assistente não grava nada).
    if ("AREA_PROCESSOLookupId" in mudou or "DIRETORIA_PROCESSOLookupId" in mudou) and isinstance(b.get("alinhar"), dict):
        al = alinhar_area(str(item_id), b["alinhar"], vis, area=int(b["area"]), dire=int(b["diretoria"]), parcial_ok=True)
        out["gravacoes"] += al["gravacoes"]
        out["alterados"] = al["alterados"]
        out["aviso"] = al.get("aviso")
    return out


def alinhar_area(proc_id: str, b: dict, vis: dict, area: Optional[int] = None, dire: Optional[int] = None,
                 parcial_ok: bool = False) -> dict:
    """R5.3, passos 1–3: aplica a área/diretoria do processo (ou a informada) aos itens marcados da cascata."""
    p = next((x for x in vis["processos"] if x["item_id"] == str(proc_id)), None)
    if not p:
        raise Invalido(["Processo não encontrado"])
    cas = cascata(str(proc_id), vis)
    area = area if area is not None else int(p["area_id"])
    dire = dire if dire is not None else int(p["dire_id"])
    passos = (("controles", S.L_CONTROLES, lambda: {"AREA_CONTROLELookupId": area},
               lambda x: {"AREA_CONTROLELookupId": x["area_id"]}),
              ("apontamentos", S.L_APONT, lambda: {"Area_apontamentoLookupId": area, "Diretoria_responsavel_pelo_apontLookupId": dire},
               lambda x: {"Area_apontamentoLookupId": x["area_id"], "Diretoria_responsavel_pelo_apontLookupId": x["dire_id"]}),
              ("planos", S.L_PLANOS, lambda: {"AREA_PLANO_DE_ACAOLookupId": area, "DIRETORIA_PLANO_DE_ACAOLookupId": dire},
               lambda x: {"AREA_PLANO_DE_ACAOLookupId": x["area_id"], "DIRETORIA_PLANO_DE_ACAOLookupId": x["dire_id"]}))
    grav, falhas, n = [], [], 0
    for chave, lista, novo, antes in passos:
        validos = {x["item_id"]: x for x in cas[chave]}
        for iid in [str(i) for i in b.get(chave) or []]:
            if iid not in validos:
                falhas.append(f"{chave} {iid}: não faz parte da cascata aberta deste processo")
                continue
            try:
                it = _find(lista, iid)
                sp.update_item(lista, iid, novo(), it.get("_etag"))
                grav.append((lista, iid, antes(validos[iid]), novo()))
                n += 1
            except (sp.GraphError, Invalido) as e:
                falhas.append(f"{validos[iid].get('codigo')}: {e}")
    if falhas and not n and not parcial_ok:
        raise Invalido(falhas[:5])
    return {"item_id": proc_id, "id": p["codigo"], "alterados": n, "gravacoes": grav,
            "aviso": ("; ".join(falhas[:5]) + (f" (+{len(falhas) - 5})" if len(falhas) > 5 else "")) or None}


# ── Fila "Planos propostos" (3.7) ───────────────────────────────────────────
def _norm_txt(s) -> str:
    return " ".join((s or "").split()).lower()


def fila_planos() -> dict:
    S._prefetch(L_CAD, S.L_APONT, S.L_PLANOS, S.L_AREAS, S.L_DIRET)
    ref = S.referencias()
    users = sp.users_by_lookup_id()
    aps = sp.items(S.L_APONT)
    exato = {a.get("Apontamento_ID"): a for a in aps if a.get("Apontamento_ID")}
    por_norm = {rules.norm_id(a.get("Apontamento_ID")): a for a in aps if a.get("Apontamento_ID")}
    planos_por_ap = defaultdict(list)
    for p in sp.items(S.L_PLANOS):
        if S._lk(p, "Apontamento_ID"):
            planos_por_ap[S._lk(p, "Apontamento_ID")].append(p)
    out = []
    for c in sp.items(L_CAD):
        txt = c.get("Apontamento_id")
        ap = exato.get(txt)
        aviso = None
        if not ap:
            ap = por_norm.get(rules.norm_id(txt))
            aviso = (f"O texto '{txt}' não bate exatamente com o GRCAP: o fluxo de cadastro de plano cria o plano sem apontamento"
                     if ap else f"'{txt}' não existe em APONTAMENTOS: o plano seria criado sem apontamento")
        iguais = [p for p in planos_por_ap.get(str(ap["_id"]), [])
                  if _norm_txt(p.get("DESCRICAO_PLANO_DE_ACAO")) == _norm_txt(c.get("DESCRICAO_PLANO_DE_ACAO"))] if ap else []
        # Plano cancelado (ex.: o duplicado que o GRC cancelou) não conta na conferência.
        mesmos = [p for p in iguais if (p.get("Status_excecoes") or "").strip() != "Cancelado"]
        st = c.get("STATUS")
        if st == "Aprovado":
            if not mesmos:
                plano = "plano cancelado" if iguais else "nenhum plano com esta descrição"
            else:
                plano = "ok" if len(mesmos) == 1 else f"{len(mesmos)} planos iguais (duplicado)"
        else:
            plano = None
        out.append({
            "item_id": str(c["_id"]), "etag": c.get("_etag"), "sim": bool(c.get("_sim")), "status": st,
            "apontamento": txt, "ap_item_id": str(ap["_id"]) if ap else None,
            "ap_titulo": ap.get("Titulo_Apontamento") if ap else None, "ap_criticidade": ap.get("Criticidade") if ap else None,
            "aviso": aviso, "descricao": c.get("DESCRICAO_PLANO_DE_ACAO"),
            "area": (ref["areas"].get(S._lk(c, "AREA_PLANO_DE_ACAO") or "") or {}).get("nome"),
            "diretoria": (ref["diretorias"].get(S._lk(c, "DIRETORIA_PLANO_DE_ACAO") or "") or {}).get("nome"),
            "abertura": S._d(rules.to_date(c.get("DATA_ABERTURA"))), "prazo": S._d(rules.to_date(c.get("PRAZO_IMPLEMENTACAO"))),
            "solicitante": users.get(str(c.get("AuthorLookupId") or "")),
            "aprovado_por": users.get(str(c.get("APROVADO_PORLookupId") or "")), "observacoes": c.get("OBSERVACOES"),
            "criado": c.get("Created"), "plano": plano, "planos_ids": [p.get("PLANO_DE_ACAO_ID") for p in mesmos],
        })
    out.sort(key=lambda x: (x["status"] != "Em análise", x["criado"] or ""), reverse=False)
    em = [x for x in out if x["status"] == "Em análise"]
    resto = sorted((x for x in out if x["status"] != "Em análise"), key=lambda x: x["criado"] or "", reverse=True)
    return {"site": sp.site_path(), "cadastros": em + resto}


def _user_lookup(email: str) -> Optional[int]:
    loc = (email or "").split("@")[0].lower()
    for k, v in sp.users_by_lookup_id().items():
        if v and v.split("@")[0] == loc:
            return int(k)
    return None


def decidir_plano(item_id: str, b: dict, user: str) -> dict:
    c = _find(L_CAD, item_id)
    erros = rules.validar_decisao_plano(c.get("STATUS"), b.get("decisao"), b.get("comentario"))
    if erros:
        raise Invalido(erros)
    campos = {"STATUS": b["decisao"], "OBSERVACOES": _txt(b.get("comentario")) or None}
    uid, aviso = _user_lookup(user), None
    if uid:
        campos["APROVADO_PORLookupId"] = uid
    else:
        aviso = f"{user} não está na lista de usuários do site: APROVADO_POR ficou vazio"
    sp.update_item(L_CAD, item_id, campos, b.get("etag"))
    antes = {"STATUS": c.get("STATUS"), "OBSERVACOES": c.get("OBSERVACOES"), "APROVADO_PORLookupId": c.get("APROVADO_PORLookupId")}
    return {"item_id": item_id, "id": c.get("Apontamento_id"), "aviso": aviso,
            "gravacoes": [(L_CAD, item_id, antes, campos)]}
