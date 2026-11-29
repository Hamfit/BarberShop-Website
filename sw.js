/* Chairside — offline shell.
 * The shop's wifi drops; the queue must not. Cache the app shell and serve it
 * from disk, refreshing in the background when the network is there.
 */
var CACHE = 'fadesociety-v6';
var SHELL = [
  './',
  './index.html',
  './styles.css?v=6',
  './logic.js?v=6',
  './store.js?v=6',
  './app.js?v=6',
  './vendor/qrcode.js?v=6',
  './manifest.webmanifest',
  './icon.svg',
  './assets/hero-shop.jpg',
  './assets/tools.jpg',
  './assets/barber-tunde.jpg',
  './assets/barber-segun.jpg',
  './assets/services/skin-fade.jpg',
  './assets/services/haircut.jpg',
  './assets/services/youth-cut.jpg',
  './assets/services/beard-trim.jpg',
  './assets/services/edge-up.jpg',
  './assets/services/hot-towel-shave.jpg',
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

function isAppCode(request, url) {
  if (request.destination === 'document' || request.destination === 'style' || request.destination === 'script') return true;
  return /\.(html|css|js)$/.test(url.pathname);
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /* The shell (HTML, CSS, JS) is network-first: a shop that reloads after a
     deploy must get the new layout, never a stale one from cache. */
  if (isAppCode(request, url)) {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return caches.match(request).then(function (cached) {
          return cached || caches.match('./index.html');
        });
      })
    );
    return;
  }

  /* Photos and fonts are immutable enough for cache-first. */
  event.respondWith(
    caches.match(request).then(function (cached) {
      return cached || fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      });
    })
  );
});
