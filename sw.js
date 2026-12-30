// ============================================================
// MAGS — Service Worker
// Cache-bump: incrementa CACHE_VERSION a ogni release.
// ============================================================
const CACHE_VERSION = 'mags-v1.11.0';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './pc.css',
  './config.js',
  './offline.js',
  './app.js',
  './famiglia.js',
  './casa.js',
  './roster-video.js',
  './calendario.js',
  './impegni.js',
  './soldi.js',
  './pc.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// file esterni che servono anche senza rete (libreria Supabase, caratteri)
const ESTERNI = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const LIB_SUPABASE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_VERSION).then(async c => {
    await c.addAll(ASSETS);
    try { await c.add(LIB_SUPABASE); } catch (err) { /* la prende al primo uso */ }
  }));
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
  const url = new URL(req.url);
  const esterno = ESTERNI.includes(url.hostname);
  if (url.origin !== self.location.origin && !esterno) return;
  // le copie dei dati (offline.js) le gestisce la pagina
  if (url.origin === self.location.origin && url.pathname.startsWith('/rest/')) return;

  // stale-while-revalidate per gli asset locali e i file esterni
  e.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      let cached = await cache.match(req);
      // aprendo MAGS senza rete (anche da una notifica) serve sempre la pagina principale
      if (!cached && req.mode === 'navigate') cached = await cache.match('./index.html', { ignoreSearch: true }) || await cache.match('./');
      const network = fetch(req).then(res => {
        if (res && ((res.status === 200 && (res.type === 'basic' || esterno)) || (esterno && res.type === 'opaque'))) cache.put(req, res.clone());
        return res;
      }).catch(() => cached || Response.error());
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
