/* Chairside — offline shell.
 * The shop's wifi drops; the queue must not. Cache the app shell and serve it
 * from disk, refreshing in the background when the network is there.
 */
var CACHE = 'fadesociety-v4';
var SHELL = [
  './',
  './index.html',
  './styles.css',
  './logic.js',
  './store.js',
  './app.js',
  './vendor/qrcode.js',
  './manifest.webmanifest',
  './icon.svg',
  './assets/hero-shop.jpg',
  './assets/tools.jpg',
  './assets/barber-tunde.jpg',
  './assets/barber-segun.jpg',
  './assets/fonts/Fraunces.woff2',
  './assets/fonts/Inter.woff2'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(function (cached) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return cached || caches.match('./index.html');
      });
      return cached || network;
    })
  );
});
