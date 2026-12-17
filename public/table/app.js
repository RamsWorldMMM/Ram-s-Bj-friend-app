/* Ram's BJ Friend — LIVE TABLE
 *
 * The simulator's feedback, for a real game. A separate page from the practice
 * game: its own shoe, its own storage (localStorage 'bjfLiveTable.v1'), nothing
 * mixed into his practice figures or accuracy.
 *
 * Flow: camera → three zone crops → card reader (vision.js) → tracker (one card
 * per corner, voted over frames) → the card is added to the round and taken out
 * of the shoe → advisor.js works out the best play / bet / side bets from what is
 * left → shown at once. session.js reads his decisions back from the cards (a new
 * card = hit, the dealer drawing = stood) and grades each against the advice, so
 * the page keeps a running report: right moves, mistakes and what they cost, P/L.
 *
 * ONE DEVICE OR TWO. "Camera + screen" does everything on one phone. "Camera
 * only" + "Screen only" split it: the phone films and reads, and sends each card
 * through link.js to the screen (a laptop now, Ram's own phone later), which
 * keeps the shoe, the advice and the report. The screen owns the game; the
 * camera only reports cards.
 *
 * Every card read is shown and can be fixed in one tap: a misread card means
 * wrong advice and wrong grading, and the grading follows the fix.
 *
 * THE MOVE BAR. The move for each box is pinned to the top of every view in big
 * colours (as on his ready reckoner), so it is seen at a glance: on the screen,
 * on the camera phone too (the screen sends it back), in a pop-out window that
 * stays on top of other windows (desktop Chrome), and out loud if Voice is on.
 */
