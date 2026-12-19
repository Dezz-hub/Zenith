/* ==========================================================================
   Stockwise — service worker
   Makes the app installable and lets it open and run with no internet.

   Strategy
   - App files (this folder): served from the cache straight away, then
     refreshed in the background, so edits show up on the next launch.
   - SheetJS (Excel library on cdn.sheetjs.com): cache-first, saved on the
     first online visit so import/export also work offline.

   The app code is split into ES modules under js/ (entry: js/main.js); every
   module is listed in CORE_FILES. When you add or rename a module, add it
   there too. When you change sw.js itself, bump CACHE_VERSION. Open copies of the app
   then show a "New version available — Reload" banner.
   ========================================================================== */
'use strict';

const CACHE_VERSION = 'stockwise-v9';
const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

// Without these the app cannot start, so installation fails if one is missing.
const CORE_FILES = [
  './',
  './index.html',
  './js/backup.js',
  './js/cart.js',
  './js/constants.js',
  './js/dom.js',
  './js/events.js',
  './js/export.js',
  './js/import.js',
  './js/inventory.js',
  './js/main.js',
  './js/profit.js',
  './js/refunds.js',
  './js/pwa.js',
  './js/render.js',
  './js/sales.js',
  './js/scanner.js',
  './js/state.js',
  './js/ui.js',
  './js/utils.js',
];

// Nice to have offline; a missing one is logged but does not block install.
const OPTIONAL_FILES = [
  './styles2.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

const INDEX_URL = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(CORE_FILES);
    await Promise.all(OPTIONAL_FILES.map((url) =>
      cache.add(url).catch((err) => console.warn('[sw] could not cache', url, err))));
    await cacheXlsx(cache);
  })());
  // No skipWaiting() here: the page asks for it when the user clicks "Reload",
  // so a sale in progress is never interrupted by an update.
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('stockwise-') && k !== CACHE_VERSION)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (req.url === XLSX_URL) {
    event.respondWith(cacheFirst(req));
    return;
  }

  if (url.origin !== self.location.origin) return; // let the browser handle it

  if (req.mode === 'navigate') {
    event.respondWith(staleWhileRevalidate(event, INDEX_URL));
    return;
  }

  event.respondWith(staleWhileRevalidate(event));
});

/* ------------------------------------------------------------------------ */

/** Save SheetJS during install; it is fine if this fails (we retry later). */
async function cacheXlsx(cache) {
  try {
    // no-cors gives an opaque response: usable by a <script> tag, and storable.
    const res = await fetch(XLSX_URL, { mode: 'no-cors', cache: 'reload' });
    if (res.ok || res.type === 'opaque') await cache.put(XLSX_URL, res);
  } catch (err) {
    console.warn('[sw] could not cache SheetJS yet', err);
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE_VERSION);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') cache.put(req.url, res.clone());
    return res;
  } catch {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

/**
 * Answer from the cache immediately (fast, works offline) and update the
 * cached copy from the network in the background.
 * @param {FetchEvent} event
 * @param {string} [cacheKey] store/look up under this URL instead of the request URL
 */
async function staleWhileRevalidate(event, cacheKey) {
  const req = event.request;
  const cache = await caches.open(CACHE_VERSION);
  const key = cacheKey || req;
  const cached = await cache.match(key, { ignoreSearch: true });

  const network = fetch(req)
    .then((res) => {
      if (res && res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    })
    .catch(() => null);
  event.waitUntil(network); // keep the worker alive until the refresh finishes

  if (cached) return cached;
  const res = await network;
  if (res) return res;
  if (req.mode === 'navigate') {
    const shell = await cache.match(INDEX_URL);
    if (shell) return shell;
  }
  return new Response('Offline and not cached yet.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
