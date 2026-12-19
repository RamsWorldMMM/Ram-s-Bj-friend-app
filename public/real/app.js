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
    // Re-read first: the Hippodrome card may have added look-ups to this visit
    // since this page loaded, and they must not be written over.
    D = load();
    var stored = D.sessions[s.id];
    if (stored && (stored.lookups || []).length > (s.lookups || []).length) s.lookups = stored.lookups;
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
    D = load();   // the card writes here too
    return api('/api/me').then(function (me) {
      signedIn = me && me.user ? me.user.username : null;
      setStatus();
      return api('/api/real-sessions').then(function (res) {
        // Deleted on his account (from any phone): gone from this one too (v1.4.60).
        (res.deleted || []).forEach(function (id) {
          delete D.sessions[id];
          D.pending = D.pending.filter(function (x) { return x !== id; });
        });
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
            .then(function () { D.pending = D.pending.filter(function (x) { return x !== id; }); },
              function (err) {
                if (!err || err.status !== 410) throw err;
                delete D.sessions[id];             // deleted on his account: not brought back
                D.pending = D.pending.filter(function (x) { return x !== id; });
              });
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
  /* THE SIMPLE FORM (v1.4.31). Logging a visit asks one thing: how much he won
     or lost. The casino is the one he used last, the date is today; both can be
     changed with a tap. Hours, a note and the hands he remembers are optional,
     behind "Add details". */
  var editing = null, draft = null, showDetails = false, showDate = false, showHand = false;
  function netOf(s) {
    if (s.net != null) return s.net;
    return s.cash_in != null && s.cash_out != null ? s.cash_out - s.cash_in : null;
  }
  function niceDate(d) {
    if (d === today()) return 'Today';
    var x = new Date(d + 'T12:00:00');
    return isNaN(x) ? d : x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function renderVisits() {
    var el = $('tab-visits');
    if (editing) { renderEditor(); return; }
    D = load();
    var rows = list().map(function (s) {
      var c = CASINOS[s.casino] || CASINOS.other, net = netOf(s), n = (s.hands || []).length, lk = (s.lookups || []).length;
      var right = (s.hands || []).filter(function (h) { return h.correct; }).length;
      return '<button type="button" class="visit" data-open="' + esc(s.id) + '"><span class="v-top"><b>' + esc(niceDate(s.played_on)) + '</b> · ' + esc(s.casino === 'other' ? (s.casino_name || 'Other') : c.name)
        + (s.hours ? ' · ' + s.hours + ' h' : '') + '</span><span class="v-net ' + (net > 0 ? 'up' : net < 0 ? 'down' : '') + '">' + money(net, c.cur || s.currency) + '</span>'
        + '<span class="v-sub">' + (n ? n + ' hand' + (n === 1 ? '' : 's') + ' remembered · ' + right + ' as the chart says' : '') + (s.notes ? (n ? ' · ' : '') + esc(s.notes.slice(0, 60)) : '')
        + (lk ? ((n || s.notes) ? ' · ' : '') + lk + ' looked up on the card' : '')
        + (net == null ? ((n || s.notes || lk) ? ' · ' : '') + 'tap to add your result' : '')
        + (D.pending.indexOf(s.id) !== -1 ? ((n || s.notes || lk || net == null) ? ' · ' : '') + 'not sent yet' : '') + '</span></button>';
    }).join('');
    el.innerHTML = '<button type="button" class="primary wide" id="newVisit">+ Log a visit</button>'
      + (rows ? '<div class="visits">' + rows + '</div>' : '<p class="muted">No visits yet. After the casino, tap "Log a visit" and say how much you won or lost — that is all it needs.</p>');
  }

  function newDraft() {
    return { id: uuid(), casino: D.lastCasino || 'hippodrome', played_on: today(), net: null, hours: null, notes: '',
      casino_name: '', hands: [], updated_at: new Date().toISOString() };
  }
  var hand = { cards: [], up: null, did: null };
  var lastGraded = null;
  var sign = -1;   // won (+1) or lost (−1): set by the two buttons

  function renderEditor() {
    var s = draft, c = CASINOS[s.casino];
    var seg = Object.keys(CASINOS).map(function (k) { return '<button type="button" class="seg' + (s.casino === k ? ' on' : '') + '" data-casino="' + k + '">' + CASINOS[k].name + '</button>'; }).join('');
    var amt = s.net == null ? '' : Math.abs(s.net);
    var pad = function (id) { return '<div class="pad">' + RANKS.map(function (r) { return '<button type="button" class="key" data-' + id + '="' + r + '">' + r + '</button>'; }).join('') + '</div>'; };
    var acts = ['H', 'S', 'D', 'P'].concat(s.casino === 'mbs' ? ['R'] : []).map(function (a) {
      return '<button type="button" class="chipb' + (hand.did === a ? ' on' : '') + '" data-did="' + a + '">' + NAMES[a] + '</button>';
    }).join('');
    var hands = (s.hands || []).map(function (h, i) {
      return '<li class="' + (h.correct ? 'ok' : 'bad') + '"><span>' + (h.correct ? '✓' : '✗') + ' ' + esc(h.situation) + ': you ' + esc(NAMES[h.did].toLowerCase())
        + (h.correct ? '' : ', chart says ' + esc(NAMES[h.best].toLowerCase())) + '</span>'
        + '<button type="button" class="link danger" data-delhand="' + i + '">remove</button></li>';
    }).join('');
    var graded = lastGraded ? '<div class="feedback ' + (lastGraded.correct ? 'good' : 'bad') + '" id="handFeedback">'
      + (lastGraded.correct ? '✓ ' + esc(lastGraded.situation) + ': ' + NAMES[lastGraded.did] + ' is what the chart says.'
        : '✗ ' + esc(lastGraded.situation) + ': the chart says <b>' + NAMES[lastGraded.best] + '</b>, you ' + NAMES[lastGraded.did].toLowerCase() + '.'
          + (lastGraded.why ? '<div class="fb-why">' + esc(lastGraded.why) + '</div>' : '')) + '</div>' : '';
    var details = !showDetails
      ? '<button type="button" class="link" id="moreBtn">+ Add details (hours, a note, hands you remember)</button>'
      : '<div class="details">'
        + '<label class="fld"><span>Hours played (optional)</span><input id="hours" type="number" inputmode="decimal" step="0.5" value="' + esc(s.hours == null ? '' : s.hours) + '"></label>'
        + '<label class="fld"><span>Note (optional) — e.g. "played tired", "chased after a big loss"</span><textarea id="notes" rows="2">' + esc(s.notes) + '</textarea></label>'
        + (s.casino === 'other' ? '<label class="fld"><span>Casino name</span><input id="casinoName" type="text" value="' + esc(s.casino_name) + '"></label>' : '')
        + (!showHand && !hands
          ? '<button type="button" class="link" id="handBtn">+ Add a hand you remember</button>'
          : '<h2>Hands you remember</h2>'
            + '<div class="hand-now">You: <b id="handCards">' + (hand.cards.length ? hand.cards.join(', ') : '—') + '</b> · Dealer: <b id="handUp">' + (hand.up || '—') + '</b>'
            + ' <button type="button" class="link" id="clearHand">clear</button></div>'
            + '<div class="pad-label">Your cards</div>' + pad('card')
            + '<div class="pad-label">Dealer\'s card</div>' + pad('up')
            + '<div class="pad-label">What you did</div><div class="chips">' + acts + '</div>'
            + '<button type="button" class="primary wide" id="addHand"' + (hand.cards.length >= 2 && hand.up && hand.did ? '' : ' disabled') + '>Add this hand</button>'
            + graded + (hands ? '<ul class="hands">' + hands + '</ul>' : ''))
        + '</div>';
    $('tab-visits').innerHTML =
      '<div class="editor">'
      + '<div class="where">' + esc(niceDate(s.played_on)) + ' · <button type="button" class="link" id="dateBtn">change date</button></div>'
      + (showDate ? '<label class="fld"><span>Date</span><input id="playedOn" type="date" value="' + esc(s.played_on) + '"></label>' : '')
      + '<div class="segs">' + seg + '</div>'
      + '<div class="pad-label big">How did it go?</div>'
      + '<div class="wl"><button type="button" class="wlb' + (sign > 0 ? ' on won' : '') + '" data-sign="1">Won</button>'
      + '<button type="button" class="wlb' + (sign < 0 ? ' on lost' : '') + '" data-sign="-1">Lost</button></div>'
      + '<label class="fld amount"><span>Amount' + (c.cur ? ' (' + c.cur + ')' : '') + '</span><input id="netAmount" type="number" inputmode="decimal" min="0" value="' + esc(amt) + '" placeholder="0"></label>'
      + '<button type="button" class="primary wide" id="doneVisit">Save</button>'
      + ((s.lookups || []).length ? '<p class="muted small" id="lookupsLine">' + s.lookups.length + ' hand' + (s.lookups.length === 1 ? '' : 's')
        + ' looked up on the Hippodrome card during this visit — the analysis reads them.</p>' : '')
      + details
      + '<div class="ed-buttons"><button type="button" class="link" id="cancelVisit">Back</button>'
      + (D.sessions[s.id] ? '<button type="button" class="link danger" id="deleteVisit">Delete this visit</button>' : '') + '</div></div>';
  }
  function readForm() {
    var v = function (id) { var e = $(id); return e ? e.value : null; };
    if (v('playedOn')) draft.played_on = v('playedOn');
    var a = v('netAmount');
    if (a !== null) draft.net = a === '' ? null : sign * Math.abs(Number(a));
    if (v('hours') !== null) draft.hours = v('hours') === '' ? null : Number(v('hours'));
    if (v('notes') !== null) draft.notes = v('notes');
    if (v('casinoName') !== null) draft.casino_name = v('casinoName');
  }
  function addHand() {
    readForm();
    if (hand.cards.length < 2 || !hand.up || !hand.did) return;
    var g = grade(draft.casino, hand.cards, hand.up);
    var h = { cards: hand.cards.slice(), up: hand.up, did: hand.did, best: g.best, correct: hand.did === g.best, situation: g.situation };
    draft.hands.push(h);
    lastGraded = { correct: h.correct, situation: h.situation, did: h.did, best: h.best, why: h.correct ? '' : g.why };
    hand = { cards: [], up: null, did: null };
    if (D.sessions[draft.id]) touch(draft);
    renderEditor();
  }
  function openEditor(d) {
    draft = d; editing = d.id; lastGraded = null; hand = { cards: [], up: null, did: null };
    sign = d.net != null && d.net > 0 ? 1 : -1;
    showDate = false;
    showDetails = !!(d.hours || d.notes || (d.hands || []).length);
    showHand = false;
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
    if (t.dataset.tab) { editing = null; showTab(t.dataset.tab); return; }
    if (t.id === 'newVisit') { openEditor(newDraft()); return; }
    if (t.dataset.open) { openEditor(JSON.parse(JSON.stringify(D.sessions[t.dataset.open]))); return; }
    if (!editing) { if (t.id === 'analyseBtn') analyse(); return; }
    if (t.dataset.casino) { readForm(); draft.casino = t.dataset.casino; hand.did = null; renderEditor(); return; }
    if (t.dataset.sign) { readForm(); sign = Number(t.dataset.sign); if (draft.net != null) draft.net = sign * Math.abs(draft.net); renderEditor(); return; }
    if (t.id === 'dateBtn') { readForm(); showDate = !showDate; renderEditor(); return; }
    if (t.id === 'moreBtn') { readForm(); showDetails = true; renderEditor(); return; }
    if (t.id === 'handBtn') { readForm(); showHand = true; renderEditor(); return; }
    if (t.dataset.card) { readForm(); if (hand.cards.length < 8) hand.cards.push(t.dataset.card); renderEditor(); return; }
    if (t.dataset.up) { readForm(); hand.up = t.dataset.up; renderEditor(); return; }
    if (t.dataset.did) { readForm(); hand.did = t.dataset.did; renderEditor(); return; }
    if (t.id === 'clearHand') { readForm(); hand = { cards: [], up: null, did: null }; renderEditor(); return; }
    if (t.id === 'addHand') { addHand(); return; }
    if (t.dataset.delhand) { readForm(); draft.hands.splice(Number(t.dataset.delhand), 1); lastGraded = null; if (D.sessions[draft.id]) touch(draft); renderEditor(); return; }
    if (t.id === 'doneVisit') {
      readForm();
      // A result he changes here is his own: the Hippodrome card's tally no longer writes it (v1.4.49).
      var was = D.sessions[draft.id];
      if (draft.net_source === 'card' && (!was || was.net !== draft.net)) delete draft.net_source;
      if (draft.net == null && !(draft.hands || []).length && !draft.notes) { var a = $('netAmount'); if (a) a.focus(); return; }
      touch(draft);
      D.lastCasino = draft.casino; save();     // after touch, which re-reads the store
      editing = null; renderVisits(); return;
    }
    if (t.id === 'cancelVisit') { editing = null; renderVisits(); return; }
    if (t.id === 'deleteVisit') {
      if (!confirm('Delete this visit?')) return;
      delete D.sessions[draft.id];
      D.pending = D.pending.filter(function (x) { return x !== draft.id; });
      if (D.deleted.indexOf(draft.id) === -1) D.deleted.push(draft.id);
      save(); editing = null; sync(); renderVisits(); return;
    }
  });
  setStatus();
  showTab('visits');
  sync();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/real/sw.js', { scope: '/real/' }).catch(function () {}); });
  }
  window.BJF_REAL = { data: function () { return D; }, sync: sync };   // for the tests
})();
