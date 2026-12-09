/* =====================================================================
   sw.js — Service worker: guarda la app en caché para que funcione
   sin conexión.

   ⚠️ Cada vez que cambies cualquier archivo de la app, SUBE LA VERSIÓN
   (v1 → v2…). Así el navegador detecta el cambio, descarga la nueva
   versión y la app muestra "Nueva versión disponible → Recargar".
   ===================================================================== */
const VERSION = 'v13';
const CACHE = 'subredes-asir-' + VERSION;

const ARCHIVOS = [
  './',
  './index.html',
  './styles.css',
  './calculo.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icono-48.png',
  './icons/icono-192.png',
  './icons/icono-512.png',
  './icons/icono-apple-180.png'
];

// Instalación: descargar y guardar todos los archivos.
// { cache: 'reload' } obliga a pedirlos al servidor: sin esto el navegador podría
// reutilizar copias viejas (GitHub Pages deja guardar cada archivo 10 minutos).
self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(ARCHIVOS.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
  // No llamamos a skipWaiting() aquí: esperamos a que el usuario pulse "Recargar".
});

// El usuario ha pulsado "Recargar" en el aviso de nueva versión
self.addEventListener('message', (evento) => {
  if (evento.data && evento.data.tipo === 'SALTAR_ESPERA') self.skipWaiting();
});

// Activación: borrar cachés de versiones anteriores
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(
        claves.filter((c) => c.startsWith('subredes-asir-') && c !== CACHE).map((c) => caches.delete(c))
      ))
      .then(() => self.clients.claim())
  );
});

// Peticiones: primero la caché (funciona sin conexión); si no está, a la red
self.addEventListener('fetch', (evento) => {
  const req = evento.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  evento.respondWith(
    caches.match(req, { ignoreSearch: true }).then((enCache) => {
      if (enCache) return enCache;
      return fetch(req).catch(() => {
        // Sin conexión y sin caché: si era una página, devolvemos la portada
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
