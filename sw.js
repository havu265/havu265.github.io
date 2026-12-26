// Giữ trang mở được khi mất mạng. Không lưu dữ liệu khách ở đây.
const C = 'khaosat-5', SHELL = ['./', 'index.html', 'app.js?v=5', 'config.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const sdk = u.href.startsWith('https://www.gstatic.com/firebasejs/'); if (u.origin !== location.origin && !sdk) return;
  const net = () => fetch(e.request, sdk ? {} : { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; });
  e.respondWith(sdk ? caches.match(e.request).then(r => r || net()) : net().catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./'))));
});
