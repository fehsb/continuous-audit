"""Cliente Graph único para as listas do SharePoint do GRC (spec v2, A1).

- Credencial do Defender-app: env GRC_SP_TENANT_ID / GRC_SP_CLIENT_ID /
  GRC_SP_CLIENT_SECRET ou, se não houver, o scope GRC_SP_SCOPE
  (chaves sharepoint-tenant-id / -client-id / -client-secret) lido pelo SDK.
- Site em GRC_SP_SITE (PRD = GovernancaCERC; testes = BETAFerramentaGRC).
- Token e IDs de site/lista em cache; cache de itens por lista (60 s).
- Novas tentativas em 429/503/504 respeitando Retry-After.
- Gravação com If-Match (eTag): 412 vira ConflictError.
"""
import base64
import contextvars
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

GRAPH = "https://graph.microsoft.com/v1.0"
SITE_HOST = os.getenv("GRC_SP_HOST", "cercbr.sharepoint.com")
SITE_PATH = os.getenv("GRC_SP_SITE", "GovernancaCERC")
SCOPE = os.getenv("GRC_SP_SCOPE", "compliance-grc")
CACHE_TTL = int(os.getenv("GRC_CACHE_TTL", "60"))

_lock = threading.Lock()
_token = {"value": None, "exp": 0}
_site_id = {"value": None}
_list_ids: dict = {}
_cache: dict = {}  # list name -> (ts, items)


# Modo da requisição: "prd" (leitura ao vivo; gravação só com GRC_WRITE_ENABLED) ou
# "sim" (lê o PRD e grava na camada de simulação, ver sim.py). Quem grava vem em USUARIO.
MODO = contextvars.ContextVar("grc_modo", default="prd")
USUARIO = contextvars.ContextVar("grc_usuario", default="")


class GraphError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class ConflictError(GraphError):
    pass


class NotConfigured(Exception):
    pass


def _secret(key: str) -> str:
    env = os.getenv("GRC_SP_" + key.upper().replace("-", "_"))
    if env:
        return env
    try:
        from databricks.sdk import WorkspaceClient
        r = WorkspaceClient().secrets.get_secret(SCOPE, f"sharepoint-{key}")
        return base64.b64decode(r.value).decode()
    except Exception as e:  # noqa: BLE001
        raise NotConfigured(
            f"Credencial do SharePoint indisponível (scope '{SCOPE}', chave sharepoint-{key}): "
            f"{type(e).__name__}") from None


def _get_token() -> str:
    with _lock:
        if _token["value"] and _token["exp"] - 120 > time.time():
            return _token["value"]
        tenant, cid, csec = _secret("tenant-id"), _secret("client-id"), _secret("client-secret")
        data = urllib.parse.urlencode({
            "client_id": cid, "client_secret": csec, "grant_type": "client_credentials",
            "scope": "https://graph.microsoft.com/.default"}).encode()
        req = urllib.request.Request(
            f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", data=data)
        r = json.load(urllib.request.urlopen(req, timeout=20))
        _token["value"] = r["access_token"]
        _token["exp"] = time.time() + int(r.get("expires_in", 3600))
        return _token["value"]


def _call(method: str, url: str, body=None, headers=None, attempts: int = 3):
    for i in range(attempts):
        h = {"Authorization": "Bearer " + _get_token(),
             "Prefer": "HonorNonIndexedQueriesWarningMayFailRandomly",
             "Accept": "application/json"}
        h.update(headers or {})
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:500]
            if e.code in (429, 503, 504) and i < attempts - 1:
                time.sleep(min(int(e.headers.get("Retry-After") or 2 ** (i + 1)), 20))
                continue
            if e.code == 412:
                raise ConflictError(412, "Alguém alterou este item depois que você abriu. Recarregue e tente de novo.")
            raise GraphError(e.code, msg)
        except urllib.error.URLError as e:
            if i < attempts - 1:
                time.sleep(2 ** (i + 1))
                continue
            raise GraphError(0, str(e))


def site_id() -> str:
    if not _site_id["value"]:
        _site_id["value"] = _call("GET", f"{GRAPH}/sites/{SITE_HOST}:/sites/{SITE_PATH}")["id"]
    return _site_id["value"]


