// ============================================================
// MAGS — Service Worker
// Cache-bump: incrementa CACHE_VERSION a ogni release.
// ============================================================
const CACHE_VERSION = 'mags-v1.2.0-beta79';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './config.js',
  './app.js',
  './famiglia.js',
  './casa.js',
  './calendario.js',
  './soldi.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Le chiamate a Supabase non vanno mai in cache
  if (req.url.includes('supabase.co')) return;
  if (req.url.includes('/api/')) return;
  if (req.url.includes('generativelanguage')) return;
  if (req.method !== 'GET') return;

  // stale-while-revalidate per gli asset locali
  e.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});

// ===== Notifiche push =====
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'MAGS', {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // indirizzo della notifica (es. ./#ev=…, ./#scadenze): MAGS apre direttamente quella pagina
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async list => {
    for (const c of list) {
      if ('focus' in c) {
        await c.focus();
        c.postMessage({ tipo: 'mags-apri', url });
        return;
      }
    }
    return clients.openWindow(url);
  }));
});
