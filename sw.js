// Primero la red (así llegan las actualizaciones) y, sin conexión, la copia guardada
const CACHE = 'vineta-v1';
const ARCHIVOS = [
  './', 'index.html', 'estilos.css', 'config.js', 'manifest.webmanifest',
  'js/util.js', 'js/db.js', 'js/zip.js', 'js/rar.js', 'js/importar.js', 'js/heroes.js','js/lector.js', 'js/demo.js', 'js/nube.js', 'js/app.js',
  'vendor/unrar/unrar.js', 'vendor/unrar/unrar-wasm.js',
  'iconos/icono-192.png', 'iconos/icono-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(claves => Promise.all(claves.filter(k => k.startsWith('vineta-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Google Drive va directo
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) {
        const copia = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copia));
      }
      return r;
    }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error())
  );
});
