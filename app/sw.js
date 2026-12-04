// Service worker : l'appli et le réseau restent disponibles hors connexion ; les tuiles de carte déjà vues sont gardées.
const VERSION = 'ovo-2';   // à changer quand la liste ci-dessous change
// data/prix.json (prix des contributeurs) n'est pas dans la liste : il peut manquer, et il est gardé dès sa première lecture.
const COQUE = ['./', 'index.html', 'style.css', 'app.js', 'moteur.js', 'icone.svg', 'manifest.webmanifest',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'data/reseau.json', 'data/lieux.json'];
const TUILES = 'ovo-tuiles', MAX_TUILES = 800;

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(COQUE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== TUILES).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'tile.openstreetmap.org') {
    e.respondWith(caches.open(TUILES).then(async c => {
      const garde = await c.match(e.request);
      if (garde) return garde;
      const rep = await fetch(e.request);
      if (rep.ok || rep.type === 'opaque') {
        c.put(e.request, rep.clone());
        c.keys().then(ks => { if (ks.length > MAX_TUILES) ks.slice(0, ks.length - MAX_TUILES).forEach(k => c.delete(k)); });
      }
      return rep;
    }).catch(() => new Response('', { status: 504 })));
    return;
  }
  if (url.origin !== location.origin) return;
  // réseau d'abord (pour recevoir les mises à jour), copie locale si pas de connexion
  e.respondWith(fetch(e.request).then(rep => {
    if (rep.ok) caches.open(VERSION).then(c => c.put(e.request, rep.clone()));
    return rep;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