def list_id(name: str) -> str:
    if name not in _list_ids:
        r = _call("GET", f"{GRAPH}/sites/{site_id()}/lists?$select=id,displayName&$top=500")
        for l in r.get("value", []):
            _list_ids[l["displayName"]] = l["id"]
        if name not in _list_ids:
            raise GraphError(404, f"Lista '{name}' não encontrada no site {SITE_PATH}")
    return _list_ids[name]


def items(name: str, fresh: bool = False) -> list:
    """Todos os itens da lista (campos + id + eTag), com cache curto.
    No modo Simulação, as gravações simuladas vêm aplicadas por cima."""
    base = _items_prd(name, fresh)
    if MODO.get() == "sim":
        from . import sim
        return sim.overlay(name, base, lookup_label)
    return base


def _items_prd(name: str, fresh: bool = False) -> list:
    now = time.time()
    hit = _cache.get(name)
    if hit and not fresh and now - hit[0] < CACHE_TTL:
        return hit[1]
    url = f"{GRAPH}/sites/{site_id()}/lists/{list_id(name)}/items?$expand=fields&$top=999"
    out = []
    while url:
        r = _call("GET", url)
        for it in r.get("value", []):
            f = dict(it.get("fields") or {})
            f["_id"] = it.get("id")
            f["_etag"] = it.get("eTag")
            f["_modified"] = it.get("lastModifiedDateTime")
            f["_modified_by"] = ((it.get("lastModifiedBy") or {}).get("user") or {}).get("email")
            out.append(f)
        url = r.get("@odata.nextLink")
    _cache[name] = (now, out)
    return out


def invalidate(name: str) -> None:
    _cache.pop(name, None)


def columns(name: str) -> list:
    hit = _cache.get(("__cols__", name))
    if hit:
        return hit[1]
    r = _call("GET", f"{GRAPH}/sites/{site_id()}/lists/{list_id(name)}/columns")["value"]
    _cache[("__cols__", name)] = (time.time(), r)
    return r


def choices(name: str, column: str) -> list:
    c = next((c for c in columns(name) if c["name"] == column), {})
    return list((c.get("choice") or {}).get("choices") or [])


def lookup_target(name: str, column: str):
    """(lista de destino, coluna exibida) de um lookup."""
    c = next((c for c in columns(name) if c["name"] == column and "lookup" in c), None)
    if not c:
        return None, None
    lid = c["lookup"]["listId"]
    nome = next((k for k, v in _list_ids.items() if v == lid), None)
    if nome is None:
        list_id("APONTAMENTOS_DE_RISCOS")  # carrega o mapa de listas
        nome = next((k for k, v in _list_ids.items() if v == lid), None)
    return nome, c["lookup"].get("columnName")


_lk_cols: dict = {}


def lookup_label(base_field: str, item_id: str) -> str:
    """Texto exibido de um lookup multivalor (ex.: RISCOS_RELACIONADOS → 'R1234')."""
    tgt = _lk_cols.get(base_field)
    if tgt is None:
        for n in ("APONTAMENTOS_DE_RISCOS", "RISCOS", "CONTROLES", "PLANOS_DE_ACAO"):
            t = lookup_target(n, base_field)
            if t[0]:
                tgt = t
                break
        _lk_cols[base_field] = tgt or (None, None)
    lista, col = _lk_cols[base_field]
    if not lista:
        return ""
    it = next((i for i in items(lista) if str(i["_id"]) == str(item_id)), None)
    return (it or {}).get(col) or ""


def update_item(name: str, item_id: str, fields: dict, etag: str = None) -> dict:
    if MODO.get() == "sim":
        from . import sim
        atual = next((i for i in items(name) if str(i["_id"]) == str(item_id)), None)
        if atual is None:
            raise GraphError(404, "Item não encontrado")
        return sim.write(name, item_id, fields, etag, atual, USUARIO.get())
    headers = {"If-Match": etag} if etag else {}
    r = _call("PATCH", f"{GRAPH}/sites/{site_id()}/lists/{list_id(name)}/items/{item_id}/fields",
              body=fields, headers=headers, attempts=1 if etag else 3)
    invalidate(name)
    return r


