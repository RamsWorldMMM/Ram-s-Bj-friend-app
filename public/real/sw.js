/* Real sessions — opens without a signal once loaded (the visits themselves are kept in localStorage).
 * Scoped to /real/; it also keeps the two chart files the hands are checked
 * against (/hippodrome/card.js, /mbs/rules.js). Network first, the saved copy when there is no
 * signal or the network is slower than 3 seconds. */
var CACHE = 'bjf-real-v1';
var CORE = ['/real/', '/real/style.css', '/real/app.js', '/hippodrome/card.js', '/mbs/rules.js', '/hippodrome/icon-192.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('bjf-real-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The page and the two chart files only; /api/ always goes to the network.
  if (url.pathname.indexOf('/real/') !== 0 && url.pathname !== '/hippodrome/card.js' && url.pathname !== '/mbs/rules.js') return;
  var key = req.mode === 'navigate' || url.pathname === '/real/index.html' ? '/real/' : url.pathname;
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
