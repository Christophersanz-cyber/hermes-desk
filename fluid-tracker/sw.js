// Caches the app so it opens with no internet. Bump VERSION after changing any file.
const VERSION = 'fluids-v5';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Network first so updates arrive. Only a real, good response replaces the cached app:
  // if the site answers with an error, a sign-in page or a redirect, keep opening the saved app.
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && r.type === 'basic' && !r.redirected) {
      const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r;
    }
    return caches.match(e.request).then((m) => m || (e.request.mode === 'navigate' ? caches.match('index.html') : null)).then((m) => m || r);
  }).catch(() => caches.match(e.request).then((m) => m || caches.match('index.html'))));
});
