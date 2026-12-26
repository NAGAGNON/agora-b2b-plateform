/* Service worker du tableau de bord : met en cache uniquement la coquille statique (HTML/CSS/JS/icônes).
   Il ne met JAMAIS en cache /api/ ni /auth/ : aucune donnée de trading n'est conservée hors ligne,
   donc aucune ancienne valeur ne peut être présentée comme actuelle. */
const CACHE = 'uqai-shell-v1';
const SHELL = ['/', '/static/app.css', '/static/app.js', '/static/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/auth/') || u.pathname === '/healthz') return;   // réseau uniquement
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then(m => m || caches.match('/'))));
});
