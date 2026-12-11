/* Ram's BJ Friend — LIVE TABLE VISION
 *
 * Camera in, corner reads out. The model is lgd-cards-gen3 (YOLO11s, 52 classes,
 * AGPL-3.0, https://huggingface.co/sroot/lgd-cards-gen3): it finds the rank+suit
 * index in a card's corner. It runs here, on the phone, through ONNX Runtime Web
 * (MIT): WebGPU where the browser has it, otherwise WebAssembly on the CPU.
 * Nothing leaves the device.
 *
 * WHY ZONES. Corner indices are small. Shrinking a whole 1080p frame to the
 * model's 640 pixels made them too small to read (0 of 6 cards found in our
 * test); cropping just the dealer's spot and each box, and enlarging those, read
 * all 6 for less work. So each cycle runs the model on three crops. To find
 * where those are, it looks over the whole picture a tile at a time (sweepStep).
 *
 * OFFLINE. The model (38 MB, served in two parts: one asset may not exceed
 * 25 MiB) and the runtime are kept in the browser's Cache Storage after the
 * first visit, so a game with no signal still works.
 */
(function (root) {
  'use strict';

  var BASE = '/table/';
  var CACHE = 'bjf-live-v2';   // v2: the fine-tuned reader (a new name, so phones fetch it again)
  var PARTS = [BASE + 'model/cards-gen3.onnx.part1', BASE + 'model/cards-gen3.onnx.part2'];
  var WASM = BASE + 'vendor/ort-wasm-simd-threaded.asyncify.wasm';
  var CLASSES = ['10C', '10D', '10H', '10S', '2C', '2D', '2H', '2S', '3C', '3D', '3H', '3S',
    '4C', '4D', '4H', '4S', '5C', '5D', '5H', '5S', '6C', '6D', '6H', '6S', '7C', '7D', '7H', '7S',
    '8C', '8D', '8H', '8S', '9C', '9D', '9H', '9S', 'AC', 'AD', 'AH', 'AS', 'JC', 'JD', 'JH', 'JS',
    'KC', 'KD', 'KH', 'KS', 'QC', 'QD', 'QH', 'QS'];

  /* Bytes for a URL, from Cache Storage when we have them. onBytes(n) reports
     download progress. */
  async function cachedBytes(url, onBytes) {
    var cache = null;
    try { cache = 'caches' in root ? await root.caches.open(CACHE) : null; } catch (e) { cache = null; }
    if (cache) {
      try {
        var hit = await cache.match(url);
        if (hit) { var b = new Uint8Array(await hit.arrayBuffer()); if (onBytes) onBytes(b.length); return b; }
      } catch (e) { /* read it from the network */ }
    }
    var res = await fetch(url);
    if (!res.ok) throw new Error('Could not download ' + url + ' (' + res.status + ')');
    var chunks = [], got = 0, reader = res.body && res.body.getReader ? res.body.getReader() : null;
    var bytes;
    if (reader) {
      for (;;) {
        var step = await reader.read();
        if (step.done) break;
        chunks.push(step.value); got += step.value.length;
        if (onBytes) onBytes(step.value.length);
      }
      bytes = new Uint8Array(got);
      var at = 0;
      chunks.forEach(function (c) { bytes.set(c, at); at += c.length; });
    } else {
      bytes = new Uint8Array(await res.arrayBuffer());
      if (onBytes) onBytes(bytes.length);
    }
    if (cache) {
      try { await cache.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })); }
      catch (e) { /* storage full: it will download again next time */ }
    }
    return bytes;
  }

  function Vision() {
    this.session = null;
    this.backend = null;
    this.stream = null;
    this.video = null;
    this.running = false;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.target = 640;        // longest side of each zone crop, in model pixels
    this.conf = 0.5;          // minimum confidence for a read
    this.lastMs = 0;
    this.fps = 0;
  }

  /* Loads runtime and model. onProgress(fraction, text). */
  Vision.prototype.load = async function (onProgress) {
    var ort = root.ort;
    if (!ort) throw new Error('The card reader did not load.');
    var total = 38068102 + 25499390, done = 0;
    // An earlier reader saved under an older name: 60 MB the phone need not keep.
    try {
      if ('caches' in root) (await root.caches.keys()).forEach(function (k) {
        if (/^bjf-live-/.test(k) && k !== CACHE) root.caches.delete(k);
      });
    } catch (e) { /* not ours to worry about */ }
    var tick = function (n) { done += n; if (onProgress) onProgress(Math.min(1, done / total)); };

    ort.env.logLevel = 'error';         // its own warnings are not Ram's business
    ort.env.wasm.wasmPaths = BASE + 'vendor/';
    // Two threads: measured 736 ms a read on one, 445 on two, 480 on three and
    // 394 on six, on a busy 12-core machine. Two get most of the gain and leave
    // the phone's other cores to the camera and the screen; more threads than
    // free cores made reads stall for seconds.
    ort.env.wasm.numThreads = root.crossOriginIsolated && (navigator.hardwareConcurrency || 1) >= 4 ? 2 : 1;
    ort.env.wasm.wasmBinary = await cachedBytes(WASM, tick);

    var p1 = await cachedBytes(PARTS[0], tick);
    var p2 = await cachedBytes(PARTS[1], tick);
    var model = new Uint8Array(p1.length + p2.length);
    model.set(p1, 0); model.set(p2, p1.length);

    // The GPU when there really is one (navigator.gpu can exist with no adapter).
    var gpu = false;
    try { gpu = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch (e) { gpu = false; }
    // On the CPU, run the model in a background worker, so a tap on the screen
    // is never stuck behind a read. (The GPU path is already asynchronous.)
    if (!gpu) ort.env.wasm.proxy = true;
    var tries = gpu ? ['webgpu', 'wasm'] : ['wasm'];
    var lastErr = null;
    for (var i = 0; i < tries.length; i++) {
      try {
        // A runtime that cannot start its threads waits forever rather than
        // failing; say so instead of showing a progress bar that never moves.
        this.session = await Promise.race([
          ort.InferenceSession.create(model, { executionProviders: [tries[i]], graphOptimizationLevel: 'all' }),
          new Promise(function (_, no) {
            setTimeout(function () { no(new Error('the card reader took too long to start — reload the page')); }, 90000);
          }),
        ]);
        this.backend = tries[i];
        break;
      } catch (e) { lastErr = e; }
    }
    if (!this.session) throw lastErr || new Error('The card reader could not start.');
    this.inputName = this.session.inputNames[0];
    return this.backend;
  };

  Vision.prototype.startCamera = async function (video) {
    this.video = video;
    this.startedAt = Date.now();      // when frames start arriving (for timing)
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    video.srcObject = this.stream;
    video.setAttribute('playsinline', '');
    video.muted = true;
    await video.play();
    await new Promise(function (r) { if (video.videoWidth) r(); else video.onloadedmetadata = function () { r(); }; });
    return { width: video.videoWidth, height: video.videoHeight };
  };

  Vision.prototype.stopCamera = function () {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); });
    this.stream = null;
  };

  /* One zone: crop, enlarge, read. rect is {x,y,w,h} as fractions of the frame.
     Returns reads in frame pixels: {code, conf, x, y, w, h}. */
  Vision.prototype.readZone = async function (rect) {
    var v = this.video, vw = v.videoWidth, vh = v.videoHeight;
    var sx = Math.max(0, rect.x * vw), sy = Math.max(0, rect.y * vh);
    var sw = Math.min(vw - sx, rect.w * vw), sh = Math.min(vh - sy, rect.h * vh);
    if (sw < 8 || sh < 8) return [];
    var scale = this.target / Math.max(sw, sh);
    var dw = Math.round(sw * scale), dh = Math.round(sh * scale);
    var cw = Math.ceil(dw / 32) * 32, ch = Math.ceil(dh / 32) * 32;
    var c = this.canvas, g = this.ctx;
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    g.fillStyle = 'rgb(114,114,114)';
    g.fillRect(0, 0, cw, ch);
    g.drawImage(v, sx, sy, sw, sh, 0, 0, dw, dh);
    var px = g.getImageData(0, 0, cw, ch).data, n = cw * ch;
    var input = new Float32Array(3 * n);
    for (var i = 0, j = 0; i < n; i++, j += 4) {
      input[i] = px[j] / 255; input[n + i] = px[j + 1] / 255; input[2 * n + i] = px[j + 2] / 255;
    }
    var feeds = {};
    feeds[this.inputName] = new root.ort.Tensor('float32', input, [1, 3, ch, cw]);
    var out = await this.session.run(feeds);
    if (!this.firstReadAt) this.firstReadAt = Date.now();
    var t = out[Object.keys(out)[0]];
    var A = t.dims[2], d = t.data, nc = CLASSES.length, reads = [];
    for (var a = 0; a < A; a++) {
      var best = -1, bs = this.conf;
      for (var k = 0; k < nc; k++) { var s = d[(4 + k) * A + a]; if (s > bs) { bs = s; best = k; } }
      if (best < 0) continue;
      var cx = d[a], cy = d[A + a], bw = d[2 * A + a], bh = d[3 * A + a];
      if (cx > dw || cy > dh) continue;      // in the grey padding
      reads.push({ code: CLASSES[best], conf: bs,
                   x: sx + cx / scale, y: sy + cy / scale, w: bw / scale, h: bh / scale });
    }
    return nms(reads, 0.5);
  };

  /* A 24x16 grey thumbnail of a zone: enough to see that something moved. */
  Vision.prototype.thumb = function (rect) {
    var v = this.video, vw = v.videoWidth, vh = v.videoHeight;
    if (!this.tc) { this.tc = document.createElement('canvas'); this.tc.width = 24; this.tc.height = 16;
                    this.tg = this.tc.getContext('2d', { willReadFrequently: true }); }
    this.tg.drawImage(v, rect.x * vw, rect.y * vh, rect.w * vw, rect.h * vh, 0, 0, 24, 16);
    var px = this.tg.getImageData(0, 0, 24, 16).data, g = new Uint8Array(384);
    for (var i = 0; i < 384; i++) g[i] = (px[4 * i] * 3 + px[4 * i + 1] * 6 + px[4 * i + 2]) / 10;
    return g;
  };

  /* One cycle. Only zones whose picture changed since they were last read are
     read again (plus each zone at least every REREAD_MS, as a check): a still
     table costs almost nothing, and when a card lands the reader spends every
     cycle on that one zone, so the card is counted sooner. zones: {name: rect}.
     Returns reads for the zones read this cycle only. */
  var REREAD_MS = 1500, HOT_MS = 1500, STILL = 3;
  Vision.prototype.readTable = async function (zones) {
    var t0 = performance.now(), out = {}, now = Date.now();
    this.zoneState = this.zoneState || {};
    var names = Object.keys(zones), read = 0;
    for (var i = 0; i < names.length; i++) {
      var z = names[i], zs = this.zoneState[z] || (this.zoneState[z] = {});
      var th = this.thumb(zones[z]), diff = 0;
      if (zs.thumb) { for (var k = 0; k < th.length; k++) diff += Math.abs(th[k] - zs.thumb[k]); diff /= th.length; }
      zs.thumb = th;
      // Moved since the last look: read it every cycle until it has been still
      // for HOT_MS, so the tracker gets its few agreeing reads quickly.
      if (diff >= STILL || !zs.at) zs.changedAt = now;
      var hot = now - (zs.changedAt || 0) < HOT_MS;
      if (!hot && now - zs.at < REREAD_MS) continue;
      out[z] = await this.readZone(zones[z]);
      zs.at = now; read += 1;
    }
    if (!read) { await new Promise(function (r) { setTimeout(r, 60); }); return out; }
    this.lastMs = performance.now() - t0;
    this.fps = this.fps ? 0.8 * this.fps + 0.2 * (1000 / this.lastMs) : 1000 / this.lastMs;
    return out;
  };

  /* Looking for the table (see layout.js): the whole picture, one tile a call,
     so the zones keep being read in between. A tile is read when its picture
     changed since its last read, or SWEEP_MS after it; the latest reads of
     every tile are kept. Returns true when a tile was read. */
  var SWEEP_MS = 6000, SCENE = 30;    // SCENE: mean grey change of a tile's thumbnail that is a new picture, not a card dealt
  Vision.prototype.sweepStep = async function (tiles) {
    var sw = this.sweep || (this.sweep = { reads: [], state: [], next: 0 }), now = Date.now();
    for (var k = 0; k < tiles.length; k++) {
      var i = (sw.next + k) % tiles.length, ts = sw.state[i] || (sw.state[i] = {});
      var th = this.thumb(tiles[i]), diff = 0;
      if (ts.thumb) { for (var j = 0; j < th.length; j++) diff += Math.abs(th[j] - ts.thumb[j]); diff /= th.length; }
      if (ts.at && diff < STILL && now - ts.at < SWEEP_MS) continue;
      // A whole new picture here (the screen switched: game, results, betting):
      // the other tiles' reads are of the old one. Drop them and look again, so
      // two different screens are never taken together for one table.
      if (ts.thumb && diff >= SCENE) {
        sw.reads = [];
        sw.state.forEach(function (o, k) { if (k !== i) o.at = 0; });
      }
      sw.reads[i] = await this.readZone(tiles[i]);
      ts.thumb = th; ts.at = now; sw.next = i + 1;
      return true;
    }
    return false;
  };
  /* Every tile's latest reads as one picture (tiles overlap: one read a corner). */
  Vision.prototype.sweepReads = function () {
    var all = [];
    (this.sweep ? this.sweep.reads : []).forEach(function (r) { if (r) all = all.concat(r); });
    return nms(all, 0.3);
  };
  Vision.prototype.resetSweep = function () { this.sweep = null; };

  // One code per corner: overlapping boxes keep the most confident read.
  function nms(reads, iouMax) {
    reads.sort(function (a, b) { return b.conf - a.conf; });
    var kept = [];
    reads.forEach(function (r) {
      for (var i = 0; i < kept.length; i++) if (iou(r, kept[i]) > iouMax) return;
      kept.push(r);
    });
    return kept;
  }
  function iou(a, b) {
    var ax1 = a.x - a.w / 2, ay1 = a.y - a.h / 2, ax2 = a.x + a.w / 2, ay2 = a.y + a.h / 2;
    var bx1 = b.x - b.w / 2, by1 = b.y - b.h / 2, bx2 = b.x + b.w / 2, by2 = b.y + b.h / 2;
    var iw = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
    var ih = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
    var inter = iw * ih;
    return inter / (a.w * a.h + b.w * b.h - inter + 1e-9);
  }

  root.BJFVision = Vision;
})(window);