(function () {
  'use strict';
  var A = window.BJFAdvisor, S = window.BJFSession, L = window.BJFLink, LT = window.BJFLayout;
  var KEY = 'bjfLiveTable.v1';
  var ZONES = ['D', 'B1', 'B2'];
  var LABEL = { D: 'Dealer', B1: 'Box 1', B2: 'Box 2' };
  var ACTION = { H: 'HIT', S: 'STAND', D: 'DOUBLE', P: 'SPLIT' };
  var ACTION_WORD = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split' };
  var DID = { H: 'Hit', S: 'Stood', D: 'Doubled', P: 'Split', 'H?': 'Hit or doubled', 'S?': 'Stood (or had doubled)', 'P?': 'Hit or split' };
  var SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var DEFAULT_RECTS = {
    D: { x: 0.30, y: 0.02, w: 0.40, h: 0.42 },
    B1: { x: 0.05, y: 0.47, w: 0.42, h: 0.50 },
    B2: { x: 0.53, y: 0.47, w: 0.42, h: 0.50 },
  };
  var ZONE_COLOUR = { D: '#f2c14e', B1: '#7fd0ff', B2: '#ff9eb3' };

  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------------ state

  // marks: his "Doubled" / "Split" taps, in sequence with the cards (session.js).
  function emptyRound() { return { D: [], B1: [], B2: [], marks: [] }; }
  function fresh() {
    return { v: 1, settings: { unit: 100, maxUnits: 8, decks: 6, stake: 100 },
             rects: JSON.parse(JSON.stringify(DEFAULT_RECTS)),
             shoe: A.newShoe(6), round: emptyRound(), rounds: [] };
  }
  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
    if (!(s && s.v === 1 && s.shoe && s.round)) s = fresh();
    // Fields added after the first release.
    if (!s.settings.stake) s.settings.stake = s.settings.unit || 100;
    if (s.settings.autoZones === undefined) s.settings.autoZones = true;   // the camera finds the zones itself
    if (!s.seq) s.seq = Date.now();
    if (!s.role) s.role = 'both';
    if (!s.link) s.link = {};
    if (!s.link.myCode) s.link.myCode = L.newCode();
    if (!s.link.applied) s.link.applied = {};
    if (!s.session) s.session = { from: s.rounds.length, started: Date.now() };
    return s;
  }
  var st = load();
  // He has found it: the practice header's "Use app live" stops pulsing.
  try { localStorage.setItem('bjfLiveVisited', '1'); } catch (e) { /* no storage */ }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* a full phone: keep playing */ }
  }

  var tracker = new window.BJFTracker();
  if (st.settings.autoZones && st.autoPair) tracker.pair = st.autoPair;
  var vision = null;
  var link = null;
  var linkState = { open: false, peer: false, pending: 0 };
  var cameraStatus = '';          // the paired phone's reader status, on the screen
  var sent = [];                  // the camera's last cards sent, shown on the phone
  var lastReads = {};
  var searching = false;          // looking over the whole picture for the dealer and the boxes
  var lastFind = null;            // what the last look found: it must find the same twice
  var adjusting = false;
  var sideCache = { key: null, val: null };
  var moveModel = { phase: 'none' };  // what the move bar shows; on the camera phone, sent by the screen
  var movesEl = $('moves');           // held by reference: it moves into the pop-out window and back
  var shownMoves = {};                // box -> what its tile said, so a change can flash
  var spoken = {};                    // moves already said out loud
  var sentMoves = '';                 // the last bar sent to the camera phone
  var pipWin = null;

  // ------------------------------------------------- the tracker, local or remote

  /* On the screen the tracker is on the phone: corrections are sent to it. */
  function trackerSay(type, zone, code) {
    if (st.role === 'screen') { if (link) link.send({ type: type, zone: zone, code: code }); return; }
    if (type === 'claim') tracker.claim(zone, code);
    else if (type === 'forget') tracker.forget(zone, code);
    else if (type === 'reset') { tracker.reset(); startSearch(); }
  }

  // ------------------------------------------- the zones, found by the camera

  /* Look over the whole picture for the dealer and the boxes (layout.js): when
     the camera starts, and again after every round, so a phone moved between
     rounds is followed. */
  function startSearch() {
    if (!st.settings.autoZones) return;
    searching = true; lastFind = null;
    if (vision) vision.resetSweep();
  }
  /* The same table found twice running: use it. If that moves the zones while
     a round is being read, the camera reads the round again under them. */
  function adoptLayout(found) {
    searching = false; lastFind = null;
    usePair(found);
    var first = !st.autoFound, moved = !LT.same(st.rects, found.rects, 0.03);
    st.autoFound = true;
    if (!moved) { if (first) save(); return; }
    st.rects = found.rects;
    if (vision) vision.zoneState = {};
    lastReads = {};
    save();
    if (tracker.roundCards > 0) recount();
    drawOverlay();
  }
  /* How far apart a card's two corners are, measured on this table: the
     tracker then knows a misread far corner from a second card. */
  function usePair(found) {
    if (!found.pair) return;
    st.autoPair = found.pair; tracker.pair = found.pair;
  }
  /* The zones moved mid-round: what the camera read under the old ones is
     dropped, and it reads the table again. */
  function recount() {
    tracker.reset(); sent = [];
    if (st.role === 'camera') { if (link) link.sendReliable({ type: 'recount' }); renderPair(); }
    else dropCameraCards();
  }
  /* (Where the game is kept.) The camera's cards of this round come off: it is
     reading them again. Cards entered or corrected by hand stay, and the
     camera is told of them so it does not count them twice. */
  function dropCameraCards() {
    ZONES.forEach(function (z) {
      st.round[z] = st.round[z].filter(function (c) {
        if (c.src !== 'camera') return true;
        A.returnCard(st.shoe, c.code);
        return false;
      });
    });
    ZONES.forEach(function (z) { st.round[z].forEach(function (c) { trackerSay('claim', z, c.code); }); });
    save(); render();
  }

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
    st.round[zone].push({ code: code, src: src, t: Date.now(), seq: ++st.seq });
    if (src !== 'camera') trackerSay('claim', zone, code);
    save(); render();
    return true;
  }
  function removeAt(zone, i) {
    var c = st.round[zone][i];
    if (!c) return;
    A.returnCard(st.shoe, c.code);
    st.round[zone].splice(i, 1);
    trackerSay('forget', zone, c.code);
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
    trackerSay('forget', zone, c.code);
    trackerSay('claim', zone, code);
    st.round[zone][i] = { code: code, src: 'fixed', was: c.code, t: c.t, seq: c.seq };
    save(); render();
  }
  /* The camera corrects a card it counted: one corner was misread first, the
     card's other, upright corner says otherwise. The tracker knows already. */
  function fixCamera(zone, from, to) {
    var r = st.round[zone], i = r.length - 1;
    while (i >= 0 && !(r[i].code === from && r[i].src === 'camera')) i--;
    if (i < 0) { addCard(zone, to, 'camera'); return; }      // that card was removed by hand
    if (!A.removeCard(st.shoe, to)) {
      warn('All ' + st.shoe.decks + ' ' + pretty(to) + ' are already counted — check the cards read.');
      return;
    }
    A.returnCard(st.shoe, from);
    r[i] = { code: to, src: 'camera', was: from, t: r[i].t, seq: r[i].seq };
    save(); render();
  }
  function roundHasCards() { return ZONES.some(function (z) { return st.round[z].length; }); }

  /* fromCamera: the camera saw the table cleared (its tracker has reset itself). */
  function closeRound(fromCamera) {
    if (roundHasCards()) {
      var analysis = S.analyseRound(A, st.round, st.shoe, true);
      st.rounds.push({ n: st.rounds.length + 1, at: Date.now(), cards: st.round,
                       stake: st.settings.stake, analysis: slim(analysis) });
      if (st.rounds.length > 1000) {
        var drop = st.rounds.length - 1000;
        st.rounds = st.rounds.slice(drop);
        st.session.from = Math.max(0, st.session.from - drop);
      }
    }
    st.round = emptyRound();
    if (!fromCamera) trackerSay('reset');
    save(); render();
  }
  // What a stored round keeps: enough for the report, not the whole working.
  function slim(a) {
    return { results: a.results, decisions: a.decisions.map(function (d) {
      return { box: d.box, cards: d.cards, up: d.up, total: d.total, soft: d.soft, best: d.best,
               basic: d.basic, action: d.action, graded: d.graded, correct: d.correct, cost: d.cost,
               evs: d.evs };
    }) };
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
  function money(n) { return (n < 0 ? '−' : '') + '£' + Math.abs(Math.round(n)).toLocaleString('en-GB'); }
  function smoney(n) { return (n > 0 ? '+' : '') + money(n); }
  function handName(d) { return (d.soft ? 'soft ' : '') + d.total + ' vs ' + A.rankOf(d.up); }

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
    var key = st.shoe.seen + ':' + hashCounts();
    if (sideCache.key !== key) { sideCache.key = key; sideCache.val = A.sideBets(st.shoe); }
    return sideCache.val;
  }
  function hashCounts() {
    var h = 0; A.CODES.forEach(function (c, i) { h = (h * 31 + st.shoe.counts[c] * (i + 1)) | 0; }); return h;
  }

  /* "Doubled" / "Split": the moves the cards cannot show. Offered on a hand of
     two cards, and just after its next card (a tap a moment late still counts);
     a second tap undoes it. */
  function markOf(z) {
    var m = (st.round.marks || []).filter(function (x) { return x.box === z; });
    return m.length ? m[m.length - 1].action : null;
  }
  function markButtons(z, cards, an) {
    var on = markOf(z);
    var last = null;
    an.decisions.forEach(function (d) { if (d.box === z) last = d; });
    var justAfter = cards.length === 3 && last && last.cards.length === 2;
    var pair = cards.length >= 2 && A.rankOf(cards[0]) === A.rankOf(cards[1]);
    var canD = on === 'D' || (cards.length === 2 && an.pending[z]) || (justAfter && (last.action === 'H?' || last.action === 'H'));
    var canP = on === 'P' || (pair && ((cards.length === 2 && an.pending[z]) || (justAfter && (last.action === 'P?' || last.action === 'H'))));
    if (!canD && !canP) return '';
    var b = function (a, word) {
      return '<button type="button" class="btn small' + (on === a ? ' on' : '') + '" data-mark="' + z + ':' + a + '">'
        + (on === a ? '✓ ' + word + ' (undo)' : 'I ' + word.toLowerCase()) + '</button>';
    };
    return '<div class="marks">' + (canD ? b('D', 'Doubled') : '') + (canP ? b('P', 'Split') : '') + '</div>';
  }
  function toggleMark(z, action) {
    var marks = st.round.marks || (st.round.marks = []);
    var had = markOf(z) === action;
    st.round.marks = marks.filter(function (x) { return x.box !== z; });
    if (!had) st.round.marks.push({ box: z, action: action, t: Date.now(), seq: ++st.seq });
    save(); render();
  }

  function didLine(d) {
    if (!d.graded) return '<div class="did">· ' + DID[d.action] + ' on ' + handName(d) + ' — not graded: tap Doubled or Split if you did</div>';
    if (d.correct) return '<div class="did good">✓ ' + DID[d.action] + ' on ' + handName(d) + '</div>';
    return '<div class="did bad">✗ ' + DID[d.action] + ' on ' + handName(d) + ' — ' + ACTION_WORD[d.best]
      + ' was better (' + money(d.cost * st.settings.stake) + ' expected)</div>';
  }

  function lastRoundLine() {
    for (var i = st.rounds.length - 1; i >= st.session.from; i--) {
      var r = st.rounds[i];
      if (!r.analysis) continue;
      var parts = Object.keys(r.analysis.results || {}).map(function (b) {
        var x = r.analysis.results[b];
        return LABEL[b] + ' ' + (x.result === 'untracked' ? 'not followed (split?)' : x.result === 'unknown' ? '—'
          : x.result + (x.units ? ' ' + smoney(x.units * r.stake) : ''));
      });
      var bad = (r.analysis.decisions || []).filter(function (d) { return d.graded && !d.correct; });
      return '<div class="lastround"><b>Last round:</b> ' + (parts.join(' · ') || 'no hands')
        + (bad.length ? ' — <span class="neg">' + bad.length + ' mistake' + (bad.length > 1 ? 's' : '') + '</span>'
                      : (r.analysis.decisions || []).some(function (d) { return d.graded; }) ? ' — <span class="pos">every move right</span>' : '')
        + '</div>';
    }
    return '';
  }

  function renderAdvice(edge) {
    var box = $('advice'), html = '';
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
      html += lastRoundLine();
      box.innerHTML = html;
      moveModel = { phase: 'bet', rid: st.rounds.length,
                    bet: units + (units === 1 ? ' unit' : ' units') + ' · ' + money(units * st.settings.unit) };
      return;
    }
    $('adviceTitle').textContent = 'This round';
    var an = S.analyseRound(A, st.round, st.shoe, false);
    var up = an.hands.D[0];
    var mm = { phase: 'round', rid: st.rounds.length, dealer: up ? pretty(up) : '', boxes: [] };
    if (an.hands.D.length) {
      var dt = A.handState(an.hands.D);
      html += '<div class="note">Dealer: <b>' + an.hands.D.map(pretty).join(' ') + '</b>'
        + (an.hands.D.length > 1 ? ' = ' + (dt.hard > 21 ? 'bust' : dt.total) : '') + '</div>';
    }
    ['B1', 'B2'].forEach(function (z) {
      var cards = an.hands[z];
      if (!cards.length) return;
      var hs = A.handState(cards);
      var head = '<div class="head"><span class="lbl">' + LABEL[z] + ' · ' + cards.map(pretty).join(' ')
        + '</span><span class="note">' + (hs.hard > 21 ? 'bust' : (hs.soft ? 'soft ' : '') + hs.total) + '</span></div>';
      var log = an.decisions.filter(function (d) { return d.box === z; }).map(didLine).join('');
      var p = an.pending[z], body;
      var marked = markOf(z);
      if (an.untracked[z]) body = '<div class="note">' + (marked === 'P'
        ? 'Split — the two hands are not followed further this round; their cards still count.'
        : 'Split? This box is not followed further this round — its cards still count. Tap Split if you did.') + '</div>';
      else if (an.doubled[z] && cards.length === 2) body = '<div class="act D">DOUBLED</div><div class="note">One card to come.</div>';
      else if (p) {
        var evs = Object.keys(p.evs).sort(function (a, b) { return p.evs[b] - p.evs[a]; }).map(function (a) {
          return '<span class="' + (a === p.best ? 'top' : '') + '">' + ACTION_WORD[a] + ' ' + signed(p.evs[a] * 100, 1) + '</span>';
        }).join('');
        var differs = p.basic && p.basic !== p.best && p.evs[p.basic] !== undefined;
        var gap = differs ? p.evs[p.best] - p.evs[p.basic] : 0;
        body = '<div class="act ' + p.best + '">' + ACTION[p.best] + '</div>'
          + '<div class="evs">' + evs + '<span class="per">per £100 bet</span></div>'
          + (differs ? '<div class="flag">Your chart says ' + ACTION_WORD[p.basic] + '. This shoe favours ' + ACTION_WORD[p.best]
                       + ' by ' + (gap * 100).toFixed(1) + ' per £100.</div>' : '');
      }
      else if (hs.hard > 21) body = '<div class="act">BUST</div>';
      else if (cards.length === 2 && hs.total === 21) body = '<div class="act S">BLACKJACK</div>';
      else if (hs.total === 21) body = '<div class="act S">21</div>';
      else if (cards.length < 2) body = '<div class="note">Dealing…</div>';
      else if (!up) body = '<div class="note">Waiting for the dealer\'s card.</div>';
      else body = '<div class="note">Done — dealer to play.</div>';
      html += '<div class="hand' + (p ? ' best' : '') + '">' + head + body + markButtons(z, cards, an) + log + '</div>';
      mm.boxes.push(moveTile(z, cards, hs, p, an.untracked[z], up));
    });
    if (!html) html = '<div class="note">Dealing…</div>';
    box.innerHTML = html;
    moveModel = mm;

    function side(name, ev) {
      if (ev === null) return '';
      return '<div><span>' + name + '</span><span class="' + (ev > 0 ? 'pos' : 'neg') + '"><b>'
        + (ev > 0 ? 'Worth it' : 'Skip') + '</b> · ' + pct(ev) + '</span></div>';
    }
  }

  // ------------------------------------------------------------- the move bar

  function moveTile(z, cards, hs, p, untracked, up) {
    // Non-breaking spaces: on a narrow phone the label wraps only after "Box 1 ·".
    var hand = (hs.hard > 21 ? 'bust' : (hs.soft ? 'soft ' : '') + hs.total) + (up ? ' v ' + pretty(up) : '');
    var t = { z: z, cards: cards.join(' '), who: LABEL[z].replace(/ /g, '\u00a0') + '\u00a0· ' + hand.replace(/ /g, '\u00a0') };
    if (untracked) { t.state = 'done'; t.say = 'Not followed'; }
    else if (p) { t.state = 'act'; t.act = p.best; t.say = ACTION[p.best]; }
    else if (hs.hard > 21) { t.state = 'bust'; t.say = 'BUST'; }
    else if (cards.length === 2 && hs.total === 21) { t.state = 'bj'; t.say = 'BLACKJACK'; }
    else if (hs.total === 21) { t.state = 'done'; t.say = '21'; }
    else if (cards.length < 2) { t.state = 'wait'; t.say = 'Dealing…'; }
    else if (!up) { t.state = 'wait'; t.say = 'Dealer card…'; }
    else { t.state = 'done'; t.say = 'Done'; }
    return t;
  }

  function esc(x) {
    return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  /* A bar sent by the screen, kept to what a bar can say: another device wrote it. */
  function cleanMoves(m) {
    var STATES = { act: 1, wait: 1, done: 1, bust: 1, bj: 1 };
    if (!m || (m.phase !== 'bet' && m.phase !== 'round')) return { phase: 'none' };
    var out = { phase: m.phase, rid: Number(m.rid) || 0, bet: String(m.bet || '').slice(0, 40),
                dealer: String(m.dealer || '').slice(0, 4), boxes: [] };
    (Array.isArray(m.boxes) ? m.boxes : []).slice(0, 2).forEach(function (t) {
      if (!t || (t.z !== 'B1' && t.z !== 'B2') || !STATES[t.state]) return;
      if (t.state === 'act' && !ACTION[t.act]) return;
      out.boxes.push({ z: t.z, state: t.state, act: t.state === 'act' ? t.act : '',
                       say: t.state === 'act' ? ACTION[t.act] : String(t.say || '').slice(0, 16),
                       who: String(t.who || '').slice(0, 40), cards: String(t.cards || '').slice(0, 40) });
    });
    return out;
  }

  function renderMoves() {
    var m = moveModel, tiles;
    if (st.role === 'camera' && !linkState.peer) {
      tiles = [{ z: 'none', state: 'idle', who: 'Moves', say: link ? 'Waiting for the screen…' : 'Connect to the screen to see moves here' }];
    } else if (m.phase === 'round' && m.boxes.length) tiles = m.boxes;
    else if (m.phase === 'round') tiles = [{ z: 'D', state: 'wait', who: m.dealer ? 'Dealer · ' + m.dealer : 'Dealer', say: 'Dealing…' }];
    else if (m.phase === 'bet') tiles = [{ z: 'bet', state: 'idle', who: 'Next round · bet ' + m.bet, say: 'Waiting for the deal' }];
    else tiles = [{ z: 'none', state: 'idle', who: 'Moves', say: 'Waiting…' }];
    var next = {};
    movesEl.innerHTML = tiles.map(function (t) {
      var key = t.state + ':' + t.say + ':' + (t.cards || '');
      next[t.z] = key;
      var flash = t.state === 'act' && shownMoves[t.z] !== key;
      return '<div class="mv ' + (t.state === 'act' ? t.act : t.state) + (flash ? ' flash' : '') + '" data-box="' + esc(t.z) + '">'
        + '<div class="who">' + esc(t.who) + '</div><div class="say">' + esc(t.say) + '</div></div>';
    }).join('');
    shownMoves = next;
    if (m.phase === 'round') speakMoves(tiles, m.rid);
  }

  /* Every new move is said; when one is, anything still queued is dropped and
     the current move for each box is said, in box order ("Box 1, Hit. Box 2,
     Stand."), so what he hears is never stale and never cut short. */
  function speakMoves(tiles, rid) {
    if (!st.settings.voice || !window.speechSynthesis) return;
    if (Object.keys(spoken).length > 200) spoken = {};
    var acts = tiles.filter(function (t) { return t.state === 'act'; });
    var fresh = acts.some(function (t) { return !spoken[rid + ':' + t.z + ':' + t.cards + ':' + t.act]; });
    if (!fresh) return;
    acts.forEach(function (t) { spoken[rid + ':' + t.z + ':' + t.cards + ':' + t.act] = 1; });
    say(acts.map(function (t) { return LABEL[t.z] + ', ' + ACTION_WORD[t.act]; }).join('. ') + '.', true);
  }
  var voiceQueue = [];   // held until spoken: Chrome can drop an utterance nothing refers to
  function say(text, replace) {
    var sy = window.speechSynthesis;
    try {
      if (replace) { sy.cancel(); voiceQueue = []; }
      if (sy.paused) sy.resume();          // Chrome can leave speech paused after the tab was hidden
      var u = new SpeechSynthesisUtterance(text);
      u.rate = 1.1;
      u.onend = u.onerror = function () { voiceQueue = voiceQueue.filter(function (x) { return x !== u; }); };
      voiceQueue.push(u);
      sy.speak(u);
    } catch (e) { /* no voice on this device */ }
  }

  /* The screen sends its bar to the camera phone, whenever it changes. */
  function pushMoves(force) {
    if (st.role !== 'screen' || !link) return;
    var j = JSON.stringify(moveModel);
    if (!force && j === sentMoves) return;
    if (link.send({ type: 'moves', m: moveModel })) sentMoves = j;
  }

  function renderVoiceBtn() {
    var b = $('voiceBtn'), on = !!st.settings.voice;
    b.hidden = !window.speechSynthesis;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.innerHTML = '<span aria-hidden="true">' + (on ? '🔊' : '🔈') + '</span><span class="tx"> Voice ' + (on ? 'on' : 'off') + '</span>';
  }
  $('voiceBtn').addEventListener('click', function () {
    st.settings.voice = !st.settings.voice;
    save(); renderVoiceBtn();
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    if (st.settings.voice) { spoken = {}; say('Voice on'); renderMoves(); }
  });

  // Pop out: a small always-on-top window (Document Picture-in-Picture, desktop
  // Chrome), so the move stays in view over the game being played.
  var awayEl = document.createElement('div');
  awayEl.className = 'moves';
  awayEl.innerHTML = '<div class="away">The moves are in the pop-out window.</div>';
  $('popBtn').hidden = !('documentPictureInPicture' in window);
  $('popBtn').addEventListener('click', async function () {
    if (pipWin) { pipWin.close(); return; }
    try { pipWin = await window.documentPictureInPicture.requestWindow({ width: 480, height: 150 }); }
    catch (e) { warn('Could not open the pop-out window: ' + ((e && e.message) || e)); pipWin = null; return; }
    document.querySelectorAll('style').forEach(function (s) { pipWin.document.head.appendChild(s.cloneNode(true)); });
    pipWin.document.title = 'Next move — BJ Friend';
    pipWin.document.body.className = 'pip';
    $('moveBar').insertBefore(awayEl, movesEl);
    pipWin.document.body.appendChild(movesEl);
    $('popBtn').textContent = 'Close pop-out'; $('popBtn').classList.add('on');
    pipWin.addEventListener('pagehide', function () {
      $('moveBar').insertBefore(movesEl, awayEl);
      awayEl.remove();
      pipWin = null;
      $('popBtn').textContent = 'Pop out'; $('popBtn').classList.remove('on');
    });
  });

  function sessionSummary() {
    return S.summary(st.rounds.slice(st.session.from).filter(function (r) { return r.analysis; }), st.settings.stake);
  }

  function renderFeedback() {
    var s = sessionSummary();
    var acc = s.accuracy === null ? '—' : (s.correct === s.decisions ? '100' : (s.accuracy * 100).toFixed(1)) + '%';
    var html = '<div class="tiles">'
      + tile('Rounds', s.rounds)
      + tile('Right moves', acc + '<small style="font-size:12px;color:var(--muted)"> ' + s.correct + '/' + s.decisions + '</small>')
      + tile('P/L', '<span class="' + (s.pl > 0 ? 'pos' : s.pl < 0 ? 'neg' : '') + '">' + smoney(s.pl) + '</span>')
      + tile('Mistakes cost', s.cost ? '<span class="neg">' + money(s.cost) + '</span>' : '£0')
      + '</div>';
    html += '<div class="note" style="margin-top:8px">Hands: ' + s.won + ' won · ' + s.lost + ' lost · ' + s.push + ' pushed · '
      + s.blackjack + ' blackjack' + (s.blackjack === 1 ? '' : 's')
      + '. P/L at ' + money(st.settings.stake) + ' a box' + (s.approx || s.ungraded ? '; a double or split not tapped is not counted' : '') + '.'
      + (s.ungraded ? ' ' + s.ungraded + ' move' + (s.ungraded > 1 ? 's' : '') + ' not graded (a double or split not tapped).' : '') + '</div>';
    if (s.mistakes.length) {
      html += '<div class="mist">' + s.mistakes.slice(-8).reverse().map(function (m) {
        return '<div>Round ' + m.round + ' · ' + LABEL[m.box] + ' · ' + handName(m) + ': ' + DID[m.did].toLowerCase()
          + '; ' + ACTION_WORD[m.best] + ' was better (' + money(m.cost) + ')</div>';
      }).join('') + '</div>';
    }
    $('feedback').innerHTML = html;
    function tile(i, b) { return '<div><i>' + i + '</i><b>' + b + '</b></div>'; }
  }

  function report() {
    var s = sessionSummary();
    var lines = ["RAM'S BJ FRIEND — LIVE TABLE SESSION",
      'Started: ' + new Date(st.session.started).toLocaleString('en-GB'),
      'Rounds: ' + s.rounds + ' · Hands: ' + s.hands + ' (' + s.won + ' won, ' + s.lost + ' lost, ' + s.push + ' pushed, ' + s.blackjack + ' blackjacks)',
      'P/L at ' + money(st.settings.stake) + ' a box: ' + smoney(s.pl) + (s.approx ? ' (a double or split not tapped is not counted)' : ''),
      'Moves graded: ' + s.decisions + ' · right: ' + s.correct + (s.accuracy === null ? '' : ' (' + (s.accuracy * 100).toFixed(1) + '%)')
        + (s.ungraded ? ' · not graded (a double or split not tapped): ' + s.ungraded : ''),
      'Expected cost of mistakes: ' + money(s.cost),
      'Advice: best play for the exact cards left in the shoe (6 decks, ENHC, S17).',
      '', 'MISTAKES'];
    if (!s.mistakes.length) lines.push('None.');
    s.mistakes.forEach(function (m) {
      lines.push('Round ' + m.round + ', ' + LABEL[m.box] + ': ' + m.cards.join(' ') + ' (' + handName(m) + ') — '
        + DID[m.did].toLowerCase() + '; ' + ACTION_WORD[m.best] + ' was better (' + money(m.cost) + ')');
    });
    return lines.join('\n');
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
    if (st.role === 'camera') { renderPair(); renderMoves(); return; }
    var e = renderShoe();
    renderAdvice(e);
    renderMoves();
    pushMoves(false);
    renderZones();
    renderFeedback();
    renderPair();
  }

  // ------------------------------------------------------------- one or two devices

  function setRole(role) {
    st.role = role;
    document.body.classList.toggle('role-camera', role === 'camera');
    document.body.classList.toggle('role-screen', role === 'screen');
    document.querySelectorAll('#roles button').forEach(function (b) { b.classList.toggle('sel', b.dataset.role === role); });
    $('pairPanel').hidden = role === 'both';
    if (link) { link.stop(); link = null; }
    linkState = { open: false, peer: false, pending: 0 };
    if (role === 'camera') moveModel = { phase: 'none' };
    if (role === 'screen') connect(st.link.myCode);
    if (role === 'camera' && L.validCode(st.link.code)) connect(st.link.code);
    if (role === 'screen' && vision) stopCamera();
    save(); render(); drawOverlay();
  }

  function connect(code) {
    if (link) link.stop();
    link = new L.Link(code, st.role === 'camera' ? 'camera' : 'screen', {
      status: function (s) {
        var had = linkState.peer;
        linkState = s; renderPair();
        if (st.role === 'camera') renderMoves();
        if (s.peer && !had) pushMoves(true);       // a phone that has just joined gets the bar at once
      },
      message: onLinkMessage,
    });
  }

  function onLinkMessage(m) {
    if (st.role === 'screen') {
      if (m.type === 'status') { cameraStatus = String(m.text || '').slice(0, 120); renderPair(); return; }
      if (m.type !== 'card' && m.type !== 'fix' && m.type !== 'roundEnd' && m.type !== 'recount') return;
      // Each card exactly once: (src, id) counts up per phone page.
      var seen = st.link.applied[m.src] || 0;
      if (m.id <= seen) { link.send({ type: 'ack', src: m.src, id: seen }); return; }
      st.link.applied[m.src] = m.id;
      var keys = Object.keys(st.link.applied);
      if (keys.length > 20) delete st.link.applied[keys[0]];
      if (m.type === 'card' && ZONES.indexOf(m.zone) !== -1 && A.isCode(m.code)) addCard(m.zone, m.code, 'camera');
      else if (m.type === 'fix' && ZONES.indexOf(m.zone) !== -1 && A.isCode(m.from) && A.isCode(m.to)) fixCamera(m.zone, m.from, m.to);
      else if (m.type === 'roundEnd') closeRound(true);
      else if (m.type === 'recount') dropCameraCards();
      save();
      link.send({ type: 'ack', src: m.src, id: m.id });
      return;
    }
    if (st.role === 'camera') {
      if (m.type === 'moves') { moveModel = cleanMoves(m.m); renderMoves(); return; }
      if (m.type === 'claim') tracker.claim(m.zone, m.code);
      else if (m.type === 'forget') tracker.forget(m.zone, m.code);
      else if (m.type === 'reset') { tracker.reset(); sent = []; renderPair(); startSearch(); }
    }
  }

  function renderPair() {
    var p = $('pair');
    if (st.role === 'both') return;
    var dot = function (on, wait) { return '<span class="dot' + (on ? ' on' : wait ? ' wait' : '') + '"></span>'; };
    if (st.role === 'screen') {
      $('pairTitle').textContent = 'Pair with the phone';
      p.innerHTML = '<div class="code" id="pairCode">' + st.link.myCode + '</div>'
        + '<div class="note">On the phone that films the table: open this page, choose <b>Camera only</b>, and enter this code.</div>'
        + '<div>' + (linkState.peer ? dot(true) + '<b>Phone connected</b>' + (cameraStatus ? ' · ' + cameraStatus : '')
              : linkState.open ? dot(false, true) + 'Waiting for the phone…' : dot(false) + 'Connecting…') + '</div>'
        + '<div><button class="btn small" id="newCode" type="button">New code</button></div>';
      var nb = $('newCode');
      if (nb) nb.onclick = function () { st.link.myCode = L.newCode(); save(); connect(st.link.myCode); renderPair(); };
      return;
    }
    $('pairTitle').textContent = 'Send to the screen';
    var stateLine = !link ? dot(false) + 'Enter the code shown on the screen.'
      : linkState.peer ? dot(true) + '<b>Connected to the screen</b>' + (linkState.pending ? ' · ' + linkState.pending + ' to send' : '')
      : linkState.open ? dot(false, true) + 'The screen is not open yet' + (linkState.pending ? ' · ' + linkState.pending + ' cards waiting' : '')
      : dot(false) + 'Connecting…';
    var existing = $('pairInput');
    if (!existing) {
      p.innerHTML = '<div class="row"><input id="pairInput" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" />'
        + '<button class="btn primary" id="pairGo" type="button">Connect</button></div>'
        + '<div id="pairState"></div><div class="sent" id="sentList"></div>';
      $('pairInput').value = st.link.code || '';
      $('pairGo').onclick = function () {
        var c = $('pairInput').value.trim().toUpperCase();
        if (!L.validCode(c)) { $('pairState').innerHTML = dot(false) + '<span class="neg">That is not a 6-character code.</span>'; return; }
        st.link.code = c; save(); connect(c);
      };
    }
    $('pairState').innerHTML = stateLine;
    $('sentList').innerHTML = sent.slice(-10).map(function (s) {
      return '<span class="chip' + (isRed(s.code) ? ' red' : '') + '" title="' + LABEL[s.zone] + '">' + pretty(s.code) + '</span>';
    }).join('');
  }

  document.querySelectorAll('#roles button').forEach(function (b) {
    b.addEventListener('click', function () { if (b.dataset.role !== st.role) setRole(b.dataset.role); });
  });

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

  // "I doubled" / "I split" under a hand (markButtons).
  $('advice').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-mark]');
    if (!b) return;
    var parts = b.getAttribute('data-mark').split(':');
    if ((parts[0] === 'B1' || parts[0] === 'B2') && (parts[1] === 'D' || parts[1] === 'P')) toggleMark(parts[0], parts[1]);
  });

  $('nextRoundBtn').addEventListener('click', function () {
    if (st.role === 'camera') {
      // The screen owns the round: tell it, and start the tracker afresh here.
      tracker.reset(); sent = [];
      if (link) link.sendReliable({ type: 'roundEnd' });
      renderPair();
      return;
    }
    closeRound();
  });
  $('newShoeBtn').addEventListener('click', function () {
    if (confirm('Start a new shoe? The count goes back to zero.')) newShoe();
  });
  $('copyReport').addEventListener('click', async function () {
    var text = report();
    try { await navigator.clipboard.writeText(text); $('copyReport').textContent = 'Copied'; }
    catch (e) { window.prompt('Copy the report:', text); }
    setTimeout(function () { $('copyReport').textContent = 'Copy report'; }, 1500);
  });
  $('newSession').addEventListener('click', function () {
    if (!confirm('Start a new session? This report starts again from zero; earlier rounds are kept.')) return;
    closeRound();
    st.session = { from: st.rounds.length, started: Date.now() };
    save(); render();
  });
  $('settingsBtn').addEventListener('click', function () {
    $('setStake').value = st.settings.stake; $('setUnit').value = st.settings.unit;
    $('setMax').value = st.settings.maxUnits; $('setDecks').value = st.settings.decks;
    $('settings').showModal();
  });
  $('settings').addEventListener('close', function () {
    if ($('settings').returnValue !== 'save') return;
    st.settings.stake = Math.max(1, Number($('setStake').value) || 100);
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
    var sx = W / (v.videoWidth || 1), sy = H / (v.videoHeight || 1);
    og.font = (12 * dpr) + 'px Inter,system-ui,sans-serif';
    function drawRead(d) {
      og.strokeStyle = '#fff'; og.lineWidth = 2 * dpr;
      og.strokeRect((d.x - d.w / 2) * sx, (d.y - d.h / 2) * sy, d.w * sx, d.h * sy);
      og.fillStyle = 'rgba(0,0,0,.65)';
      var label = pretty(d.code);
      og.fillRect((d.x - d.w / 2) * sx, (d.y - d.h / 2) * sy - 16 * dpr, og.measureText(label).width + 8 * dpr, 16 * dpr);
      og.fillStyle = '#fff';
      og.fillText(label, (d.x - d.w / 2) * sx + 4 * dpr, (d.y - d.h / 2) * sy - 4 * dpr);
    }
    // Not found the table yet: no zones to show, only the cards seen so far.
    if (st.settings.autoZones && !st.autoFound && !adjusting) {
      if (vision && v.videoWidth) vision.sweepReads().forEach(drawRead);
      return;
    }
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
      (lastReads[z] || []).forEach(drawRead);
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
    if (drag) {
      overlay.setPointerCapture(ev.pointerId);
      if (st.settings.autoZones) { st.settings.autoZones = false; searching = false; tracker.pair = null; save(); renderAutoBtn(); }
    }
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
  function renderAutoBtn() {
    var b = $('autoBtn'), on = !!st.settings.autoZones;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.classList.toggle('on', on);
    b.textContent = on ? 'Auto zones: on' : 'Auto zones: off';
    b.title = on ? 'The camera finds the dealer and your boxes itself, every round'
                 : 'The zones stay where you put them (Adjust zones)';
  }
  $('autoBtn').addEventListener('click', function () {
    st.settings.autoZones = !st.settings.autoZones;
    if (st.settings.autoZones) { st.autoFound = false; startSearch(); } else { searching = false; tracker.pair = null; }
    save(); renderAutoBtn(); drawOverlay();
  });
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
      startSearch();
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

  var lastStatusSent = 0;
  async function loop() {
    if (!vision || !vision.running) return;
    if (document.hidden) { setTimeout(loop, 300); return; }
    try {
      // Until the camera has found the table, the zones are not read: a guessed
      // zone puts cards in the wrong box.
      var finding = st.settings.autoZones && !st.autoFound;
      var reads = finding ? {} : await vision.readTable(st.rects);
      Object.keys(reads).forEach(function (z) { lastReads[z] = reads[z]; });   // only the zones read
      // A card across two zones' border is read in both: it counts in the zone
      // holding its middle (the layout measured a card's size).
      var cv = $('cam');
      if (tracker.pair && cv.videoWidth) reads = LT.dropStraddlers(reads, lastReads, st.rects, cv.videoWidth, cv.videoHeight, tracker.pair);
      // Slow phones get one fewer frame to agree on, so a card still lands in ~1 s.
      tracker.minSeen = vision.lastMs > 450 ? 2 : 3;
      var events = tracker.update(reads, performance.now());
      events.forEach(function (e) {
        if (st.role === 'camera') {
          // The screen keeps the game: send it, reliably.
          if (e.type === 'card') { sent.push({ zone: e.zone, code: e.code }); if (sent.length > 30) sent.shift(); }
          if (e.type === 'fix') sent.forEach(function (c) { if (c.zone === e.zone && c.code === e.from) c.code = e.to; });
          if (link) link.sendReliable(e.type === 'card' ? { type: 'card', zone: e.zone, code: e.code }
            : e.type === 'fix' ? { type: 'fix', zone: e.zone, from: e.from, to: e.to } : { type: 'roundEnd' });
          renderPair();
        } else if (e.type === 'card') addCard(e.zone, e.code, 'camera');
        else if (e.type === 'fix') fixCamera(e.zone, e.from, e.to);
        else if (e.type === 'roundEnd') closeRound(true);
        if (e.type === 'roundEnd') startSearch();      // the next deal: is the table where it was?
      });
      if (searching) {
        var vv = $('cam'), fw = vv.videoWidth, fh = vv.videoHeight;
        var looked = !!fw && await vision.sweepStep(LT.tiles(fw, fh));
        // Nothing changed anywhere: wait a little, as readTable does.
        if (!looked && finding) await new Promise(function (r) { setTimeout(r, 60); });
        if (looked) {
          var found = LT.find(vision.sweepReads(), fw, fh);
          if (found) found.seen = lastFind && LT.same(found, lastFind, 0.03) ? lastFind.seen + 1 : 1;
          if (found && st.autoFound && LT.fits(st.rects, found)) { searching = false; lastFind = null; usePair(found); }   // still the same table
          // Two looks agree; a single box must hold longer: the second is often just being dealt.
          else if (found && found.seen >= (found.boxes === 2 ? 2 : 4)) adoptLayout(found);
          else lastFind = found;
        }
      }
      drawOverlay();
      // A phone that is struggling reads late, and a table cleared and re-dealt
      // between two slow reads can run two rounds together. Say so, plainly.
      var slow = !finding && vision.lastMs > 2000;
      var text = finding ? 'Looking for the dealer\'s card and your boxes — deal a round'
        : slow
        ? 'Reading slowly (' + (vision.lastMs / 1000).toFixed(1) + ' s a look) — cards may be late: check them, and tap Next round between rounds'
        : 'Reading ' + vision.fps.toFixed(1) + '×/s · ' + Math.round(vision.lastMs) + ' ms · ' + vision.backendLabel;
      $('camStatus').textContent = text;
      $('camStatus').style.color = slow ? 'var(--warn)' : '';
      if (st.role === 'camera' && link && Date.now() - lastStatusSent > 2000) {
        lastStatusSent = Date.now();
        link.send({ type: 'status', text: finding ? 'looking for the table' : slow ? 'reading slowly' : 'camera reading ' + vision.fps.toFixed(1) + '×/s' });
      }
    } catch (err) {
      $('camStatus').textContent = 'Reader error: ' + ((err && err.message) || err);
      await new Promise(function (r) { setTimeout(r, 1000); });
    }
    setTimeout(loop, 15);
  }

  // Test hook: lets the end-to-end tests read state without poking at the DOM.
  window.BJF_LIVE = { state: function () { return st; }, tracker: tracker,
                      vision: function () { return vision; }, closeRound: closeRound,
                      link: function () { return { state: linkState, outbox: link ? link.outbox.length : 0 }; },
                      summary: sessionSummary, report: report,
                      // For tests: a card entered by hand, as the pad does.
                      addCard: function (zone, code) { return addCard(zone, code, 'hand'); },
                      moves: function () { return moveModel; },
                      layout: function () { return { auto: st.settings.autoZones, found: !!st.autoFound, searching: searching, rects: st.rects }; } };

  window.addEventListener('resize', drawOverlay);
  renderVoiceBtn();
  renderAutoBtn();
  setRole(st.role);
})();
