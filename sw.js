/* SIK ROYAL web app: works offline after the first visit, and always takes the newest files
 * when online (network first), so publishing new files updates every player automatically. */
const CACHE = 'sikroyal-v5';
const FILES = ['./', './index.html', './style.css', './manifest.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png',
  './js/cards.js', './js/sim.js', './js/art.js', './js/audio.js', './js/ai.js', './js/save.js', './js/battle.js', './js/net.js', './js/native.js', './js/ui.js', './js/r3d.js',
  './lib/three.module.min.js', './lib/GLTFLoader.js', './lib/BufferGeometryUtils.js',
  './models/ironguard.glb', './models/mudlings.glb', './models/flaretwins.glb', './models/stonehorn.glb', './models/gearwing.glb',
  './models/glimmerbats.glb', './models/thornspire.glb', './models/princess.glb', './models/king.glb'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true })));
});
