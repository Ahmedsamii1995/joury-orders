const CACHE = 'joury-orders-v14';
const PREFIX = 'joury-orders-';
const SHELL = [
  './', './index.html', './app.css', './app.js',
  './logo.jpg', './icon-192.png', './icon-512.png',
  './apple-touch-icon.png', './manifest.webmanifest'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((list) => {
        // A new build landed: refresh every open window so HTML and JS can never mix.
        list.forEach((c) => { try { c.navigate(c.url); } catch (err) {} });
      })
  );
});

function networkFirst(req) {
  return fetch(req, { cache: 'no-store' }).then((res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
    return res;
  }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.hostname.indexOf('script.google.com') > -1 ||
      url.hostname.indexOf('script.googleusercontent.com') > -1) return;

  const sameOrigin = url.origin === location.origin;
  const isCode = sameOrigin && /\.(js|css|html|webmanifest)$/i.test(url.pathname);

  // App code and pages: always try the network first so a new build lands.
  if (req.mode === 'navigate' || isCode) {
    e.respondWith(networkFirst(req));
    return;
  }

  // Fonts and images: cache first, refresh in background.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