def create_item(name: str, fields: dict, id_campos=None) -> dict:
    """Cria o item. id_campos(id) devolve campos que dependem do ID (ex.: GRCAP): no PRD
    vão num PATCH logo depois; na simulação, na mesma gravação."""
    if MODO.get() == "sim":
        from . import sim
        return sim.write(name, None, fields, None, None, USUARIO.get(), id_campos)
    r = _call("POST", f"{GRAPH}/sites/{site_id()}/lists/{list_id(name)}/items",
              body={"fields": fields}, attempts=1)
    invalidate(name)
    if id_campos:
        update_item(name, r["id"], id_campos(r["id"]))
    return r


_drive = {"id": None}
EVID_MAX = 45 * 1024 * 1024          # mesmo limite do anexo no app de encerramento (45 MB)


def _drive_documentos() -> str:
    """Biblioteca 'Documentos Compartilhados' do site (a dos fluxos de evidência)."""
    if not _drive["id"]:
        r = _call("GET", f"{GRAPH}/sites/{site_id()}/drives?$select=id,name,webUrl")
        d = next((d for d in r.get("value", []) if (d.get("webUrl") or "").rstrip("/").endswith("Documentos%20Compartilhados")
                  or d.get("name") in ("Documentos", "Documentos Compartilhados", "Shared Documents")), None)
        if not d:
            raise GraphError(404, "Biblioteca Documentos Compartilhados não encontrada")
        _drive["id"] = d["id"]
    return _drive["id"]


def upload_file(pasta: str, nome: str, conteudo: bytes) -> dict:
    """Grava o arquivo em Documentos Compartilhados/<pasta>/<nome> (cria as pastas que faltarem).
    Se já existir um com o mesmo nome, o SharePoint dá outro nome (não sobrescreve).
    Na Simulação nada é gravado na biblioteca: só registra na camada de simulação."""
    if len(conteudo) > EVID_MAX:
        raise GraphError(413, f"O arquivo {nome} passa de 45 MB")
    if MODO.get() == "sim":
        from . import sim
        return sim.write("EVIDENCIAS_BIBLIOTECA (simulação)", None, {"pasta": pasta, "arquivo": nome, "bytes": len(conteudo)},
                         None, None, USUARIO.get())
    caminho = urllib.parse.quote(f"{pasta.strip('/')}/{nome}")
    url = f"{GRAPH}/drives/{_drive_documentos()}/root:/{caminho}:/content?@microsoft.graph.conflictBehavior=rename"
    for i in range(3):
        req = urllib.request.Request(url, data=conteudo, method="PUT",
                                     headers={"Authorization": "Bearer " + _get_token(), "Content-Type": "application/octet-stream"})
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                r = json.loads(resp.read() or b"{}")
                return {"id": r.get("id"), "nome": r.get("name"), "url": r.get("webUrl")}
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:300]
            if e.code in (429, 503, 504) and i < 2:
                time.sleep(min(int(e.headers.get("Retry-After") or 2 ** (i + 1)), 20))
                continue
            raise GraphError(e.code, msg)


def users_by_lookup_id() -> dict:
    """LookupId de pessoa → e-mail (lista oculta 'User Information List')."""
    hit = _cache.get("__users__")
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    try:
        r = _call("GET", f"{GRAPH}/sites/{site_id()}/lists?$select=id,name,system&$top=500")
        lid = next(l["id"] for l in r.get("value", []) if l.get("name") == "users")
        url = f"{GRAPH}/sites/{site_id()}/lists/{lid}/items?$expand=fields($select=EMail,UserName)&$top=999"
        out = {}
        while url:
            r = _call("GET", url)
            for it in r.get("value", []):
                f = it.get("fields") or {}
                out[str(it["id"])] = (f.get("EMail") or f.get("UserName") or "").lower()
            url = r.get("@odata.nextLink")
    except (GraphError, StopIteration):
        return {}
    _cache["__users__"] = (time.time(), out)
    return out


def status() -> dict:
    try:
        site_id()
        return {"ok": True, "site": SITE_PATH}
    except NotConfigured as e:
        return {"ok": False, "site": SITE_PATH, "error": str(e)}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "site": SITE_PATH, "error": f"{type(e).__name__}: {str(e)[:200]}"}
