/* BARGY Beat Studio — service worker
   Strategy:
   - page (navigation):   network first (4 s timeout) -> always the newest version when online; the cache is refreshed on every successful load,
                          and used as the offline fallback.
   - same-origin assets:  stale-while-revalidate (instant, updated in the background).
   - cross-origin (MP3 encoder CDN): not handled here (the app caches it itself in IndexedDB).
   Bump CACHE_NAME only when you want to force-drop old caches (not needed for normal index.html updates). */
const CACHE_NAME = "bargy-beat-studio-v2";
const SCOPE = "/topbest/";
const APP_SHELL = [SCOPE, SCOPE + "index.html", SCOPE + "manifest.json", SCOPE + "icon-192.png", SCOPE + "icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // one missing file must not abort the whole installation (cache.addAll would reject everything)
    await Promise.all(APP_SHELL.map(async url => {
      try { const res = await fetch(url, { cache: "reload" }); if (res.ok) await cache.put(url, res); } catch (e) {}
    }));
  })());
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith("bargy-beat-studio-") && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error("timeout")), ms); promise.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); }); });
}

async function networkFirstPage(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await withTimeout(fetch(request), 4000);
    if (res && res.ok) {
      // keep the offline copy up to date (store under both URLs the app can be opened with)
      cache.put(SCOPE, res.clone()); cache.put(SCOPE + "index.html", res.clone());
    }
    return res;
  } catch (e) {
    return (await cache.match(request, { ignoreSearch: true })) || (await cache.match(SCOPE)) || (await cache.match(SCOPE + "index.html")) || Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request).then(res => { if (res && res.ok) cache.put(request, res.clone()); return res; }).catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (request.mode === "navigate") { event.respondWith(networkFirstPage(request)); return; }
  event.respondWith(staleWhileRevalidate(request));
});
