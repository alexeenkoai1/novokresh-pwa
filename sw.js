const scope = new URL(self.registration.scope);
const prefix = `pered-paroy:${scope.pathname}:`;
const cacheName = `${prefix}v5`;
const appFiles = [
  'index.html', 'app.css', 'platform.css', 'prep.css', 'recall.css', 'app.mjs', 'study.mjs', 'display.mjs', 'prep.mjs',
  'recall.mjs', 'recall-engine.mjs', 'telegram.mjs', 'icons.mjs', 'swipe.mjs', 'motion.mjs', 'manifest.webmanifest',
  'assets/manrope-500.woff2', 'assets/manrope-700.woff2', 'assets/manrope-800.woff2', 'assets/notebook.webp',
  'assets/icons/brand.svg', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png', 'assets/icons/apple-touch-180.png',
  'content/core.json', 'content/supplement.json', 'content/exam-plans.json', 'content/toolkit.json', 'content/recall.json',
];
const precached = new Set(appFiles.map(file => new URL(file, scope).href));
const entry = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    [...precached].map(url => new Request(url, { cache: 'reload' })),
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const navigation = event.request.mode === 'navigate' && url.origin === scope.origin && url.pathname === scope.pathname;
  if (!navigation && !precached.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const result = await cache.match(navigation ? entry : url.href);
    return result ?? fetch(event.request);
  })());
});
