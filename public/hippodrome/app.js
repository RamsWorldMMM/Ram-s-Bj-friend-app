/* Ram's BJ Friend — HIPPODROME CARD: the page.
 *
 * Lookup (tap your cards and the dealer's card: the play, at once), the full
 * chart, the side-bet paytables with what each costs per £100, and the rules to
 * check at the table. Nothing is stored and nothing is sent; it works signed out
 * and, once opened, with no signal (sw.js).
 */
(function () {
  'use strict';
  var H = window.BJFHippo, A = window.BJFAdvisor;
  var $ = function (id) { return document.getElementById(id); };
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  var TABS = ['lookup', 'chart', 'side', 'rules'];
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pounds(x) { return '£' + (Math.round(x * 100) / 100).toFixed(2); }

  // ------------------------------------------- saved to today's visit (v1.4.32)
  /* Every hand he looks up is kept in today's Hippodrome visit — the same visit
     Real sessions (/real/) shows, where he later adds Won/Lost. Same storage as
     that page (localStorage 'bjfReal.v1'), so it works signed out and with no
     signal; sent to his account when it can be. A hand that grows (a third card,
     another dealer card) updates its own entry; Clear starts the next one. */
  var RKEY = 'bjfReal.v1';
  var lookId = null, signedIn = null, pushTimer = null, savedCount = 0;
  function loadReal() {
    try { var s = JSON.parse(localStorage.getItem(RKEY) || 'null'); if (s && s.v === 1) return s; } catch (e) { /* fresh */ }
    return { v: 1, sessions: {}, pending: [], deleted: [] };
  }
  function saveReal(D) { try { localStorage.setItem(RKEY, JSON.stringify(D)); } catch (e) { /* storage off */ } }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function uid() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  /** The visit he is in: a Hippodrome visit with a look-up in the last six
   *  hours (a night that runs past midnight stays one visit), else today's,
   *  else a new one. */
  function currentVisit(D) {
    var now = Date.now(), best = null, all = Object.keys(D.sessions).map(function (k) { return D.sessions[k]; })
      .filter(function (s) { return s.casino === 'hippodrome' && D.deleted.indexOf(s.id) === -1; });
    all.forEach(function (s) {
      var l = (s.lookups || []), last = l.length ? Date.parse(l[l.length - 1].at) : 0;
      if (last && now - last < 6 * 3600e3 && (!best || last > best.last)) best = { s: s, last: last };
    });
    if (best) return best.s;
    var t = todayStr(), same = all.filter(function (s) { return s.played_on === t; })[0];
    if (same) return same;
    var v = { id: uid(), casino: 'hippodrome', played_on: t, net: null, hours: null, notes: '', casino_name: '',
      hands: [], lookups: [], updated_at: new Date().toISOString() };
    D.sessions[v.id] = v;
    return v;
  }
  function record(d) {
    var D = loadReal(), v = currentVisit(D);
    v.lookups = v.lookups || [];
    var entry = { cards: look.cards.slice(), up: look.up, answer: d.action,
      situation: H.label(look.cards.map(function (r) { return r + 'S'; }), look.up + 'S'), at: new Date().toISOString() };
    var i = -1;
    if (lookId) for (var k = 0; k < v.lookups.length; k++) if (v.lookups[k].id === lookId) i = k;
    if (i >= 0) { entry.id = lookId; entry.at = v.lookups[i].at; v.lookups[i] = entry; }
    else { entry.id = uid().slice(0, 10); lookId = entry.id; v.lookups.push(entry); }
    v.updated_at = new Date().toISOString();
    if (D.pending.indexOf(v.id) === -1) D.pending.push(v.id);
    saveReal(D);
    savedCount = v.lookups.length;
    push(v.id);
  }
  function push(id) {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      var s = loadReal().sessions[id];
      if (!s) return;
      fetch('/api/real-sessions/' + id, { method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) })
        .then(function (r) {
          if (r.ok) {
            signedIn = true;
            var D = loadReal(), now = D.sessions[id];
            if (now && now.updated_at === s.updated_at) { D.pending = D.pending.filter(function (x) { return x !== id; }); saveReal(D); }
          } else if (r.status === 401) signedIn = false;
          savedLine();
        })
        .catch(function () { savedLine(); });
    }, 1200);
  }
  function savedLine() {
    var el = $('savedLine');
    if (!el || !savedCount) return;
    var where = signedIn === false ? 'on this phone (sign in on the practice game to keep it in your account)'
      : signedIn ? 'in your account' : 'on this phone';
    el.innerHTML = 'Saved to today\'s Hippodrome visit · ' + savedCount + ' hand' + (savedCount === 1 ? '' : 's') + ' · ' + where
      + ' · <a href="/real/">add your result</a>';
  }
  window.addEventListener('online', function () {
    var D = loadReal();
    D.pending.forEach(function (id) { if (D.sessions[id] && D.sessions[id].casino === 'hippodrome') push(id); });
  });

  // ---------------------------------------------------------------- lookup
  // Cards are held as rank + a neutral suit: suits never change the play.
  var look = { cards: [], up: null, canDouble: true, canSplit: true };

  function keypad(id, label) {
    return '<div class="pad-label">' + label + '</div><div class="pad" id="' + id + '">'
      + RANKS.map(function (r) { return '<button type="button" class="key" data-' + id + '="' + r + '">' + r + '</button>'; }).join('')
      + '</div>';
  }
  function cardHTML(r) { return '<span class="card black"><b>' + esc(r) + '</b></span>'; }

  function renderLookup() {
    var cards = look.cards.map(function (r) { return r + 'S'; });
    var res = '';
    if (cards.length >= 2 && look.up) {
      var d = H.decide(cards, look.up + 'S', { canDouble: look.canDouble, canSplit: look.canSplit });
      res = '<div class="answer a-' + d.action + '" id="answer" role="status"><div class="answer-big">' + d.name + '</div>'
        + '<div class="answer-sit">' + esc(H.label(cards, look.up + 'S')) + '</div>'
        + (d.note ? '<div class="answer-note">' + esc(d.note) + '</div>' : '') + '</div>'
        + '<div class="saved-line" id="savedLine"></div>';
      record(d);
    } else {
      res = '<div class="answer empty" id="answer">' + (cards.length < 2 ? 'Tap your cards' : 'Tap the dealer\'s card') + '</div>';
    }
    var v = cards.length ? H.handValue(cards) : null;
    $('tab-lookup').innerHTML =
      '<div class="felt">'
      + '<div class="seat"><div class="seat-label">Dealer</div><div class="cards">' + (look.up ? cardHTML(look.up) : '<span class="slot">?</span>') + '</div></div>'
      + '<div class="seat"><div class="seat-label">You' + (v ? ' · ' + (v.soft ? 'soft ' : '') + v.total : '') + '</div><div class="cards">'
      + (cards.length ? look.cards.map(cardHTML).join('') : '<span class="slot">?</span><span class="slot">?</span>') + '</div></div>'
      + '</div>' + res
      + '<div class="opts"><label><input type="checkbox" id="optDouble"' + (look.canDouble ? ' checked' : '') + '> Double allowed</label>'
      + '<label><input type="checkbox" id="optSplit"' + (look.canSplit ? ' checked' : '') + '> Split allowed</label>'
      + '<button type="button" class="link" id="clearBtn">Clear</button></div>'
      + keypad('you', 'Your cards (tap each one; 10 for J, Q, K)')
      + keypad('dealer', 'Dealer\'s card')
      + '<p class="muted small">Double is only on your first two cards; after a third card the play is shown without it.</p>';
    savedLine();
  }
  function addCard(r) {
    if (look.cards.length >= 6 || (look.cards.length && H.handValue(look.cards.map(function (x) { return x + 'S'; })).total >= 21)) { look.cards = []; lookId = null; }
    look.cards.push(r);
    renderLookup();
  }

  // ----------------------------------------------------------------- chart
  function renderChart() {
    var C = H.CHART, ups = H.UPS;
    var head = '<tr><th></th>' + ups.map(function (u) { return '<th>' + u + '</th>'; }).join('') + '</tr>';
    var row = function (label, letters) {
      return '<tr><th>' + esc(label) + '</th>' + letters.split('').map(function (L) { return '<td class="c-' + L + '">' + L + '</td>'; }).join('') + '</tr>';
    };
    var hard = row('5–8', C.hard[8]);
    for (var t = 9; t <= 16; t++) hard += row(String(t), C.hard[t]);
    hard += row('17+', C.hard[17]);
    var soft = [['A,2', 13], ['A,3', 14], ['A,4', 15], ['A,5', 16], ['A,6', 17], ['A,7', 18], ['A,8', 19], ['A,9', 20]]
      .map(function (x) { return row(x[0], C.soft[x[1]]); }).join('');
    var many = row('Soft 17 or less', 'HHHHHHHHHH') + row('Soft 18', C.soft[18].replace(/D/g, 'S')) + row('Soft 19+', 'SSSSSSSSSS');
    var pairs = ['A,A', '10,10', '9,9', '8,8', '7,7', '6,6', '5,5', '4,4', '3,3', '2,2'].map(function (k) { return row(k, C.pairs[k]); }).join('');
    $('tab-chart').innerHTML =
      '<div class="legend"><span class="c-H">H Hit</span><span class="c-S">S Stand</span><span class="c-D">D Double</span><span class="c-P">P Split</span></div>'
      + '<h2>Hard totals</h2><table class="chart">' + head + hard + '</table>'
      + '<p class="note">After 3+ cards, D means Hit.</p>'
      + '<h2>Soft totals — first two cards</h2><table class="chart">' + head + soft + '</table>'
      + '<p class="note">If you cannot double: Hit, except soft 18 (A,7) and 19, Stand.</p>'
      + '<h2>Soft totals — 3 or more cards</h2><table class="chart">' + head + many + '</table>'
      + '<h2>Pairs</h2><table class="chart">' + head + pairs + '</table>'
      + '<p class="note">If the table will not split again, play the pair by its total.</p>'
      + '<h2>No-hole-card plays (a dealer blackjack takes doubles and splits)</h2><ul class="notes">'
      + '<li>11 v 10 or Ace: Hit, not Double.</li><li>8,8 v 10 or Ace: Hit, not Split.</li><li>A,A v Ace: Hit.</li></ul>'
      + '<h2>10-second memory strip</h2><ul class="notes strip">'
      + '<li><b>Hard:</b> 9 D3–6 · 10 D2–9 · 11 D2–9 · 12 S4–6 · 13–16 S2–6 · 17+ S</li>'
      + '<li><b>Soft:</b> A2/3 D5–6 · A4/5 D4–6 · A6 D3–6 · A7 D2–6, S7–8, H9–A · A8+ S</li>'
      + '<li><b>Soft 3+ cards:</b> 17 or less H · 18 S2–8, H9–A · 19+ S</li>'
      + '<li><b>Pairs:</b> AA split (not v A) · 88 split 2–9 · 99 split 2–6, 8–9 · 77 split 2–7 · 66 split 2–6 · 44 split 5–6 · 22/33 split 2–7 · 55 and 10s never</li></ul>'
      + '<p class="source">The same chart as your practice game, so what you practise is what this shows.</p>';
  }

  // ------------------------------------------------------------- side bets
  function renderSide() {
    var e = null, edge = null;
    try { var shoe = A.newShoe(6); e = A.sideBets(shoe); edge = A.edge(shoe); } catch (x) { e = null; }
    var table = function (rows) {
      return '<table class="list"><tr><th>Hand</th><th>Pays</th></tr>' + rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + r[1] + ' to 1</td></tr>'; }).join('') + '</table>';
    };
    var cost = function (name, v) {
      return v == null ? '' : '<p class="cost">On average every £100 on ' + name + ' loses <b>' + pounds(-v * 100) + '</b>.</p>';
    };
    $('tab-side').innerHTML =
      '<p class="muted">Settled on your first two cards (Pairs) or your two cards and the dealer\'s first card (TriLux, Super3). What you do with the hand afterwards does not change them.</p>'
      + '<h2>Pairs</h2>' + table(H.SIDE.pairs) + cost('Pairs', e && e.pairs)
      + '<h2>TriLux</h2>' + table(H.SIDE.trilux) + cost('TriLux', e && e.trilux)
      + '<p class="note">Your ChatGPT card says three of a kind pays 33 to 1; the practice game pays 30 to 1. Check the felt.</p>'
      + '<h2>TriLux Super3</h2>' + table(H.SIDE.super) + cost('Super3', e && e.super)
      + '<p class="note">Super3 can only be played with TriLux.</p>'
      + '<h2>Can you raise them?</h2><ul class="notes"><li><b>Not for profit.</b> All three lose money on average, and a good run is luck, not a reason to raise.'
      + (edge != null ? ' For comparison, the main bet played to the chart loses about ' + pounds(-edge * 100) + ' per £100.' : '') + '</li></ul>';
  }

  // ----------------------------------------------------------------- rules
  function renderRules() {
    $('tab-rules').innerHTML =
      '<h2>Check at the table</h2><ul class="notes">'
      + '<li><b>Dealer blackjack:</b> does it take your doubles and splits too (full loss)? This card assumes it does. If only your original bet is lost, the plays in "No-hole-card plays" change: tell Vijay.</li>'
      + '<li><b>Soft 17:</b> the dealer stands on it.</li>'
      + '<li><b>Splits:</b> how many times you may split again, and double after a split.</li>'
      + '<li><b>TriLux:</b> what three of a kind pays (30 or 33 to 1).</li>'
      + '<li><b>Your phone:</b> ask whether you may look at it at the table. If not, learn the memory strip.</li></ul>'
      + '<h2>The rules this card uses</h2><ul class="notes">'
      + '<li>6 decks. The dealer gets one card; the second comes after the players.</li>'
      + '<li>Blackjack pays 3 to 2; a split Ace and a 10 is 21, not blackjack.</li>'
      + '<li>Double on any first two cards, after a split too. One card to each split Ace.</li>'
      + '<li>No surrender. No insurance needed: never take it.</li></ul>'
      + '<h2>Your visit</h2><ul class="notes"><li>The Hippodrome lists itself as open 24 hours except Christmas Day (25 December).</li></ul>'
      + '<h2>Install</h2><p class="muted" id="installNote">' + installText() + '</p>';
  }

  // ------------------------------------------------------------------ tabs
  function showTab(t) {
    if (TABS.indexOf(t) === -1) t = 'lookup';
    TABS.forEach(function (x) {
      $('tab-' + x).hidden = x !== t;
      var b = document.querySelector('[data-tab="' + x + '"]');
      if (b) { b.classList.toggle('on', x === t); b.setAttribute('aria-selected', String(x === t)); }
    });
    if (t === 'lookup') renderLookup();
    if (t === 'chart') renderChart();
    if (t === 'side') renderSide();
    if (t === 'rules') renderRules();
  }

  var installEvent = null;
  function installText() {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return 'Installed: it opens on its own and works without a signal.';
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return 'On iPhone: tap Share, then "Add to Home Screen". It then works without a signal.';
    return 'Once opened here it works without a signal. To install: the browser menu, "Install app" or "Add to Home screen".';
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvent = e; var b = $('installBtn'); if (b) b.hidden = false; });

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { showTab(t.dataset.tab); return; }
    if (t.dataset.you) { addCard(t.dataset.you); return; }
    if (t.dataset.dealer) { look.up = t.dataset.dealer; renderLookup(); return; }
    if (t.id === 'clearBtn') { look.cards = []; look.up = null; lookId = null; renderLookup(); return; }
    if (t.id === 'installBtn' && installEvent) { installEvent.prompt(); installEvent = null; t.hidden = true; }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'optDouble') { look.canDouble = e.target.checked; renderLookup(); }
    if (e.target.id === 'optSplit') { look.canSplit = e.target.checked; renderLookup(); }
  });

  showTab('lookup');
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/hippodrome/sw.js', { scope: '/hippodrome/' }).catch(function () { /* offline is a bonus */ });
    });
  }
})();
