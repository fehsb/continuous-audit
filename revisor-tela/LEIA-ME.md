# Conferência das telas

Abre as telas reais do app com dados de exemplo e acusa o que quebrou. Nada é gravado de verdade.

```bash
cd revisor-tela && npm install
python3 servir.py 8791 &
node conferir.mjs --larguras 1440
node conferir.mjs --larguras 390
node fluxos.mjs
node atualizacao.mjs
```

- `base.json`: tudo o que cada tela oferecia em 21/12/2026 (botões, colunas, filtros, gráficos). É a referência do que não pode sumir.
- `aceitos.json`: o que mudou de forma de propósito, e onde está agora.
- `exemplo-api.js` e `exemplo-grc.js`: dados fictícios que respondem no lugar do servidor.

O agente `revisor-telas` usa estas ferramentas.
