"""Cache das telas do GRC: devolve na hora o último resultado e atualiza em segundo plano.

- A primeira chamada (ou o aquecimento na subida do app) calcula e guarda.
- Depois disso a resposta sai do cache. Se tiver mais de GRC_SWR_TTL segundos (padrão 60),
  uma thread recalcula. A resposta avisa "atualizando": true, e a tela busca de novo
  depois de alguns segundos para trocar o dado inteiro de uma vez.
- Cada resposta leva "_cache": {gerado_em, idade_s, atualizando}.
- Gravações chamam invalidate(): a próxima leitura espera o dado novo.
"""
import contextvars
import os
import threading
import time
from datetime import datetime
from zoneinfo import ZoneInfo

TTL = int(os.getenv("GRC_SWR_TTL", "60"))
_lock = threading.Lock()
_ent: dict = {}          # chave -> {"data", "ts", "refreshing", "err"}
_build_locks: dict = {}  # uma construção por chave por vez


def _klock(key):
    with _lock:
        return _build_locks.setdefault(key, threading.Lock())


def _build(key, fn):
    t0 = time.time()
    with _klock(key):
        e = _ent.get(key)
        if e and e["ts"] >= t0:      # outra requisição acabou de calcular enquanto esta esperava
            return e
        data = fn()
        with _lock:
            _ent[key] = {"data": data, "ts": time.time(), "refreshing": False, "err": None}
        return _ent[key]


def _bg(key, fn):
    try:
        _build(key, fn)
    except Exception as e:  # noqa: BLE001  mantém o dado antigo; a tela segue funcionando
        with _lock:
            if key in _ent:
                _ent[key]["refreshing"] = False
                _ent[key]["err"] = f"{type(e).__name__}: {str(e)[:200]}"


def _meta(e):
    return {"gerado_em": datetime.fromtimestamp(e["ts"], ZoneInfo("America/Sao_Paulo")).strftime("%Y-%m-%dT%H:%M:%S"),
            "idade_s": int(time.time() - e["ts"]), "atualizando": e["refreshing"], "erro_atualizacao": e["err"]}


def get(key: str, fn, fresh: bool = False) -> dict:
    e = _ent.get(key)
    if e is None or fresh:
        e = _build(key, fn)
    elif time.time() - e["ts"] > TTL and not e["refreshing"]:
        with _lock:
            e["refreshing"] = True
        ctx = contextvars.copy_context()   # leva o ambiente (Produção/beta) para a thread
        threading.Thread(target=ctx.run, args=(_bg, key, fn), daemon=True).start()
    return {**e["data"], "_cache": _meta(e)}


def invalidate(*keys: str) -> None:
    with _lock:
        for k in keys:
            _ent.pop(k, None)


def warm(items: dict) -> None:
    """Aquece em segundo plano (subida do app). Falha silenciosa: a tela calcula na 1ª visita."""
    def run():
        for k, fn in items.items():
            try:
                _build(k, fn)
            except Exception:  # noqa: BLE001
                pass
    threading.Thread(target=run, daemon=True).start()
