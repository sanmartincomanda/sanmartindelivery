/*
 * Puntos Gold (admintv /caja/): offline shell only.
 *
 * Scope /caja/: no other page of the site is ever controlled by this worker.
 * It caches ONLY the app shell (the /caja/ page, the built /assets/ files and
 * the app icons) so the installed app can still open without internet.
 * It never caches tokens, invoices or anything from Firebase: those travel by
 * the Realtime Database connection to another origin, which this worker never
 * touches, and the QR token is drawn in memory from that connection.
 */
const CACHE = 'puntos-gold-shell-v1';
const SHELL_URL = '/caja/';
const MAX_ENTRIES = 80;

const isShellAsset = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/caja/icons/') ||
    url.pathname === '/tienda/branding/logo-mark.svg' ||
    url.pathname === '/tienda/fonts/space-grotesk-latin.woff2');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.add(new Request(SHELL_URL, { cache: 'no-store' })))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('puntos-gold-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

const trim = async (cache) => {
  const keys = await cache.keys();
  for (let index = 0; index < keys.length - MAX_ENTRIES; index += 1) {
    if (new URL(keys[index].url).pathname !== SHELL_URL) await cache.delete(keys[index]);
  }
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // The app page: always from the network when there is one, so each
  // publication arrives; the saved copy only when offline.
  if (request.mode === 'navigate') {
    if (url.origin !== self.location.origin || !url.pathname.startsWith('/caja')) return;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(SHELL_URL, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(SHELL_URL).then((cached) => cached || Response.error()))
    );
    return;
  }

  // Built files have a content hash in their name, so a saved copy is never stale.
  if (!isShellAsset(url)) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE)
            .then((cache) => cache.put(request, copy).then(() => trim(cache)))
            .catch(() => {});
        }
        return response;
      });
    })
  );
});
