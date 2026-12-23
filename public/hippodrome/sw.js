/* Hippodrome card — works without a signal once opened.
 * Scoped to /hippodrome/; it also keeps the odds file the side-bet costs come
 * from (/table/advisor.js). Network first, the saved copy when there is no
 * signal or the network is slower than 3 seconds. */
var CACHE = 'bjf-hippo-v12';
var CORE = ['/practice-weights.js', '/practice-analysis2.js', '/hippodrome/entered-model.js', '/hippodrome/analysis2.css', '/hippodrome/analysis2.js', '/hippodrome/', '/hippodrome/style.css', '/hippodrome/card.js', '/hippodrome/figures.js', '/hippodrome/app.js', '/table/advisor.js',
  '/hippodrome/manifest.webmanifest', '/hippodrome/icon-192.png', '/hippodrome/icon-512.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('bjf-hippo-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/hippodrome/') !== 0 && url.pathname !== '/table/advisor.js' && url.pathname !== '/practice-weights.js' && url.pathname !== '/practice-analysis2.js') return;
  var key = req.mode === 'navigate' || url.pathname === '/hippodrome/index.html' ? '/hippodrome/' : url.pathname;
  var fromNet = fetch(req).then(function (res) {
    if (res && res.ok && !res.redirected) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return res;
  });
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    var finish = function (r) { if (!done && r) { done = true; resolve(r); } };
    var timer = setTimeout(function () { caches.match(key).then(finish); }, 3000);
    fromNet.then(function (r) { clearTimeout(timer); finish(r); }, function () {
      clearTimeout(timer);
      caches.match(key).then(function (r) { if (r) finish(r); else if (!done) { done = true; resolve(Response.error()); } });
    });
  }));
});
