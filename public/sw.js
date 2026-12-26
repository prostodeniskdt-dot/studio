// Navigation is network-first. Never store authenticated HTML, RSC or API responses.
// The worker itself contains the offline document, so releases need no cache migration.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BarBoss · Нет сети</title>
<style>
body{background:#09090b;color:white;display:grid;place-items:center;min-height:100svh;margin:0;font:16px/1.5 system-ui}
main{max-width:22rem;padding:1.75rem}b{color:#f6c323;font-size:1.4rem}p{color:#d4d4d8}
button{border:none;background:#f6c323;color:#09090b;border-radius:12px;padding:14px 20px;font:inherit;font-weight:700;width:100%}
</style><main><b>BarBoss</b><h1>Нет подключения</h1>
<p>Для загрузки данных бара нужна сеть. Проверьте подключение и повторите попытку.</p>
<button onclick="location.reload()">Попробовать снова</button></main></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })));
});
