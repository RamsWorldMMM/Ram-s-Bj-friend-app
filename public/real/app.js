/* Ram's BJ Friend — REAL SESSIONS (v1.4.30).
 *
 * After a casino visit Ram logs it here: the casino, date, hours, cash in and
 * out, boxes and usual bets, and any hands he remembers. Each hand is checked at
 * once against that casino's chart (Hippodrome: /hippodrome/card.js, the
 * practice game's own chart; MBS: /mbs/rules.js). Kept on the phone first
 * (localStorage 'bjfReal.v1'), so it works signed out and with no signal, and
 * sent to his account when it can be (PUT /api/real-sessions/:id). Practice
 * figures are never touched. "Analyse me" runs the lifetime analysis, which now
 * reads these visits beside his practice.
 */
(function () {
  'use strict';
  var H = window.BJFHippo, M = window.BJFMbs;
  var KEY = 'bjfReal.v1';
  var $ = function (id) { return document.getElementById(id); };
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  var NAMES = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split', R: 'Surrender' };
  var RESULTS = [['won', 'Won'], ['lost', 'Lost'], ['push', 'Push'], ['blackjack', 'Blackjack'], ['bust', 'Bust'], ['surrendered', 'Surrendered']];
  var CASINOS = {
    hippodrome: { name: 'Hippodrome', cur: '£', sides: [['pairs', 'Pairs'], ['trilux', 'TriLux'], ['super', 'Super3']] },
    mbs: { name: 'MBS', cur: 'S$', sides: [['pair', 'Pair'], ['lucky8', 'Lucky 8']] },
    other: { name: 'Other', cur: '', sides: [['side', 'Side bets']] },
  };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uuid() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function money(n, cur) { if (n == null || !isFinite(n)) return '—'; var a = Math.abs(n).toLocaleString('en-GB'); return (n < 0 ? '−' : n > 0 ? '+' : '') + (cur || '') + a; }

  // ------------------------------------------------------------ saved data
  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 1) return s; } catch (e) { /* fresh */ }
    return { v: 1, sessions: {}, pending: [], deleted: [] };
  }
  var D = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { /* storage off */ } }
  function list() {
    return Object.keys(D.sessions).map(function (k) { return D.sessions[k]; })
      .sort(function (a, b) { return String(b.played_on).localeCompare(String(a.played_on)) || String(b.updated_at).localeCompare(String(a.updated_at)); });
  }
  function touch(s) {
    s.updated_at = new Date().toISOString();
    D.sessions[s.id] = s;
    if (D.pending.indexOf(s.id) === -1) D.pending.push(s.id);
    save();
    sync();
  }

  // ------------------------------------------------------------------ sync
  var signedIn = null, syncing = false;
  function api(path, opts) {
    return fetch(path, Object.assign({ credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }, opts || {}))
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) { var e = new Error(b.error || ('HTTP ' + r.status)); e.status = r.status; throw e; } return b; }); });
  }
  function setStatus() {
    var n = D.pending.length + D.deleted.length;
    var el = $('status');
    if (signedIn === false) el.innerHTML = 'Not signed in: kept on this phone and sent when you sign in on the <a href="/">practice game</a>.';
    else if (signedIn === null) el.textContent = navigator.onLine === false ? 'No signal: kept on this phone and sent when the signal is back.' : 'Checking…';
    else el.textContent = n ? 'Saving to your account…' : 'Signed in as ' + signedIn + ' · everything saved to your account';
    el.className = 'status' + (n && signedIn ? ' busy' : '');
  }
  function sync() {
    if (syncing) return Promise.resolve();
    syncing = true;
    return api('/api/me').then(function (me) {
      signedIn = me && me.user ? me.user.username : null;
      setStatus();
      return api('/api/real-sessions').then(function (res) {
        (res.sessions || []).forEach(function (s) {
          var mine = D.sessions[s.id];
          if (D.deleted.indexOf(s.id) !== -1) return;
          if (!mine || String(s.updated_at) > String(mine.updated_at)) D.sessions[s.id] = s;
        });
        save();
        var jobs = D.pending.slice().map(function (id) {
          var s = D.sessions[id];
          if (!s) { D.pending = D.pending.filter(function (x) { return x !== id; }); return null; }
          return api('/api/real-sessions/' + id, { method: 'PUT', body: JSON.stringify(s) })
            .then(function () { D.pending = D.pending.filter(function (x) { return x !== id; }); });
        }).concat(D.deleted.slice().map(function (id) {
          return api('/api/real-sessions/' + id, { method: 'DELETE' })
            .then(function () { D.deleted = D.deleted.filter(function (x) { return x !== id; }); });
        }));
        return Promise.all(jobs.filter(Boolean));
      });
    }).catch(function (err) {
      if (err && err.status === 401) signedIn = false; else signedIn = null;
    }).then(function () {
      syncing = false; save(); setStatus();
      if (!editing) renderVisits();
    });
  }
  window.addEventListener('online', function () { sync(); });

  // ---------------------------------------------------------------- grading
  /** The chart's play for a remembered hand at this casino. */
  function grade(casino, ranks, up) {
    var cards = ranks.map(function (r) { return r + 'S'; }), upC = up + 'D', two = cards.length === 2;
    var pair = two && ranks[0] === ranks[1];
    if (casino === 'mbs') {
      var rec = M.recommend({ cards: cards, up: upC, canDouble: two, canSplit: pair, canSurrender: two && up !== 'A' });
      return { best: rec.action, situation: M.situation(cards, upC), why: M.explain(rec, cards, upC) };
    }
    var d = H.decide(cards, upC, { canDouble: two, canSplit: true });
    return { best: d.action, situation: H.label(cards, upC), why: d.note || '' };
  }

  // ----------------------------------------------------------------- visits
  var editing = null, draft = null;
  function renderVisits() {
    var el = $('tab-visits');
    if (editing) { renderEditor(); return; }
    var rows = list().map(function (s) {
      var c = CASINOS[s.casino] || CASINOS.other, net = s.cash_in != null && s.cash_out != null ? s.cash_out - s.cash_in : null;
      var right = (s.hands || []).filter(function (h) { return h.correct; }).length;
      return '<button type="button" class="visit" data-open="' + esc(s.id) + '"><span class="v-top"><b>' + esc(s.played_on) + '</b> · ' + esc(s.casino === 'other' ? (s.casino_name || 'Other') : c.name)
        + (s.hours ? ' · ' + s.hours + ' h' : '') + '</span><span class="v-net ' + (net > 0 ? 'up' : net < 0 ? 'down' : '') + '">' + money(net, c.cur || s.currency) + '</span>'
        + '<span class="v-sub">' + (s.hands || []).length + ' hands remembered' + ((s.hands || []).length ? ' · ' + right + ' as the chart says' : '') + (D.pending.indexOf(s.id) !== -1 ? ' · not sent yet' : '') + '</span></button>';
    }).join('');
    el.innerHTML = '<button type="button" class="primary wide" id="newVisit">+ Log a visit</button>'
      + (rows ? '<div class="visits">' + rows + '</div>' : '<p class="muted">No visits logged yet. After a session at the casino, log it here — even just the cash in and out and the hours.</p>');
  }

  function newDraft() {
    return { id: uuid(), casino: 'hippodrome', played_on: today(), hours: null, cash_in: null, cash_out: null, boxes: 2, main_bet: null,
      side_bets: {}, side_hits: '', notes: '', casino_name: '', hands: [], updated_at: new Date().toISOString() };
  }
  var hand = { cards: [], up: null, did: null, result: null, amount: '' };
  var lastGraded = null;

  function field(label, id, value, type, extra) {
    return '<label class="fld"><span>' + label + '</span><input id="' + id + '" type="' + (type || 'number') + '" inputmode="' + (type === 'text' || type === 'date' ? 'text' : 'decimal') + '" value="' + esc(value == null ? '' : value) + '"' + (extra || '') + '></label>';
  }
  function renderEditor() {
    var s = draft, c = CASINOS[s.casino];
    var seg = Object.keys(CASINOS).map(function (k) { return '<button type="button" class="seg' + (s.casino === k ? ' on' : '') + '" data-casino="' + k + '">' + CASINOS[k].name + '</button>'; }).join('');
    var sides = c.sides.map(function (x) { return field(x[1] + ' bet' + (c.cur ? ' (' + c.cur + ')' : ''), 'side-' + x[0], s.side_bets[x[0]]); }).join('');
    var pad = function (id) { return '<div class="pad">' + RANKS.map(function (r) { return '<button type="button" class="key" data-' + id + '="' + r + '">' + r + '</button>'; }).join('') + '</div>'; };
    var acts = ['H', 'S', 'D', 'P'].concat(s.casino === 'mbs' ? ['R'] : []).map(function (a) {
      return '<button type="button" class="chipb' + (hand.did === a ? ' on' : '') + '" data-did="' + a + '">' + NAMES[a] + '</button>';
    }).join('');
    var res = RESULTS.map(function (r) { return '<button type="button" class="chipb' + (hand.result === r[0] ? ' on' : '') + '" data-res="' + r[0] + '">' + r[1] + '</button>'; }).join('');
    var hands = (s.hands || []).map(function (h, i) {
      return '<li class="' + (h.correct ? 'ok' : 'bad') + '"><span>' + (h.correct ? '✓' : '✗') + ' ' + esc(h.situation) + ': you ' + esc(NAMES[h.did].toLowerCase())
        + (h.correct ? '' : ', chart says ' + esc(NAMES[h.best].toLowerCase())) + (h.result ? ' · ' + esc(h.result) : '') + (h.amount != null ? ' ' + esc(money(h.amount, c.cur)) : '') + '</span>'
        + '<button type="button" class="link danger" data-delhand="' + i + '">remove</button></li>';
    }).join('');
    var graded = lastGraded ? '<div class="feedback ' + (lastGraded.correct ? 'good' : 'bad') + '" id="handFeedback">'
      + (lastGraded.correct ? '✓ ' + esc(lastGraded.situation) + ': ' + NAMES[lastGraded.did] + ' is what the chart says.'
        : '✗ ' + esc(lastGraded.situation) + ': the chart says <b>' + NAMES[lastGraded.best] + '</b>, you ' + NAMES[lastGraded.did].toLowerCase() + '.'
          + (lastGraded.why ? '<div class="fb-why">' + esc(lastGraded.why) + '</div>' : '')) + '</div>' : '';
    $('tab-visits').innerHTML =
      '<div class="editor">'
      + '<div class="segs">' + seg + '</div>'
      + (s.casino === 'other' ? field('Casino name', 'casinoName', s.casino_name, 'text') : '')
      + '<div class="grid2">' + field('Date', 'playedOn', s.played_on, 'date') + field('Hours played', 'hours', s.hours, 'number', ' step="0.5"')
      + field('Cash in' + (c.cur ? ' (' + c.cur + ')' : ''), 'cashIn', s.cash_in) + field('Cash out' + (c.cur ? ' (' + c.cur + ')' : ''), 'cashOut', s.cash_out)
      + field('Boxes', 'boxes', s.boxes) + field('Usual main bet' + (c.cur ? ' (' + c.cur + ')' : ''), 'mainBet', s.main_bet) + sides + '</div>'
      + '<label class="fld"><span>Side-bet wins you remember</span><input id="sideHits" type="text" value="' + esc(s.side_hits) + '" placeholder="e.g. colour pair on £25, TriLux straight"></label>'
      + '<label class="fld"><span>Notes (how you felt, anything unusual)</span><textarea id="notes" rows="2">' + esc(s.notes) + '</textarea></label>'
      + '<h2>Hands you remember</h2>'
      + '<div class="hand-now">You: <b id="handCards">' + (hand.cards.length ? hand.cards.join(', ') : '—') + '</b> · Dealer: <b id="handUp">' + (hand.up || '—') + '</b>'
      + ' <button type="button" class="link" id="clearHand">clear</button></div>'
      + '<div class="pad-label">Your cards (in order; 10 for J, Q, K)</div>' + pad('card')
      + '<div class="pad-label">Dealer\'s first card</div>' + pad('up')
      + '<div class="pad-label">What you did</div><div class="chips">' + acts + '</div>'
      + '<div class="pad-label">How it ended (optional)</div><div class="chips">' + res + '</div>'
      + field('Won or lost on it (optional' + (c.cur ? ', ' + c.cur : '') + ')', 'handAmount', hand.amount)
      + '<button type="button" class="primary wide" id="addHand"' + (hand.cards.length >= 2 && hand.up && hand.did ? '' : ' disabled') + '>Add this hand</button>'
      + graded
      + (hands ? '<ul class="hands">' + hands + '</ul>' : '')
      + '<div class="ed-buttons"><button type="button" class="primary" id="doneVisit">Done</button>'
      + '<button type="button" class="link danger" id="deleteVisit">Delete this visit</button></div></div>';
  }
  function readForm() {
    var v = function (id) { var e = $(id); return e ? e.value : ''; };
    var n = function (id) { var x = v(id); return x === '' ? null : Number(x); };
    draft.played_on = v('playedOn') || draft.played_on;
    draft.hours = n('hours'); draft.cash_in = n('cashIn'); draft.cash_out = n('cashOut');
    draft.boxes = n('boxes'); draft.main_bet = n('mainBet');
    draft.side_hits = v('sideHits'); draft.notes = v('notes');
    if ($('casinoName')) draft.casino_name = v('casinoName');
    CASINOS[draft.casino].sides.forEach(function (x) { draft.side_bets[x[0]] = n('side-' + x[0]); });
    var a = v('handAmount'); hand.amount = a;
  }
  function addHand() {
    readForm();
    if (hand.cards.length < 2 || !hand.up || !hand.did) return;
    var g = grade(draft.casino, hand.cards, hand.up);
    var h = { cards: hand.cards.slice(), up: hand.up, did: hand.did, best: g.best, correct: hand.did === g.best,
      situation: g.situation, result: hand.result, amount: hand.amount === '' ? null : Number(hand.amount) };
    draft.hands.push(h);
    lastGraded = { correct: h.correct, situation: h.situation, did: h.did, best: h.best, why: h.correct ? '' : g.why };
    hand = { cards: [], up: null, did: null, result: null, amount: '' };
    touch(draft);
    renderEditor();
  }

  // ---------------------------------------------------------------- analyse
  function renderAnalyse(a, busy, err) {
    var el = $('tab-analyse');
    var head = '<p class="muted">Gemini reads every practice session and every logged visit, and compares you at the casino with you in practice.</p>'
      + '<button type="button" class="primary wide" id="analyseBtn"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Analysing…' : 'Analyse me') + '</button>';
    if (signedIn === false) head += '<p class="warn">Sign in on the <a href="/">practice game</a> first: the analysis reads your account.</p>';
    if (err) head += '<p class="warn">' + esc(err) + '</p>';
    var body = '';
    if (a) {
      var j = a.analysis_json || {};
      var part = function (t, x) { return x ? '<div class="ai-part"><h3>' + t + '</h3><p>' + esc(x) + '</p></div>' : ''; };
      body = '<div class="analysis" id="analysis"><p class="ai-sum"><b>' + esc(j.summary || '') + '</b></p>'
        + part('Where you are making mistakes', j.where_mistakes_happen)
        + part('Practice against the casino', j.practice_vs_real)
        + part('Your behaviour', j.behaviour)
        + ((j.side_bets_advice || []).length ? '<div class="ai-part"><h3>Can you raise your side bets?</h3>' + j.side_bets_advice.map(function (x) {
          return '<p><b>' + esc(x.product) + ': ' + esc(x.advice) + '.</b> ' + esc(x.reason) + '</p>'; }).join('') + '</div>' : '')
        + ((j.next_actions || []).length ? '<div class="ai-part"><h3>Next time</h3><ul>' + j.next_actions.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '')
        + '<p class="muted small">' + esc(a.created_at ? 'Analysed ' + a.created_at.replace('T', ' ').slice(0, 16) : '') + '</p></div>';
    }
    el.innerHTML = head + body;
  }
  var lastAnalysis = null;
  function analyse() {
    renderAnalyse(lastAnalysis, true);
    sync().then(function () {
      if (D.pending.length && signedIn) throw new Error('Some visits are not saved to your account yet — try again in a moment.');
      return api('/api/analyses/lifetime', { method: 'POST' });
    }).then(function (r) { lastAnalysis = r.analysis; renderAnalyse(lastAnalysis); })
      .catch(function (e) { renderAnalyse(lastAnalysis, false, e.status === 401 ? 'Sign in on the practice game first.' : e.message); });
  }
  function loadLatest() {
    api('/api/analyses/lifetime/latest').then(function (r) {
      if (r.analysis && r.analysis.status === 'complete') { lastAnalysis = r.analysis; }
      renderAnalyse(lastAnalysis);
    }).catch(function () { renderAnalyse(lastAnalysis); });
  }

  // ------------------------------------------------------------------- tabs
  function showTab(t) {
    ['visits', 'analyse'].forEach(function (x) {
      $('tab-' + x).hidden = x !== t;
      var b = document.querySelector('[data-tab="' + x + '"]');
      if (b) { b.classList.toggle('on', x === t); b.setAttribute('aria-selected', String(x === t)); }
    });
    if (t === 'visits') renderVisits(); else loadLatest();
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { if (editing) { readForm(); touch(draft); editing = null; } showTab(t.dataset.tab); return; }
    if (t.id === 'newVisit') { draft = newDraft(); editing = draft.id; lastGraded = null; hand = { cards: [], up: null, did: null, result: null, amount: '' }; renderEditor(); return; }
    if (t.dataset.open) { draft = JSON.parse(JSON.stringify(D.sessions[t.dataset.open])); editing = draft.id; lastGraded = null; renderEditor(); return; }
    if (!editing) { if (t.id === 'analyseBtn') analyse(); return; }
    if (t.dataset.casino) { readForm(); draft.casino = t.dataset.casino; hand.did = null; renderEditor(); return; }
    if (t.dataset.card) { readForm(); if (hand.cards.length < 8) hand.cards.push(t.dataset.card); renderEditor(); return; }
    if (t.dataset.up) { readForm(); hand.up = t.dataset.up; renderEditor(); return; }
    if (t.dataset.did) { readForm(); hand.did = t.dataset.did; renderEditor(); return; }
    if (t.dataset.res) { readForm(); hand.result = hand.result === t.dataset.res ? null : t.dataset.res; renderEditor(); return; }
    if (t.id === 'clearHand') { readForm(); hand = { cards: [], up: null, did: null, result: null, amount: '' }; renderEditor(); return; }
    if (t.id === 'addHand') { addHand(); return; }
    if (t.dataset.delhand) { readForm(); draft.hands.splice(Number(t.dataset.delhand), 1); lastGraded = null; touch(draft); renderEditor(); return; }
    if (t.id === 'doneVisit') { readForm(); touch(draft); editing = null; renderVisits(); return; }
    if (t.id === 'deleteVisit') {
      if (!confirm('Delete this visit?')) return;
      delete D.sessions[draft.id];
      D.pending = D.pending.filter(function (x) { return x !== draft.id; });
      if (D.deleted.indexOf(draft.id) === -1) D.deleted.push(draft.id);
      save(); editing = null; sync(); renderVisits(); return;
    }
  });
  // Typing in the form is saved when he leaves a field.
  document.addEventListener('change', function (e) {
    if (editing && e.target.closest('.editor') && e.target.id !== 'handAmount') { readForm(); touch(draft); }
  });

  setStatus();
  showTab('visits');
  sync();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/real/sw.js', { scope: '/real/' }).catch(function () {}); });
  }
  window.BJF_REAL = { data: function () { return D; }, sync: sync };   // for the tests
})();
