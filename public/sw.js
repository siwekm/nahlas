// Keeps the whole app on the device. The voice and books live in IndexedDB.
const CACHE = 'nahlas-' + '__VERSION__';
const FILES = [/*__FILES__*/];

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  for (let i = 0; i < FILES.length; i += 12) await Promise.all(FILES.slice(i, i + 12).map((f) => c.add(new Request(f, { cache: 'no-cache' }))));
  if (!self.registration.active) await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('nahlas-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

// These two headers let the voice use several processor cores; simple static hosts cannot send them.
function isolated(res) {
  if (!res || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? 'index.html' : url.origin + url.pathname);
    return isolated(hit ?? await fetch(e.request));
  })());
});
