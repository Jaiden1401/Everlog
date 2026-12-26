/* Everlog service worker: makes the app installable and keeps the app shell available offline.
 * Journal data (api/*) is never cached, so private content is not stored by the service worker. */
const CACHE = 'everlog-shell-v14';
const SHELL = [
  './',
  'index.html',
  'assets/css/style.css',
  'assets/js/app.js',
  'manifest.webmanifest',
  'assets/icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never touch API calls.
  if (url.origin === self.location.origin && url.pathname.includes('/api/')) return;

  const sameOrigin = url.origin === self.location.origin;
  const isCdn = url.hostname === 'cdn.jsdelivr.net';
  if (!sameOrigin && !isCdn) return;

  // Network first (always fresh when online), fall back to cache when offline.
  event.respondWith(
    // Revalidate with the server so a new release is never mixed with older cached modules.
    (req.mode === 'navigate' || !sameOrigin ? fetch(req) : fetch(req, { cache: 'no-cache' }))
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))
      )
  );
});
