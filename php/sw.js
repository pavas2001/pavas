// Pixberry offline helper: if the server can't be reached when the back office is opened,
// show "Today's backup" (orders saved on this device) instead of an error page.
const CACHE = 'pb-offline-v1';
const FILES = ['offline.html', 'assets/offline.js', 'assets/admin.css'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // pages: always try the server first; offline → the backup page
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => r.status >= 500 ? caches.match('offline.html').then(c => c || r) : r).catch(() => caches.match('offline.html')));
    return;
  }
  // the backup page's own files: refresh the cached copy whenever online
  const name = url.pathname.split('/').slice(-2).join('/');
  if (FILES.some(f => url.pathname.endsWith('/' + f) || name === f)) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
  }
});
