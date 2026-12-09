// sw.js — Service worker: guarda la app en caché para que funcione sin conexión.
// ⚠️ Cada vez que cambies cualquier archivo, SUBE LA VERSIÓN (v14 → v15…).
const VERSION = 'v14';
const CACHE = `subredes-asir-${VERSION}`; // mismo prefijo que antes: así se borran las cachés viejas
const ARCHIVOS = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './calculo.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icono.svg',
  './icons/icono-48.png',
  './icons/icono-192.png',
  './icons/icono-512.png',
  './icons/icono-maskable-512.png',
  './icons/icono-apple-180.png',
  './fonts/ubuntu-latin-400-normal.woff2',
  './fonts/ubuntu-latin-400-italic.woff2',
  './fonts/ubuntu-latin-700-normal.woff2',
];

self.addEventListener('install', (e) => {
  // { cache: 'reload' }: pide los archivos al servidor, no copias viejas del navegador.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// Compatibilidad con la versión anterior, que pedía saltar la espera con un mensaje.
self.addEventListener('message', (e) => {
  if (e.data && e.data.tipo === 'SALTAR_ESPERA') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((k) => Promise.all(k.filter((c) => c.startsWith('subredes-asir-') && c !== CACHE).map((c) => caches.delete(c))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).catch(() =>
    (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
