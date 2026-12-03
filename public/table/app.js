/* Ram's BJ Friend — LIVE TABLE (proof of concept)
 *
 * A separate page from the practice game: its own shoe, its own storage
 * (localStorage 'bjfLiveTable.v1'), nothing sent to the server, nothing mixed
 * into his practice figures or accuracy. Assisted play is a different thing from
 * trained play and is kept apart on purpose.
 *
 * Flow: camera → three zone crops → card reader (vision.js) → tracker (one card
 * per corner, voted over frames) → this file adds it to the round and takes it out
 * of the shoe → advisor.js works out the best play / bet / side bets from what is
 * left → shown at once. Every card read is on screen and can be fixed in one tap,
 * because a misread card means wrong advice.
 */
(function () {
  'use strict';
  var A = window.BJFAdvisor;
  var KEY = 'bjfLiveTable.v1';
  var ZONES = ['D', 'B1', 'B2'];
  var LABEL = { D: 'Dealer', B1: 'Box 1', B2: 'Box 2' };
  var ACTION = { H: 'HIT', S: 'STAND', D: 'DOUBLE', P: 'SPLIT' };
  var ACTION_WORD = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split' };
  var SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var DEFAULT_RECTS = {
    D: { x: 0.30, y: 0.02, w: 0.40, h: 0.42 },
    B1: { x: 0.05, y: 0.47, w: 0.42, h: 0.50 },
    B2: { x: 0.53, y: 0.47, w: 0.42, h: 0.50 },
  };
  var ZONE_COLOUR = { D: '#f2c14e', B1: '#7fd0ff', B2: '#ff9eb3' };

  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------------ state

  function emptyRound() { return { D: [], B1: [], B2: [] }; }
  function fresh() {
    return { v: 1, settings: { unit: 100, maxUnits: 8, decks: 6 },
             rects: JSON.parse(JSON.stringify(DEFAULT_RECTS)),
             shoe: A.newShoe(6), round: emptyRound(), rounds: [] };
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.v === 1 && s.shoe && s.round) return s;
    } catch (e) { /* start clean */ }
    return fresh();
  }
  var st = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* a full phone: keep playing */ }
  }

  var tracker = new window.BJFTracker();
  var vision = null;
  var lastReads = {};
  var adjusting = false;
  var sideCache = { key: null, val: null };

  // ------------------------------------------------------------ the round

  function warn(text) {
    var w = $('warn');
    w.textContent = text || '';
    w.hidden = !text;
    if (text) { clearTimeout(warn.t); warn.t = setTimeout(function () { w.hidden = true; }, 6000); }
  }

  function addCard(zone, code, src) {
    if (!A.removeCard(st.shoe, code)) {
      warn('All ' + st.shoe.decks + ' ' + pretty(code) + ' are already counted — check the cards read.');
      return false;
    }
    st.round[zone].push({ code: code, src: src, t: Date.now() });
    if (src !== 'camera') tracker.claim(zone, code);
    save(); render();
    return true;
  }
  function removeAt(zone, i) {
    var c = st.round[zone][i];
    if (!c) return;
    A.returnCard(st.shoe, c.code);
    st.round[zone].splice(i, 1);
    tracker.forget(zone, c.code);
    save(); render();
  }
  function replaceAt(zone, i, code) {
    var c = st.round[zone][i];
    if (!c || c.code === code) return;
    if (!A.removeCard(st.shoe, code)) {
      warn('All ' + st.shoe.decks + ' ' + pretty(code) + ' are already counted.');
      return;
    }
    A.returnCard(st.shoe, c.code);
    tracker.forget(zone, c.code);
    tracker.claim(zone, code);
    st.round[zone][i] = { code: code, src: 'fixed', was: c.code, t: c.t };
    save(); render();
  }
  function roundHasCards() { return ZONES.some(function (z) { return st.round[z].length; }); }
  function closeRound() {
    if (roundHasCards()) {
      st.rounds.push({ at: Date.now(), cards: st.round });
      if (st.rounds.length > 300) st.rounds = st.rounds.slice(-300);
    }
    st.round = emptyRound();
    tracker.reset();
    save(); render();
  }
  function newShoe() {
    closeRound();
    st.shoe = A.newShoe(st.settings.decks);
    st.rounds.push({ at: Date.now(), newShoe: true });
    sideCache.key = null;
    save(); render();
  }

  // ------------------------------------------------------------- rendering

  function pretty(code) { return A.rankOf(code) + SUIT_SYM[A.suitOf(code)]; }
  function isRed(code) { var s = A.suitOf(code); return s === 'H' || s === 'D'; }
  function signed(x, dp) { var s = x.toFixed(dp); return (x > 0 ? '+' : '') + s; }
  function pct(x) { return signed(x * 100, 1) + '%'; }
  function money(n) { return '£' + Math.round(n).toLocaleString('en-GB'); }

  function renderShoe() {
    var c = A.counts(st.shoe), e = A.edge(st.shoe);
    $('shoe').innerHTML =
      cell('Cards left', c.cardsLeft + '<small style="font-size:12px;color:var(--muted)"> · ' + c.decksLeft.toFixed(1) + ' decks</small>') +
      cell('Running', '<span class="' + (c.running > 0 ? 'pos' : c.running < 0 ? 'neg' : '') + '">' + signed(c.running, 0) + '</span>') +
      cell('True count', '<span class="' + (c.trueCount > 0.5 ? 'pos' : c.trueCount < -0.5 ? 'neg' : '') + '">' + signed(c.trueCount, 1) + '</span>') +
      cell('Your edge', '<span class="' + (e > 0 ? 'pos' : 'neg') + '">' + pct(e) + '</span>');
    return e;
    function cell(i, b) { return '<div><i>' + i + '</i><b>' + b + '</b></div>'; }
  }

  function sideBets() {
    var key = st.shoe.seen + ':' + JSON.stringify(st.shoe.counts).length + ':' + hashCounts();
    if (sideCache.key !== key) { sideCache.key = key; sideCache.val = A.sideBets(st.shoe); }
    return sideCache.val;
  }
  function hashCounts() {
    var h = 0; A.CODES.forEach(function (c, i) { h = (h * 31 + st.shoe.counts[c] * (i + 1)) | 0; }); return h;
  }

  function renderAdvice(edge) {
    var box = $('advice'), html = '';
    var up = st.round.D[0] ? st.round.D[0].code : null;
    if (!roundHasCards()) {
      $('adviceTitle').textContent = 'Before the deal';
      var units = A.betUnits(edge, st.settings.maxUnits);
      var sb = sideBets();
      html += '<div class="hand best"><div class="head"><span class="lbl">Main bet</span>'
        + '<span class="note">edge ' + pct(edge) + '</span></div>'
        + '<div class="big">' + units + (units === 1 ? ' unit' : ' units') + ' · ' + money(units * st.settings.unit) + '</div>'
        + '<div class="note">' + (edge > 0.0025
            ? 'The shoe is in your favour: bet more while it lasts.'
            : 'The game is against you here: the minimum.') + '</div></div>';
      html += '<div class="sides">' + side('Pairs', sb.pairs) + side('Trilux', sb.trilux) + side('Trilux Super', sb.super) + '</div>';
      box.innerHTML = html;
      return;
    }
    $('adviceTitle').textContent = 'This round';
    if (st.round.D.length) {
      var dc = st.round.D.map(function (c) { return c.code; });
      var dt = A.handState(dc);
      html += '<div class="note">Dealer: <b>' + dc.map(pretty).join(' ') + '</b>'
        + (dc.length > 1 ? ' = ' + (dt.hard > 21 ? 'bust' : dt.total) : '') + '</div>';
    }
    ['B1', 'B2'].forEach(function (z) {
      var cards = st.round[z].map(function (c) { return c.code; });
      if (!cards.length) return;
      var hs = A.handState(cards);
      var head = '<div class="head"><span class="lbl">' + LABEL[z] + ' · ' + cards.map(pretty).join(' ')
        + '</span><span class="note">' + (hs.hard > 21 ? 'bust' : (hs.soft ? 'soft ' : '') + hs.total) + '</span></div>';
      if (cards.length < 2) { html += '<div class="hand">' + head + '<div class="note">Dealing…</div></div>'; return; }
      if (!up) { html += '<div class="hand">' + head + '<div class="note">Waiting for the dealer\'s card.</div></div>'; return; }
      var r = A.decide(st.shoe, cards, up);
      if (r.bust) { html += '<div class="hand">' + head + '<div class="act">BUST</div></div>'; return; }
      if (r.natural) { html += '<div class="hand best">' + head + '<div class="act S">BLACKJACK</div><div class="note">Paid 3:2 unless the dealer makes one too.</div></div>'; return; }
      if (hs.total >= 21 && cards.length > 2) { html += '<div class="hand">' + head + '<div class="act S">21</div></div>'; return; }
      var evs = Object.keys(r.evs).sort(function (a, b) { return r.evs[b] - r.evs[a]; }).map(function (a) {
        return '<span class="' + (a === r.best ? 'top' : '') + '">' + ACTION_WORD[a] + ' ' + signed(r.evs[a] * 100, 1) + '</span>';
      }).join('');
      var differs = r.basic && r.basic !== r.best && r.evs[r.basic] !== undefined;
      var gap = differs ? r.evs[r.best] - r.evs[r.basic] : 0;
      html += '<div class="hand best">' + head
        + '<div class="act ' + r.best + '">' + ACTION[r.best] + '</div>'
        + '<div class="evs">' + evs + '<span class="per">per £100 bet</span></div>'
        + (differs
            ? '<div class="flag">Your chart says ' + ACTION_WORD[r.basic] + '. This shoe favours ' + ACTION_WORD[r.best]
              + ' by ' + (gap * 100).toFixed(1) + ' per 100 staked.</div>'
            : '<div class="note">Same as your chart.</div>')
        + (cards.length > 2 && A.rankOf(cards[0]) === A.rankOf(cards[1])
            ? '<div class="note">Split hands are not tracked separately yet — after a split, fix the cards by hand.</div>' : '')
        + '</div>';
    });
    if (!html) html = '<div class="note">Dealing…</div>';
    box.innerHTML = html;

    function side(name, ev) {
      if (ev === null) return '';
      return '<div><span>' + name + '</span><span class="' + (ev > 0 ? 'pos' : 'neg') + '"><b>'
        + (ev > 0 ? 'Worth it' : 'Skip') + '</b> · ' + pct(ev) + '</span></div>';
    }
  }

  function renderZones() {
    $('zones').innerHTML = ZONES.map(function (z) {
      var cards = st.round[z];
      var chips = cards.map(function (c, i) {
        return '<button type="button" class="chip' + (isRed(c.code) ? ' red' : '') + (c.src !== 'camera' ? ' hand' : '')
          + '" data-zone="' + z + '" data-i="' + i + '" title="' + (c.src === 'camera' ? 'read by camera' : 'entered by hand') + '">'
          + pretty(c.code) + '</button>';
      }).join('');
      var tot = '';
      if (cards.length) {
        var hs = A.handState(cards.map(function (c) { return c.code; }));
        tot = '<span class="tot">' + (hs.hard > 21 ? 'bust' : (hs.soft ? 'soft ' : '') + hs.total) + '</span>';
      }
      return '<div class="zone"><b>' + LABEL[z] + '</b><div class="chips">' + chips
        + '<button type="button" class="chip add" data-zone="' + z + '" data-add="1">+ add</button>' + tot + '</div></div>';
    }).join('');
  }

  function render() {
    var e = renderShoe();
    renderAdvice(e);
    renderZones();
  }

  // ------------------------------------------------------------------- pad

  var pad = { zone: 'B1', index: null, suit: 'S' };
  function openPad(zone, index) {
    pad.zone = zone; pad.index = index;
    if (index !== null) pad.suit = A.suitOf(st.round[zone][index].code);
    $('padTitle').textContent = index === null ? 'Add a card' : 'Fix ' + pretty(st.round[zone][index].code) + ' — tap the right card';
    $('padRemove').hidden = index === null;
    drawPad();
    $('pad').hidden = false;
  }
  function drawPad() {
    $('padZones').innerHTML = ZONES.map(function (z) {
      return '<button type="button" class="k' + (z === pad.zone ? ' sel' : '') + '" data-pz="' + z + '"'
        + (pad.index !== null ? ' disabled' : '') + ' style="font-size:14px">' + LABEL[z] + '</button>';
    }).join('');
    $('padSuits').innerHTML = ['S', 'H', 'D', 'C'].map(function (s) {
      return '<button type="button" class="k' + (s === pad.suit ? ' sel' : '') + (s === 'H' || s === 'D' ? ' red' : '')
        + '" data-ps="' + s + '">' + SUIT_SYM[s] + '</button>';
    }).join('');
    $('padRanks').innerHTML = A.RANKS.map(function (r) {
      return '<button type="button" class="k' + (pad.suit === 'H' || pad.suit === 'D' ? ' red' : '') + '" data-pr="' + r + '">' + r + '</button>';
    }).join('');
  }
  $('pad').addEventListener('click', function (ev) {
    var t = ev.target.closest('button');
    if (!t) return;
    if (t.id === 'padClose') { $('pad').hidden = true; return; }
    if (t.id === 'padRemove') { removeAt(pad.zone, pad.index); $('pad').hidden = true; return; }
    if (t.dataset.pz) { pad.zone = t.dataset.pz; drawPad(); return; }
    if (t.dataset.ps) { pad.suit = t.dataset.ps; drawPad(); return; }
    if (t.dataset.pr) {
      var code = t.dataset.pr + pad.suit;
      if (pad.index === null) addCard(pad.zone, code, 'hand');
      else { replaceAt(pad.zone, pad.index, code); $('pad').hidden = true; }
    }
  });
  $('zones').addEventListener('click', function (ev) {
    var t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.add) openPad(t.dataset.zone, null);
    else openPad(t.dataset.zone, Number(t.dataset.i));
  });

  // ------------------------------------------------------------- controls

  $('nextRoundBtn').addEventListener('click', closeRound);
  $('newShoeBtn').addEventListener('click', function () {
    if (confirm('Start a new shoe? The count goes back to zero.')) newShoe();
  });
  $('settingsBtn').addEventListener('click', function () {
    $('setUnit').value = st.settings.unit; $('setMax').value = st.settings.maxUnits; $('setDecks').value = st.settings.decks;
    $('settings').showModal();
  });
  $('settings').addEventListener('close', function () {
    if ($('settings').returnValue !== 'save') return;
    st.settings.unit = Math.max(1, Number($('setUnit').value) || 100);
    st.settings.maxUnits = Math.max(1, Math.min(50, Number($('setMax').value) || 8));
    var decks = Math.max(1, Math.min(8, Number($('setDecks').value) || 6));
    var changed = decks !== st.settings.decks;
    st.settings.decks = decks;
    save();
    if (changed) newShoe(); else render();
  });

  // ---------------------------------------------------------------- camera

  var overlay = $('overlay'), og = overlay.getContext('2d');

  function sizeOverlay() {
    var r = overlay.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (overlay.width !== Math.round(r.width * dpr)) { overlay.width = Math.round(r.width * dpr); overlay.height = Math.round(r.height * dpr); }
  }
  function drawOverlay() {
    sizeOverlay();
    var W = overlay.width, H = overlay.height, dpr = window.devicePixelRatio || 1;
    og.clearRect(0, 0, W, H);
    var v = $('cam');
    if (!v.videoWidth && !adjusting) return;     // nothing to frame until the camera is on
    ZONES.forEach(function (z) {
      var r = st.rects[z];
      og.strokeStyle = ZONE_COLOUR[z]; og.lineWidth = (adjusting ? 3 : 1.5) * dpr;
      og.setLineDash(adjusting ? [] : [6 * dpr, 5 * dpr]);
      og.strokeRect(r.x * W, r.y * H, r.w * W, r.h * H);
      og.setLineDash([]);
      og.fillStyle = ZONE_COLOUR[z]; og.font = (12 * dpr) + 'px Inter,system-ui,sans-serif';
      og.fillText(LABEL[z], r.x * W + 6 * dpr, r.y * H + 15 * dpr);
      if (adjusting) og.fillRect((r.x + r.w) * W - 14 * dpr, (r.y + r.h) * H - 14 * dpr, 14 * dpr, 14 * dpr);
      if (!v.videoWidth) return;
      var sx = W / v.videoWidth, sy = H / v.videoHeight;
      (lastReads[z] || []).forEach(function (d) {
        og.strokeStyle = '#fff'; og.lineWidth = 2 * dpr;
        og.strokeRect((d.x - d.w / 2) * sx, (d.y - d.h / 2) * sy, d.w * sx, d.h * sy);
        og.fillStyle = 'rgba(0,0,0,.65)';
        var label = pretty(d.code);
        og.fillRect((d.x - d.w / 2) * sx, (d.y - d.h / 2) * sy - 16 * dpr, og.measureText(label).width + 8 * dpr, 16 * dpr);
        og.fillStyle = '#fff';
        og.fillText(label, (d.x - d.w / 2) * sx + 4 * dpr, (d.y - d.h / 2) * sy - 4 * dpr);
      });
    });
  }

  // Drag a zone to move it; drag its corner square to resize it.
  var drag = null;
  overlay.addEventListener('pointerdown', function (ev) {
    if (!adjusting) return;
    var b = overlay.getBoundingClientRect(), x = (ev.clientX - b.left) / b.width, y = (ev.clientY - b.top) / b.height;
    var hx = 22 / b.width, hy = 22 / b.height;
    for (var i = ZONES.length - 1; i >= 0; i--) {
      var z = ZONES[i], r = st.rects[z];
      if (Math.abs(x - (r.x + r.w)) < hx && Math.abs(y - (r.y + r.h)) < hy) { drag = { z: z, mode: 'size', x: x, y: y, r: Object.assign({}, r) }; break; }
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { drag = { z: z, mode: 'move', x: x, y: y, r: Object.assign({}, r) }; break; }
    }
    if (drag) overlay.setPointerCapture(ev.pointerId);
  });
  overlay.addEventListener('pointermove', function (ev) {
    if (!drag) return;
    var b = overlay.getBoundingClientRect(), x = (ev.clientX - b.left) / b.width, y = (ev.clientY - b.top) / b.height;
    var r = st.rects[drag.z], o = drag.r, dx = x - drag.x, dy = y - drag.y;
    if (drag.mode === 'move') {
      r.x = Math.min(1 - o.w, Math.max(0, o.x + dx)); r.y = Math.min(1 - o.h, Math.max(0, o.y + dy));
    } else {
      r.w = Math.min(1 - o.x, Math.max(0.08, o.w + dx)); r.h = Math.min(1 - o.y, Math.max(0.08, o.h + dy));
    }
    drawOverlay();
  });
  function endDrag() { if (drag) { drag = null; save(); } }
  overlay.addEventListener('pointerup', endDrag);
  overlay.addEventListener('pointercancel', endDrag);
  $('adjustBtn').addEventListener('click', function () {
    adjusting = !adjusting;
    $('adjustBtn').classList.toggle('on', adjusting);
    $('adjustBtn').textContent = adjusting ? 'Done adjusting' : 'Adjust zones';
    drawOverlay();
  });

  var wakeLock = null;
  async function startCamera() {
    $('camStart').disabled = true;
    $('loadBar').hidden = false;
    try {
      if (!vision) {
        vision = new window.BJFVision();
        $('camIdleText').textContent = 'Getting the card reader ready (first time only: about 60 MB)…';
        var backend = await vision.load(function (f) { $('loadFill').style.width = Math.round(f * 100) + '%'; });
        vision.backendLabel = backend === 'webgpu' ? 'GPU' : 'CPU' + (window.crossOriginIsolated ? ' (threads)' : '');
      }
      $('camIdleText').textContent = 'Starting the camera…';
      await vision.startCamera($('cam'));
      $('camIdle').hidden = true;
      $('camStop').hidden = false;
      try { wakeLock = navigator.wakeLock ? await navigator.wakeLock.request('screen') : null; } catch (e) { wakeLock = null; }
      vision.running = true;
      loop();
    } catch (err) {
      $('camIdleText').textContent = (err && err.name === 'NotAllowedError')
        ? 'Camera permission was refused. Allow the camera for this site, or enter cards with +.'
        : 'Could not start: ' + ((err && err.message) || err) + '. You can still enter cards with +.';
      $('camStart').disabled = false;
    } finally {
      $('loadBar').hidden = true;
    }
  }
  function stopCamera() {
    if (vision) vision.stopCamera();
    if (wakeLock) { try { wakeLock.release(); } catch (e) { /* gone */ } wakeLock = null; }
    lastReads = {};
    $('camIdle').hidden = false; $('camStart').disabled = false; $('camStop').hidden = true;
    $('camIdleText').textContent = 'Camera off.';
    $('camStatus').textContent = 'Camera off — you can still enter cards with +';
    drawOverlay();
  }
  $('camStart').addEventListener('click', startCamera);
  $('camStop').addEventListener('click', stopCamera);

  async function loop() {
    if (!vision || !vision.running) return;
    if (document.hidden) { setTimeout(loop, 300); return; }
    try {
      var reads = await vision.readTable(st.rects);
      Object.keys(reads).forEach(function (z) { lastReads[z] = reads[z]; });   // only the zones read
      // Slow phones get one fewer frame to agree on, so a card still lands in ~1 s.
      tracker.minSeen = vision.lastMs > 450 ? 2 : 3;
      var events = tracker.update(reads, performance.now());
      events.forEach(function (e) {
        if (e.type === 'card') addCard(e.zone, e.code, 'camera');
        else if (e.type === 'roundEnd') closeRound();
      });
      drawOverlay();
      // A phone that is struggling reads late, and a table cleared and re-dealt
      // between two slow reads can run two rounds together. Say so, plainly.
      var slow = vision.lastMs > 2000;
      $('camStatus').textContent = slow
        ? 'Reading slowly (' + (vision.lastMs / 1000).toFixed(1) + ' s a look) — cards may be late: check them, and tap Next round between rounds'
        : 'Reading ' + vision.fps.toFixed(1) + '×/s · ' + Math.round(vision.lastMs) + ' ms · ' + vision.backendLabel;
      $('camStatus').style.color = slow ? 'var(--warn)' : '';
    } catch (err) {
      $('camStatus').textContent = 'Reader error: ' + ((err && err.message) || err);
      await new Promise(function (r) { setTimeout(r, 1000); });
    }
    setTimeout(loop, 15);
  }

  // Test hook: lets the end-to-end test read state without poking at the DOM.
  window.BJF_LIVE = { state: function () { return st; }, tracker: tracker,
                      vision: function () { return vision; }, closeRound: closeRound };

  window.addEventListener('resize', drawOverlay);
  render();
  drawOverlay();
})();
