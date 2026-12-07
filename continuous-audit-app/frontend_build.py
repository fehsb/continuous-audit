"""Pré-compilação das telas (JSX → JavaScript) para o app abrir rápido, sobretudo no celular.

Sem a pré-compilação o navegador baixa o Babel (~3 MB) e traduz todas as telas a cada abertura.

Uso, depois de mexer em frontend/index.html ou em frontend/grc*.jsx:
    python3 frontend_build.py

Segurança: frontend/dist/build.json guarda a assinatura das fontes usadas. O servidor só usa a versão
compilada se a assinatura bater com as fontes atuais; se alguém editar sem recompilar, o app volta
sozinho ao modo antigo (Babel no navegador) e nada quebra.
"""
import hashlib
import json
import os
import re
import subprocess
import sys

FRONTEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")
DIST = os.path.join(FRONTEND, "dist")
ESBUILD = "esbuild@0.24.2"

RE_SRC = re.compile(r'<script type="text/babel" src="/([\w.-]+)\.jsx"></script>')
RE_INLINE = re.compile(r'<script type="text/babel">(.*?)</script>', re.S)
RE_BABEL = re.compile(r'\s*<script src="https://unpkg\.com/@babel/standalone/babel\.min\.js"></script>')


def fontes(html: str):
    """Lista (nome de saída, código) na ordem em que a página executa."""
    itens = []
    for nome in RE_SRC.findall(html):
        with open(os.path.join(FRONTEND, nome + ".jsx"), encoding="utf-8") as f:
            itens.append((nome, f.read()))
    blocos = RE_INLINE.findall(html)
    if len(blocos) != 1:
        return None  # formato inesperado: não compila
    itens.append(("app", blocos[0]))
    return itens


def assinatura(itens) -> str:
    h = hashlib.sha256()
    for nome, codigo in itens:
        h.update(nome.encode() + b"\0" + codigo.encode("utf-8") + b"\0")
    return h.hexdigest()


def pagina_compilada(html: str):
    """HTML apontando para dist/*.js, ou None se a compilação estiver ausente ou velha."""
    try:
        itens = fontes(html)
        if not itens:
            return None
        with open(os.path.join(DIST, "build.json"), encoding="utf-8") as f:
            info = json.load(f)
        if info.get("assinatura") != assinatura(itens):
            return None
        if not all(os.path.isfile(os.path.join(DIST, n + ".js")) for n, _ in itens):
            return None
    except Exception:
        return None
    v = info["assinatura"][:10]
    out = RE_SRC.sub(lambda m: f'<script src="/dist/{m.group(1)}.js?v={v}"></script>', html)
    out = RE_INLINE.sub(lambda m: f'<script src="/dist/app.js?v={v}"></script>', out, count=1)
    out = RE_BABEL.sub("", out, count=1)
    return out


def compilar():
    with open(os.path.join(FRONTEND, "index.html"), encoding="utf-8") as f:
        html = f.read()
    itens = fontes(html)
    if not itens:
        sys.exit("index.html fora do formato esperado (um bloco text/babel)")
    os.makedirs(DIST, exist_ok=True)
    for nome, codigo in itens:
        r = subprocess.run(["npx", "--yes", ESBUILD, "--loader=jsx", "--jsx=transform", "--target=es2020",
                            "--minify-whitespace", "--log-level=error"],
                           input=codigo.encode("utf-8"), capture_output=True)
        if r.returncode:
            sys.exit(f"erro ao compilar {nome}:\n{r.stderr.decode()}")
        with open(os.path.join(DIST, nome + ".js"), "wb") as f:
            f.write(r.stdout)
        print(f"  {nome}.js  {len(r.stdout) // 1024} KB")
    with open(os.path.join(DIST, "build.json"), "w", encoding="utf-8") as f:
        json.dump({"assinatura": assinatura(itens), "arquivos": [n + ".js" for n, _ in itens]}, f, indent=2)
    print("ok — assinatura", assinatura(itens)[:10])


if __name__ == "__main__":
    compilar()
