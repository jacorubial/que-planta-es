// Primero internet; si no hay, lo último guardado. Así "Mis plantas" abre sin conexión.
const CAJA = 'que-planta-es-8';
const ARCHIVOS = ['./', 'estilo.css', 'app.js', 'config.js', 'planta.svg', 'by-jaco.png', 'manifest.webmanifest', 'icono-180.png', 'icono-192.png', 'icono-512.png',
  'fuentes/atkinson-hyperlegible-latin-400-normal.woff2', 'fuentes/atkinson-hyperlegible-latin-700-normal.woff2'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CAJA).then((c) => c.addAll(ARCHIVOS))); });
// El dominio lo comparten otras apps: solo se borran las cajas de esta.
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('que-planta-es-') && k !== CAJA).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(CAJA).then((c) => c.put(e.request, copia))); }
    return r;
  }).catch(async () => (await (await caches.open(CAJA)).match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
