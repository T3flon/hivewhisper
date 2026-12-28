// Service Worker: macht die App offline nutzbar (am Bienenstand gibt es oft kein Netz).
// Strategie: App-Dateien strikt aus dem Versions-Cache liefern. Neue Dateien kommen nur
// gemeinsam mit einer neuen VERSION (bei jedem Deploy erhöhen, siehe README).
// Anfragen an den Server (/api/) gehen immer ins Netz.

const VERSION = 'imker-app-1.30.0';
const APP_CACHE = `${VERSION}-app`;

const DATEIEN = [
  './',
  './index.html',
  './manifest.webmanifest',
  './manifest.en.webmanifest',
  './ki-schema.json',
  './css/app.css',
  './js/ableger.js',
  './js/farbschema.js',
  './js/app.js',
  './js/beispieldaten.js',
  './js/charge.js',
  './js/db.js',
  './js/en.js',
  './js/englisch.js',
  './js/entwurf.js',
  './js/export.js',
  './js/formulare.js',
  './js/fotos.js',
  './js/haptik.js',
  './js/i18n.js',
  './js/inhalte.js',
  './js/kern.js',
  './js/ki.js',
  './js/logik.js',
  './js/nachbearbeiten.js',
  './js/nachricht.js',
  './js/qr.js',
  './js/rundgang.js',
  './js/scanner.js',
  './js/sprachbefehle.js',
  './js/sprache.js',
  './js/sprachdiktat.js',
  './js/sprachpanel.js',
  './js/sprachspeichern.js',
  './js/sync.js',
  './js/ui.js',
  './js/volkaktionen.js',
  './js/volkdaten.js',
  './js/volkneu.js',
  './js/android.js',
  './js/sprachwarte.js',
  './js/wanderung.js',
  './js/wetter.js',
  './js/vendor/qrcode-generator.js',
  './icons/icon.svg',
  './icons/biene.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './fonts/geist.css',
  './fonts/geist-latin.woff2',
  './fonts/geist-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(DATEIEN.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const namen = await caches.keys();
    await Promise.all(namen.filter((n) => n !== APP_CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'aktivieren') self.skipWaiting();
});

async function app(request) {
  const cache = await caches.open(APP_CACHE);
  const istSeite = request.mode === 'navigate';
  const schluessel = istSeite ? './index.html' : request;
  const treffer = await cache.match(schluessel, { ignoreSearch: istSeite });
  if (treffer) return treffer;
  try {
    const antwort = await fetch(request, { cache: 'no-cache' });
    if (antwort.ok && antwort.type === 'basic') cache.put(schluessel, antwort.clone());
    return antwort;
  } catch (err) {
    const notfall = await cache.match('./index.html');
    if (istSeite && notfall) return notfall;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;
  event.respondWith(app(request));
});
