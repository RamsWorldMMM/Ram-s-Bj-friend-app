/* MBS practice — works without a signal once loaded.
 *
 * Scoped to /mbs/ only: the practice game and the rest of the site are never
 * served from here. Network first, so a new version arrives as soon as there is
 * a signal; the saved copy when there is none, or when the network is slower
 * than 3 seconds (hotel wifi).
 */
var CACHE = 'bjf-mbs-v1';
var CORE = ['/mbs/', '/mbs/mbs.css', '/mbs/rules.js', '/mbs/drill.js', '/mbs/app.js',
  '/mbs/manifest.webmanifest', '/mbs/icon-192.png', '/mbs/icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('bjf-mbs-') === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf('/mbs/') !== 0) return;
  var key = req.mode === 'navigate' || url.pathname === '/mbs/index.html' ? '/mbs/' : url.pathname;

  var fromNet = fetch(req).then(function (res) {
    if (res && res.ok && !res.redirected) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(key, copy); });
    }
    return res;
  });
  var fromCache = function () { return caches.match(key); };
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    var finish = function (r) { if (!done && r) { done = true; resolve(r); } };
    var timer = setTimeout(function () { fromCache().then(finish); }, 3000);
    fromNet.then(function (r) { clearTimeout(timer); finish(r); }, function () {
      clearTimeout(timer);
      fromCache().then(function (r) { if (r) finish(r); else if (!done) { done = true; resolve(Response.error()); } });
    });
  }));
});
