#!/usr/bin/env python3
"""Serve as telas REAIS do app com dados de exemplo, sem backend e sem gravar nada.

Uso:  python3 revisor-tela/servir.py [porta] [--ref COMMIT]
      --ref serve as telas como estavam em um commit (para comparar antes e depois).
Compila o JSX na hora (guardado em pasta temporária), então basta recarregar a página depois de editar.
"""
import hashlib
import http.server
import json
import os
import subprocess
import sys
import tempfile
from urllib.parse import urlparse

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
APP = os.path.join(RAIZ, "continuous-audit-app")
sys.path.insert(0, APP)
import frontend_build as fb  # noqa: E402
from grc import saude  # noqa: E402

args = sys.argv[1:]
REF = args[args.index("--ref") + 1] if "--ref" in args else None
PORTA = int(next((a for a in args if a.isdigit()), os.environ.get("PORT", "8791")))
CACHE = os.path.join(tempfile.gettempdir(), "revisor-tela-cache")
os.makedirs(CACHE, exist_ok=True)
TIPO = {".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml",
        ".webmanifest": "application/manifest+json", ".woff2": "font/woff2"}


def ler(nome: str) -> bytes:
    if REF:
        return subprocess.run(["git", "-C", RAIZ, "show", f"{REF}:continuous-audit-app/frontend/{nome}"],
                              capture_output=True, check=True).stdout
    with open(os.path.join(APP, "frontend", nome), "rb") as f:
        return f.read()


def compilar(codigo: str) -> bytes:
    arq = os.path.join(CACHE, hashlib.sha256(codigo.encode()).hexdigest() + ".js")
    if not os.path.isfile(arq):
        r = subprocess.run(["npx", "--yes", fb.ESBUILD, "--loader=jsx", "--jsx=transform", "--target=es2020", "--log-level=error"],
                           input=codigo.encode(), capture_output=True)
        if r.returncode:
            return ("document.body.innerText=" + json.dumps("ERRO DE COMPILAÇÃO\n" + r.stderr.decode())).encode()
        with open(arq, "wb") as f:
            f.write(r.stdout)
    with open(arq, "rb") as f:
        return f.read()


def exemplo_grc() -> bytes:
    with open(os.path.join(AQUI, "exemplo-grc.js"), encoding="utf-8") as f:
        s = f.read()
    d = json.loads(s[s.index("{"):s.rindex("}") + 1])
    d["saude"] = saude.calcular(d["cadastros"], d["painel"])
    return ("window.GRC_FIX=" + json.dumps(d, ensure_ascii=False)).encode()


class Servidor(http.server.ThreadingHTTPServer):
    request_queue_size = 256   # várias telas abertas ao mesmo tempo
    daemon_threads = True


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def manda(self, corpo: bytes, tipo: str, cod=200):
        self.send_response(cod)
        self.send_header("Content-Type", tipo + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corpo)

    def do_GET(self):
        p = urlparse(self.path).path.lstrip("/")
        try:
            if p == "_exemplo/grc.js":
                return self.manda(exemplo_grc(), "text/javascript")
            if p == "_exemplo/api.js":
                with open(os.path.join(AQUI, "exemplo-api.js"), "rb") as f:
                    return self.manda(f.read(), "text/javascript")
            if p == "_app.js":
                return self.manda(compilar(fb.RE_INLINE.findall(ler("index.html").decode())[0]), "text/javascript")
            if p.endswith(".jsx"):
                return self.manda(compilar(ler(p).decode()), "text/javascript")
            if p == "sw.js":
                return self.manda(b"// sem funcionamento offline no exemplo", "text/javascript")
            ext = os.path.splitext(p)[1]
            if ext:
                return self.manda(ler(p), TIPO.get(ext, "application/octet-stream"))
            h = ler("index.html").decode()
            h = fb.RE_SRC.sub(lambda m: f'<script src="/{m.group(1)}.jsx"></script>', h)
            h = fb.RE_INLINE.sub('<script src="/_app.js"></script>', h, count=1)
            h = fb.RE_BABEL.sub("", h, count=1)
            h = h.replace("<head>", '<head><script src="/_exemplo/grc.js"></script><script src="/_exemplo/api.js"></script>', 1)
            self.manda(h.encode(), "text/html")
        except Exception as e:  # noqa: BLE001
            self.manda(str(e).encode(), "text/plain", 404)


if __name__ == "__main__":
    print(f"telas {'de ' + REF if REF else 'atuais'} em http://localhost:{PORTA}", flush=True)
    Servidor(("127.0.0.1", PORTA), H).serve_forever()
