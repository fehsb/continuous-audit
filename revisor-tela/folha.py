"""Junta as fotos de saida/ em folhas para olhar várias telas de uma vez: python3 folha.py PADRAO SAIDA [colunas] [largura]"""
import glob, sys
from PIL import Image
pad, out = sys.argv[1], sys.argv[2]
col, w = int((sys.argv + [2])[3]) if len(sys.argv) > 3 else 2, int(sys.argv[4]) if len(sys.argv) > 4 else 720
ims = []
for f in sorted(glob.glob("saida/" + pad)):
    m = Image.open(f).convert("RGB"); ims.append(m.resize((w, round(m.height * w / m.width)))); print(len(ims), f)
h = max(m.height for m in ims) + 8
W = Image.new("RGB", (col * (w + 8), h * -(-len(ims) // col)), "#888")
for i, m in enumerate(ims): W.paste(m, ((i % col) * (w + 8), (i // col) * h))
W.save(out, quality=82); print(W.size)
