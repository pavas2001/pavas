// Pixberry offline helper: if the server can't be reached when the back office is opened,
// show "Today's backup" (orders saved on this device) instead of a browser error page.
// It never hides a real Pixberry message: only "no connection" or "server down" (502/503/504/52x)
// opens the backup, and only for the back-office page itself.
const CACHE = 'pb-offline-v2';
const FILES = ['offline.html', 'offline.js', 'admin.css'];
const DOWN = [502, 503, 504, 520, 521, 522, 523, 524];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    if (!/(\/|\/admin\.php|\/index\.php)$/.test(url.pathname)) return;   // install.php, api.php, menu.php …: always the real page
    e.respondWith(fetch(req).then(r => DOWN.includes(r.status) ? caches.match('offline.html').then(c => c || r) : r).catch(() => caches.match('offline.html')));
    return;
  }
  // the backup page's own files: refresh the cached copy whenever online
  if (FILES.some(f => url.pathname.endsWith('/' + f))) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
  }
});
