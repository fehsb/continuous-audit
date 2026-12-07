// Guarda só a "casca" do app (estilos, scripts, ícones e bibliotecas) para abrir rápido.
// Nunca guarda dados (/api), a página principal nem nada do login: isso sempre vem da rede.
const VERSAO = "casca-v2";
const LOCAL = /^\/(design\.(css|js)|grc[a-z_]*\.jsx|dist\/[\w.-]+\.js|icons\/[\w.-]+\.png|manifest\.webmanifest)$/;
const CDN = /^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

const OFFLINE = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Governança CERC</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 system-ui,sans-serif;background:#f2f4f9;color:#1e2235;text-align:center;padding:24px;box-sizing:border-box}
@media (prefers-color-scheme:dark){body{background:#06080f;color:#e8eaf6}}b{display:block;font-size:18px;margin-bottom:6px}button{margin-top:16px;font:inherit;font-weight:600;padding:10px 18px;border:0;border-radius:12px;background:#5b5bd6;color:#fff}</style></head>
<body><div><b>Sem conexão</b>O app precisa de internet para mostrar os dados.<br>Confira a rede e tente de novo.<br><button onclick="location.reload()">Tentar de novo</button></div></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== VERSAO) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Página: sempre da rede (login e versão nova). Sem rede, aviso simples.
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
    return;
  }
  const local = url.origin === location.origin && LOCAL.test(url.pathname);
  const cdn = CDN.test(req.url);
  if (!local && !cdn) return;            // /api e todo o resto: o navegador cuida, sem cache

  e.respondWith((async () => {
    const cache = await caches.open(VERSAO);
    if (cdn) {                             // bibliotecas: versão fixa, pode vir do cache
      const hit = await cache.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") cache.put(req, r.clone());
      return r;
    }
    try {                                  // arquivos do app: rede primeiro (deploy novo aparece na hora)
      const r = await fetch(req);
      if (r.ok && !r.redirected && r.type === "basic") cache.put(req, r.clone());
      return r;
    } catch (err) {
      const hit = await cache.match(req);
      if (hit) return hit;
      throw err;
    }
  })());
});
