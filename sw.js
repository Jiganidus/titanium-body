// Network first, falling back to cache, so updates arrive quickly but the app still opens offline.
const C = 'tb-v14';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^tb-v\d+$/.test(k) && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const own = u.origin === location.origin, img = u.hostname === 'raw.githubusercontent.com';
  if (!own && !img) return;
  if (own && u.pathname.includes('/vendor/')) {   // voice engine files never change: keep one copy, offline too
    e.respondWith(caches.open('tb-vendor').then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (img) {
    e.respondWith(caches.open(C).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })));
    return;
  }
  // no-cache: always ask GitHub whether the file changed (cheap), instead of trusting the 10-minute browser cache
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
});
