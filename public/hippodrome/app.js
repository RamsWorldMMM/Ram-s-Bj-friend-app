/* Ram's BJ Friend — HIPPODROME CARD: the page.
 *
 * Lookup (tap your cards and the dealer's card: the play, at once; one box or
 * several), the full chart, and the side-bet paytables with what each costs per
 * £100. (The Rules tab was ours, not Ram's: taken out in v1.4.42.) Every hand looked up is saved to
 * today's visit (below); it works signed out and, once opened, with no signal
 * (sw.js).
 */
(function () {
  'use strict';
  var H = window.BJFHippo, A = window.BJFAdvisor, F = window.BJFCardFigures;
  var $ = function (id) { return document.getElementById(id); };
  // J, Q and K have their own keys (v1.4.39): the play counts them as 10, but a
  // side bet does not (a K and a Q are not a pair).
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUITS = ['S', 'H', 'D', 'C'];
  var TABS = ['lookup', 'history', 'chart', 'side'];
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
     the dealer's draws) updates its own entry; Clear starts the next one. Each
     entry says which box it was (v1.4.33) and, once added, the dealer's cards. */
  var RKEY = 'bjfReal.v1';
  var signedIn = null, pushTimer = null, savedCount = 0;
  function loadReal() {
    try { var s = JSON.parse(localStorage.getItem(RKEY) || 'null'); if (s && s.v === 1) return s; } catch (e) { /* fresh */ }
    return { v: 1, sessions: {}, pending: [], deleted: [] };
  }
  function saveReal(D) { try { localStorage.setItem(RKEY, JSON.stringify(D)); } catch (e) { /* storage off */ } try { updateBadge(); } catch (e) { /* the badge only */ } }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function uid() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  /** The visit he is in: a Hippodrome visit with a look-up in the last six
   *  hours (a night that runs past midnight stays one visit), else today's,
   *  else a new one. */
  function findVisit(D) {
    var now = Date.now(), best = null, all = Object.keys(D.sessions).map(function (k) { return D.sessions[k]; })
      .filter(function (s) { return s.casino === 'hippodrome' && D.deleted.indexOf(s.id) === -1; });
    all.forEach(function (s) {
      var l = (s.lookups || []), last = l.length ? Date.parse(l[l.length - 1].at) : 0;
      if (last && now - last < 6 * 3600e3 && (!best || last > best.last)) best = { s: s, last: last };
    });
    if (best) return best.s;
    var t = todayStr();
    return all.filter(function (s) { return s.played_on === t; })[0] || null;
  }
  function currentVisit(D) {
    var found = findVisit(D);
    if (found) return found;
    var v = { id: uid(), casino: 'hippodrome', played_on: todayStr(), net: null, hours: null, notes: '', casino_name: '',
      hands: [], lookups: [], updated_at: new Date().toISOString() };
    D.sessions[v.id] = v;
    return v;
  }
  /** Saves every hand whose entry is new or changed, to the visit he is in:
   *  one entry per hand, which a hand that grows (a card, what he did, the
   *  dealer's draws) keeps updating. One write and one send for them all. */
  function recordAll() {
    if (!upCard()) return;
    var todo = [];
    look.boxes.forEach(function (b, i) {
      b.hands.forEach(function (h, j) {
        if (h.cards.length < 2) return;
        var steps = stepsOf(h), last = steps[steps.length - 1], o = outcome(h);
        // A hand that is over (or waiting for the card he took) is kept with
        // the last decision he made; one still open, with the play for it now.
        var src = (finished(h) || h.pending) && last ? last
          : { answer: playFor(h).action, situation: H.label(h.cards.map(suit), upCard() + 'S') };
        var entry = { cards: h.cards.slice(), up: upCard(), answer: src.answer, situation: src.situation, box: i + 1 };
        if (b.hands.length > 1) entry.hand = j + 1;
        if (h.split) entry.split = true;
        if (h.doubled) entry.doubled = true;
        // What he did (v1.4.35): each decision, with what the card said then.
        if (steps.length) entry.steps = steps.map(function (x) {
          var c = { cards: x.cards.slice(), answer: x.answer, did: x.did, situation: x.situation };
          if (x.ev_cost != null) c.ev_cost = x.ev_cost;
          if (x.implied) c.implied = true;               // stood: the dealer drew, so he had finished
          return c;
        });
        // Won, lost or push, in bets (v1.4.36): a double counts two, a blackjack 1½.
        if (o) { entry.result = o.r; entry.units = o.units; }
        // …and in £ with his main wager (v1.4.49): what tonight's total adds up.
        var m = stakeOf(i).main || 0;
        if (m) entry.stake = m;                  // his main bet on the hand (v1.4.51): what a mistake costs in £
        if (o && m) entry.money = Math.round(o.units * m * 100) / 100;
        // The dealer's draws, once he has them in (v1.4.34): what the round did.
        if (look.dealer.length > 1) entry.dealer = look.dealer.slice();
        // The round it belongs to, and the dealer's suits (v1.4.50): what History shows.
        if (look.roundId) entry.round = look.roundId;
        if (look.dealerSuits.some(Boolean)) entry.dealer_suits = look.dealerSuits.slice(0, look.dealer.length).map(function (x) { return x || ''; });
        // Suits, where he tapped them, and what the side bets paid (v1.4.39).
        if ((h.suits || []).some(Boolean)) entry.suits = h.suits.slice(0, h.cards.length).map(function (x) { return x || ''; });
        if (look.dealerSuits[0]) entry.up_suit = look.dealerSuits[0];
        var sb = j === 0 ? sideBets(b) : null;
        if (sb) {
          // Only the side bets he plays (v1.4.43).
          entry.side = {};
          if (sb.pairs) entry.side.pairs = sb.pairs.name;
          if (sb.trilux) entry.side.trilux = sb.trilux.name;
          // Settled at the Hippodrome's 33 to 1 (v1.4.109): older entries were 30.
          if (sb.trilux && sb.trilux.mult === 33) entry.triluxTrips = 33;
          if (sb.super3) entry.side.super3 = sb.super3.name;
          if (!Object.keys(entry.side).length) delete entry.side;
        }
        if (j === 0 && sb && Object.keys(sb).length) entry.side_money = sideNet(b);
        if (j === 0 && anyStake(i)) {
          var bx = stakeOf(i);
          entry.bet = {};
          ['main', 'pairs', 'trilux', 'super3'].forEach(function (k) { if (bx[k]) entry.bet[k] = bx[k]; });
        }
        var key = JSON.stringify(entry);
        if (h.saved !== key) todo.push({ h: h, entry: entry, key: key });
      });
    });
    if (!todo.length) return;
    // The visit that already holds this round (a round completed later, v1.4.112), else today's.
    var D = loadReal(), v = Object.values(D.sessions).find(function(session) {
      return session.casino === 'hippodrome' && !D.deleted.includes(session.id) &&
        (session.lookups || []).some(function(e){return e.round === look.roundId;});
    }) || currentVisit(D), now = new Date().toISOString();
    v.lookups = v.lookups || [];
    todo.forEach(function (t) {
      var entry = t.entry, k = -1;
      entry.at = now;
      // A hand back after a reload without its saved id (kept before v1.4.69): the entry it already has.
      if (!t.h.lookId) for (var q = 0; q < v.lookups.length; q++) {
        var x = v.lookups[q];
        if (x.round && x.round === entry.round && (x.box || 1) === entry.box && (x.hand || 1) === (entry.hand || 1)) { t.h.lookId = x.id; break; }
      }
      if (t.h.lookId) for (var j = 0; j < v.lookups.length; j++) if (v.lookups[j].id === t.h.lookId) k = j;
      if (k >= 0) { entry.id = t.h.lookId; entry.at = v.lookups[k].at; v.lookups[k] = entry; }
      else { entry.id = uid().slice(0, 10); t.h.lookId = entry.id; v.lookups.push(entry); }
      t.h.saved = t.key;
    });
    autoNet(v);
    v.updated_at = now;
    if (D.pending.indexOf(v.id) === -1) D.pending.push(v.id);
    saveReal(D);
    savedCount = v.lookups.length;
    push(v.id);
    return v;
  }
  /** Tonight in £: every saved hand of the visit that has a result and a main
   *  wager, plus the side bets settled. n: how many hands it covers. */
  function tallyOf(v) {
    var sum = 0, n = 0, left = 0;
    // A round whose cards no six-deck shoe can deal (eight 5♦) is left out (v1.4.69).
    (v ? F.rounds(v) : []).forEach(function (r) {
      if (r.problems.length) { left += 1; return; }
      r.hands.forEach(function (e) {
        if (e.money == null && e.side_money == null) return;
        n += 1;
        sum += (e.money || 0) + (e.side_money || 0);
      });
    });
    return { sum: Math.round(sum * 100) / 100, n: n, left: left };
  }
  /* The visit's result is the card's tally (v1.4.49), so Real sessions and the
     analysis have it without him typing it, unless he set one himself on Real
     sessions (no net_source): that one is his and is never overwritten. */
  function autoNet(v) {
    if (v.net != null && v.net_source !== 'card') return;
    var t = tallyOf(v);
    if (t.n) { v.net = t.sum; v.net_source = 'card'; }
    else if (v.net_source === 'card') { v.net = null; delete v.net_source; }   // its only rounds were left out
  }
  /* New shoe (v1.4.104, Ram: capture when the shoe changes): he taps it when the
     dealer shuffles. Only the time is kept (visit.shoe_marks), and a round is in
     Shoe 1 + the taps before it started, so his rounds can be grouped by shoe.
     Nothing about the cards: no count, no cards left, nothing that calls a shoe
     good or bad (decided 20 Dec: no shoe tracking at the table). */
  function shoeMarks(v) {
    return ((v && v.shoe_marks) || []).filter(function (t) { return !isNaN(Date.parse(t)); }).slice().sort();
  }
  function shoeOf(marks, at) {
    var t = Date.parse(at), n = 1;
    marks.forEach(function (m) { if (Date.parse(m) <= t) n += 1; });
    return n;
  }
  /** The shoe he is in now: its number, how many rounds it has, the marks. */
  function shoeNow(v) {
    var marks = shoeMarks(v), no = marks.length + 1;
    var rounds = (v ? F.rounds(v) : []).filter(function (r) { return shoeOf(marks, r.at) === no; }).length;
    return { no: no, rounds: rounds, marks: marks };
  }
  function shoeRowHTML() {
    var s = shoeNow(findVisit(loadReal())), fresh = s.marks.length > 0 && !s.rounds;
    var what = s.rounds ? s.rounds + ' round' + (s.rounds === 1 ? '' : 's') : fresh ? 'from the next round' : 'no rounds yet';
    return '<div class="betsbox shoebox" id="shoeRow"><span class="bb-text">Shoe <b id="shoeNo">' + s.no + '</b> · ' + what + '</span>'
      + (fresh ? '<button type="button" class="bb-btn" id="undoShoe">Undo</button>'
        : '<button type="button" class="bb-btn" id="newShoe" title="Tap when the dealer shuffles"' + (s.rounds ? '' : ' disabled') + '>New shoe</button>') + '</div>';
  }
  /** "New shoe": from the next round. A round already dealt stays in its shoe;
   *  a second tap before any round is dealt does nothing (no empty shoes). */
  function newShoe() {
    var D = loadReal(), v = currentVisit(D), s = shoeNow(v);
    if (!s.rounds) return;
    v.shoe_marks = s.marks.concat([new Date().toISOString()]).slice(-200);
    shoeSaved(D, v);
  }
  /** Takes back the last tap, while its shoe has no rounds. */
  function undoShoe() {
    var D = loadReal(), v = findVisit(D), s = shoeNow(v);
    if (!v || !s.marks.length || s.rounds) return;
    v.shoe_marks = s.marks.slice(0, -1);
    if (!v.shoe_marks.length) delete v.shoe_marks;
    shoeSaved(D, v);
  }
  function shoeSaved(D, v) {
    v.updated_at = new Date().toISOString();
    if (D.pending.indexOf(v.id) === -1) D.pending.push(v.id);
    saveReal(D);
    push(v.id);
    var el = $('shoeRow');
    if (el) el.outerHTML = shoeRowHTML();
  }
  /** Takes out the entries of hands an Undo took back. */
  function dropEntries(ids) {
    var D = loadReal(), now = new Date().toISOString();
    Object.keys(D.sessions).forEach(function (k) {
      var v = D.sessions[k], l = v.lookups || [];
      var kept = l.filter(function (e) { return ids.indexOf(e.id) === -1; });
      if (kept.length === l.length) return;
      l.forEach(function(e) {
        if (e.round && ids.includes(e.id) && !kept.some(function(x){return x.round===e.round;})) {
          forgetReview(v.id + ':' + e.round);
        }
      });
      v.lookups = kept;
      autoNet(v);
      v.updated_at = now;
      if (D.pending.indexOf(v.id) === -1) D.pending.push(v.id);
      savedCount = kept.length;
      saveReal(D);
      push(v.id);
    });
  }
  function push(id) {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushNow(id); }, 1200);
  }
  /** Sends the visit now; resolves true when his account has it. */
  function pushNow(id) {
    clearTimeout(pushTimer);
    var s = loadReal().sessions[id];
    if (!s) return Promise.resolve(false);
    return fetch('/api/real-sessions/' + id, { method: 'PUT', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) })
      .then(function (r) {
        if (r.ok) {
          signedIn = true;
          var D = loadReal(), now = D.sessions[id];
          if (now && now.updated_at === s.updated_at) { D.pending = D.pending.filter(function (x) { return x !== id; }); saveReal(D); }
        } else if (r.status === 410) {
          signedIn = true;
          dropVisits([id]);                     // deleted on his account: gone from this phone too (v1.4.60)
        } else if (r.status === 401) signedIn = false;
        savedLine();
        return r.ok;
      })
      .catch(function () { savedLine(); return false; });
  }
  function savedLine() {
    var el = $('savedLine');
    if (!el || !savedCount) return;
    var where = signedIn === false ? 'on this phone (<button type="button" class="link" id="signInOpen">sign in</button> to keep it in your account)'
      : signedIn ? 'in your account' : 'on this phone';
    el.innerHTML = 'Saved to today\'s Hippodrome visit · ' + savedCount + ' hand' + (savedCount === 1 ? '' : 's') + ' · ' + where;
  }

  // ------------------------------------------- tonight's total (v1.4.49)
  /* Worked out, not typed: the sum of every hand he enters tonight that has a
     result, in £ with his bets (main and side bets), updated after each one. */
  function money(n) {
    var a = Math.abs(n);
    return '£' + (Number.isInteger(a) ? a.toLocaleString('en-GB') : a.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  }
  function tonightHTML() {
    var v = findVisit(loadReal()), t = tallyOf(v);
    var cls = !t.n ? 'tl-none' : t.sum > 0 ? 'tl-up' : t.sum < 0 ? 'tl-down' : 'tl-even';
    var big = !t.n ? '£0' : (t.sum > 0 ? '+' : t.sum < 0 ? '−' : '') + money(t.sum);
    var note = t.n ? 'from ' + t.n + ' hand' + (t.n === 1 ? '' : 's') + ' · updates after every hand'
      : anyStake(look.active) ? 'updates after every hand' : 'set your bets on the Bets tab and it adds up in pounds';
    if (t.left) note = t.left + ' round' + (t.left === 1 ? '' : 's') + ' left out: impossible cards' + (t.n ? ' · from ' + t.n + ' hand' + (t.n === 1 ? '' : 's') : '');
    return '<div class="tonight-live ' + cls + '" id="tonight" role="status" aria-live="polite">'
      + '<span class="tl-dot" aria-hidden="true"></span>'
      + '<span class="tl-text"><span class="tl-label">This session</span><span class="tl-note">' + note + '</span></span>'
      + '<span class="tl-sum" id="tonightSum">' + big + '</span></div>';
  }
  window.addEventListener('online', function () {
    var D = loadReal();
    D.pending.forEach(function (id) { if (D.sessions[id] && D.sessions[id].casino === 'hippodrome') push(id); });
  });

  // ---------------------------------------------------------------- lookup
  // Cards are held as rank + a neutral suit: suits never change the play.
  /* Boxes (v1.4.33): he may play several, up to the seven seats of a table.
     The dealer's card is tapped once and counts for every box; each box has its
     own hand, its own answer and its own saved entry. How many boxes he plays is
     remembered on the phone, so the next round starts the same.

     What he did (v1.4.35): under the play, Hit · Stand · Double · Split. A card
     tapped on a hand that already has its two cards is a hit, so a hit needs no
     extra tap. Double waits for the one card, then the hand is over. Split makes
     the box two hands, played one at a time (split Aces get one card each).
     Every decision is kept with what the card said. Undo takes back the last
     tap, whatever it was. Won or lost per hand and per box (v1.4.36), below. */
  var MAX_BOXES = 7, MAX_HANDS = 4, MAX_CARDS = 8, BKEY = 'bjfHippo.boxes';
  var PAST = { H: 'hit', S: 'stood', D: 'doubled', P: 'split' };
  function newHand() { return { cards: [], suits: [], steps: [], doubled: false, closed: false, pending: null, split: false, aces: false, lookId: null, saved: '' }; }
  function newBox() { return { hands: [newHand()], cur: 0 }; }
  function resetBox(b) { b.hands = [newHand()]; b.cur = 0; delete b.first; }
  /* The dealer's cards (v1.4.34) build up one after another like his: the
     first is the face-up card, the only one there while he decides, so every
     play goes by it; the rest are the dealer's draws, which he can add after
     the round. Once the dealer has finished (17 or more: he stands on soft 17),
     the next dealer card is the next round's: the boxes start again. */
  /* One keypad (v1.4.41), pointed at his cards or the dealer's (look.target);
     it moves on by itself as a round goes: his two cards, the dealer's face-up
     card, his plays box by box, the dealer's draws. A suit is picked before the
     card (armed), and the keys then show the cards of that suit. */
  var look = { boxes: [], active: 0, dealer: [], dealerSuits: [], target: 'you', canDouble: true, canSplit: true, roundId: null };
  var armed = '';
  /* The card tapped before its suit (v1.4.57): it waits here, off the table,
     while the keypad asks "Which 7?" with 7♠ 7♥ 7♦ 7♣ to tap; it goes on the
     table only with its suit (or plainly, on "No suit"). */
  var pick = null, noSuit = false;
  /* The suit-first row (♠ ♥ ♦ ♣ above the keys, v1.4.39) is hidden for now
     (v1.4.62, asked 19 Dec): "Which 7?" after the card does the same. It still
     shows to fix a card's suit (tap the card on the table). Set to true to
     bring it back. */
  var SUIT_FIRST = false;
  /* A card that still wants its suit (v1.4.46): the one just tapped without a
     suit, or one he tapped on the felt to fix. The suit keys then ask "Suit of
     the 7?" and set that card's suit. { who: 'you', box, hand, i } or
     { who: 'dealer', i }. Any other tap clears it. */
  var pend = null;
  function pendCard() {
    if (!pend) return null;
    if (pend.who === 'dealer') return pend.i < look.dealer.length ? look.dealer[pend.i] : null;
    var b = look.boxes[pend.box], h = b && b.hands[pend.hand];
    return h && pend.i < h.cards.length ? h.cards[pend.i] : null;
  }
  function setCardSuit(p, st) {
    if (p.who === 'dealer') { if (p.i < look.dealer.length) look.dealerSuits[p.i] = st; return; }
    var b = look.boxes[p.box], h = b && b.hands[p.hand];
    if (h && p.i < h.cards.length) { h.suits = h.suits || []; h.suits[p.i] = st; }
  }
  function isPend(who, box, hnd, i) {
    return !!pend && pend.who === who && pend.i === i && (who === 'dealer' || (pend.box === box && pend.hand === hnd));
  }
  /* His bets, box by box (v1.4.45), set on the Bets tab the way the practice
     game's panel sets them (main in £100s: £400 / £700 / £1,500; Pairs, TriLux,
     Super3 £0 to £400 in £50s) and kept on the phone. A side bet above £0 is one
     he plays; Super3 only counts with a TriLux bet, as at the table. With the
     main wager set, won and lost read in pounds. A new box starts with Box 1's. */
  var BETKEY = 'bjfHippo.bets', MAIN_STEP = 50, SIDE_STEP = 5, MAIN_MIN = 50, SIDE_CAP = 400, MAIN_CAP = 100000;
  var MAIN_PRESETS = [50, 100, 200, 400, 700, 1500], SIDE_PRESETS = [0, 5, 10, 25, 50, 100, 200, 400];   // chips (v1.4.72)
  var stakes = [], betBox = 0;
  try { var sv = JSON.parse(localStorage.getItem(BETKEY) || 'null'); if (Array.isArray(sv)) stakes = sv; } catch (e) { /* none yet */ }
  function stakeOf(i) {
    i = Math.max(0, i);
    if (!stakes[i] || typeof stakes[i] !== 'object') {
      var f = stakes[0] && typeof stakes[0] === 'object' ? stakes[0] : null;
      stakes[i] = { main: f ? f.main || 0 : 0, pairs: f ? f.pairs || 0 : 0, trilux: f ? f.trilux || 0 : 0, super3: f ? f.super3 || 0 : 0 };
    }
    return stakes[i];
  }
  function setStake(i, k, v) {
    v = Math.max(0, Math.min(k === 'main' ? MAIN_CAP : SIDE_CAP, Math.round(Number(String(v).replace(/[^0-9.]/g, '')) || 0)));
    if (k !== 'main') v = v > 0 ? Math.max(SIDE_STEP, Math.round(v / SIDE_STEP) * SIDE_STEP) : 0;      // side bets in £5s from £5, typed or with − + (v1.4.71)
    else if (v > 0) v = Math.max(MAIN_MIN, Math.round(v / 5) * 5);   // main: £50 at least, in £5s (v1.4.72); £0 = no bet
    stakeOf(i)[k] = v;
    try { localStorage.setItem(BETKEY, JSON.stringify(stakes)); } catch (e) { /* storage off */ }
  }
  function playsOf(i) { var x = stakeOf(i); return { pairs: x.pairs > 0, trilux: x.trilux > 0, super3: x.super3 > 0 && x.trilux > 0 }; }
  function mainOf(b) { return stakeOf(look.boxes.indexOf(b)).main || 0; }
  var MAX_DEALER = 10;
  function upCard() { return look.dealer[0] || null; }
  function dealerDone() { return look.dealer.length > 1 && H.handValue(look.dealer.map(suit)).total >= 17; }
  (function () {
    var n = 1;
    try { n = parseInt(localStorage.getItem(BKEY) || '1', 10) || 1; } catch (e) { /* storage off */ }
    n = Math.max(1, Math.min(MAX_BOXES, n));
    for (var i = 0; i < n; i++) look.boxes.push(newBox());
  })();
  function keepCount() { try { localStorage.setItem(BKEY, String(look.boxes.length)); } catch (e) { /* storage off */ } }
  function suit(r) { return r + 'S'; }
  function value(cards) { return H.handValue(cards.map(suit)); }
  function box() { return look.boxes[look.active]; }
  function hand(b) { b = b || box(); return b.hands[b.cur]; }
  function allClosed(b) { return b.hands.every(function (h) { return h.closed; }); }
  /** The card's play for these cards against the face-up card. */
  function playFor(h) {
    return H.decide(h.cards.map(suit), upCard() + 'S', { canDouble: look.canDouble, canSplit: look.canSplit && !h.aces });
  }
  /** Still his to decide: two cards in, the face-up card known, not over. */
  function open(h) { return h.cards.length >= 2 && !!upCard() && !h.closed && !h.pending; }
  /** The play to show: only while the hand is his to decide. Once the dealer has
   *  drawn, every hand has finished: the dealer only draws after the players. */
  function decideHand(h) { return open(h) && !dealerDone() ? playFor(h) : null; }
  /** A hand still open when the dealer has finished: he stood on it. */
  function impliedStand(h) { return open(h) && dealerDone(); }
  function finished(h) { return h.closed || impliedStand(h); }
  function allFinished(b) { return b.hands.every(finished); }
  function stepsOf(h) {
    if (!impliedStand(h)) return h.steps;
    var ans = playFor(h).action, c = evCost(h.cards, upCard(), ans, 'S');
    var st = { cards: h.cards.slice(), answer: ans, did: 'S', situation: H.label(h.cards.map(suit), upCard() + 'S'), implied: true };
    if (c != null) st.ev_cost = c;
    return h.steps.concat([st]);
  }

  // ------------------------------------------------- won or lost (v1.4.36)
  /* In bets: a win pays one (two on a double), a blackjack 1½, a push nothing.
     No hole card, full loss: a dealer blackjack takes every hand that is not a
     blackjack, doubles and splits included. A bust loses at once; anything
     else waits for the dealer to finish. */
  function dealerBJ() { return look.dealer.length === 2 && value(look.dealer).total === 21; }
  function isBJ(h) { return h.cards.length === 2 && !h.split && value(h.cards).total === 21; }
  function naturalResult(dealer) {
    if (!dealer.length) return null;
    if (dealer.length === 1 && (dealer[0] === 'A' || H.upKey(dealer[0] + 'S') === '10')) return null;
    return dealer.length === 2 && value(dealer).total === 21
      ? { r: 'push', units: 0 } : { r: 'blackjack', units: 1.5 };
  }
  function outcome(h) {
    if (h.cards.length < 2 || h.pending) return null;
    var stake = h.doubled ? 2 : 1, v = value(h.cards).total, up = upCard();
    if (v > 21) return { r: 'lost', units: -stake };
    if (!up) return null;
    if (isBJ(h)) return naturalResult(look.dealer);
    if (!finished(h) || !dealerDone()) return null;
    if (dealerBJ()) return { r: 'lost', units: -stake };
    var dv = value(look.dealer).total;
    if (dv > 21 || v > dv) return { r: 'won', units: stake };
    return v < dv ? { r: 'lost', units: -stake } : { r: 'push', units: 0 };
  }
  /** What a box made this round, once every hand in it is settled. */
  function boxNet(b) {
    if (!b.hands[0].cards.length) return null;
    var net = 0;
    for (var j = 0; j < b.hands.length; j++) { var o = outcome(b.hands[j]); if (!o) return null; net += o.units; }
    return net;
  }
  function bets(n) { var a = Math.abs(n), w = Math.floor(a); return (a % 1 ? (w ? w : '') + '½' : String(a)) + (a === 1 ? ' bet' : ' bets'); }
  // m: his main wager in £ for that box; with it, results read in pounds.
  function resultText(o, m) {
    if (o.r === 'blackjack') return 'Blackjack · won ' + (m ? money(1.5 * m) : '1½ bets');
    if (o.r === 'push') return 'Push · your bet back';
    if (m) return (o.r === 'won' ? 'Won ' : 'Lost ') + money(o.units * m);
    return (o.r === 'won' ? 'Won' : 'Lost') + (Math.abs(o.units) !== 1 ? ' ' + bets(o.units) : '');
  }
  function netText(n, m) {
    if (m) return n > 0 ? 'Won ' + money(n * m) : n < 0 ? 'Lost ' + money(n * m) : 'Even';
    return n > 0 ? 'Won ' + bets(n) : n < 0 ? 'Lost ' + bets(n) : 'Even';
  }
  function netShort(n, m) {
    if (m) return n > 0 ? 'Won ' + money(n * m) : n < 0 ? 'Lost ' + money(n * m) : 'Push';
    var a = Math.abs(n), w = a === 1 ? '' : ' ' + (a % 1 ? (Math.floor(a) || '') + '½' : a);
    return n > 0 ? 'Won' + w : n < 0 ? 'Lost' + w : 'Push';
  }
  function signed(x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + money(x); }
  function resCls(n) { return n > 0 ? 'res-win' : n < 0 ? 'res-lose' : 'res-push'; }
  function dealerText() {
    var v = value(look.dealer);
    return v.total > 21 ? 'dealer bust (' + v.total + ')' : dealerBJ() ? 'dealer blackjack' : 'dealer ' + v.total;
  }
  /** Every box with cards settled: the round, box by box, and in all. */
  function roundLine() {
    var played = look.boxes.filter(function (b) { return b.hands[0].cards.length; });
    if (!played.length || (played.length < 2 && look.boxes.length < 2 && played[0].hands.length < 2)) return '';
    var total = 0, pounds = 0, inPounds = true, side = 0, parts = [];
    for (var i = 0; i < look.boxes.length; i++) {
      var b = look.boxes[i];
      if (!b.hands[0].cards.length) continue;
      var n = boxNet(b), m = mainOf(b);
      if (n == null) return '';
      total += n;
      if (m) pounds += n * m; else inPounds = false;
      side += sideNet(b);
      parts.push('Box ' + (i + 1) + ' ' + netShort(n, m).toLowerCase());
    }
    if (side) parts.push('side bets ' + signed(side));
    var all = inPounds ? pounds + side : null;
    return '<div class="round-line ' + resCls(inPounds ? all : total) + '" id="roundLine">This round: ' + esc(parts.join(' · ')) + ' · <b>'
      + (inPounds ? (all > 0 ? 'Won ' + money(all) : all < 0 ? 'Lost ' + money(all) : 'even') : netText(total).replace('Even', 'even')) + '</b></div>';
  }

  // Every tap that changes the round goes through act(), so Undo can take it back.
  var history = [];
  /* The round on the table survives a reload (v1.4.56): a phone that drops the
     page in the background (switching apps, the screen locked) brings it back
     as it was, for up to six hours. */
  var RKEY2 = 'bjfHippo.round', autoNew = false;
  function keepRound() {
    try {
      localStorage.setItem(RKEY2, JSON.stringify({ at: Date.now(), boxes: look.boxes, active: look.active, dealer: look.dealer,
        dealerSuits: look.dealerSuits, target: look.target, roundId: look.roundId }));
    } catch (e) { /* storage off */ }
  }
  function restoreRound() {
    try {
      var r = JSON.parse(localStorage.getItem(RKEY2) || 'null');
      if (!r || !Array.isArray(r.boxes) || !r.boxes.length || Date.now() - r.at > 6 * 3600e3) return false;
      r.boxes.forEach(function (b) { b.hands = (b.hands || []).length ? b.hands : [newHand()]; b.cur = Math.min(b.cur || 0, b.hands.length - 1);
        b.hands.forEach(function (h) { h.cards = h.cards || []; h.suits = h.suits || []; h.steps = h.steps || []; }); });
      look.boxes = r.boxes.slice(0, MAX_BOXES); look.active = Math.min(r.active || 0, look.boxes.length - 1);
      look.dealer = r.dealer || []; look.dealerSuits = r.dealerSuits || []; look.target = r.target || 'you'; look.roundId = r.roundId || uid().slice(0, 12);
      keepCount();
      return true;
    } catch (e) { return false; }
  }
  function act(fn) {
    pend = null;
    pick = null;
    hint = '';
    autoNew = false;
    history.push(JSON.stringify({ boxes: look.boxes, active: look.active, dealer: look.dealer, dealerSuits: look.dealerSuits, target: look.target, stakes: stakes, roundId: look.roundId }));
    if (history.length > 40) history.shift();
    fn();
    renderLookup();
  }
  function lookIds() {
    var out = [];
    look.boxes.forEach(function (b) { b.hands.forEach(function (h) { if (h.lookId) out.push(h.lookId); }); });
    return out;
  }
  function undo() {
    if (!history.length) return;
    var before = lookIds(), s = JSON.parse(history.pop());
    look.boxes = s.boxes; look.active = s.active; look.dealer = s.dealer; look.dealerSuits = s.dealerSuits || []; look.target = s.target || 'you';
    if (s.roundId) look.roundId = s.roundId;
    if (Array.isArray(s.stakes)) { stakes = s.stakes; try { localStorage.setItem(BETKEY, JSON.stringify(stakes)); } catch (e) { /* storage off */ } }
    armed = '';
    pend = null;
    autoNew = false;
    var gone = before.filter(function (x) { return lookIds().indexOf(x) === -1; });
    look.boxes.forEach(function (b) {
      b.hands.forEach(function (h) {
        h.saved = '';                                  // saved again as it now is
        if (h.lookId && (h.cards.length < 2 || !upCard())) { gone.push(h.lookId); h.lookId = null; }
      });
    });
    if (gone.length) dropEntries(gone);
    keepCount();
    renderLookup();
  }

  function step(h, did) {
    var answer = playFor(h).action, st = { cards: h.cards.slice(), answer: answer, did: did, situation: H.label(h.cards.map(suit), upCard() + 'S') };
    var c = evCost(h.cards, upCard(), answer, did);
    if (c != null) st.ev_cost = c;
    h.steps.push(st);
  }
  /* What a decision cost (v1.4.51): the engine (advisor.js: six decks, no hole
     card, full loss) values each play for these cards against this dealer card;
     a play that was not the card's costs the difference, per £1 bet. Worked out
     here on the phone, so the server never has to. 0 when he did as the card said. */
  var EVSHOE = null;
  function evCost(cards, up, answer, did) {
    if (did === answer) return 0;
    if (!A || !up) return null;
    try {
      EVSHOE = EVSHOE || A.newShoe(6);
      var d = A.decide(EVSHOE, cards.map(suit), up + 'S');
      var a = d.evs[answer], b = d.evs[did];
      if (typeof a !== 'number' || typeof b !== 'number') return null;
      return Math.max(0, Math.round((a - b) * 10000) / 10000);
    } catch (e) { return null; }
  }
  /** Prices the decisions saved before v1.4.51; true when any was. */
  function priceSteps(v) {
    var changed = false;
    (v.lookups || []).forEach(function (e) {
      (e.steps || []).forEach(function (st) {
        if (st.ev_cost != null) return;
        var c = evCost(st.cards || [], e.up, st.answer, st.did);
        if (c != null) { st.ev_cost = c; changed = true; }
      });
    });
    return changed;
  }
  function closeIfDone(h) {
    var v = value(h.cards);
    if ((h.doubled && h.cards.length >= 3) || (h.aces && h.cards.length >= 2) || v.total >= 21 || h.cards.length >= MAX_CARDS) {
      h.closed = true; h.pending = null;
    }
  }
  /** On to the next hand of the box still to play (after a split). */
  function nextOpen(b) {
    if (!hand(b).closed) return;
    for (var j = 0; j < b.hands.length; j++) if (!b.hands[j].closed) { b.cur = j; return; }
  }
  function statusText(h) {
    var v = value(h.cards), t = (v.soft && v.total < 21 ? 'soft ' : '') + v.total, st = stepsOf(h), last = st[st.length - 1];
    if (v.total > 21) return 'Bust (' + v.total + ')';
    if (h.doubled) return 'Doubled · ' + t;
    if (v.total === 21 && h.cards.length === 2 && !h.split) return 'Blackjack';
    if (h.aces) return 'Split ace · ' + t;
    if (v.total === 21) return '21';
    if (last && last.did === 'S') return 'Stood on ' + t;
    return t;
  }
  function shortStatus(h) {
    var v = value(h.cards);
    return v.total > 21 ? 'Bust' : h.doubled ? 'Doubled' : v.total === 21 && h.cards.length === 2 && !h.split ? 'Blackjack'
      : v.total === 21 ? '21' : 'Stood';
  }
  /** Did he play it as the card said? Named plainly, not scored. */
  function verdict(hands) {
    var steps = [];
    hands.forEach(function (h) { steps = steps.concat(stepsOf(h)); });
    if (!steps.length) return '';
    var off = steps.filter(function (x) { return x.did !== x.answer; });
    if (!off.length) return 'You played it as the card said.';
    return off.map(function (x) { return 'On ' + x.situation + ' the card said ' + H.NAMES[x.answer] + '; you ' + PAST[x.did] + '.'; }).join(' ');
  }

  /** The keypad (v1.4.41): the switch (his cards / the dealer's), Undo and
   *  Clear; the suits; then thirteen keys drawn as cards, in the suit picked. */
  function keypadHTML(many, name, split, hname) {
    var you = look.target === 'you', who = you ? 'you' : 'dealer';
    var keys = RANKS.map(function (r) {
      return '<button type="button" class="key cardkey ' + (armed && H.isRed(armed) ? 'red' : 'black') + '" data-' + who + '="' + r + '"'
        + ' aria-label="' + r + (armed ? ' of ' + SUIT_NAME[armed] : '') + '"><span class="k-r">' + r + '</span>'
        + (armed ? '<span class="k-s">' + H.SUIT_ICON[armed] + '</span>' : '') + '</button>';
    }).join('');
    var suits = SUITS.map(function (st) {
      return '<button type="button" class="suitkey ' + (H.isRed(st) ? 'red' : 'black') + (armed === st ? ' on' : '') + '" data-suit="' + st + '"'
        + ' aria-pressed="' + (armed === st) + '" aria-label="' + SUIT_NAME[st] + '">' + H.SUIT_ICON[st] + '</button>';
    }).join('');
    return '<div class="padbox pb-' + who + '" id="padbox">'
      + '<div class="pad-top"><div class="seg">'
      + '<button type="button" class="seg-you' + (you ? ' on' : '') + '" data-target="you">' + (many ? name : 'Your cards') + (split ? ' · ' + hname : '') + '</button>'
      + '<button type="button" class="seg-dealer' + (you ? '' : ' on') + '" data-target="dealer">Dealer</button></div></div>'
      // The suits are always there (v1.4.44): the cards in their colour, whether or not he plays side bets.
      + (pick ? pickHTML()
        : (SUIT_FIRST || pendCard() ? '<div class="suits' + (pendCard() ? ' asking' : '') + '" id="suits"><span class="suits-label">'
          + (pendCard() ? 'Suit of<br>the ' + esc(pendCard()) + '?' : armed ? 'Now tap<br>the card' : 'Tap a suit,<br>or a card') + '</span>' + suits + '</div>' : '')
          + '<div class="pad" id="keys">' + keys + '</div>')
      // Undo and Clear under the keys (v1.4.52): the top is only the switch.
      + '<div class="pad-tools">' + (history.length ? '<button type="button" class="tool" id="undoBtn">Undo</button>' : '')
      + '<button type="button" class="tool" id="clearBtn">' + (many ? 'Clear all' : 'Clear') + '</button></div></div>';
  }
  /** "Which 7?": the four cards of the rank he tapped, in their colours. */
  function pickHTML() {
    return '<div class="pick" id="pickRow"><div class="pick-head">Which <b>' + esc(pick.r) + '</b>? Tap its suit</div><div class="pick-cards">'
      + SUITS.map(function (st) {
        return '<button type="button" class="pickcard ' + (H.isRed(st) ? 'red' : 'black') + '" data-pick-suit="' + st + '" aria-label="' + esc(pick.r) + ' of ' + SUIT_NAME[st] + '">'
          + '<span class="pc-r">' + esc(pick.r) + '</span><span class="pc-s">' + H.SUIT_ICON[st] + '</span></button>';
      }).join('') + '</div><div class="pick-tools"><button type="button" class="tool" id="pickBack">Back</button>'
      + '<button type="button" class="link" id="pickSkip">No suit</button></div></div>';
  }
  /* Drawn as the practice game draws them (v1.4.40): rank and suit in the
     top corner, the suit large in the middle, the corner again upside down.
     With no suit tapped, the rank sits large in the middle instead. */
  var SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
  /* The card check while he enters a round (v1.4.69): more of one card than six
     decks hold (a seventh 5♦) is a mis-tap; it says so, and marks those cards. */
  var badCards = [];
  function lookCheck() {
    var list = look.dealer.map(function (r, i) { return { r: r, s: look.dealerSuits[i] || '' }; });
    look.boxes.forEach(function (b) { b.hands.forEach(function (h) { h.cards.forEach(function (r, i) { list.push({ r: r, s: (h.suits || [])[i] || '' }); }); }); });
    return F.check(list);
  }
  function cardHTML(r, st, cls, edit) {
    var icon = st ? H.SUIT_ICON[st] : '', idx = esc(r) + (icon ? '<br>' + icon : '');
    if (badCards.indexOf(r + (st || '')) !== -1 || badCards.indexOf(r) !== -1) cls = (cls ? cls + ' ' : '') + 'bad';
    return '<span class="card ' + (st && H.isRed(st) ? 'red' : 'black') + (cls ? ' ' + cls : '') + '" data-c="' + esc(r) + icon + '"'
      + (edit ? ' data-edit="' + edit + '" role="button" title="Tap to set its suit"' : '')
      + ' aria-label="' + esc(r) + (st ? ' of ' + SUIT_NAME[st] : '') + '">'
      + '<span class="corner tl">' + idx + '</span>'
      + '<span class="center' + (icon ? '' : ' rank') + '">' + (icon || esc(r)) + '</span>'
      + '<span class="corner br">' + idx + '</span></span>';
  }
  function cardsHTML(list, suits, box, hnd) {
    return list.map(function (r, i) {
      return cardHTML(r, (suits || [])[i], isPend('you', box, hnd, i) ? 'editing' : '', 'you:' + box + ':' + hnd + ':' + i);
    }).join('');
  }
  function cardText(r, st) { return r + (st ? H.SUIT_ICON[st] : ''); }

  // ------------------------------------------------ side bets (v1.4.39)
  /* Settled on the two cards first dealt to the box (Pairs) and those two with
     the dealer's face-up card (TriLux, Super3), as at the table. Shown once he
     has tapped their suits; nothing is asked of him if he plays no side bets. */
  function firstTwo(b) {
    if (b.first) return b.first;
    var h = b.hands[0];
    return { cards: h.cards.slice(0, 2), suits: (h.suits || []).slice(0, 2) };
  }
  function sideBets(b) {
    var pl = playsOf(look.boxes.indexOf(b));
    if (!pl.pairs && !pl.trilux) return null;
    var f = firstTwo(b);
    if (f.cards.length < 2 || !f.suits[0] || !f.suits[1]) return null;
    var two = [{ r: f.cards[0], s: f.suits[0] }, { r: f.cards[1], s: f.suits[1] }];
    var out = {};
    if (pl.pairs) out.pairs = H.pairOutcome(two);
    if (pl.trilux && look.dealer.length && look.dealerSuits[0]) {
      var three = two.concat([{ r: look.dealer[0], s: look.dealerSuits[0] }]);
      out.trilux = H.triluxOutcome(three);
      if (pl.super3) out.super3 = H.superOutcome(three);
    }
    return Object.keys(out).length || pl.trilux ? out : null;
  }
  /** What the side bets he plays on this box made, in £, once settled. */
  function sideNet(b) {
    var x = sideBets(b), st = stakeOf(look.boxes.indexOf(b)), n = 0;
    if (!x) return 0;
    [['pairs', 'pairs'], ['trilux', 'trilux'], ['super3', 'super3']].forEach(function (k) {
      var o = x[k[0]];
      if (o) n += o.mult ? st[k[1]] * o.mult : -st[k[1]];
    });
    return n;
  }
  /** Under the answer: each side bet he plays, won (so many times his bet) or lost. */
  function sideLine(b) {
    var x = sideBets(b);
    if (!x) return '';
    // One row of small boxes: the bet, then what it did ("Colour pair · won 10×").
    var i = look.boxes.indexOf(b), st = stakeOf(i), pl = playsOf(i);
    // Each bet with his stake, then what it did: "Pairs £200 · Colour pair · won £2,000" or "lost".
    var one = function (label, o, stake) {
      return '<span class="sb ' + (o.mult ? 'sb-win' : 'sb-lost') + '" title="' + esc(o.name) + '"><b>' + label + ' ' + money(stake) + '</b>'
        + (o.mult ? esc(o.name) + ' · won ' + money(stake * o.mult) : 'lost') + '</span>';   // TriLux three of a kind 33 to 1, the Hippodrome's (v1.4.109): no more "*"
    };
    var waiting = (pl.trilux && !x.trilux) ? '<span class="sb muted"><b>' + (pl.super3 ? 'TriLux, Super3' : 'TriLux') + '</b>tap the dealer\'s suit</span>' : '';
    return '<div class="side-line" id="sideLine" aria-label="Side bets">'
      + (x.pairs ? one('Pairs', x.pairs, st.pairs) : '') + (x.trilux ? one('TriLux', x.trilux, st.trilux) : '')
      + (x.super3 ? one('Super3', x.super3, st.super3) : '') + waiting + '</div>';
  }
  function dealerLabel(many) {
    if (look.dealer.length < 2) return 'Dealer' + (many ? ' · for every box' : '');
    var v = H.handValue(look.dealer.map(suit));
    var what = v.total > 21 ? 'bust (' + v.total + ')' : v.total === 21 && look.dealer.length === 2 ? 'blackjack' : (v.soft ? 'soft ' : '') + v.total;
    return 'Dealer · ' + what + (dealerDone() ? ' · round over' : '');
  }
  function totalText(cards) { var v = value(cards); return (v.soft ? 'soft ' : '') + v.total; }

  /** One button per box: its number, where it stands, its cards. Tap to work on it. */
  function boxBar() {
    var many = look.boxes.length > 1;
    var add = look.boxes.length < MAX_BOXES
      ? '<button type="button" class="boxchip add" id="addBox">' + (many ? '+ Box' : '+ Add a box') + '</button>' : '';
    if (!many) return add ? '<div class="boxbar one">' + add + '</div>' : '';     // one box: the button on top, above the table (v1.4.61)
    return '<div class="boxbar" id="boxBar">' + look.boxes.map(function (b, i) {
      var h = hand(b), d = decideHand(h), text = '?', cls = '';
      if (d) { text = d.name; cls = ' a-' + d.action; }
      else if (h.pending) text = h.pending === 'D' ? 'Doubled…' : 'Hit…';
      else if (allFinished(b) && h.cards.length) {
        var n = boxNet(b);
        if (n != null) { text = netShort(n, mainOf(b)); cls = ' ' + resCls(n); }
        else { text = b.hands.length > 1 ? 'Done' : shortStatus(h); cls = ' done'; }
      }
      var cards = b.hands.map(function (x) { return x.cards.map(function (r, k) { return cardText(r, (x.suits || [])[k]); }).join(' '); }).filter(Boolean).join(' | ');
      return '<div class="chipwrap"><button type="button" class="boxchip' + (i === look.active ? ' on' : '') + cls + '" data-box="' + i + '"'
        + ' aria-pressed="' + (i === look.active) + '">'
        + '<span class="bc-n">Box ' + (i + 1) + '</span><b class="bc-a">' + text + '</b>'
        + '<span class="bc-c">' + (cards ? esc(cards) : 'no cards') + '</span></button>'
        + '<button type="button" class="chipx" data-rmbox="' + i + '" aria-label="Remove Box ' + (i + 1) + '" title="Remove Box ' + (i + 1) + '">×</button></div>';
    }).join('') + add + '</div>';
  }

  /** "What you did": the four plays, the card's own one marked. */
  /* A card tapped before saying what it was for (v1.4.55): the third card of a
     hand whose two-card decision went in as a hit. Double or Split then says
     what really happened: it was the one card of a double, or the next card
     after a split (to the first hand). */
  function lateHit(h) {
    var last = h.steps[h.steps.length - 1];
    return h.cards.length === 3 && !h.doubled && !!last && last.did === 'H' && last.unsaid && (last.cards || []).length === 2 ? last : null;
  }
  /** What he may say he did, and, for what he may not, why. */
  function canDo(b, h) {
    var late = lateHit(h), two = h.cards.length === 2 ? h.cards : late ? late.cards : null;
    var pair = !!two && !!H.pairKey(two.map(suit));
    var out = { D: !!two && !h.aces, P: pair && b.hands.length < MAX_HANDS && !h.aces, late: late, why: [] };
    if (!out.D) out.why.push(h.aces ? 'Split Aces get one card each' : 'Double: only on your first two cards');
    if (!out.P) out.why.push(h.aces ? 'Split Aces are not split again' : !pair ? 'Split: only with a pair' : 'Split: up to ' + MAX_HANDS + ' hands');
    return out;
  }
  /* The EV of each play (v1.4.105, the user: "show the EV on the card for each
     decision"): what Hit, Stand, Double and Split each make on average for these
     cards against this face-up card, per £1 of the main bet (a double or a split
     counts its second stake). The same engine that prices his mistakes
     (advisor.js): a full six-deck shoe every time, never the cards seen so far,
     so it is no shoe tracking. The card's play is the best on average for all but
     3 of the 600 two-card hands, and there (soft doubles) by under 1p per £1. */
  var EVCACHE = {};
  function playEvs(cards, up, afterSplit) {
    if (!A || !up || !cards || cards.length < 2) return null;
    var k = cards.join(',') + '|' + up + (afterSplit ? '|s' : '');
    if (Object.prototype.hasOwnProperty.call(EVCACHE, k)) return EVCACHE[k];
    var out = null;
    // Two ten-value cards (K,Q) split like 10,10 on the card; the engine only
    // values a split of equal ranks, so they are valued as 10,10 (the same totals).
    var TEN = { 10: 1, J: 1, Q: 1, K: 1 };
    var vc = cards.length === 2 && TEN[cards[0]] && TEN[cards[1]] ? ['10', '10'] : cards;
    try {
      EVSHOE = EVSHOE || A.newShoe(6);
      var d = A.decide(EVSHOE, vc.map(suit), up + 'S', { afterSplit: !!afterSplit });
      out = d && !d.bust && d.evs && Object.keys(d.evs).length ? d.evs : null;
    } catch (e) { out = null; }
    EVCACHE[k] = out;
    return out;
  }
  /** An EV in £, signed: "+£25", "−£108"; pennies when asked. */
  function evMoney(x, pennies) {
    var a = Math.abs(x), s = x >= 0.005 ? '+' : x <= -0.005 ? '−' : '';
    return s + '£' + (pennies ? a.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(a).toLocaleString('en-GB'));
  }
  /** Each open play's EV at this box's main bet (per £100 if none is set). */
  function evShown(b, h, c) {
    var ev = playEvs(h.cards, upCard(), h.split);
    if (!ev) return null;
    var stake = mainOf(b) || 100, open = { H: 'H' in ev, S: 'S' in ev, D: c.D && h.cards.length === 2 && 'D' in ev, P: c.P && h.cards.length === 2 && 'P' in ev };
    var acts = ['H', 'S', 'D', 'P'].filter(function (a) { return open[a]; });
    if (!acts.length) return null;
    var vals = {};
    acts.forEach(function (a) { vals[a] = ev[a] * stake; });
    // Pennies when two plays would show the same pound (16 v 10: hit and stand), or for small sums.
    var whole = acts.map(function (a) { return Math.round(vals[a]); });
    var pennies = whole.some(function (x, i) { return whole.indexOf(x) !== i; }) || acts.some(function (a) { return Math.abs(vals[a]) < 10; });
    var best = acts.reduce(function (m, a) { return m === null || vals[a] > vals[m] ? a : m; }, null);
    var txt = {};
    acts.forEach(function (a) { txt[a] = evMoney(vals[a], pennies); });
    return { txt: txt, vals: vals, best: best, stake: mainOf(b) || 0, pennies: pennies };
  }
  /* What EV means (v1.4.105), opened from the "EV at £200" label: in words, with
     this hand's own figures, and that it is an average, never a forecast. */
  var evHelpOpen = false;
  function evHelpHTML(ev, d) {
    var name = function (a) { return H.NAMES[a].toLowerCase(); };
    var card = d.action, here = '';
    if (ev.vals[card] != null) {
      var alts = Object.keys(ev.vals).filter(function (a) { return a !== card; })
        .sort(function (a, b) { return ev.vals[b] - ev.vals[a]; });
      here = 'Here the card\'s play, <b>' + name(card) + '</b>, ' + (ev.vals[card] >= 0 ? 'wins about ' : 'loses about ') + evMoney(Math.abs(ev.vals[card]), ev.pennies).replace(/^[+−]/, '')
        + (ev.stake ? ' a hand' : ' per £100') + ' on average.';
      var alt = alts[0], gap = alt ? ev.vals[card] - ev.vals[alt] : null;
      if (alt && gap >= 0) here += ' The next best, ' + name(alt) + ' (' + ev.txt[alt] + '), is ' + evMoney(gap, gap < 10).replace(/^[+−]/, '') + ' worse'
        + (gap < 1 ? ': a close call either way.' : '.');
    }
    return '<div class="did-ev-help" id="evHelp" role="note"><b>What EV means</b>'
      + '<p>EV (expected value) is what each play wins or loses <b>on average</b>, if you played this same hand thousands of times, '
      + (ev.stake ? 'at your ' + money(ev.stake) + ' bet' : 'for every £100 bet (set your bet on Bets to see it in your stakes)') + '. <b>+</b> means it wins on average, <b>−</b> that it loses.</p>'
      + (here ? '<p>' + here + '</p>' : '')
      + '<p>The highlighted play is the card\'s: it wins the most, or loses the least, on average. When every play shows a minus, the card\'s play is the one that loses least.</p>'
      + '<p>It is an average, not a forecast: this hand can still go either way. It is worked out from a full six-deck shoe and never uses the cards already dealt.</p>'
      + '<button type="button" class="link" id="evHelpClose">Close</button></div>';
  }
  function didRow(b, h, d) {
    var c = canDo(b, h), ev = evShown(b, h, c);
    var btn = function (a, label, ok) {
      return '<button type="button" class="didbtn' + (a === d.action ? ' advised' : '') + '" data-did="' + a + '"' + (ok ? '' : ' disabled') + '>' + label
        + (ev && ev.txt[a] ? '<small class="did-ev">' + ev.txt[a] + '</small>' : '') + '</button>';
    };
    // A note only on the 3 hands where the exact cards favour another play by a hair;
    // what EV means is in the label ("EV at £200"), so the keypad still fits a small phone.
    var note = '';
    if (ev && ev.best && ev.best !== d.action && ev.vals[d.action] != null && ev.vals[ev.best] > ev.vals[d.action]) {
      note = 'On these exact cards ' + H.NAMES[ev.best].toLowerCase() + ' is ' + evMoney(ev.vals[ev.best] - ev.vals[d.action], true).replace(/^\+/, '')
        + ' better on average: the card keeps one rule for every hand like this, and the difference is small.';
    }
    return '<div class="did' + (ev ? ' has-ev' : '') + '" id="didRow"><span class="did-label">What you did'
      // The label is the info button (the user: "an info button to explain what it means"); its ⓘ is drawn by CSS.
      + (ev ? '<button type="button" class="did-ev-lab" id="evLab" aria-expanded="' + evHelpOpen + '" aria-controls="evHelp" title="What EV means">EV '
        + (ev.stake ? 'at ' + money(ev.stake) : 'per £100') + '</button>' : '') + '</span>'
      + btn('H', 'Hit', true) + btn('S', 'Stand', true) + btn('D', 'Double', c.D) + btn('P', 'Split', c.P) + '</div>'
      + (ev && evHelpOpen ? evHelpHTML(ev, d) : '')
      + (note ? '<p class="did-ev-note" id="evNote">' + note + '</p>' : '')
      + (c.late ? '<p class="did-why" id="didWhy">Doubled or split for that card? Tap Double or Split.</p>'
        : c.why.length ? '<p class="did-why" id="didWhy">' + esc(c.why.join(' · ')) + '</p>' : '');
  }

  function renderLookup() {
    var b = box(), h = hand(b), many = look.boxes.length > 1, name = 'Box ' + (look.active + 1);
    var split = b.hands.length > 1, hname = 'Hand ' + (b.cur + 1);
    var d = decideHand(h), res;
    badCards = lookCheck().map(function (x) { return x.card; });   // the card check (v1.4.69), before any card is drawn
    var pre = (many ? '<span class="answer-box">' + name + '</span> ' : '') + (split ? '<span class="answer-box">' + hname + '</span> ' : '');
    if (d) {
      res = '<div class="answer a-' + d.action + '" id="answer" role="status"><div class="answer-big">' + pre + d.name + '</div>'
        + '<div class="answer-sit">' + esc(H.label(h.cards.map(suit), upCard() + 'S')) + '</div>'
        + (d.note ? '<div class="answer-note">' + esc(d.note) + '</div>' : '') + '</div>'
        + didRow(b, h, d);
    } else if (h.pending) {
      res = '<div class="answer pending" id="answer" role="status"><div class="answer-big">' + pre + (h.pending === 'D' ? 'Doubled' : 'Hit') + '</div>'
        + '<div class="answer-sit">Now tap the ' + (h.pending === 'D' ? 'one ' : '') + 'card you got</div></div>';
    } else if (allFinished(b) && h.cards.length) {
      var net = boxNet(b), boxPre = pre.replace(/<span class="answer-box">Hand \d+<\/span> /, '');
      var m0 = mainOf(b);
      var handLine = function (x, j) { var o = outcome(x); return 'Hand ' + (j + 1) + ': ' + statusText(x) + (o ? ', ' + resultText(o, m0).toLowerCase() : ''); };
      if (net != null) {
        res = '<div class="answer done ' + resCls(net) + '" id="answer" role="status"><div class="answer-big">' + boxPre
          + esc(split ? netText(net, m0) : resultText(outcome(h), m0)) + '</div>'
          + '<div class="answer-sit">' + esc((split ? b.hands.map(handLine).join(' · ') : statusText(h)) + ' · ' + dealerText()) + '</div>'
          + (verdict(b.hands) ? '<div class="answer-note">' + esc(verdict(b.hands)) + '</div>' : '') + '</div>';
      } else {
        res = '<div class="answer done" id="answer" role="status"><div class="answer-big">' + boxPre
          + esc(split ? 'All ' + b.hands.length + ' hands done' : statusText(h)) + '</div>'
          + (split ? '<div class="answer-sit">' + esc(b.hands.map(handLine).join(' · ')) + '</div>' : '')
          + (verdict(b.hands) ? '<div class="answer-note">' + esc(verdict(b.hands)) + '</div>' : '')
          + '<div class="answer-note muted" id="resultHint">' + (isBJ(h) && look.dealer.length === 1
            ? (m0 ? 'Main bet' : 'Result') + ' pending · Enter the dealer’s second card' : 'Add the dealer\'s cards to see won or lost.') + '</div></div>';
      }
    } else {
      res = '<div class="answer empty" id="answer">'
        + (h.cards.length < 2 ? (split ? 'Tap ' + hname + '\'s next card' : many ? 'Tap ' + name + '\'s cards' : 'Tap your cards') : 'Tap the dealer\'s card') + '</div>';
    }
    res += sideLine(b) + roundLine();
    // No Next round / Run analysis here any more (v1.4.101): the round pop-up has
    // Next round, Clear starts again, and the analysis runs by itself when the round is done.
    var seat;
    if (!split) {
      var o1 = outcome(h);
      seat = '<div class="seat"><div class="seat-label">' + (many ? name : 'You') + (h.cards.length ? ' · ' + totalText(h.cards) : '') + (h.doubled ? ' · doubled' : '')
        + (o1 ? ' · <b class="' + resCls(o1.units) + '">' + netShort(o1.units, mainOf(b)) + '</b>' : '') + '</div>'
        + '<div class="cards">' + (h.cards.length ? cardsHTML(h.cards, h.suits, look.active, b.cur) : '<span class="slot">?</span><span class="slot">?</span>') + '</div></div>';
    } else {
      seat = '<div class="seat"><div class="seat-label">' + (many ? name : 'You') + ' · split into ' + b.hands.length + ' hands</div>'
        + b.hands.map(function (x, j) {
          return '<div class="subhand' + (j === b.cur && !x.closed ? ' cur' : '') + '"><div class="seat-label">Hand ' + (j + 1)
            + (x.cards.length ? ' · ' + totalText(x.cards) : '') + (finished(x) ? ' · ' + shortStatus(x) : x.doubled ? ' · doubled' : '')
            + (outcome(x) ? ' · <b class="' + resCls(outcome(x).units) + '">' + netShort(outcome(x).units, mainOf(b)) + '</b>' : '') + '</div>'
            + '<div class="cards">' + cardsHTML(x.cards, x.suits, look.active, j) + (x.cards.length < 2 ? '<span class="slot">?</span>' : '') + '</div></div>';
        }).join('') + '</div>';
    }
    var on = function (t) { return look.target === t ? ' targeted' : ''; };
    var bad = lookCheck();
    keepRound();
    $('tab-lookup').innerHTML = boxBar() + beforeDealHTML()
      // A round started by itself says so (v1.4.56): the last one is safe, and Undo brings it back.
      + (hint ? '<div class="round-note" id="roundNote" role="alert">' + esc(hint) + '<span class="rn-btns">'
        + (history.length ? '<button type="button" class="link" id="undoNote">Undo</button>' : '') + '</span></div>' : '')
      + (bad.length ? '<div class="card-check" id="cardCheck" role="alert"><b>⚠ ' + esc(F.problemText(bad)) + ' in this round?</b> Six decks have only '
        + (bad[0].max === F.DECKS ? F.DECKS + ' of each card' : F.DECKS * 4 + ' of each rank') + '. Tap the wrong card to fix its suit, or Undo. Until then this round is left out of the figures.</div>' : '')
      + '<div class="felt">'
      + seat.replace('<div class="seat">', '<div class="seat seat-you' + on('you') + '" data-target="you">')
      + '<div class="seat seat-dealer' + on('dealer') + '" data-target="dealer"><div class="seat-label" id="dealerLabel">' + dealerLabel(many) + '</div><div class="cards" id="dealerCards">'
      + (look.dealer.length ? look.dealer.map(function (r, i) {
        return cardHTML(r, look.dealerSuits[i], (i === 0 && look.dealer.length > 1 ? 'up' : '') + (isPend('dealer', 0, 0, i) ? ' editing' : ''), 'dealer:' + i);
      }).join('') : '<span class="slot">?</span>') + '</div></div>' + '</div>'
      + res
      + keypadHTML(many, name, split, hname)
      + shoeRowHTML()                            // New shoe (v1.4.104)
      + '<div class="saved-line" id="savedLine"></div>' + tonightHTML() + coachStrip()
      // His bets with a clear "Change bets" (v1.4.102), now right after the advice
      // (the user, 23 Dec): he reads what to do with each bet, then changes them.
      + '<div class="betsbox" id="sidePlay"><span class="bb-text">' + betsLine(look.active, many) + '</span>'
        + '<button type="button" class="bb-btn" id="changeBets" data-tab="side">' + (anyStake(look.active) ? 'Change bets' : 'Set bets') + '</button></div>'
      + '<div class="boxacts">'
      + (many ? '<button type="button" class="link" id="clearBox">Clear ' + name + '</button>'
        + '<button type="button" class="link danger" id="removeBox">Remove ' + name + '</button>' : '') + '</div>';
    var recordedVisit = recordAll();
    updateBadge();
    keepRound();          // again, now with each hand's saved id: a reload must not save it twice (v1.4.69)
    var fv = findVisit(loadReal());
    savedCount = fv ? (fv.lookups || []).length : 0;
    savedLine();
    var tn = $('tonight');                     // drawn before this tap's hand was saved: again, now
    if (tn) tn.outerHTML = tonightHTML();
    var sr = $('shoeRow');                     // the same for the shoe's round count (v1.4.104)
    if (sr) sr.outerHTML = shoeRowHTML();
    coachAfterRound();
    maybePop(recordedVisit);
  }
  /* The round's result, in a pop-up (v1.4.79): as soon as every hand he played
     has its result, once per round: won or lost (each box, the side bets), then
     the bet advice (the AI's line fills in when it answers), then Next round or
     Bets. × closes it to look at the table (Undo, the dealer's last cards);
     nothing starts by itself. */
  var POPKEY = 'bjfHippo.popped', popped = '';
  try { popped = localStorage.getItem(POPKEY) || ''; } catch (e) { /* storage off */ }
  function popOn() { try { return localStorage.getItem('bjfHippo.roundPop') !== 'off'; } catch (e) { return true; } }
  function roundResult() {
    var played = look.boxes.filter(function (b) { return b.hands[0].cards.length; });
    if (!played.length) return null;
    var units = 0, pounds = 0, inPounds = true, side = 0, parts = [];
    for (var i = 0; i < look.boxes.length; i++) {
      var b = look.boxes[i];
      if (!b.hands[0].cards.length) continue;
      var n = boxNet(b), m = mainOf(b);
      if (n == null) return null;
      units += n;
      if (m) pounds += n * m; else inPounds = false;
      side += sideNet(b);
      parts.push((look.boxes.length > 1 ? 'Box ' + (i + 1) + ' ' : '') + (b.hands.length > 1 ? netShort(n, m).toLowerCase() : resultText(outcome(b.hands[0]), m).toLowerCase()));
    }
    if (side) parts.push('side bets ' + signed(side));
    var all = inPounds ? pounds + side : null;
    return { all: all, units: units, parts: parts, sig: look.roundId + ':' + JSON.stringify([units, pounds, side]) };
  }
  // A read-only copy of the actual result, including the optional model and Beta
  // sections. Never rerun a forecast when reading a historical decision.
  var reviewDb, recentReviews = new Map();
  function reviewStore() {
    if (!reviewDb) reviewDb = new Promise(function(resolve, reject) {
      var req = indexedDB.open('bjfHippo.reviews', 1);
      req.onupgradeneeded = function() { req.result.createObjectStore('rounds'); };
      req.onerror = req.onblocked = function() { reject(new Error('Review storage unavailable')); };
      req.onsuccess = function() { resolve(req.result); };
    });
    return reviewDb;
  }
  function reviewIO(action, key, data) {
    return reviewStore().then(function(db) {
      return new Promise(function(resolve, reject) {
        var tx = db.transaction('rounds', action === 'get' ? 'readonly' : 'readwrite');
        var store = tx.objectStore('rounds');
        var req = action === 'put' ? store.put(data, key) : store[action](key);
        tx.oncomplete = function() { resolve(req.result); };
        tx.onabort = function() { reject(tx.error); };
      });
    });
  }
  // Keep text and presentation only. Never replay cached HTML, IDs, action
  // attributes, links or event handlers. Old bet controls become plain labels.
  function copyReview(node) {
    if (node.nodeType === 3) return node.data;
    return [node.localName, node.className, Array.from(node.childNodes, copyReview)];
  }
  function readReview(item) {
    if (typeof item === 'string') return document.createTextNode(item);
    var tag = /^(div|span|p|b|strong|em|i|small|br|sup|h[1-6]|details|summary|ul|ol|li|table|thead|tbody|tr|td|th|section)$/.test(item[0]) ? item[0] : 'span';
    var el = document.createElement(tag);
    el.className = item[1] || '';
    item[2].forEach(function(child) { el.appendChild(readReview(child)); });
    return el;
  }
  function reviewStamp(hands) {
    return JSON.stringify(hands.map(function(e) {
      return [e.id,e.cards,e.suits,e.up,e.up_suit,e.dealer,e.dealer_suits,e.result,e.units,e.money,e.side_money,
        ['main','pairs','trilux','super3'].map(function(k){return (e.bet || {})[k] || 0;}),
        (e.steps || []).map(function(st){return [st.cards,st.answer,st.did,st.situation];})];
    }));
  }
  function archiveReview(host, visit) {
    if (!visit || badCards.length) return;
    var hands = visit.lookups.filter(function(e){return e.round === look.roundId;});
    if (!hands.length || hands.some(unresolved)) return;
    var key = visit.id + ':' + look.roundId;
    var data = { stamp:reviewStamp(hands), at:Date.now(), result:copyReview(host.querySelector('.pop-result')) };
    var quick = host.querySelector('#hippoA2view0'), why = host.querySelector('#hippoA2view1');
    data.quick = quick ? [copyReview(quick)] : Array.from(host.children)
      .filter(function(el){return !el.matches('.pop-btns,.pop-result,.a2-tabs');}).map(copyReview);
    if (why) data.why = copyReview(why);
    recentReviews.set(key,data);
    if (recentReviews.size > 12) recentReviews.delete(recentReviews.keys().next().value);
    reviewIO('put',key,data).catch(function(){data.temporary=true;});
  }
  function forgetReview(key) {
    recentReviews.delete(key);
    reviewIO('delete',key).catch(function(){});
  }
  function reviewSlot(key, title, expanded) {
    return '<details class="saved-review" data-review="'+esc(key)+'"'+(expanded?' open':'')+'><summary>'+esc(title)+'</summary><div class="pop-box">Loading review…</div></details>';
  }
  function fillReview(slot) {
    if (!slot.open || slot.dataset.loaded) return;
    slot.dataset.loaded = '1';
    var key = slot.dataset.review, body = slot.lastElementChild;
    var missing = 'No original advice saved on this device for this round.';
    Promise.resolve(recentReviews.get(key) || reviewIO('get',key)).then(function(data) {
      if (!slot.isConnected) return;
      var ids = key.split(':'), v = loadReal().sessions[ids[0]];
      if (!data || !v || data.stamp !== reviewStamp(v.lookups.filter(function(e){return e.round===ids[1];}))) {
        body.textContent = missing;
        return;
      }
      var note = document.createElement('p');
      note.className = 'muted small';
      note.textContent = 'Original advice · ' + new Date(data.at).toLocaleString('en-GB') +
        (data.temporary ? ' · Available temporarily only' : ' · Saved on this device');
      body.replaceChildren(note,readReview(data.result));
      var heading = document.createElement('h3');
      heading.textContent = 'Quick advisor';
      body.append(heading,...data.quick.map(readReview));
      if (data.why) {
        var more = document.createElement('details'), label = document.createElement('summary');
        label.textContent = 'Behind the Advice';
        more.open = !!slot.dataset.expanded;
        more.append(label,readReview(data.why));
        body.append(more);
      }
    }).catch(function(){body.textContent=missing;});
  }
  document.addEventListener('toggle',function(e){
    if (e.target.matches && e.target.matches('.saved-review')) fillReview(e.target);
  },true);

  function maybePop(recordedVisit) {
    // The round saved again while its pop-up is open (the dealer's suit tapped
    // after the card, say): keep the advice it shows, matched to the round as it
    // now is, or Analysis would find no saved advice (v1.4.116).
    if ($('roundPop')) {
      if (recordedVisit && roundResult()) {
        try { archiveReview($('roundPop').querySelector('.pop-box'), recordedVisit); }
        catch (err) { console.warn('Could not save review', err); }
      }
      return;
    }
    if ($('tab-lookup').hidden) return;
    var r = roundResult();
    if (!r) return;
    var display = popOn() && r.sig !== popped;
    if (!display && !recordedVisit) return;
    if (display) {
      popped = r.sig;
      try { localStorage.setItem(POPKEY, popped); } catch (e) { /* storage off */ }
    }
    // Freeze the verdict, box count and stake decisions for both views of this result.
    var plan = popupPlan(recordedVisit);
    var review = reviewHTML(plan);
    var big = r.all != null ? (r.all > 0 ? 'You won ' + money(r.all) : r.all < 0 ? 'You lost ' + money(r.all) : 'Even: no money won or lost')
      : r.units > 0 ? 'You won ' + bets(r.units) : r.units < 0 ? 'You lost ' + bets(r.units) : 'Push';
    var d = document.createElement('div');
    d.id = 'roundPop';
    d.className = 'sheet pop';
    d.innerHTML = '<div class="sheet-box pop-box" role="dialog" aria-label="Round finished">'
      + '<div class="pop-result ' + resCls(r.all != null ? r.all : r.units) + '"><small>Round finished · ' + esc(dealerText()) + '</small><b id="popBig">' + esc(big) + '</b>'
      + '<p>' + esc(r.parts.join(' · ')) + '</p></div>'
      + ((r.all != null ? r.all < 0 : r.units < 0) ? breathHTML() : '')      // take a breath (v1.4.108)
      + plan.feedback
      + popBoxesHTML(plan)
      // The round details and Beta analytics are on "Behind the Advice" (23 Dec);
      // without that tab (its file missing) they stay here.
      + (window.BJFAnalysis2 ? '' : review + moreHTML(plan))
      + sessionHTML(plan)
      + '<div class="pop-btns"><button type="button" class="primary" id="popNext">Next round</button><button type="button" class="ai-now" id="popBets">Change bets</button></div></div>';
    if (display) document.body.appendChild(d);
    // Optional second view. A missing asset must never block settlement.
    try {
      if (window.BJFAnalysis2) {
        var visit = plan.visit, shoeInfo = shoeNow(visit);
        var logged = F.rounds(visit).filter(function (rd) {
          return shoeOf(shoeInfo.marks, rd.at) === shoeInfo.no;
        });
        var played = [], errors = [];
        look.boxes.forEach(function (box, i) {
          if (!box.hands[0].cards.length) return;
          played.push(Object.assign({number:i+1}, stakeOf(i)));
          box.hands.forEach(function (h) {
            stepsOf(h).forEach(function (st) {
              if (st.answer !== st.did) errors.push(st.situation + ' — ' + ({H:'Hit',S:'Stand',D:'Double',P:'Split'}[st.answer] || st.answer));
            });
          });
        });
        var advice = plan.session;
        window.BJFAnalysis2.mount(d.querySelector('.pop-box'), d.querySelector('.pop-result'),
          d.querySelector('.pop-btns'), {
            shared: plan, bets: played, errors: errors, verdict: advice.verdict, reason: advice.why[0],
            detailsHTML: review, betaHTML: moreHTML(plan),
            rounds: logged, scope: shoeInfo.marks.length ? 'Since your last shoe marker' : 'This visit',
            practice: false,
            model: window.BJFEnteredModel && window.BJFEnteredModel.review(logged, played.length, F,
              JSON.stringify([visit && visit.id, shoeInfo.marks]), look.roundId)
          });
      }
    } catch (err) { console.warn('Analysis 2 unavailable', err); }
    if (recordedVisit) {
      try { archiveReview(d.querySelector('.pop-box'),recordedVisit); }
      catch (err) { console.warn('Could not save review',err); }
    }
  }
  /* His practice decisions (v1.4.99), from his account when signed in: how
     often he met each hand in practice and played it off the chart. Kept on the
     phone for when there is no signal; dropped when he is signed out. */
  var PKEY = 'bjfHippo.practice', practice = null;
  try { practice = JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch (e) { practice = null; }
  /* His habits (v1.4.108) use it too, so it loads whenever he is signed in (it
     was Beta analytics only). After a win / after a loss (?after=1) is the
     heavier part: asked for at most every 12 hours, kept with the rest. */
  var AFTER_EVERY = 12 * 3600 * 1000;
  function practiceSig(p) { return p ? [p.decisions, p.mistakes, p.after ? JSON.stringify(p.after) : ''].join('|') : ''; }
  function loadPractice() {
    if (navigator.onLine === false) return;
    var wantAfter = !practice || !practice.afterAt || Date.now() - practice.afterAt > AFTER_EVERY;
    var was = practiceSig(practice);
    fetch('/api/card/practice' + (wantAfter ? '?after=1' : ''), { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { practice = null; try { localStorage.removeItem(PKEY); } catch (e) { /* */ } practiceChanged(was); return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j || !j.situations) return;
      if (wantAfter) j.afterAt = Date.now();
      else if (practice) { j.after = practice.after; j.afterAt = practice.afterAt; }
      practice = j;
      try { localStorage.setItem(PKEY, JSON.stringify(j)); } catch (e) { /* storage off */ }
      practiceChanged(was);
    }).catch(function () { /* no signal: the copy on the phone */ });
  }
  /** Redraws what uses his practice, only if it changed. */
  function practiceChanged(was) {
    if (practiceSig(practice) === was) return;
    if (!$('tab-lookup').hidden && !$('roundPop')) renderLookup();
    var hp = $('habits');
    if (hp && !$('tab-history').hidden) hp.outerHTML = habitsHTML();
    if (!$('tab-chart').hidden) renderChart();
  }
  /* A habit hand as two cards, for the card's own play: practice keeps two-card
     and three-card hands under one name ("Hard 10 v 9"), and the play it kept
     can be the three-card one. */
  function sitCards(key) {
    var p = String(key).split(':'), t = Number(p[1]);
    if (p[0] === 'P') return [p[1], p[1]];
    if (p[0] === 'S') return t >= 13 && t <= 20 ? ['A', String(t - 11)] : null;
    var a = Math.min(10, t - 2), b = t - a;
    if (a === b) { a -= 1; b += 1; }
    return b >= 2 && b <= 10 && a >= 2 && a <= 10 && a !== b ? [String(a), String(b)] : null;
  }
  function cardPlay(key) {
    var c = sitCards(key);
    if (!c) return null;
    try { return H.decide(c.map(suit), String(key).split(':')[2] + 'S').name; } catch (e) { return null; }
  }
  /** His habit hands with the card's play for two cards; the first `max`. */
  function myHabits(max) {
    return F.habits(practice, 12).map(function (x) { x.card = cardPlay(x.key); return x; })
      .filter(function (x) { return x.card && x.card !== x.usually; }).slice(0, max || 3);
  }
  var HABIT_DID = { Hit: 'hit', Stand: 'stood on', Double: 'doubled', Split: 'split' };   // not PAST: that one is taken (line 255)
  function habitDid(x) {
    return (x.usually && HABIT_DID[x.usually] ? 'you ' + HABIT_DID[x.usually] + ' it ' : 'you played it off the card ') + F.oneIn(x.off, x.times);
  }
  function habitLi(x) {
    return '<li><b>' + esc(x.hand) + '</b> → <b>' + esc(x.card) + '</b> <small>' + esc(habitDid(x)) + ' in practice</small></li>';
  }
  /* Before you deal (v1.4.108): at the top of Lookup until the first card of
     the day, or until he taps Got it. His habit hands, today's stop point and
     side-bet limits for his main bet, and that a round never changes the next
     cards. */
  var BDKEY = 'bjfHippo.beforeDone';
  function beforeDealHTML() {
    var done = '';
    try { done = localStorage.getItem(BDKEY) || ''; } catch (e) { /* storage off */ }
    if (done === todayStr()) return '';
    if (look.dealer.length || look.boxes.some(function (b) { return b.hands[0].cards.length; })) return '';
    var v = findVisit(loadReal());
    if (v && (v.lookups || []).length) return '';
    var hs = myHabits(3), main = stakeOf(look.active).main || 0;
    var html = '<div class="before-deal" id="beforeDeal" role="note"><div class="bd-head"><b>Before you deal</b>'
      + '<button type="button" class="link" id="beforeDone">Got it</button></div>';
    if (hs.length) html += '<div class="bd-sec" id="bdHands"><span class="bd-label">Your hands to remember</span><ul>' + hs.map(habitLi).join('') + '</ul></div>';
    // The stop point only (v1.4.108): side bets follow the combined limit, which the advice strip shows.
    html += '<div class="bd-sec" id="bdToday"><span class="bd-label">Today</span><ul>' + (main
      ? '<li>Stop at <b>−' + money(main * F.STOP_LOSS_BETS) + '</b> (' + F.STOP_LOSS_BETS + ' main bets of ' + money(main) + ')</li>'
      : '<li>Set your main bet on the Bets tab to see your stop point.</li>') + '</ul></div>'
      + '<p class="bd-note">Every round is a new deal: a win, a loss or a run of either does not change the next cards.</p>';
    if (!hs.length && signedIn === false) html += '<p class="bd-note muted">Sign in to see the hands you most often play off the card in practice.</p>';
    return html + '</div>';
  }
  /* After a losing round (v1.4.108), in the pop-up: on the first loss of the
     session and after three in a row. With his own practice figures when they
     show it; never a reason to bet more or less. */
  function breathHTML() {
    var v = findVisit(loadReal()), rs = v ? F.rounds(v).filter(function (x) { return !x.problems.length; }) : [];
    var nets = rs.map(function (x) { return x.hands.reduce(function (t, e) { return t + (e.money != null ? e.money : (e.units || 0)) + (e.side_money || 0); }, 0); });
    var losses = nets.filter(function (x) { return x < 0; }).length, run = 0;
    for (var i = nets.length - 1; i >= 0 && nets[i] < 0; i--) run += 1;
    if (!(losses === 1 && run === 1) && run !== 3) return '';
    var av = F.afterView(practice && practice.after), ev = [];
    if (av && av.pace) ev.push('you start the next round about ' + av.pace.sooner_s + ' s sooner');
    if (av && av.off_card) ev.push('play off the card ' + (av.off_card.times ? av.off_card.times + '× as often' : 'more often'));
    return '<div class="pop-breath" id="popBreath" role="note"><b>' + (run === 3 ? 'Three losses in a row. ' : '') + 'Take a breath before the next bet.</b> <span>'
      + (ev.length ? 'In practice, after a losing round ' + ev.join(' and ') + '.' : 'A loss does not make the next hand likelier to win.') + '</span></div>';
  }
  /* Your habits (v1.4.108), on the Analysis tab: from his practice games. */
  function habitsHTML() {
    var nf = function (x) { return Number(x || 0).toLocaleString('en-GB'); };
    var html = '<details class="figs habits" id="habits" open><summary><h2>Your habits</h2></summary>';
    if (!practice) return html + '<p class="muted small" id="habNone">' + (signedIn === false ? 'Sign in to see your habits from your practice games.'
      : 'Your habits from your practice games show here when you are signed in and online.') + '</p></details>';
    if (!practice.decisions) return html + '<p class="muted small" id="habNone">No practice games in your account yet: play some and your habits show here.</p></details>';
    var hs = myHabits(3), av = F.afterView(practice.after), cs = F.costShare(practice);
    var row = function (label, body, id) { return '<tr id="' + id + '"><th>' + label + '</th><td>' + body + '</td></tr>'; };
    html += '<p class="muted small">From your practice games: ' + nf(practice.rounds) + ' rounds, ' + nf(practice.decisions) + ' decisions. About how you have played, not about the next card.</p>'
      + '<table class="figtab habit-tab">'
      + row('The card', 'Off it ' + nf(practice.mistakes) + ' time' + (practice.mistakes === 1 ? '' : 's') + ' in ' + nf(practice.decisions) + ' decisions'
        + (practice.mistakes ? ' (about 1 in ' + nf(Math.round(practice.decisions / practice.mistakes)) + ')' : '') + '.', 'habCard')
      + row('Hands to remember', hs.length ? '<ul class="hab-list">' + hs.map(habitLi).join('') + '</ul>'
        : 'None: no hand you play off the card much more often than the rest.', 'habHands');
    if (av) {
      var al = [];
      if (av.pace) al.push('you start the next round about <b>' + av.pace.sooner_s + ' s sooner</b> (' + av.pace.after_loss_s + ' s, against ' + av.pace.after_win_s + ' s after a win)');
      if (av.off_card) al.push('you play off the card <b>' + (av.off_card.times ? av.off_card.times + '× as often' : 'more often') + '</b> ('
        + av.off_card.after_loss_per_1000 + ' against ' + av.off_card.after_win_per_1000 + ' per 1,000 decisions)');
      html += row('After a losing round', al.length ? 'In practice ' + al.join(', and ') + '. Take a breath before the next bet.'
        : 'You play the same after a loss as after a win: no rushing, no extra plays off the card.', 'habLoss')
        + row('After a winning round', 'You raise your main bet <b>' + av.raise.after_win_pct + '%</b> of the time (after a loss, ' + av.raise.after_loss_pct
          + '%). A win does not make the next round likelier to win.', 'habWin');
    } else {
      html += row('After a win or a loss', 'Shows once your practice has 30 rounds after a win and 30 after a loss.', 'habAfter');
    }
    if (cs) html += row('Side bets', 'In practice they were <b>' + cs.side_staked_pct + '%</b> of what you put out'
      + (cs.side_cost_pct != null ? ' and <b>' + cs.side_cost_pct + '%</b> of what the table cost you' : '') + '.', 'habSide');
    return html + '</table></details>';
  }
  function closePop() { var d = $('roundPop'); if (d) d.remove(); }
  /* The round review in the pop-up (v1.4.88), between the boxes and the
     advice, worked out on the phone after every round: what was out this round
     (main and side apart), his decisions against the card with how much each
     mistake costs, how many boxes to keep (never more), what changed in the
     advice since the last round and why, and his own pattern from every hand he
     has entered. Winning is never a reason for more boxes or bigger bets. */
  var LASTADV = 'bjfHippo.lastAdvice';
  function severity(c) { return c == null ? '' : c >= 0.10 ? 'big' : c >= 0.02 ? 'costly' : 'small'; }
  /** How often he has met this spot, and played it off the card, in every hand he has entered. */
  function spotHistory(sit) {
    var times = 0, off = 0;
    nightsAll().forEach(function (v) { F.rounds(v).forEach(function (r) { if (r.problems.length) return;
      r.hands.forEach(function (e) { (e.steps || []).forEach(function (st) { if (st.situation === sit) { times += 1; if (st.did !== st.answer) off += 1; } }); }); }); });
    return { times: times, off: off };
  }
  function boxAdvice(n, out, A2, offNow, stopAt) {
    if (n <= 1) return { advice: 'Keep 1 box', why: 'One box: the fewest decisions and the least out a round.' };
    var drop = 'Drop to ' + (n - 1) + ' box' + (n - 1 === 1 ? '' : 'es');
    var reasons = [];
    if (A2.recent_mistakes >= 3 || offNow >= 2)
      reasons.push((A2.recent_mistakes >= 3 ? 'After three recent mistakes' : 'After two mistakes this round') +
        ', drop a box to simplify your decisions.');
    if (stopAt && out >= stopAt / 4)
      reasons.push('You put out ' + money(out) + (out > stopAt / 4 ? ', above' : ', at') + ' the ' + money(stopAt / 4) + ' threshold (¼ of your stop limit).');
    if (reasons.length) return { advice: drop, why: reasons.join(' ') };
    return { advice: 'Keep ' + n + ' boxes', why: 'Your play and what you put out are steady. Winning is no reason to add one.' };
  }
  function adviceSnap(A2, bx) {
    var bets = {};
    A2.bets.forEach(function (b) { bets[b.key] = b.advice + (b.advice === 'Reduce' && b.to ? ' to ' + money(b.to) : ''); });
    return { verdict: A2.verdict, boxes: bx.advice, bets: bets };
  }
  function feedbackHTML(plan, off, decisions) {
    var session = plan.session, n = Math.min(session.rounds, 10);
    var history = (session.recent_errors || []).filter(function (e) { return e.id !== look.roundId; });
    var current = (session.recent_errors || []).find(function(e){ return e.id === look.roundId; });
    var title = plan.paused ? session.verdict : plan.boxes.advice;
    var text = '<section class="ram-note" aria-label="Your round feedback"><small>RAM · NEXT ROUND</small>'
      + '<strong>' + esc(title) + '</strong>';
    if (plan.paused) text += '<p>' + esc(session.why.join(' ')) + '</p>';
    if (!off.length) text += '<p>' + (decisions ? 'You followed the chart on every decision this round.' : 'No decision was recorded this round.') + '</p>';
    var lead = session.recent_mistakes;
    if (off.length && !current) text += '<p>This round is shown separately from the checked history.</p>';
    if (lead) text += '<b>' + lead + (lead === 1 ? ' mistake in ' : ' mistakes in ') + n
      + (n === 1 ? ' checked round' : ' checked rounds') + '</b>';
    function describe(e) {
      var st = e.st;
      var spot = (st.situation || 'Recorded hand').replace(/^Pair of 10s v /,'20 v ').replace(' v ', ' against ');
      var move = PAST[st.did] || st.did, right = H.NAMES[st.answer] || st.answer;
      var where = (e.no ? 'Round ' + e.no : current ? 'Round ' + current.no + ' · now' : 'This round') + ' · Box ' + e.box + (e.hand ? ' · Hand ' + e.hand : '');
      return '<li><small>' + esc(where) + '</small>' + esc(spot) + ' · ' +
        esc(st.implied ? 'Stood (inferred)' : 'You ' + move) + '. <b>' + esc(right) + '.</b></li>';
    }
    var entries = off.concat(history.slice().reverse());
    // Count the same situation, actual move and chart answer together.
    // Keep separate mistakes against different dealer upcards distinct.
    var repeats = new Map();
    entries.forEach(function (e) {
      var st = e.st;
      if (!st.situation) return;
      var key = JSON.stringify([st.situation,st.did,st.answer]);
      var group = repeats.get(key) || {st:st, count:0};
      group.count++;
      repeats.set(key,group);
    });
    var repeated = Array.from(repeats.values()).sort(function(a,b){ return b.count-a.count; })[0];
    if (repeated && repeated.count > 1) {
      var st = repeated.st;
      var spot = st.situation.replace(/^Pair of 10s v /,'20 against ').replace(' v ', ' against ');
      text += '<p>' + esc(spot) + ' · ' + esc(PAST[st.did] || st.did) +
        (repeated.count === 2 ? ' twice' : ' ' + repeated.count + ' times') +
        '. Next time, <b>' + esc((H.NAMES[st.answer] || st.answer).toLowerCase()) + '</b>.</p>';
    }
    if (entries.length) {
      text += '<ul>' + entries.slice(0,3).map(describe).join('') + '</ul>';
      if (entries.length > 3) text += '<details><summary>Show ' + (entries.length-3)
        + ' more mistakes</summary><ul>' + entries.slice(3).map(describe).join('') + '</ul></details>';
    }
    if (!plan.paused) {
      text += '<p>' + esc(plan.boxes.why) + '</p>';
      // Each bet's reason is on "Behind the Advice" (23 Dec); the chips in each box say what to do.
    }
    return text + '</section>';
  }
  /* The all-boxes side-bet summary ("Expected loss per round · all boxes") is
     gone from the Bets tab and the round pop-up: the per-box advice below says
     the same, box by box (the user, 23 Dec). */
  // Settings and Lookup use all configured boxes. The completed round
  // uses only played boxes and excludes dropped boxes from the next cap.
  function settingsAdvice(bi, quick) {
    var v = findVisit(loadReal()), nights = nightsAll();
    var all = look.boxes.map(function (_, i) {
      var full = !quick && i === bi;
      return F.advise(v, nights, stakeOf(i), {noSim: !full, cards: full});
    });
    var selected = all[bi];
    if (selected.verdict === 'Keep playing' && F.combine)
      selected.risk = F.combine(all, all.map(function (_, i) { return i; }));
    return selected;
  }
  function popupPlan(recordedVisit) {
    var visit = recordedVisit || findVisit(loadReal()), nights = nightsAll(), played = [], byBox = {};
    look.boxes.forEach(function (box, i) {
      if (box.hands[0].cards.length) played.push(i);
    });
    var active = played.includes(look.active) ? look.active : played[0];
    played.forEach(function (i) {
      var full = active === i && betaOn();
      byBox[i] = F.advise(visit, nights, stakeOf(i), { noSim: !full, cards: full });
    });
    var session = byBox[active];
    return { visit: visit, played: played, byBox: byBox, active: active, session: session,
      paused: session.verdict !== 'Keep playing', labels: STRIP_LABEL, action: actionText };
  }
  function actionText(b) {
    return b.advice + (b.advice === 'Reduce' && b.to != null ? ' to ' + money(b.to) : '');
  }
  function sessionHTML(plan) {
    if (plan.paused) return '';                  // Ram's note already says it (23 Dec)
    var s = plan.session;
    var tone = s.verdict === 'Stop for today' ? 'v-stop' : plan.paused ? 'v-break' : 'v-keep';
    return '<div class="coach-strip" id="popAdvice"><span class="cs-title">This session</span> '
      + '<span class="cs-verdict ' + tone + '">' + esc(s.verdict) + '</span> '
      + '<span class="cs-next">' + esc(s.why[0] || '') + '</span></div>';
  }
  function reviewHTML(plan) {
    var nBox = 0, main = 0, side = 0, all = 0, ok = 0, off = [];
    look.boxes.forEach(function (b, i) {
      if (!b.hands[0].cards.length) return;
      nBox += 1;
      var m = mainOf(b), x = stakeOf(i);
      b.hands.forEach(function (h, j) {
        main += m * (h.doubled ? 2 : 1);
        stepsOf(h).forEach(function (st) {
          all += 1;
          if (st.did === st.answer) ok += 1;
          else off.push({ box:i+1, hand:b.hands.length>1 ? j+1 : null, st: st, cost: typeof st.ev_cost === 'number' && m ? st.ev_cost * m : null });
        });
      });
      side += (x.pairs || 0) + (x.trilux || 0) + (x.trilux ? x.super3 || 0 : 0);
    });
    var A2 = plan.session;
    var stopAt = (stakeOf(plan.active).main || 0) * F.STOP_LOSS_BETS;
    var bx = plan.boxes = plan.paused ? { advice: A2.verdict, why: 'No new wagers.' }
      : boxAdvice(nBox, main + side, A2, off.length, stopAt);
    plan.count = plan.paused ? 0 : nBox;
    if (/^Drop/.test(bx.advice)) {
      plan.count--;
      plan.drop = plan.played[nBox - 1];
      bx.why += ' Leave Box ' + (plan.drop + 1) + ' out.';
    }
    if (!plan.paused && F.combine) plan.risk = F.combine(plan.byBox, plan.played, plan.drop);
    plan.feedback = feedbackHTML(plan, off, all);
    var row = function (label, body, id) { return '<div class="rv-row"' + (id ? ' id="' + id + '"' : '') + '><b>' + label + '</b><span>' + body + '</span></div>'; };
    var html = '<div class="pop-review" id="popReview">';
    // What was out this round.
    html += row('Out this round', money(main) + ' main · ' + money(side) + ' side · <b>' + money(main + side) + '</b> in all', 'rvOut');
    // No Decisions or Boxes rows here any more (23 Dec): his mistakes are in Ram's
    // note and in each box's panel, and the box advice heads Ram's note.
    // What changed in the advice since the last round, and why.
    var now = adviceSnap(A2, bx), prev = null;
    try { prev = JSON.parse(localStorage.getItem(LASTADV) || 'null'); } catch (e) { prev = null; }
    try { localStorage.setItem(LASTADV, JSON.stringify(now)); } catch (e) { /* storage off */ }
    if (prev && !plan.paused && plan.drop == null) {
      var ch = [];
      if (prev.verdict !== now.verdict) ch.push(esc(prev.verdict) + ' → <b>' + esc(now.verdict) + '</b>: ' + esc(A2.why[0] || ''));
      A2.bets.forEach(function (b) {
        var was = prev.bets && prev.bets[b.key], is = now.bets[b.key];
        if (was && was !== is) {
          var why = b.reasons.filter(function (t) { return /raised|started|chas|after|mistake|creep/i.test(t); })[0] || b.reasons[0] || '';
          ch.push(STRIP_LABEL[b.key] + ': ' + esc(was) + ' → <b>' + esc(is) + '</b>: ' + esc(why));
        }
      });
      if (prev.boxes !== now.boxes && /^Drop/.test(now.boxes)) ch.push('Boxes: <b>' + esc(now.boxes) + '</b>: ' + esc(bx.why));
      html += row('Since last round', ch.length ? ch.join('<br>') : 'No change: the same advice as the last round.', 'rvChange');
    }
    // His own pattern, from every hand he has entered.
    var pat = '';
    var worst = off.slice().sort(function (a, b) { return (b.cost || 0) - (a.cost || 0); })[0];
    if (worst) {
      var hs = spotHistory(worst.st.situation);
      pat = esc(worst.st.situation) + ': off the card ' + hs.off + ' of ' + hs.times + ' time' + (hs.times === 1 ? '' : 's') + ' so far. The card says <b>' + esc((H.NAMES[worst.st.answer] || worst.st.answer).toLowerCase()) + '</b>.';
      var pix = F.practiceIndex(practice), pr = pix && pix[F.canonSit(worst.st.situation)];
      if (pr) pat += ' In practice: off ' + pr.wrong.toLocaleString('en-GB') + ' of ' + pr.n.toLocaleString('en-GB') + (pr.n >= 5 && pr.wrong / pr.n < 0.2 ? ': you know it; it slipped at the table.' : '.');
    } else {
      var cr = F.cardsReport(nightsAll()), top = cr.costliest_spots[0];
      pat = 'All as the card this round.' + (top ? ' Your costliest habit: ' + esc(top.spot) + ' (off ' + top.off + ' of ' + top.times + '): the card says <b>' + esc((H.NAMES[top.card_says] || top.card_says).toLowerCase()) + '</b>.' : '');
    }
    if (A2.bets_vs_start >= 1.5) pat += ' Your bets are ' + A2.bets_vs_start + '× where you started this session.';
    html += row('Your pattern', pat, 'rvPattern');
    // His limits for the session (the stop point and the break, as the analysis gives them).
    html += row('Limits', stopAt ? 'Stop at <b>−' + money(stopAt) + '</b> (now ' + signedMoney(A2.net) + ') · a break after round ' + F.LONG_SESSION + ' (' + A2.rounds + ' played)'
      : 'Set your main bet on the Bets tab for a stop point.', 'rvLimits');
    return html + '</div>';
  }

  /* More analysis (v1.4.89), folded under the advice in the pop-up: the exact
     chance of each side-bet hand on a fresh six-deck shoe, about how many hands
     between them, the chance of at least one over the next 50 rounds with his
     boxes, his own hands against those chances, and what he has out and what it
     costs at his bets against the advised ones. The maths only; the feedback
     lines say it in his terms. Nothing here is a reason to bet more. */
  /* Analysis confidence (v1.4.90), at the top of More analysis: how many
     verified hands the analysis stands on (impossible rounds and deleted
     visits left out), and for each pattern it shows how sure it can be that
     the pattern is real and not chance, and what would firm it up. Not a
     prediction of the next round; never an accuracy percentage. */
  var CONF_CLS = { Insufficient: 'c0', Low: 'c1', Moderate: 'c2', High: 'c3' };
  function confidenceHTML(cr, products) {
    var C = F.confidence(cr, products, practice);
    if (!C) return '';
    var html = '<h4>1. How sure the analysis is</h4><div class="pm-conf" id="pmConf"><p class="pm-conf-head"><b>' + C.hands.toLocaleString('en-GB') + '</b> verified hand' + (C.hands === 1 ? '' : 's')
      + ' analysed, of a ' + C.milestone.toLocaleString('en-GB') + '-hand milestone'
      + (C.hands ? ' · suits on ' + C.with_suits : '') + (C.rounds_left_out ? ' · ' + C.rounds_left_out + ' round' + (C.rounds_left_out === 1 ? '' : 's') + ' left out (impossible cards)' : '') + '</p>'
      + '<div class="pm-bar" aria-hidden="true"><span style="width:' + Math.min(100, C.hands / C.milestone * 100).toFixed(1) + '%"></span></div>'
      // His practice games count for his play (v1.4.99): signed in, kept apart from the casino hands.
      + '<p class="pm-practice" id="pmPractice">' + (C.practice && C.practice.rounds
        ? 'Your play also counts <b>' + C.practice.rounds.toLocaleString('en-GB') + ' practice rounds</b> (' + C.practice.decisions.toLocaleString('en-GB') + ' decisions) from your account, shown apart from the casino.'
          + ' The side-bet hands count the casino only: the practice shoe is the app\'s own.'
        : C.practice ? 'No practice rounds in your account yet: your play is judged on the casino hands only.'
          : signedIn === false ? 'Sign in to count your practice games too (your play only).' : 'Your practice games count when you are signed in and online.') + '</p>';
    if (cr && (cr.ranks.looks_like_a_shoe === false || cr.suits.looks_like_a_shoe === false)) {
      html += '<p class="hvoid">⚠ The cards entered do not look like a real shoe: these patterns may come from mis-taps or test entries, not from the game.</p>';
    }
    if (C.patterns.length) {
      html += '<table class="figtab pm-tab" id="pmConfTab"><tr><th>Pattern</th><th>What your hands show</th><th>Confidence</th><th>For stronger evidence</th></tr>'
        + C.patterns.map(function (x) {
          var more = !x.next_level ? '—' : x.kind === 'decision' ? 'meet it ' + x.more_times + ' more time' + (x.more_times === 1 ? '' : 's') + ' (' + x.next_level + ')'
            : 'about ' + x.more_hands.toLocaleString('en-GB') + ' more hands (' + x.next_level + ')';
          return '<tr><th>' + esc(x.pattern) + '<small>' + esc(x.about) + '</small></th><td>' + esc(x.finding) + '</td><td><span class="conf ' + CONF_CLS[x.level] + '">' + x.level + '</span></td><td>' + esc(more) + '</td></tr>';
        }).join('') + '</table>';
    } else {
      html += '<p class="muted small">No patterns yet: they appear as you enter rounds.</p>';
    }
    return html + '<p class="figs-note"><b>This is about your past hands, not the next round.</b> It says how sure the analysis can be that a pattern is real and not chance. '
      + 'No number of hands makes the next card predictable, and no accuracy is promised: ' + C.milestone.toLocaleString('en-GB') + ' hands is a milestone for clearer patterns, not a guarantee.</p></div>';
  }
  function pctOf(p) { return (p * 100).toFixed(p >= 0.01 ? 2 : p >= 0.001 ? 3 : 4).replace(/0+$/, '').replace(/\.$/, '') + '%'; }
  /* Beta analytics (v1.4.98): what was "More analysis" (hidden in v1.4.97),
     back in the pop-up, folded, as figures still being tried out: Ram says
     which help, and those stay. */
  /* Local only for now (v1.4.100, the user: "keep it in local only, not live"):
     Beta analytics shows when the card runs on this computer (localhost), not on
     the live site; the tests turn it on elsewhere with bjfHippo.beta = on. */
  /* Live too since v1.4.107 (the user, 23 Dec: "make beta analytics live too").
     bjfHippo.beta = off still hides it on a phone, if ever wanted. */
  function betaOn() {
    try { return localStorage.getItem('bjfHippo.beta') !== 'off'; } catch (e) { return true; }
  }
  function moreHTML(plan) {
    if (!betaOn()) return '';
    var played = plan.played, n = played.length, bi = plan.active, A2 = plan.session;
    var plays = { pairs: false, trilux: false, super3: false };
    played.forEach(function (i) { var x = stakeOf(i); if (x.pairs) plays.pairs = true; if (x.trilux) plays.trilux = true; if (x.trilux && x.super3) plays.super3 = true; });
    var any = plays.pairs || plays.trilux || plays.super3;
    var cats = F.sideCategories().filter(function (c) { return !any || plays[c.product]; });
    var cols = n > 1 ? [1, n] : [1];
    var html = '<details class="pop-more" id="popBeta"><summary class="pm-btn">Beta analytics</summary><div class="pm-body">'
      + '<p class="pm-intro" id="pmIntro">Still being tested. These figures come from our analysis engine and are here for you to try. Tell us which ones help you: we\'ll keep those and remove the rest.</p>';
    html += confidenceHTML(A2.cards, any ? ['Pairs', 'TriLux', 'Super3'].filter(function (l) { return plays[l === 'Pairs' ? 'pairs' : l === 'TriLux' ? 'trilux' : 'super3']; }) : null);
    // The chances.
    html += '<h4>2. Side-bet chances' + (any ? ' (the bets you play)' : '') + '</h4><table class="figtab pm-tab" id="pmOdds"><tr><th>Hand</th><th>Pays</th><th>Each hand</th><th>About 1 in</th>'
      + cols.map(function (k) { return '<th>Next 50 rounds' + (n > 1 ? ', ' + k + ' box' + (k > 1 ? 'es' : '') : '') + '</th>'; }).join('') + '</tr>'
      + cats.map(function (c) {
        return '<tr><th>' + c.label + ' · ' + esc(c.hand) + '</th><td>' + c.pays + ' to 1</td><td>' + pctOf(c.p) + '</td><td>' + Math.round(1 / c.p).toLocaleString('en-GB') + ' hands</td>'
          + cols.map(function (k) { var q = F.atLeastOnce(c.p, 50 * k) * 100; return '<td>' + (q > 99 ? '&gt;99' : q < 1 ? '&lt;1' : Math.round(q)) + '%</td>'; }).join('') + '</tr>';
      }).join('') + '</table>'
      + '<p class="figs-note">A fresh six-deck shoe; "next 50 rounds" is the chance of at least one. These are the same every round: past hands do not change them.</p>';
    // His hands against the chances.
    var got = ((A2.cards || {}).side_bet_hands || []).filter(function (x) { return x.out_of; });
    if (got.length) {
      html += '<h4>3. Your hands against the odds</h4><table class="figtab pm-tab" id="pmGot"><tr><th>Hand</th><th>You got</th><th>Six decks give</th><th></th></tr>'
        + got.map(function (x) {
          return '<tr><th>' + esc(x.hand) + '</th><td>' + x.got + ' in ' + x.out_of + '</td><td>' + (x.six_decks_give === '<0.1' ? 'under 0.1' : 'about ' + x.six_decks_give) + '</td>'
            + '<td class="ac-v ' + (x.verdict === 'about normal' ? 'ok' : 'odd') + '">' + esc(x.verdict) + '</td></tr>';
        }).join('') + '</table>';
    }
    if (plan.paused) return html + '<p>' + esc(A2.verdict) + ' · No new wagers.</p></div></details>';
    // What he has out, and what it costs, at his bets and at the advised ones (every box he played).
    var outNow = 0, outAdv = 0, costNow = 0, costAdv = 0;
    var rate = { main: F.MAIN_COST_PER_100, pairs: F.SIDE_COST_PER_100.pairs, trilux: F.SIDE_COST_PER_100.trilux, super3: F.SIDE_COST_PER_100.super3 };
    played.forEach(function (i) {
      var x = stakeOf(i), adv = plan.byBox[i];
      adv.bets.forEach(function (b) {
        var now = b.key === 'super3' && !x.trilux ? 0 : (x[b.key] || 0);
        var to = b.advice === 'Remove' ? 0 : b.advice === 'Reduce' && b.to != null ? b.to : now;
        if (b.key === 'super3' && adv.bets.filter(function (t) { return t.key === 'trilux'; })[0].advice === 'Remove') to = 0;
        if (i === plan.drop) to = 0;
        outNow += now; outAdv += to; costNow += now * rate[b.key] / 100; costAdv += to * rate[b.key] / 100;
      });
    });
    var sm = /^Drop/.test(plan.boxes.advice) ? null : A2.simulation;
    if (/^Drop/.test(plan.boxes.advice)) html += '<p>Comparison assumes you drop Box ' + (played[n - 1] + 1) + '.</p>';
    html += '<h4>4. Your bets against the advised bets' + (n > 1 ? ' (all ' + n + ' boxes)' : '') + '</h4><table class="figtab pm-tab" id="pmExposure"><tr><th></th><th>Now</th><th>Advised</th></tr>'
      + '<tr><th>Out a round</th><td>' + money(outNow) + '</td><td>' + money(outAdv) + '</td></tr>'
      + '<tr><th>Costs a round, on average</th><td>' + money(plan.risk ? plan.risk.oldTotal : Math.round(costNow * 100) / 100) + '</td><td>' + money(plan.risk ? plan.risk.newTotal : Math.round(costAdv * 100) / 100) + '</td></tr>'
      + (sm ? '<tr><th>Next 50 rounds' + (n > 1 ? ' (Box ' + (bi + 1) + ')' : '') + '<small>on average; 8 times in 10 between</small></th><td>' + signed(sm.now.expected) + '<small>' + signed(sm.now.low) + ' to ' + signed(sm.now.high) + '</small></td>'
        + '<td>' + (sm.advised ? signed(sm.advised.expected) + '<small>' + signed(sm.advised.low) + ' to ' + signed(sm.advised.high) + '</small>' : 'the same') + '</td></tr>' : '')
      + '</table>';
    // Use the same local explanations offline and online.
    var focus = bi === plan.drop ? played[0] : bi;
    html += '<h4>5. Feedback on each bet</h4>';
    html += '<ul class="pm-feedback" id="pmFeedback">' + plan.byBox[focus].bets.filter(function (b) { return b.stake; }).map(function (b) {
      return '<li><b>Box ' + (focus + 1) + ' · ' + esc(b.label) + '</b> ' + esc(plan.action(b)) + ' · ' + esc(b.reasons[0] || '') + '</li>';
    }).join('') + '</ul>';
    return html + '<p class="pm-outro" id="pmOutro">Past hands don\'t change the chances, and nothing here is a reason to bet more.</p></div></details>';
  }

  /* Each box in the pop-up (v1.4.86), as the practice game shows a round: the
     dealer's cards, then for every box its bets, its cards with their suits and
     total, the result in £, each decision against the card, and what each
     side bet did. */
  function popBoxesHTML(plan) {
    var html = '<div class="pop-boxes" id="popBoxes"><div class="pb-dealer-row"><b>Dealer</b>' + minis(look.dealer, look.dealerSuits)
      + '<span class="pbr-tot">' + (look.dealer.length > 1 ? esc(tot(look.dealer)) : 'face-up card') + '</span></div>';
    look.boxes.forEach(function (b, i) {
      if (!b.hands[0].cards.length) return;
      var m = mainOf(b), x = stakeOf(i), n = boxNet(b), side = sideNet(b);
      var all = m ? n * m + side : null;
      var betsTxt = [m ? money(m) : 'no main bet', x.pairs ? 'Pairs ' + money(x.pairs) : '', x.trilux ? 'TriLux ' + money(x.trilux) : '', x.super3 && x.trilux ? 'Super3 ' + money(x.super3) : '']
        .filter(Boolean).join(' · ');
      html += '<div class="pbr ' + resCls(all != null ? all : n) + '" data-popbox="' + (i + 1) + '"><div class="pbr-head"><b>Box ' + (i + 1) + '</b><span class="pbr-bets">' + esc(betsTxt) + '</span>'
        + '<span class="pbr-net">' + (all != null ? signedMoney(all) : esc(netShort(n, m))) + '</span></div>';
      b.hands.forEach(function (h, j) {
        var o = outcome(h);
        html += '<div class="pbr-hand">' + (b.hands.length > 1 ? '<span class="pbr-lab">Hand ' + (j + 1) + '</span>' : '') + minis(h.cards, h.suits)
          + '<span class="pbr-tot">' + esc(tot(h.cards)) + (h.doubled ? ' · doubled' : '') + '</span>'
          + (o ? '<span class="pbr-res">' + esc(resultText(o, m)) + '</span>' : '') + '</div>';
        var steps = stepsOf(h);
        if (steps.length) {
          html += '<div class="pbr-steps">' + steps.map(function (st) {
            var good = st.did === st.answer;
            // The EV of what he did, and of the card's play when it was not (v1.4.105), at this box's bet.
            var pe = m ? playEvs(st.cards, upCard(), h.split) : null, vd = pe && pe[st.did], vc = pe && pe[st.answer];
            var ev = typeof vd === 'number' ? ' <span class="pbr-ev">EV ' + evMoney(vd * m, Math.abs(vd * m) < 10 || (!good && typeof vc === 'number' && Math.round(vd * m) === Math.round(vc * m)))
              + (!good && typeof vc === 'number' ? ', the card\'s ' + evMoney(vc * m, Math.abs(vc * m) < 10 || Math.round(vd * m) === Math.round(vc * m)) : '') + '</span>' : '';
            return '<span class="pbr-step ' + (good ? 'ok' : 'bad') + '">' + (good ? '✓ ' : '✗ ') + esc(st.situation) + ': ' + (PAST[st.did] || st.did)
              + (good ? '' : ' · the card says ' + esc((H.NAMES[st.answer] || st.answer).toLowerCase())) + ev + '</span>';
          }).join('') + '</div>';
        }
      });
      var sb = sideBets(b);
      if (sb) {
        var lines = [['pairs', 'Pairs'], ['trilux', 'TriLux'], ['super3', 'Super3']].filter(function (k) { return sb[k[0]]; }).map(function (k) {
          var o2 = sb[k[0]], stake = x[k[0]];
          return '<span class="pbr-side ' + (o2.mult ? 'up' : 'down') + '">' + k[1] + ' ' + money(stake) + ': ' + esc(o2.mult ? o2.name + ', won ' + money(stake * o2.mult) : 'lost') + '</span>';
        });
        if (lines.length) html += '<div class="pbr-sides">' + lines.join('') + '</div>';
      }
      // This box's bets for the next round (v1.4.91): from its own stakes.
      var adv = plan.byBox[i];
      var onb = adv.bets.filter(function (bt) { return bt.stake > 0 && bt.advice !== 'Off' && bt.advice !== 'Not set'; });
      if (!plan.paused && i !== plan.drop && onb.length) html += '<div class="pbr-advice"><span class="pbr-lab">Next round</span>' + onb.map(function (bt) {
        return '<button type="button" class="cs-chip c-' + (ADV_CLS[bt.advice] || 'off') + '" data-tab="side"><b>' + STRIP_LABEL[bt.key] + ' ' + money(bt.stake) + '</b> '
          + esc(plan.action(bt)) + '</button>';
      }).join('') + '</div>';
      html += '</div>';
    });
    return html + '</div>';
  }

  /* Nothing starts over by itself (v1.4.66). A new round only on Next round
     (or Clear); a card that does not fit this round says why and changes
     nothing. Before, a card after the round was over started a new round, a
     dealer card after his 17 did too, and a card on a finished hand silently
     cleared it: the table seemed to empty on its own. */
  var hint = '';
  function youBlocked() {
    var b = box(), h = hand(b);
    if (roundOver()) return 'This round is finished. Tap ' + clearName() + ' to start the next one.';
    if (allClosed(b) && h.cards.length) {
      for (var i = 0; i < look.boxes.length; i++) {
        var x = look.boxes[i];
        if (i !== look.active && !allClosed(x)) return 'Box ' + (look.active + 1) + ' is finished. Tap Box ' + (i + 1) + ' for its cards.';
      }
      return (look.boxes.length > 1 ? 'Box ' + (look.active + 1) + ' is' : 'Your hand is') + ' finished (' + statusText(h) + '). '
        + 'The dealer\'s cards go under Dealer; Undo changes the hand; ' + clearName() + ' starts the next one.';
    }
    return '';
  }
  function dealerBlocked() {
    return dealerDone() ? 'The dealer has finished (' + value(look.dealer).total + '). Tap ' + clearName() + ' to start the next one.' : '';
  }
  /** The keypad's button that starts again: "Clear", or "Clear all" with several boxes. */
  function clearName() { return look.boxes.length > 1 ? 'Clear all' : 'Clear'; }
  function addCard(r) {
    var why = youBlocked();
    if (why) { hint = why; renderLookup(); return; }
    act(function () {
      var b = box();
      var h = hand(b);
      if (open(h)) { step(h, 'H'); h.steps[h.steps.length - 1].unsaid = true; }   // took a card without saying: a hit (unless he says otherwise next)
      h.cards.push(r);
      h.suits.push(armed);
      // No suit picked first: ask for it now, for this card.
      var at = armed || noSuit ? null : { who: 'you', box: look.active, hand: b.cur, i: h.cards.length - 1 };
      armed = '';
      h.pending = null;
      closeIfDone(h);
      nextOpen(b);
      if (!upCard()) {
        // The deal as the table deals it (v1.4.76): each box's first card in
        // turn, then the dealer's face-up card, then each box's second card.
        // (A second card tapped before the dealer's, as before, still works.)
        if (b.hands.length === 1 && h.cards.length >= 1) {
          var next = look.boxes[look.active + 1];
          if (next && !next.hands[0].cards.length) look.active += 1;
          else look.target = 'dealer';
        }
      } else if (b.hands.length === 1 && h.cards.length === 2 && !h.steps.length && dealingSecond()) {
        // His second card after the dealer's: on to the next box waiting for its second card.
        look.active = dealingSecond();
      } else if (b.hands.length === 1 && h.cards.length === 2 && !h.steps.length) {
        // The deal is in: play from the first box still open.
        for (var k = 0; k < look.boxes.length; k++) if (look.boxes[k].hands[0].cards.length && !allClosed(look.boxes[k])) { look.active = k; break; }
        if (allClosed(b)) toNextBox();
      } else if (allClosed(b)) toNextBox();
      pend = at;
    });
  }
  /** The first box dealt one card only (waiting for its second), or -1. */
  function firstWaiting() {
    for (var i = 0; i < look.boxes.length; i++) { var h0 = look.boxes[i].hands[0]; if (look.boxes[i].hands.length === 1 && h0.cards.length === 1) return i; }
    return -1;
  }
  /** During the second round of the deal: the next box after this one still waiting, or 0 (none). */
  function dealingSecond() {
    for (var i = look.active + 1; i < look.boxes.length; i++) { var h0 = look.boxes[i].hands[0]; if (look.boxes[i].hands.length === 1 && h0.cards.length === 1) return i; }
    return 0;
  }
  /** His box is played: on to the next box still to play, else the dealer's draws. */
  function toNextBox() {
    for (var i = 0; i < look.boxes.length; i++) {
      var x = look.boxes[i];
      if (x.hands[0].cards.length && !allClosed(x)) { look.active = i; look.target = 'you'; return; }
    }
    look.target = dealerDone() ? 'you' : 'dealer';    // his hands done (a bust too): the dealer's cards next
  }
  /** Nothing left to happen in this round: the dealer has finished, or every
   *  hand of his is settled already (all bust, say). */
  function roundOver() {
    if (dealerDone()) return true;
    var played = look.boxes.filter(function (x) { return x.hands[0].cards.length; });
    return played.length > 0 && played.every(function (x) { return x.hands.every(function (h) { return h.closed && outcome(h); }); });
  }
  function doAction(did) {
    var b = box(), h = hand(b);
    if (!decideHand(h)) return;
    var c = canDo(b, h);
    if ((did === 'D' && !c.D) || (did === 'P' && !c.P)) return;
    act(function () {
      if (c.late && (did === 'D' || did === 'P')) {
        // The card went in first: the decision on the two cards was this, not a hit.
        var last = c.late;
        last.did = did;
        delete last.unsaid;
        var ec = evCost(last.cards, upCard(), last.answer, did);
        if (ec != null) last.ev_cost = ec; else delete last.ev_cost;
        if (did === 'D') { h.doubled = true; h.closed = true; h.pending = null; }
        else {
          var h2 = newHand();
          b.first = { cards: h.cards.slice(0, 2), suits: (h.suits || []).slice(0, 2) };
          h2.cards = [h.cards[1]]; h2.suits = [(h.suits || [])[1] || ''];
          h.cards = [h.cards[0], h.cards[2]]; h.suits = [(h.suits || [])[0] || '', (h.suits || [])[2] || ''];
          h.split = h2.split = true;
          h.aces = h2.aces = h.cards[0] === 'A';
          b.hands.splice(b.cur + 1, 0, h2);
          closeIfDone(h);
        }
        nextOpen(b);
        if (allClosed(b)) toNextBox();
        return;
      }
      step(h, did);
      if (did === 'S') h.closed = true;
      else if (did === 'H') h.pending = 'H';
      else if (did === 'D') { h.doubled = true; h.pending = 'D'; }
      else if (did === 'P') {
        var h2 = newHand();
        // The side bets stay with the two cards first dealt to the box.
        b.first = { cards: h.cards.slice(0, 2), suits: (h.suits || []).slice(0, 2) };
        h2.cards = [h.cards.pop()];
        h2.suits = [(h.suits || []).pop() || ''];
        h.split = h2.split = true;
        h.aces = h2.aces = h.cards[0] === 'A';
        b.hands.splice(b.cur + 1, 0, h2);
      }
      nextOpen(b);
      if (allClosed(b)) toNextBox();
    });
  }
  function anyStake(i) { var x = stakeOf(i); return !!(x.main || x.pairs || x.trilux || x.super3); }
  function betsLine(i, many) {
    var x = stakeOf(i), parts = [];
    if (x.main) parts.push(money(x.main));
    if (x.pairs) parts.push('Pairs ' + money(x.pairs));
    if (x.trilux) parts.push('TriLux ' + money(x.trilux));
    if (x.super3) parts.push('Super3 ' + money(x.super3) + (x.trilux ? '' : ' (needs TriLux)'));
    return (many ? 'Box ' + (i + 1) + ' bets: ' : 'Your bets: ') + '<b>' + (parts.length ? parts.join(' · ') : 'not set') + '</b>';
  }
  function newRound() { look.boxes.forEach(resetBox); look.dealer = []; look.dealerSuits = []; look.active = 0; look.target = 'you'; look.roundId = uid().slice(0, 12); }
  function addDealer(r) {
    var why = dealerBlocked();
    if (why) { hint = why; renderLookup(); return; }
    if (look.dealer.length >= MAX_DEALER) return;
    act(function () {
      look.dealer.push(r);
      look.dealerSuits.push(armed);
      var at = armed || noSuit ? null : { who: 'dealer', i: look.dealer.length - 1 };
      armed = '';
      if (look.dealer.length === 1) {
        // The face-up card: back to his boxes: the first waiting for its second
        // card (v1.4.76), else the first one still to play.
        look.target = 'you';
        var w = firstWaiting();
        if (w >= 0) look.active = w;
        else if (look.boxes.some(function (b) { return b.hands[0].cards.length; })) toNextBox();
      } else if (dealerDone()) look.target = 'you';   // the dealer is done: Next round, when he wants it
      pend = at;
    });
  }
  function addBox() {
    if (look.boxes.length >= MAX_BOXES) return;
    act(function () { look.boxes.push(newBox()); look.active = look.boxes.length - 1; keepCount(); });
  }
  function removeBox(at) {
    if (look.boxes.length < 2) return;
    var i = at == null ? look.active : at;
    act(function () {
      look.boxes.splice(i, 1);                 // what it saved stays saved
      if (stakes.length > i) {                 // its bets go with it; the boxes after it keep theirs
        stakes.splice(i, 1);
        try { localStorage.setItem(BETKEY, JSON.stringify(stakes)); } catch (e) { /* storage off */ }
      }
      if (look.active > i) look.active -= 1;
      look.active = Math.min(look.active, look.boxes.length - 1);
      keepCount();
    });
  }

  // ----------------------------------------------------------------- chart
  function renderChart() {
    var C = H.CHART, ups = H.UPS;
    var head = '<tr><th></th>' + ups.map(function (u) { return '<th>' + u + '</th>'; }).join('') + '</tr>';
    // His habit hands from practice (v1.4.108), ringed: keys like 'H:16' + ':' + up.
    var hk = {};
    myHabits(6).forEach(function (x) { hk[x.key] = true; });
    var anyHabit = Object.keys(hk).length > 0;
    var row = function (label, letters, keys) {
      return '<tr><th>' + esc(label) + '</th>' + letters.split('').map(function (L, i) {
        var hb = keys && keys.some(function (k) { return hk[k + ':' + ups[i]]; });
        return '<td class="c-' + L + (hb ? ' habit' : '') + '"' + (hb ? ' title="Your habit hand"' : '') + '>' + L + '</td>';
      }).join('') + '</tr>';
    };
    var hard = row('5–8', C.hard[8], ['H:5', 'H:6', 'H:7', 'H:8']);
    for (var t = 9; t <= 16; t++) hard += row(String(t), C.hard[t], ['H:' + t]);
    hard += row('17+', C.hard[17], ['H:17', 'H:18', 'H:19', 'H:20']);
    var soft = [['A,2', 13], ['A,3', 14], ['A,4', 15], ['A,5', 16], ['A,6', 17], ['A,7', 18], ['A,8', 19], ['A,9', 20]]
      .map(function (x) { return row(x[0], C.soft[x[1]], ['S:' + x[1]]); }).join('');
    var many = row('Soft 17 or less', 'HHHHHHHHHH') + row('Soft 18', C.soft[18].replace(/D/g, 'S')) + row('Soft 19+', 'SSSSSSSSSS');
    var pairs = ['A,A', '10,10', '9,9', '8,8', '7,7', '6,6', '5,5', '4,4', '3,3', '2,2'].map(function (k) { return row(k, C.pairs[k], ['P:' + k.split(',')[0]]); }).join('');
    $('tab-chart').innerHTML =
      '<div class="legend"><span class="c-H">H Hit</span><span class="c-S">S Stand</span><span class="c-D">D Double</span><span class="c-P">P Split</span></div>'
      + (anyHabit ? '<p class="note habit-note" id="habitNote"><span class="habit-ring" aria-hidden="true"></span> Ringed: your habit hands, the ones you most often play off the card in practice.</p>' : '')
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
  /* The bet advisor (v1.4.74): always at the top of Bets, worked out again from
     his saved rounds each time it is drawn, so it moves after every round.
     public/hippodrome/figures.js advise() does the working out. */
  var ADV_CLS = { Maintain: 'maintain', Reduce: 'reduce', Remove: 'remove', Off: 'off', 'Not set': 'off' };
  var ADVKEY = 'bjfHippo.advOpen';
  function advOpen() { try { return localStorage.getItem(ADVKEY) === '1'; } catch (e) { return false; } }
  // Opened or folded: remembered, so it stays as he left it after every round.
  document.addEventListener('toggle', function (e) {
    if (!e.target || e.target.id !== 'betAdvisor') return;
    try { localStorage.setItem(ADVKEY, e.target.open ? '1' : ''); } catch (x) { /* storage off */ }
    var m = e.target.querySelector('.adv-more');
    if (m) m.textContent = e.target.open ? 'less ▴' : 'why ▾';
  }, true);
  function advisorHTML(bi, x) {
    var A2 = settingsAdvice(bi, false);
    var paused = A2.verdict !== 'Keep playing';
    var vc = A2.verdict === 'Stop for today' ? 'v-stop' : A2.verdict === 'Take a break' ? 'v-break' : 'v-keep';
    var when = A2.updated ? new Date(A2.updated) : null;
    var hhmm = when ? ('0' + when.getHours()).slice(-2) + ':' + ('0' + when.getMinutes()).slice(-2) : '';
    // Folded to one line (v1.4.81): the call and each bet's advice; tap for the rest.
    var on = paused ? [] : A2.bets.filter(function (b) { return b.stake > 0 && b.advice !== 'Off' && b.advice !== 'Not set'; });
    return '<details class="advisor" id="betAdvisor" aria-live="polite"' + (advOpen() ? ' open' : '') + '><summary class="adv-sum" id="advSum">'
      + '<div class="adv-head"><h2>Bet advisor' + (look.boxes.length > 1 ? ' · Box ' + (bi + 1) : '') + '</h2>'
      + '<span class="adv-when">' + (A2.rounds ? 'after round ' + A2.rounds + (hhmm ? ' · ' + hhmm : '') : 'updates after every round') + '</span></div>'
      + '<div class="adv-line"><span class="cs-verdict ' + vc + '">' + esc(A2.verdict) + '</span>'
      + on.map(function (b) {
        return '<span class="cs-chip c-' + (ADV_CLS[b.advice] || 'off') + '"><b>' + STRIP_LABEL[b.key] + ' ' + money(b.stake) + '</b> '
          + esc(b.advice + (b.advice === 'Reduce' && b.to ? ' to ' + money(b.to) : '')) + '</span>';
      }).join('') + '<span class="adv-more">' + (advOpen() ? 'less ▴' : 'why ▾') + '</span></div></summary>'
      + '<div class="adv-verdict ' + vc + '" id="advVerdict"><b>' + esc(A2.verdict) + '</b><p>' + A2.why.map(esc).join(' ') + '</p>' + '</div>'
      + (paused ? '' : '<h3 class="adv-sec">Your bets <small>from the maths and your money</small></h3>'
      + A2.bets.map(function (b) {
        var chip = b.advice + (b.advice === 'Reduce' && b.to ? ' to ' + money(b.to) : '');
        var act = (b.advice === 'Reduce' && b.to) || b.advice === 'Remove'
          ? '<button type="button" class="adv-do" data-bset="' + b.key + '" data-v="' + (b.to || 0) + '">' + (b.advice === 'Remove' ? 'Remove it' : 'Set ' + money(b.to)) + '</button>' : '';
        return '<div class="adv-row" data-adv="' + b.key + '"><div class="adv-top"><span class="adv-name">' + esc(b.label) + (b.stake ? ' ' + money(b.stake) : '') + '</span>'
          + '<span class="adv-chip c-' + (ADV_CLS[b.advice] || 'off') + '">' + esc(chip) + '</span>' + act + '</div>'
          + '<p>' + b.reasons.map(esc).join(' ') + '</p></div>';
      }).join('')
      + simHTML(A2.simulation))
      + (A2.cost_per_round ? '<p class="adv-foot">At these bets the table costs you about <b>' + money(A2.cost_per_round) + ' a round</b> on average (' + money(Math.round(A2.expected_per_100_rounds)) + ' per 100 rounds). '
        + 'Every bet here loses over time, so the advisor never says raise one.</p>' : '')
      + fromCardsHTML(A2.cards)
      + '</details>';
  }
  /* From your cards (v1.4.80): what his actual cards show, kept apart from the
     money: never a prediction. */
  function fromCardsHTML(cr) {
    var html = '<details class="adv-cards" id="advCards" open><summary><h3 class="adv-sec">From your cards <small>what happened, not a prediction</small></h3></summary>';
    if (!cr || !cr.rounds) return html + '<p class="muted small">Nothing yet: it fills in as you enter rounds.</p></details>';
    var did = { H: 'hit', S: 'stood', D: 'doubled', P: 'split' };
    var kinds = cr.decisions_by_hand.filter(function (x) { return x.decisions; });
    if (kinds.length) {
      html += '<p class="ac-h">Your decisions, by kind of hand <small>(' + cr.decisions + ' decisions, ' + cr.rounds + ' rounds)</small></p><table class="figtab ac-tab" id="acKinds">'
        + kinds.map(function (x) {
          return '<tr><th>' + esc(x.kind) + '</th><td>' + (x.off ? '<span class="down">' + x.off + ' of ' + x.decisions + ' off the card</span>' : '<span class="up">all ' + x.decisions + ' as the card</span>') + '</td>'
            + '<td>' + (x.cost ? '−' + money(x.cost) : '') + '</td></tr>';
        }).join('') + '</table>';
    }
    if (cr.costliest_spots.length) {
      html += '<p class="ac-h">Where it costs most</p><ul class="ac-spots" id="acSpots">' + cr.costliest_spots.map(function (y) {
        var what = Object.keys(y.he_did).map(function (k) { return did[k] || k; }).join(' or ');
        return '<li><b>' + esc(y.spot) + '</b>: you ' + esc(what) + ' ' + y.off + ' of ' + y.times + '; the card says ' + esc((H.NAMES[y.card_says] || y.card_says).toLowerCase())
          + (y.cost ? ' · <span class="down nowrap">−' + money(y.cost) + '</span>' : '') + '</li>';
      }).join('') + '</ul>';
    }
    var hands = cr.side_bet_hands.filter(function (x) { return x.out_of; });
    if (hands.length) {
      html += '<p class="ac-h">The hands the side bets pay on</p><table class="figtab ac-tab" id="acHands"><tr><th>Hand</th><th>You got</th><th>6 decks give</th><th></th></tr>'
        + hands.map(function (x) {
          return '<tr><th>' + esc(x.hand) + '<small>' + esc(x.side_bet) + '</small></th><td>' + x.got + ' <small>in ' + x.out_of + '</small></td><td>' + (x.six_decks_give === '<0.1' ? 'under 0.1' : 'about ' + x.six_decks_give) + '</td>'
            + '<td class="ac-v ' + (x.verdict === 'about normal' ? 'ok' : 'odd') + '">' + esc(x.verdict) + '</td></tr>';
        }).join('') + '</table>'
        + '<p class="figs-note">More or fewer than usual is luck, already over: it does not make them likelier or less likely next round.</p>';
    }
    var rk = cr.ranks, su = cr.suits, rs = [];
    if (rk.looks_like_a_shoe === null) rs.push(rk.cards + ' cards entered: too few yet to check the ranks and suits.');
    else {
      rs.push(rk.looks_like_a_shoe ? '✓ The ranks you entered look like a real shoe (' + rk.cards + ' cards).' : '⚠ The ranks you entered do not look like a real shoe (' + rk.cards + ' cards): check your entries.');
      if (su.looks_like_a_shoe === false && su.most) rs.push('⚠ ' + su.most.label + ' is ' + su.most.share_pct + '% of the suits you entered (a shoe has 25%): check you tap the right suit.');
      else if (su.looks_like_a_shoe) rs.push('✓ So do the suits (' + su.cards + ').');
    }
    return html + '<p class="ac-h">Your cards</p><p class="ac-shoe" id="acShoe">' + rs.map(esc).join(' ') + '</p>'
      + '<p class="figs-note">A shoe has no memory: nothing here makes any card or hand likelier next round. It is here to show where your decisions cost you, and that side-bet wins and losses were luck.</p></details>';
  }
  /** The next 50 rounds played out 2,000 times (v1.4.77), at these bets and at the advised ones. */
  function simHTML(sm) {
    if (!sm) return '';
    var one = function (x) { return 'on average <b>' + signed(x.expected) + '</b>; 8 times in 10 between ' + signed(x.low) + ' and ' + signed(x.high); };
    return '<div class="adv-sim" id="advSim"><b>Your next 50 rounds</b> (played out 2,000 times)'
      + '<p>At these bets: ' + one(sm.now) + '.</p>'
      + (sm.advised ? '<p>At the advised bets: ' + one(sm.advised) + '.</p>' : '')
      + '<p class="muted small">Past wins or losses do not change these: every round starts the same.</p></div>';
  }
  function renderSide() {
    var e = null, edge = null;
    // The side bets' cost from the card's own exact figures (TriLux at the Hippodrome's 33 to 1, v1.4.109).
    try { var shoe = A.newShoe(6); e = F.sideEdges(); edge = A.edge(shoe); } catch (x) { e = null; }
    var c = function (r, st) { return '<span class="ex ' + (H.isRed(st) ? 'red' : 'black') + '">' + r + H.SUIT_ICON[st] + '</span>'; };
    var table = function (rows) {
      return '<table class="list sidetable"><tr><th>Hand</th><th>For example</th><th>Pays</th></tr>'
        + rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td><b>' + r[2] + '</b></td></tr>'; }).join('') + '</table>';
    };
    var cost = function (name, v) {
      return v == null ? '' : '<p class="cost">Over time the casino keeps about <b>' + pounds(-v * 100) + ' of every £100</b> you put on ' + name + '.</p>';
    };
    var bi = Math.min(betBox, look.boxes.length - 1), x = stakeOf(bi);
    var line = function (k, label, step, presets) {
      var main = k === 'main';
      return '<div class="brow"><span class="bl">' + label + '</span><small>' + (main ? 'from £' + MAIN_MIN + ' · − + by £' + step : '£5–£' + SIDE_CAP + ' in £5s · type any amount') + '</small></div>'
        + '<div class="bline' + (main ? ' bmain' : '') + '">'
        + '<button type="button" class="bst" data-bstep="' + k + '" data-d="' + (-step) + '" aria-label="' + label + ' down">−</button>'
        + '<input class="bval" id="bet-' + k + '" data-bfield="' + k + '" inputmode="numeric" value="' + x[k] + '" aria-label="' + label + ' in pounds">'
        + '<button type="button" class="bst" data-bstep="' + k + '" data-d="' + step + '" aria-label="' + label + ' up">+</button>'
        // The quick amounts on a line of their own, side bets as the main wager (v1.4.54).
        + '</div><div class="bpresets ' + (main ? 'bmain' : 'bside') + '">'
        + presets.map(function (v) {
          return '<button type="button" class="bp' + (x[k] === v ? ' on' : '') + '" data-bset="' + k + '" data-v="' + v + '">£' + v.toLocaleString('en-GB') + '</button>';
        }).join('') + '</div>';
    };
    $('tab-side').innerHTML = advisorHTML(bi, x)
      + (look.boxes.length > 1 ? '<div class="betboxes">' + look.boxes.map(function (b2, i) {
        return '<button type="button" class="betbox' + (i === bi ? ' on' : '') + '" data-betbox="' + i + '">Box ' + (i + 1) + '</button>';
      }).join('') + '</div>' : '')
      + '<div class="betcard" id="betCard"><div class="bc-top"><b>Box ' + (bi + 1) + '</b><span>Bets remembered automatically</span></div>'
      + line('main', 'Main wager', MAIN_STEP, MAIN_PRESETS)
      + line('pairs', 'Pairs', SIDE_STEP, SIDE_PRESETS)
      + line('trilux', 'TriLux', SIDE_STEP, SIDE_PRESETS)
      + line('super3', 'Super3', SIDE_STEP, SIDE_PRESETS)
      + (x.super3 && !x.trilux ? '<p class="warn" id="betWarn">Super3 needs a TriLux bet: it is not counted until you put one on TriLux.</p>' : '')
      + '</div>'
      + '<p class="muted small">On Lookup, tap the card, then its suit: as soon as the cards that settle a side bet are in, it says what it won or lost, in pounds. '
      + 'With the main wager set, won and lost for each box read in pounds too.</p>'
      + '<h2>How the side bets work</h2>'
      + '<h3>Pairs</h3><p>A bet that <b>your first two cards are a pair</b> (the same rank: 7 and 7; a K and a Q are not a pair). Anything else loses the bet.</p>'
      + table([['Perfect pair', 'same suit: ' + c('7', 'D') + ' ' + c('7', 'D'), '30 to 1'], ['Colour pair', 'same colour: ' + c('7', 'D') + ' ' + c('7', 'H'), '10 to 1'],
        ['Mixed pair', 'red and black: ' + c('7', 'D') + ' ' + c('7', 'S'), '5 to 1']])
      + cost('Pairs', e && e.pairs)
      + '<h3>TriLux</h3><p><b>Your two cards and the dealer\'s face-up card</b>, read as a three-card poker hand. Anything else loses the bet.</p>'
      + table([['Mini Royal', 'Q, K, A of one suit: ' + c('Q', 'S') + ' ' + c('K', 'S') + ' ' + c('A', 'S'), '100 to 1'],
        ['Straight flush', 'in a row, one suit: ' + c('7', 'H') + ' ' + c('8', 'H') + ' ' + c('9', 'H'), '35 to 1'],
        ['Three of a kind', c('7', 'C') + ' ' + c('7', 'H') + ' ' + c('7', 'S'), '33 to 1 *'],
        ['Straight', 'in a row: ' + c('7', 'C') + ' ' + c('8', 'D') + ' ' + c('9', 'S'), '10 to 1'],
        ['Flush', 'one suit: ' + c('2', 'H') + ' ' + c('9', 'H') + ' ' + c('K', 'H'), '5 to 1']])
      + '<p class="note">* As the Hippodrome publishes it (the practice game pays 30 to 1). An Ace counts high or low (Q-K-A and A-2-3 are both in a row).</p>'
      + cost('TriLux', e && e.trilux)
      + '<h3>Super3</h3><p>Only <b>with TriLux</b>, on the same three cards.</p>'
      + table([['Suited three of a kind', c('7', 'D') + ' ' + c('7', 'D') + ' ' + c('7', 'D'), '270 to 1'],
        ['Straight flush', c('7', 'H') + ' ' + c('8', 'H') + ' ' + c('9', 'H'), '180 to 1'], ['Three of a kind', c('7', 'C') + ' ' + c('7', 'H') + ' ' + c('7', 'S'), '90 to 1']])
      + cost('Super3', e && e.super3)
      + '<h3>Are they worth it?</h3><p>All three cost more than the main bet'
      + (edge != null ? ' (played to the chart, the casino keeps only about ' + pounds(-edge * 100) + ' of every £100 on it)' : '')
      + '. A big win is luck, not a reason to raise them.</p>';
  }

  // --------------------------------------------------------------- history
  /* (v1.4.50) Every night at the Hippodrome, round by round, as the practice
     game shows its rounds: the dealer's cards, each box's hands with their
     result, every decision with what the card said (✓ or ✗), the side bets and
     the money. Rounds can be ticked and copied, all or some, for ChatGPT; the
     AI coach sits at the top. */
  var picked = {};
  function nightsAll() {
    var D = loadReal();
    return Object.keys(D.sessions).map(function (k) { return D.sessions[k]; })
      .filter(function (v) { return v && v.casino === 'hippodrome' && D.deleted.indexOf(v.id) === -1; })
      .sort(function (a, b) { return String(b.played_on).localeCompare(String(a.played_on)) || String(lastAt(b)).localeCompare(String(lastAt(a))); });
  }
  function lastAt(v) { var l = v.lookups || []; return l.reduce(function (m, e) { return String(e.at || '') > m ? String(e.at) : m; }, ''); }
  /** The night's hands gathered into rounds, oldest first (as src/card.js). */
  function unresolved(e) { return !e.result && e.money == null && e.units == null; }
  // "Main bet pending" only where a main bet was set (v1.4.110); otherwise "Result pending".
  function pendingWord(hands) { return hands.some(function (e) { return e.stake || (e.bet && e.bet.main); }) ? 'Main bet pending' : 'Result pending'; }
  function waitingNatural(r) {
    return r.dealer.length === 1 && !naturalResult(r.dealer) &&
      r.hands.some(function (e) { return unresolved(e) && isBJ(e); });
  }
  /* The Analysis tab's badge (v1.4.111; v1.4.112 as ChatGPT's Pending-rounds
     review has it): the round on the table while it is unfinished, rounds
     parked with "I'll Do It Later", and blackjacks waiting for the dealer's
     second card, each round once. Updated whenever the card saves (saveReal),
     on Lookup, and when it opens. */
  function pendingNaturals(D, ids) {
    Object.keys(D.sessions || {}).forEach(function (id) {
      var v = D.sessions[id];
      if (!v || v.casino !== 'hippodrome' || (D.deleted || []).indexOf(id) !== -1) return;
      roundsOfNight(v).forEach(function (r) { if (r.pending && waitingNatural(r)) ids.add(r.id); });
    });
    return ids;
  }
  function updateBadge() {
    var tab = document.querySelector('.tabs [data-tab="history"]');
    if (!tab) return;
    var ids = new Set();
    try {
      var D = loadReal();
      drafts(D).forEach(function (d) { ids.add(d.id); });
      if (needsFinish()) ids.add(look.roundId);
      pendingNaturals(D, ids);
    } catch (e) { /* the badge only */ }
    var n = ids.size, badge = $('pendingCount');
    if (!badge) { badge = document.createElement('span'); badge.id = 'pendingCount'; tab.appendChild(badge); }
    badge.hidden = !n;
    badge.textContent = n ? String(n) : '';
    if (n) tab.setAttribute('aria-label', 'Analysis, ' + n + ' pending round' + (n === 1 ? '' : 's'));
    else tab.removeAttribute('aria-label');
  }
  function roundsOfNight(v) {
    var out = F.rounds(v);                     // with the card check (v1.4.69): r.problems
    out.forEach(function (r) {
      var d = F.dealerOf(r.hands);
      r.dealer = d.cards.length ? d.cards : [r.hands[0].up];
      r.dealerSuits = d.suits;
      var boxes = {};
      r.hands.forEach(function (e) { var k = e.box || 1; (boxes[k] = boxes[k] || []).push(e); });
      r.boxes = Object.keys(boxes).map(Number).sort(function (a, b) { return a - b; }).map(function (k) {
        return { no: k, hands: boxes[k].sort(function (a, b) { return (a.hand || 1) - (b.hand || 1); }) };
      });
      // Waiting for a result (v1.4.110); a round left out as impossible cards is flagged as that instead.
      r.pending = !r.problems.length && r.hands.some(unresolved);
      var has = r.hands.some(function (e) { return e.money != null || e.side_money != null; });
      r.net = has ? r.hands.reduce(function (n, e) { return n + (e.money || 0) + (e.side_money || 0); }, 0) : null;
    });
    return out;
  }
  var SIDE_LABEL = { pairs: 'Pairs', trilux: 'TriLux', super3: 'Super3' };
  function sidesOf(e) {
    var out = [];
    ['pairs', 'trilux', 'super3'].forEach(function (k) {
      var st = e.bet && e.bet[k], name = e.side && e.side[k];
      if (!st || !name) return;
      // What it paid, from the one paytable (figures.js; a three of a kind saved before v1.4.109 at 30 to 1).
      out.push({ label: SIDE_LABEL[k], stake: st, name: name, net: F.sideOf(e, k).net });
    });
    return out;
  }
  function mini(r, st) {
    return '<span class="hcard ' + (st && H.isRed(st) ? 'red' : 'black') + '"><b>' + esc(r) + '</b>' + (st ? '<i>' + H.SUIT_ICON[st] + '</i>' : '') + '</span>';
  }
  function minis(cards, suits) { return '<span class="hcards">' + (cards || []).map(function (r, i) { return mini(r, (suits || [])[i]); }).join('') + '</span>'; }
  function tot(cards) { var v = value(cards); return v.total > 21 ? 'Bust' : (v.soft ? 'soft ' : '') + v.total; }
  function signedMoney(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + money(n); }
  var PAST_NAME = { H: 'Hit', S: 'Stood', D: 'Doubled', P: 'Split' };
  function resultWord(e) {
    if (!e.result) return unresolved(e) ? pendingWord([e]) : '';
    var m = e.money;
    if (e.result === 'blackjack') return 'Blackjack' + (m != null ? ' ' + signedMoney(m) : '');
    if (e.result === 'push') return 'Push';
    return (e.result === 'won' ? 'Won' : 'Lost') + (m != null ? ' ' + money(m) : Math.abs(e.units || 1) !== 1 ? ' ' + bets(e.units) : '');
  }

  /** When a round was played (v1.4.52): "19 Dec 21:04:32". */
  function stamp(t, long) {
    var p2 = function (n) { return ('0' + n).slice(-2); };
    return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + (long ? ' ' : '<br>') + p2(t.getHours()) + ':' + p2(t.getMinutes()) + ':' + p2(t.getSeconds());
  }
  function activeRound(v, r) {
    return r.id === look.roundId && r.hands.some(function (e) {
      return e.id && look.boxes.some(function (b) {
        return b.hands.some(function (h) { return h.lookId === e.id; });
      });
    }) && (findVisit(loadReal()) || {}).id === v.id;
  }
  function canFinishSaved(r) {
    // Only a natural can be settled from this single missing card. Never infer
    // the player's decisions or reopen a split, an invalid round or a mixed hand.
    return !r.problems.length && waitingNatural(r) && r.hands.every(function (e) {
      return unresolved(e) && isBJ(e) && !e.hand && !e.doubled && e.up === r.dealer[0];
    });
  }
  function pendingHTML(v, r) {
    if (!r.pending) return '';
    var html = '<div class="hwaiting"><strong>Round incomplete</strong><div>' +
      (waitingNatural(r) ? 'Waiting for the dealer’s second card.' : pendingWord(r.hands) + '.') + '</div>';
    var side = r.hands.filter(function(e) { return e.side_money != null; });
    if (side.length) html += '<div>Side bets only · ' +
      signedMoney(side.reduce(function (sum, e) { return sum + e.side_money; }, 0)) + '</div>';
    var attrs = ' data-visit="' + esc(v.id) + '" data-round-id="' + esc(r.id) + '"';
    if (r.deferred) {
      html += '<button type="button" data-draft="' + esc(r.id) + '">Complete round</button>';
    } else if (activeRound(v, r)) {
      html += '<button type="button" data-resume-round' + attrs + '>Complete round</button>';
    } else if (r.id !== look.roundId && canFinishSaved(r)) {
      html += '<details><summary>Complete round</summary><p>Enter the actual second dealer card. Leave this pending if unknown.</p>' +
        '<label>Rank <select class="h-rank"><option value="">Choose</option>' +
        RANKS.map(function(k){ return '<option>' + k + '</option>'; }).join('') + '</select></label> ' +
        '<label>Suit <select class="h-suit"><option value="">Unknown</option>' +
        SUITS.map(function(k){ return '<option value="' + k + '">' + cardText('', k) + '</option>'; }).join('') +
        '</select></label><button type="button" data-finish-saved' + attrs + '>Save dealer card</button>' +
        '<div role="status"></div></details>';
    }
    return html + '</div>';
  }
  function completeFromHistory(button) {
    var D = loadReal(), v = D.sessions[button.dataset.visit];
    var r = v && roundsOfNight(v).find(function(x) { return x.id === button.dataset.roundId; });
    if (!r || !r.pending || D.deleted.indexOf(v.id) !== -1) { renderHistory(); return; }
    if (button.hasAttribute('data-resume-round')) {
      if (!activeRound(v, r)) { renderHistory(); return; }
      if (waitingNatural(r)) toNextBox();
      showTab('lookup');
      $('answer').scrollIntoView({block:'center'});
      return;
    }
    if (r.id === look.roundId || !canFinishSaved(r)) { renderHistory(); return; }
    var form = button.parentNode, rank = form.querySelector('.h-rank').value;
    var suitCode = form.querySelector('.h-suit').value, status = form.querySelector('[role=status]');
    if (!RANKS.includes(rank) || (suitCode && !SUITS.includes(suitCode))) {
      status.textContent = 'Choose the dealer card rank.'; return;
    }
    var dealer = [r.dealer[0], rank], o = naturalResult(dealer);
    r.hands.forEach(function (e) {
      e.dealer = dealer.slice();
      e.dealer_suits = [r.dealerSuits[0] || '', suitCode];
      e.result = o.r;
      e.units = o.units;
      var main = e.stake || (e.bet && e.bet.main);
      if (main) e.money = Math.round(main * o.units * 100) / 100;
    });
    if (F.rounds(v).some(function(x){ return x.id === r.id && x.problems.length; })) {
      status.textContent = 'Check the card. This combination is impossible in six decks.'; return;
    }
    autoNet(v);
    v.updated_at = new Date().toISOString();
    if (!D.pending.includes(v.id)) D.pending.push(v.id);
    saveReal(D);
    // Undo must never resurrect an older, incomplete copy over this correction.
    history = history.filter(function(snapshot) { return JSON.parse(snapshot).roundId !== r.id; });
    renderHistory();
    push(v.id);
  }
  function roundHTML(v, r) {
    var key = v.id + ':' + r.id, cls = r.pending || r.net == null ? 'flat' : r.net > 0 ? 'up' : r.net < 0 ? 'down' : 'flat';
    var dv = value(r.dealer.filter(Boolean)), dt = r.dealer.length > 1 ? (dv.total > 21 ? 'Bust ' + dv.total : dv.total) : '';
    var t = r.at ? new Date(r.at) : null;
    var bad = r.problems && r.problems.length;
    var html = '<div class="hrow' + (bad ? ' void' : '') + '"><input type="checkbox" class="hpick" data-pick="' + esc(key) + '"' + (picked[key] ? ' checked' : '') + ' aria-label="Pick round ' + r.no + '">'
      + '<details class="hround"' + (r.open || bad ? ' open' : '') + '><summary class="hround-head">'
      + '<span class="hround-no">#' + r.no + (t ? '<small>' + stamp(t) + '</small>' : '') + '</span>'
      + '<span class="hround-cards"><span class="hlabel">Dealer</span>' + minis(r.dealer, r.dealerSuits) + (dt !== '' ? '<b class="htotal">' + dt + '</b>' : '') + '</span>'
      + '<span class="hround-net ' + cls + '">' + (bad ? '<span class="hcheck" aria-hidden="true">⚠</span>' : '') + (r.pending ? 'Pending' : r.net == null ? '—' : signedMoney(r.net)) + '</span></summary><div class="hround-body">'
      // The card check (v1.4.69): a round no six-deck shoe can deal is a mis-tap, kept but left out.
      + (bad ? '<p class="hvoid">⚠ ' + esc(F.problemText(r.problems)) + ': a six-deck shoe has only ' + F.DECKS + ' of each card. A mis-tap, so this round is left out of the figures.</p>' : '');
    html += pendingHTML(v, r);
    if (!bad && !r.pending) html += reviewSlot(key,'View round advice',false);
    r.boxes.forEach(function (bx) {
      var bet = (bx.hands.filter(function (e) { return e.bet; })[0] || {}).bet;
      var bnet = bx.hands.some(function (e) { return e.money != null || e.side_money != null; })
        ? bx.hands.reduce(function (n, e) { return n + (e.money || 0) + (e.side_money || 0); }, 0) : null;
      html += '<div class="hbox"><div class="hbox-head"><b>Box ' + bx.no + '</b>'
        + (bet ? '<span class="hbets">' + [bet.main ? money(bet.main) : '', bet.pairs ? 'Pairs ' + money(bet.pairs) : '', bet.trilux ? 'TriLux ' + money(bet.trilux) : '',
          bet.super3 ? 'Super3 ' + money(bet.super3) : ''].filter(Boolean).join(' · ') + '</span>' : '')
        + (bx.hands.some(unresolved) ? '<span class="hbox-net flat">Pending</span>' : bnet != null ? '<span class="hbox-net ' + (bnet > 0 ? 'up' : bnet < 0 ? 'down' : 'flat') + '">' + signedMoney(bnet) + '</span>' : '') + '</div>';
      bx.hands.forEach(function (e) {
        html += '<div class="hhand">' + (bx.hands.length > 1 ? '<span class="hlabel">Hand ' + (e.hand || 1) + '</span>' : '') + minis(e.cards, e.suits)
          + '<span class="htotal">' + (isBJ(e) && unresolved(e) ? 'Blackjack' : tot(e.cards)) + (e.doubled ? ' · doubled' : '') + '</span>'
          + '<span class="hresult ' + (e.result === 'won' || e.result === 'blackjack' ? 'up' : e.result === 'lost' ? 'down' : 'flat') + '">' + esc(resultWord(e)) + '</span></div>';
        if ((e.steps || []).length) {
          html += '<div class="hdecisions">' + e.steps.map(function (st) {
            var good = st.did === st.answer;
            return '<span class="hdec">' + minis(st.cards) + '<span class="hverdict ' + (good ? 'ok' : 'bad') + '">' + (good ? '✓ ' : '✗ ')
              + (PAST_NAME[st.did] || st.did) + (good ? '' : ' <em>→ ' + (H.NAMES[st.answer] || st.answer) + '</em>') + (st.implied ? ' <em>(dealer drew)</em>' : '') + '</span></span>';
          }).join('') + '</div>';
        }
        var sd = sidesOf(e);
        if (sd.length) html += '<div class="hsides">' + sd.map(function (x) {
          return '<span class="hside ' + (x.net > 0 ? 'up' : 'down') + '">' + x.label + ' ' + money(x.stake) + ': ' + esc(x.name) + ' ' + signedMoney(x.net) + '</span>';
        }).join('') + '</div>';
      });
      html += '</div>';
    });
    return html + '</div></details></div>';
  }

  /** The text for ChatGPT: the rules, then each night and round, plainly. */
  function copyText(onlyPicked) {
    var out = ["RAM'S BJ FRIEND — HIPPODROME CARD HISTORY",
      'Rules: 6 decks · dealer stands on soft 17 · no hole card (a dealer blackjack takes doubles and splits) · double any two, and after a split · no surrender · side bets Pairs, TriLux, Super3.',
      'Each decision: what the card (the basic-strategy chart for these rules) said, and what he did.', ''];
    var n = 0;
    nightsAll().forEach(function (v) {
      var rounds = roundsOfNight(v).filter(function (r) { return !onlyPicked || picked[v.id + ':' + r.id]; });
      if (!rounds.length) return;
      var tally = tallyOf(v);
      out.push('SESSION ON ' + v.played_on + (tally.n ? ' — on the card: ' + signedMoney(tally.sum) + ' from ' + tally.n + ' hands' : '') + (v.net != null && v.net_source !== 'card' ? ' — his own figure: ' + signedMoney(v.net) : '')
        + (tally.left ? ' — ' + tally.left + ' round' + (tally.left === 1 ? '' : 's') + ' left out (impossible cards)' : ''));
      var cmarks = shoeMarks(v);
      rounds.forEach(function (r) {
        n += 1;
        var t = r.at ? new Date(r.at) : null;
        var dv = value(r.dealer.filter(Boolean));
        out.push('Round ' + r.no + (cmarks.length ? ' · shoe ' + shoeOf(cmarks, r.at) : '') + (t ? ' · ' + stamp(t, true) : '') + ' · dealer '
          + r.dealer.map(function (x, i) { return cardText(x, r.dealerSuits[i]); }).join(' ')
          + (r.dealer.length > 1 ? ' (' + (dv.total > 21 ? 'bust ' + dv.total : dv.total) + ')' : '') + (r.pending ? ' · INCOMPLETE · ' + pendingWord(r.hands).toLowerCase() : r.net != null ? ' · round ' + signedMoney(r.net) : '')
          + (r.problems.length ? ' · LEFT OUT OF THE FIGURES: ' + F.problemText(r.problems) + ' cannot be in 6 decks (a mis-tap)' : ''));
        r.boxes.forEach(function (bx) {
          var bet = (bx.hands.filter(function (e) { return e.bet; })[0] || {}).bet;
          out.push('  Box ' + bx.no + (bet ? ' · bet ' + [bet.main ? money(bet.main) : '', bet.pairs ? 'Pairs ' + money(bet.pairs) : '', bet.trilux ? 'TriLux ' + money(bet.trilux) : '',
            bet.super3 ? 'Super3 ' + money(bet.super3) : ''].filter(Boolean).join(', ') : ''));
          bx.hands.forEach(function (e) {
            out.push('    ' + (bx.hands.length > 1 ? 'Hand ' + (e.hand || 1) + ': ' : '') + (e.cards || []).map(function (x, i) { return cardText(x, (e.suits || [])[i]); }).join(' ')
              + ' = ' + tot(e.cards) + (e.doubled ? ' (doubled)' : '') + (e.result ? ' · ' + resultWord(e) : ''));
            (e.steps || []).forEach(function (st) {
              out.push('      ' + st.situation + ': card said ' + (H.NAMES[st.answer] || st.answer) + ', he ' + ({ H: 'hit', S: 'stood', D: 'doubled', P: 'split' }[st.did] || st.did)
                + (st.did === st.answer ? ' ✓' : ' ✗') + (st.implied ? ' (the dealer drew)' : ''));
            });
            sidesOf(e).forEach(function (x) { out.push('      ' + x.label + ' ' + money(x.stake) + ': ' + x.name + ' ' + signedMoney(x.net)); });
          });
        });
      });
      out.push('');
    });
    return { text: out.join('\n'), rounds: n };
  }
  function copyNow(onlyPicked) {
    var c = copyText(onlyPicked), msg = $('copyMsg');
    if (!c.rounds) { if (msg) msg.textContent = onlyPicked ? 'Tick the rounds to copy first.' : 'No rounds yet.'; return; }
    var done = function () { if (msg) msg.textContent = 'Copied ' + c.rounds + ' round' + (c.rounds === 1 ? '' : 's') + ': paste it where you need it.'; };
    var fallback = function () {
      var box = $('copyBox');
      if (box) { box.hidden = false; box.value = c.text; box.focus(); box.select(); }
      if (msg) msg.textContent = 'Select the text below and copy it.';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(c.text).then(done, fallback);
    else fallback();
  }

  /** Visits deleted on his account leave this phone too (v1.4.60). */
  function dropVisits(ids) {
    var D = loadReal(), gone = false;
    ids.forEach(function (id) {
      if (D.sessions[id]) {
        (D.sessions[id].lookups || []).forEach(function(e){if(e.round) forgetReview(id + ':' + e.round);});
        delete D.sessions[id]; gone = true;
      }
      D.pending = D.pending.filter(function (x) { return x !== id; });
    });
    if (!gone) return;
    D.hippoDrafts = drafts(D).filter(function(d){return !ids.includes(d.visit);});
    saveReal(D);
    updateBadge();
    // A hand on the table that was in that visit is saved again, into a new one.
    look.boxes.forEach(function (b) { b.hands.forEach(function (h) { h.lookId = null; h.saved = ''; }); });
    if (!$('tab-history').hidden) renderHistory();
  }
  /** Brings his other phone's (and earlier) nights in, signed in; his unsent ones stay as they are. */
  var pulled = false;
  function pullNights() {
    return fetch('/api/real-sessions', { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { signedIn = false; return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j || !Array.isArray(j.sessions)) return;
      signedIn = true;
      if (Array.isArray(j.deleted) && j.deleted.length) dropVisits(j.deleted);
      var D = loadReal(), changed = false;
      j.sessions.forEach(function (sv) {
        if (!sv || !sv.id || D.deleted.indexOf(sv.id) !== -1 || D.pending.indexOf(sv.id) !== -1) return;
        var mine = D.sessions[sv.id];
        if (!mine || String(sv.updated_at || '') > String(mine.updated_at || '')) { D.sessions[sv.id] = sv; changed = true; }
      });
      if (changed) saveReal(D);
      pulled = true;
      if (!$('tab-history').hidden) renderHistory();
      if (!$('tab-side').hidden) renderSide();          // the bet advisor with his other phone's rounds too
    }).catch(function () { /* no signal: this phone's nights */ });
  }

  /* Checked by the app (v1.4.69): what a profit rests on, and the dealer's
     up-cards, worked out as the coach is told them (public/hippodrome/figures.js). */
  var UP_NAME = { A: 'Ace' };
  function figsHTML(nights) {
    if (!nights.length) return '';
    var one = F.figures([nights[0]]), all = nights.length > 1 ? F.figures(nights) : null;
    var cols = [one, all].filter(Boolean);
    if (!cols.some(function (f) { return f.money || f.by_dealer_up_card.length; })) return '';
    var sm = function (x) { return x == null ? '—' : '<span class="' + (x > 0 ? 'up' : x < 0 ? 'down' : '') + '">' + signedMoney(x) + '</span>'; };
    var row = function (label, pick, tip) {
      return '<tr><th>' + label + (tip ? '<small>' + tip + '</small>' : '') + '</th>' + cols.map(function (f) { return '<td>' + (f.money ? sm(pick(f.money)) : '—') + '</td>'; }).join('') + '</tr>';
    };
    var html = '<details class="figs" id="figs" open><summary><h2>Checked by the app</h2></summary>';
    if (cols.some(function (f) { return f.money; })) {
      var big = (one.money || {}).biggest_winning_round;
      html += '<table class="figtab" id="figMoney"><tr><th></th><th>This session</th>' + (all ? '<th>All ' + nights.length + ' sessions</th>' : '') + '</tr>'
        + row('Result', function (m) { return m.total; })
        + row('Main bets only', function (m) { return m.main_bets_only; }, 'without side bets')
        + row('Side bets only', function (m) { return m.side_bets_only; })
        + row('Without the biggest win', function (m) { return m.without_the_biggest_winning_round; }, 'your best round taken out')
        + row('Side bets without their biggest hit', function (m) { return m.side_bets_without_their_biggest_hit; })
        + '</table>'
        + '<p class="figs-note">Up overall but down without the biggest win? Then the profit was one lucky round, not your game.'
        + (big ? ' This session\'s biggest win: ' + signedMoney(big.net) + (big.at ? ' at ' + stamp(new Date(big.at), true).replace(/^.* /, '') : '') + '.' : '') + '</p>';
    }
    var src = all || one;
    if (src.by_dealer_up_card.length) {
      html += '<h3>By the dealer\'s up-card' + (all ? ' · all sessions' : '') + '</h3>'
        + '<table class="figtab byup" id="figUp"><tr><th>Up</th><th>Hands</th><th>Won–lost</th><th>Main bets</th><th>Mistakes</th></tr>'
        + src.by_dealer_up_card.map(function (x) {
          return '<tr><th>' + (UP_NAME[x.up] || x.up) + '</th><td>' + x.hands + '</td><td>' + x.won + '–' + x.lost + (x.push ? ' <small>' + x.push + ' push</small>' : '') + '</td>'
            + '<td>' + sm(x.main_net) + '</td><td>' + (x.off_card ? '<span class="down">−' + money(x.mistakes_cost) + '</span><small>' + x.off_card + ' off the card</small>' : '<span class="muted">none</span>') + '</td></tr>';
        }).join('') + '</table>'
        + '<p class="figs-note">Main bets: what the hands made, mostly luck. Mistakes: what playing differently from the card gave up on average — that part is yours to fix.</p>';
    }
    var left = (all || one).rounds_left_out;
    if (left.length) html += '<p class="hvoid">⚠ ' + left.length + ' round' + (left.length === 1 ? '' : 's') + ' left out of these figures: the cards entered can\'t be in a six-deck shoe ('
      + esc(left.slice(0, 3).map(function (x) { return x.cards; }).join('; ')) + (left.length > 3 ? '…' : '') + ').</p>';
    return html + '</details>';
  }
  function renderHistory() {
    updateBadge();
    var deferredIds = new Set(drafts(loadReal()).map(function(d){return d.id;}));
    var latest = null, nights = nightsAll(), html = coachPanel() + habitsHTML();
    html += '<div class="hist-tools"><button type="button" class="tool" id="copyAll">Copy all</button>'
      + '<button type="button" class="tool" id="copyPicked">Copy ticked (' + Object.keys(picked).filter(function (k) { return picked[k]; }).length + ')</button>'
      + '<span class="muted small" id="copyMsg">Copy your rounds as text, then paste them where you need them.</span></div>'
      + '<textarea id="copyBox" class="copybox" hidden readonly></textarea>'
      + '<div class="hlegend"><span class="legend-red">♥ ♦ red</span><span class="legend-black">♠ ♣ black</span><span class="hverdict ok">✓ as the card said</span><span class="hverdict bad">✗ not</span></div>';
    html += figsHTML(nights);
    if (!nights.length && !drafts(loadReal()).length) html += '<p class="muted">No nights yet: the hands you enter on Lookup are kept here, round by round.</p>';
    nights.forEach(function (v, i) {
      var rounds = roundsOfNight(v), tally = tallyOf(v), d = new Date(v.played_on + 'T12:00:00');
      var day = isNaN(d) ? v.played_on : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      var res = tally.n ? tally.sum : v.net;
      var incomplete = rounds.filter(function(r) { return r.pending; }).length;
      var marks = shoeMarks(v);
      html += '<details class="hnight"' + (i === 0 ? ' open' : '') + '><summary class="hnight-head"><b>' + esc(day) + '</b>'
        + '<span class="muted small">' + rounds.length + ' round' + (rounds.length === 1 ? '' : 's') + (marks.length ? ' · ' + (marks.length + 1) + ' shoes' : '')
        + (incomplete ? ' · ' + incomplete + ' pending' : '')
        + (tally.left ? ' · <span class="hcheck">⚠ ' + tally.left + ' left out</span>' : '') + '</span>'
        + (res != null ? '<span class="hround-net ' + (res > 0 ? 'up' : res < 0 ? 'down' : 'flat') + '">' + (incomplete ? 'So far ' : '') + signedMoney(res) + '</span>' : '') + '</summary>';
      if (!rounds.length) html += '<p class="muted small">No hands entered on the card that night.</p>';
      // By shoe (v1.4.104), newest first: a line at the top of each shoe with its rounds and result.
      var byShoe = {};
      if (marks.length) rounds.forEach(function (r) { r.shoe = shoeOf(marks, r.at); var b = byShoe[r.shoe] || (byShoe[r.shoe] = { n: 0, net: 0, has: false });
        b.n += 1; if (r.pending) b.pending = true; if (!r.problems.length && r.net != null) { b.net += r.net; b.has = true; } });
      var lastShoe = null;
      rounds.slice().reverse().forEach(function (r, j) {
        if (marks.length && r.shoe !== lastShoe) {
          var b = byShoe[r.shoe];
          html += '<div class="shoe-div" data-shoe="' + r.shoe + '"><b>Shoe ' + r.shoe + '</b> · ' + b.n + ' round' + (b.n === 1 ? '' : 's')
            + (b.has ? ' · <span class="' + (b.net > 0 ? 'up' : b.net < 0 ? 'down' : '') + '">' + (b.pending ? 'So far ' : '') + signedMoney(Math.round(b.net * 100) / 100) + '</span>' : '') + '</div>';
          lastShoe = r.shoe;
        }
        if (!r.pending && !r.problems.length && (!latest || r.at > latest.at)) {
          latest = { key:v.id + ':' + r.id, at:r.at, no:r.no };
        }
        r.deferred = deferredIds.has(r.id);
        r.open = i === 0 && j === 0; html += roundHTML(v, r);
      });
      html += '</details>';
    });
    var panel = $('tab-history');
    var opened = Array.from(panel.querySelectorAll('.hround .saved-review[open]')).map(function(el){return el.dataset.review;});
    var detailed = Array.from(panel.querySelectorAll('.saved-review .pop-box > details[open]')).map(function(el){return el.closest('.saved-review').dataset.review;});
    panel.innerHTML = draftListHTML() + (latest ? reviewSlot(latest.key,'Latest completed round · #' + latest.no,true) : '') + html;
    panel.querySelectorAll('.saved-review').forEach(function(slot) {
      if (detailed.includes(slot.dataset.review)) slot.dataset.expanded = '1';
      if (slot.parentElement !== panel && opened.includes(slot.dataset.review) && slot.closest('.hround').open) slot.open = true;
      if (slot.open) fillReview(slot);
    });
  }

  // ------------------------------------------------------------- the coach
  /* (v1.4.50) After every round he finishes on the card (signed in, with a
     signal) the coach looks at the night again: the quick coach's answers,
     side-bet advice first, and an answer to what he has asked it for. Also on
     "Analyse with AI". What he asks for is kept on the phone and sent each time. */
  var AKEY = 'bjfHippo.coachAsk';
  var coach = { busy: false, again: false, data: null, error: '', at: null, doneRound: null, asking: false, loaded: false };
  /* His instructions to the AI as chips (v1.4.64): each a short name and what
     the AI should do, all followed in every analysis. Kept on the phone (and in
     each analysis, so another phone picks them up). The single instruction he
     may have saved before becomes his first chip. */
  var ASKS = 'bjfHippo.coachAsks';
  var SUGGEST = [
    { name: 'Side bets verdict', text: 'Tell me straight whether to stop, lower or keep each side bet, with what it costs me in £.' },
    { name: 'Top mistakes', text: 'List my three costliest mistakes and the rule to remember for each.' },
    { name: 'Short answers', text: 'Keep every answer to one or two short sentences.' },
    { name: 'Betting discipline', text: 'Tell me if I am chasing losses or changing my bets too much, and what to do about it.' },
  ];
  var askEdit = null;   // null, or { i: index (-1 for a new one) }
  var askOpen = false;  // folded away until he opens it (v1.4.65)
  function asks() {
    var list = null;
    try { list = JSON.parse(localStorage.getItem(ASKS) || 'null'); } catch (e) { list = null; }
    if (!Array.isArray(list)) {
      list = [];
      var old = ''; try { old = localStorage.getItem(AKEY) || ''; } catch (e) { /* */ }
      if (old) list.push({ name: shortName(old), text: old });
    }
    return list.filter(function (x) { return x && x.text; }).slice(0, 8);
  }
  function keepAsks(list) { try { localStorage.setItem(ASKS, JSON.stringify(list.slice(0, 8))); } catch (e) { /* storage off */ } }
  function shortName(t) { var w = String(t).trim().split(/\s+/).slice(0, 3).join(' '); return w.length > 24 ? w.slice(0, 24) : w; }
  function askText() { return asks().map(function (x, i) { return (i + 1) + '. ' + x.name + ': ' + x.text; }).join('\n'); }
  function coachLoad() {
    if (coach.loaded) return;
    coach.loaded = true;
    fetch('/api/card/analyses/latest', { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { signedIn = false; refreshCoach(); return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (j && j.analysis && j.analysis.analysis_json && !coach.data) {
        signedIn = true;
        coach.data = j.analysis.analysis_json;
        coach.at = j.analysis.created_at ? new Date(j.analysis.created_at.replace(' ', 'T') + 'Z') : null;
        if (!asks().length && Array.isArray(coach.data.asked_list) && coach.data.asked_list.length) keepAsks(coach.data.asked_list);
        else if (!asks().length && coach.data.asked) keepAsks([{ name: shortName(coach.data.asked), text: coach.data.asked }]);
        refreshCoach();
      }
    }).catch(function () { /* no signal */ });
  }
  /** asked: he tapped for it (the sign-in sheet may open); otherwise the coach after a round (never pops anything up). */
  function runCoach(asked) {
    if (signedIn === false) { if (asked) openSignIn(); else { coach.error = 'Sign in to use the analysis.'; refreshCoach(); } return; }
    if (coach.busy) { coach.again = true; return; }
    var D0 = loadReal(), v = findVisit(D0);
    if (!v || !(v.lookups || []).length) { coach.error = 'Enter a round first.'; refreshCoach(); return; }
    if (priceSteps(v)) { v.updated_at = new Date().toISOString(); if (D0.pending.indexOf(v.id) === -1) D0.pending.push(v.id); saveReal(D0); }
    coach.busy = true; coach.error = '';
    refreshCoach();
    pushNow(v.id).then(function () {
      if (signedIn === false) { if (asked) openSignIn(); throw new Error('Sign in to use the analysis.'); }
      return fetch('/api/card/analyse', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visit_id: v.id, request: askText(), requests: asks(), stakes: stakeOf(Math.min(look.active, look.boxes.length - 1)) }) });
    }).then(function (r) {
      if (r.status === 401) { signedIn = false; if (asked) openSignIn(); throw new Error('Sign in to use the analysis.'); }
      return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'The coach could not answer.'); return j; });
    }).then(function (j) {
      coach.data = j.analysis.analysis_json; coach.at = new Date();
    }).catch(function (err) {
      coach.error = navigator.onLine === false ? 'No signal: the coach will look when you are back online.' : String(err && err.message || err);
    }).then(function () {
      coach.busy = false;
      refreshCoach();
      if (coach.again) { coach.again = false; runCoach(false); }
    });
  }
  /** After each tap: a round just finished (and not looked at yet) goes to the coach. */
  function coachAfterRound() {
    if (!look.roundId || coach.doneRound === look.roundId || !roundOver()) return;
    var played = look.boxes.some(function (b) { return b.hands[0].cards.length >= 2; });
    if (!played) return;
    coach.doneRound = look.roundId;
    if (signedIn === false || navigator.onLine === false) return;
    runCoach();
  }
  /* The coach on Lookup (v1.4.78): the Bet advisor for the box he is on, the
     same as on Bets (the maths decides; it works signed out too), each bet he
     has on as a chip, and one line: the AI's word once it has seen the last
     round, else the main reason. Tap a chip for the Bets tab. */
  var STRIP_LABEL = { main: 'Main', pairs: 'Pairs', trilux: 'TriLux', super3: 'Super3' };
  function coachStrip() { return adviceHTML('coachStrip', true); }
  function adviceHTML(id, links, sessionOnly) {
    var bi = Math.min(look.active, look.boxes.length - 1), x = stakeOf(bi);
    var A2 = settingsAdvice(bi, true);
    var on = A2.verdict !== 'Keep playing' ? [] : A2.bets.filter(function (b) { return b.stake > 0 && b.advice !== 'Off' && b.advice !== 'Not set'; });
    var a = coach.data, fresh = A2.verdict === 'Keep playing' && !(A2.risk && A2.risk.before) && a && a.session_call && a.session_call.why && a.rounds === A2.rounds;
    var vc = A2.verdict === 'Stop for today' ? 'v-stop' : A2.verdict === 'Take a break' ? 'v-break' : 'v-keep';
    var chips = A2.verdict !== 'Keep playing' ? '' : on.length ? on.map(function (b) {
      return '<button type="button" class="cs-chip c-' + (ADV_CLS[b.advice] || 'off') + '" data-tab="side"><b>' + STRIP_LABEL[b.key] + ' ' + money(b.stake) + '</b> '
        + esc(b.advice + (b.advice === 'Reduce' && b.to ? ' to ' + money(b.to) : '')) + '</button>';
    }).join('') : '<span class="muted">Set your bets on the Bets tab and the coach says what to do with each.</span>';
    var worst = on.filter(function (b) { return b.advice === 'Remove'; })[0] || on.filter(function (b) { return b.advice === 'Reduce'; })[0];
    var line = coach.busy ? '<span class="cs-busy">Analysing the last round…</span>'
      : fresh ? '<span class="cs-next"><b class="cs-ai">Feedback</b> ' + esc(a.session_call.why) + '</span>'
        : '<span class="cs-next">' + esc(A2.verdict !== 'Keep playing' ? A2.why[0] : worst ? worst.label + ': ' + worst.reasons[0] : A2.why[0] || '') + '</span>';
    // In the round pop-up (v1.4.91) each box's advice sits in its own panel: here, only the session's call.
    if (sessionOnly) line = coach.busy || fresh ? line : '<span class="cs-next">' + esc(A2.why[0] || '') + '</span>';
    return '<div class="coach-strip" id="' + id + '"><span class="cs-title">' + (sessionOnly ? 'This session' : 'Analysis' + (look.boxes.length > 1 ? ' · Box ' + (bi + 1) : '')) + '</span>'
      + '<span class="cs-verdict ' + vc + '">' + esc(A2.verdict) + '</span>' + (sessionOnly ? '' : chips) + line
      + (links ? '<span class="cs-links"><button type="button" class="link" data-tab="side">bets</button>'
        + (signedIn === false ? '<button type="button" class="link" id="stripSignIn">sign in for feedback</button>' : '')
        + '<button type="button" class="link" data-tab="history">more</button></span>' : '') + '</div>';
  }

  /** His instructions as chips, + Add, one-tap suggestions; the form when adding or editing. */
  function askHTML() {
    var list = asks(), open = askOpen || !!askEdit;
    var html = '<div class="coach-ask' + (open ? ' open' : '') + '" id="askBox"><button type="button" class="ask-toggle" id="askToggle" aria-expanded="' + open + '">'
      + '<b>Your instructions for the analysis</b><span class="ask-count">' + (list.length ? ' · ' + list.length : ' · none yet') + '</span><span class="ask-caret">' + (open ? '▾' : '▸') + '</span></button>';
    if (!open) return html + '</div>';
    html += '<p class="ask-note">Saved · followed in every analysis</p><div class="ask-chips">'
      + list.map(function (x, i) {
        return '<span class="ask-chip' + (askEdit && askEdit.i === i ? ' on' : '') + '"><button type="button" class="ac-name" data-ask="' + i + '" title="' + esc(x.text) + '">' + esc(x.name) + '</button>'
          + '<button type="button" class="ac-x" data-ask-rm="' + i + '" aria-label="Remove ' + esc(x.name) + '">×</button></span>';
      }).join('')
      + (list.length < 8 ? '<button type="button" class="ask-add" id="askAdd">+ Add</button>' : '') + '</div>';
    if (askEdit) {
      var cur = askEdit.i >= 0 ? list[askEdit.i] : { name: '', text: '' };
      html += '<div class="ask-form"><label for="askName">Short name</label><input id="askName" maxlength="24" placeholder="e.g. Side bets verdict" value="' + esc(cur.name) + '">'
        + '<label for="askText">What should the analysis do?</label><textarea id="askText" rows="3" maxlength="300" placeholder="e.g. Tell me straight whether to stop my side bets">' + esc(cur.text) + '</textarea>'
        + '<div class="tn-row"><button type="button" class="primary" id="askSave">Save</button><button type="button" class="link" id="askCancel">Cancel</button></div></div>';
    } else {
      var have = list.map(function (x) { return x.name; });
      var sugg = SUGGEST.filter(function (x) { return have.indexOf(x.name) === -1; });
      if (sugg.length && list.length < 8) {
        html += '<div class="ask-sugg"><span class="ask-note">Add with one tap:</span>' + sugg.map(function (x) {
          return '<button type="button" class="sugg-chip" data-sugg="' + esc(x.name) + '" title="' + esc(x.text) + '">+ ' + esc(x.name) + '</button>';
        }).join('') + '</div>';
      }
    }
    return html + '</div>';
  }
  function coachPanel() {
    var a = coach.data;
    var html = '<section class="coach" id="coachPanel"><div class="coach-head"><h2>Analysis engine</h2>'
      + '<button type="button" class="primary" id="coachRun"' + (coach.busy ? ' disabled' : '') + '>' + (coach.busy ? 'Analysing…' : 'Run analysis') + '</button></div>'
      + askHTML();
    if (signedIn === false) html += '<p class="muted">The analysis engine needs your account. <button type="button" class="link" id="signInOpen">Sign in</button></p>';
    if (coach.error) html += '<p class="warn">' + esc(coach.error) + '</p>';
    // Which analysis this is (v1.4.67): while a new one is coming, the old answers are greyed and said to be the previous ones.
    var hhmm = function (d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
    var what = a ? (coach.at ? hhmm(coach.at) : '') + (a.rounds ? (coach.at ? ' · ' : '') + a.rounds + ' round' + (a.rounds === 1 ? '' : 's') : '') : '';
    if (coach.busy) {
      html += '<div class="coach-busy" id="coachBusy" role="status"><span class="spin" aria-hidden="true"></span><div><b>Analysing your session, with the last round…</b>'
        + (a ? '<small>The answers below are the previous ones' + (what ? ' (' + esc(what) + ')' : '') + '. They update in a few seconds.</small>' : '<small>A few seconds.</small>') + '</div></div>';
    } else if (a) {
      var fresh = coach.at && Date.now() - coach.at.getTime() < 60000;
      html += '<div class="coach-when' + (fresh ? ' fresh' : '') + '" id="coachWhen">Latest analysis' + (what ? ' · ' + esc(what) : '') + (fresh ? ' · updated just now' : '') + '</div>';
    }
    if (a) {
      var row = function (t, v) { return v ? '<div class="coach-row"><h3>' + t + '</h3><p>' + esc(v) + '</p></div>' : ''; };
      if (a.plan && Array.isArray(a.plan.steps)) return html + planHTML(a, row) + '</section>';
      html += '<div class="coach-answers' + (coach.busy ? ' stale' : '') + '" id="coachAnswers">' + (a.your_request ? row('Your instructions', a.your_request) : '')
        + row('This session', a.summary)
        + row('Where the money goes', a.where_the_money_goes)
        + ((a.side_bets_advice || []).length ? '<div class="coach-row"><h3>Side bets</h3>' + a.side_bets_advice.map(function (x) {
          return '<p><span class="cs-chip ' + (/Lower|Stop/.test(x.advice) ? 'warn' : '') + '"><b>' + esc(x.product) + '</b> ' + esc(x.advice) + '</span> ' + esc(x.reason) + '</p>';
        }).join('') + '</div>' : '')
        + row('Where the mistakes are', a.where_mistakes_happen)
        + row('Behaviour', a.behaviour)
        + ((a.next_actions || []).length ? '<div class="coach-row"><h3>Next</h3><ul>' + a.next_actions.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '')
        + '</div>';
    }
    return html + '</section>';
  }
  /* The analysis as a plan (v1.4.83): what to do in the next rounds, the hands
     to remember (the card's own plays, worked out by the app), the stop point,
     then why. Ram found the report of numbers gave him nothing to act on. */
  function planHTML(a, row) {
    var html = '<div class="coach-answers' + (coach.busy ? ' stale' : '') + '" id="coachAnswers">'
      + '<div class="plan" id="coachPlan"><h3>Plan for the next rounds</h3><p class="plan-head">' + esc(a.plan.headline || '') + '</p>'
      + '<ol class="plan-steps">' + a.plan.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></div>';
    if ((a.hand_rules || []).length) {
      html += '<div class="coach-row" id="coachRules"><h3>Hands to remember</h3><ul class="hand-rules">' + a.hand_rules.map(function (r) {
        return '<li><b>' + esc(r.hand) + '</b> <span class="rule-play">' + esc(r.play) + '</span><small>you ' + esc(String(r.he_did || '').split(' or ').map(function (w) { return { Hit: 'hit', Stand: 'stood', Double: 'doubled', Split: 'split' }[w] || w.toLowerCase(); }).join(' or ')) + (r.times_off > 1 ? ' ' + r.times_off + ' times' : '')
          + (r.cost ? ' · ' + money(r.cost) + ' given away' : '') + (r.scope === 'earlier sessions' ? ' · earlier sessions' : '') + '</small></li>';
      }).join('') + '</ul></div>';
    }
    var L = a.limits;
    if (L) {
      html += '<div class="coach-row" id="coachStop"><h3>Your stop point</h3><p>Stop if this session gets to <b>−' + money(L.stop_if_down) + '</b>'
        + ' (now ' + signedMoney(L.session_now) + (L.session_now < 0 ? ', £' + Math.max(0, L.left_before_stop).toLocaleString('en-GB') + ' to go' : '') + ').'
        + ' Take a break after round ' + L.break_at_round + ' (' + L.rounds_played + ' played).</p></div>';
    }
    return html + row('Why', a.why) + (a.your_request ? row('Your instructions', a.your_request) : '') + '</div>';
  }
  /* Sign in here (v1.4.61): the same account as the practice game, without
     leaving the card. Then the hands kept on this phone go to his account and
     the coach looks at the night. */
  function openSignIn() {
    if ($('signinSheet')) return;
    var d = document.createElement('div');
    d.id = 'signinSheet';
    d.className = 'sheet';
    d.innerHTML = '<form class="sheet-box" id="signinForm" autocomplete="on"><h2>Sign in</h2>'
      + '<p class="muted small">Your practice game account: the analysis engine needs it, and the hands on this phone are kept in it.</p>'
      + '<label>Name<input id="siUser" name="username" autocomplete="username" autocapitalize="none" required></label>'
      + '<label>Password<input id="siPass" name="password" type="password" autocomplete="current-password" required></label>'
      + '<p class="warn" id="siMsg" hidden></p>'
      + '<div class="tn-row"><button type="submit" class="primary" id="siGo">Sign in</button><button type="button" class="link" id="siCancel">Cancel</button></div></form>';
    document.body.appendChild(d);
    setTimeout(function () { var u = $('siUser'); if (u) u.focus(); }, 30);
  }
  function closeSignIn() { var d = $('signinSheet'); if (d) d.remove(); }
  function signIn() {
    var u = ($('siUser') || {}).value || '', pw = ($('siPass') || {}).value || '', msg = $('siMsg'), go = $('siGo');
    if (!u.trim() || !pw) return;
    if (go) { go.disabled = true; go.textContent = 'Signing in…'; }
    fetch('/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.trim(), password: pw }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error(res.j.error || 'Could not sign in.');
        signedIn = true;
        closeSignIn();
        coach.error = '';
        var D = loadReal();
        D.pending.slice().forEach(function (id) { if (D.sessions[id] && D.sessions[id].casino === 'hippodrome') pushNow(id); });
        loadPractice();                                     // his practice games count now (v1.4.99)
        savedLine();
        runCoach(true);
      })
      .catch(function (err) {
        if (msg) { msg.hidden = false; msg.textContent = navigator.onLine === false ? 'No signal: try again when you are back online.' : String(err.message || err); }
        if (go) { go.disabled = false; go.textContent = 'Sign in'; }
      });
  }
  function refreshCoach() {
    var an = $('analyseNow');
    if (an) { an.disabled = coach.busy; an.textContent = coach.busy ? 'Analysing…' : 'Run analysis'; }
    var st = $('coachStrip'), pn = $('coachPanel');
    if (st) st.outerHTML = coachStrip();
    var pa = $('popAdvice');
    if (!pa && !$('tab-lookup').hidden && coachStrip()) renderLookup();
    if (pn) pn.outerHTML = coachPanel();
    if (!$('tab-side').hidden && !(document.activeElement && document.activeElement.classList.contains('bval'))) renderSide();   // the bet advisor's AI lines (v1.4.77)
  }

  // ------------------------------------------------------------------ tabs
  /* Leaving an unfinished round (v1.4.112, ChatGPT's Pending-rounds review):
     tapping Analysis, Chart, Bets, Clear or Next round mid-round asks "Round
     incomplete": Complete Now (back to the missing card) or I'll Do It Later
     (the round is parked on this device, under Analysis, and Lookup starts
     afresh). A partial deal can have no History row yet, so the editor state
     is kept only on this device, outside the synced hand list and the totals.
     The e2e suites switch it off (bjfHippo.leaveGuard = off), as they do the
     round pop-up; on the card it is always on. */
  function guardOn() { try { return localStorage.getItem('bjfHippo.leaveGuard') !== 'off'; } catch (e) { return true; } }
  function needsFinish() {
    return (look.dealer.length || look.boxes.some(function (b) {
      return b.hands.some(function (h) { return h.cards.length; });
    })) && !roundResult();
  }
  function missingInput() {
    var waiting = firstWaiting();
    if (!upCard()) return { target:'dealer', text:'Enter the dealer’s first card.' };
    if (waiting >= 0) return { target:'you', box:waiting, hand:0, text:'Enter the second card for Box ' + (waiting + 1) + '.' };
    for (var i = 0; i < look.boxes.length; i++) {
      var b = look.boxes[i];
      if (!b.hands[0].cards.length) continue;
      for (var j = 0; j < b.hands.length; j++) {
        var h = b.hands[j];
        if (!finished(h) || h.pending || h.cards.length < 2) {
          return { target:'you', box:i, hand:j, text:'Finish your hand in Box ' + (i + 1) + '.' };
        }
      }
    }
    if (!look.boxes.some(function(b){ return b.hands[0].cards.length; }))
      return { target:'you', box:0, hand:0, text:'Enter your cards.' };
    return { target:'dealer', text:look.dealer.length === 1 ?
      'The dealer’s second card is missing.' : 'Enter the dealer’s next card.' };
  }
  function focusMissing() {
    var m = missingInput();
    look.target = m.target;
    if (m.box != null) { look.active = m.box; box().cur = m.hand; }
    pick = pend = null;
    armed = hint = '';
    showTab('lookup');
    $('answer').scrollIntoView({block:'center'});
  }
  function drafts(D) {
    // A remotely completed or deleted hand takes precedence over an older draft.
    return (Array.isArray(D.hippoDrafts) ? D.hippoDrafts : []).filter(function(d) {
      if (!d.visit) return true;
      var v = D.sessions[d.visit];
      if (!v || D.deleted.includes(d.visit)) return false;
      var rows = (v.lookups || []).filter(function(e){return e.round === d.id;});
      if (!rows.length) return false;
      return !rows.some(function(e) {
        var b = d.boxes[(e.box || 1)-1], h = b && b.hands[(e.hand || 1)-1];
        return !h || h.lookId !== e.id || h.cards.join() !== e.cards.join() ||
          (e.dealer || [e.up]).join() !== d.dealer.join();
      });
    });
  }
  function parkRound(D) {
    D = D || loadReal();
    var list = drafts(D).filter(function(x){return x.id !== look.roundId;});
    var owner = Object.values(D.sessions).find(function(v) {
      return (v.lookups || []).some(function(e){return e.round === look.roundId;});
    });
    list.push({id:look.roundId, at:Date.now(), boxes:look.boxes, active:look.active,
      dealer:look.dealer, dealerSuits:look.dealerSuits, stakes:stakes,
      visit:owner ? owner.id : null, label:missingInput().text});
    D.hippoDrafts = list;
    // Never clear the only copy on quota or private-storage failures.
    try { localStorage.setItem(RKEY, JSON.stringify(D)); } catch (err) { return false; }
    history = [];
    pick = pend = null;
    armed = hint = '';
    newRound();
    keepRound();
    updateBadge();
    return true;
  }
  function resumeDraft(id) {
    var D = loadReal(), x = drafts(D).find(function(d){return d.id === id;});
    if (!x || needsFinish()) return;
    if (x.visit && (!D.sessions[x.visit] || D.deleted.includes(x.visit))) return;
    look.boxes = x.boxes; look.active = x.active; look.roundId = x.id;
    look.dealer = x.dealer; look.dealerSuits = x.dealerSuits; stakes = x.stakes;
    history = [];
    keepCount();
    try { localStorage.setItem(BETKEY, JSON.stringify(stakes)); } catch(err) { /* current view retains the stakes */ }
    focusMissing();
    // Lookup has written its normal recovery state. Remove just this draft.
    D = loadReal();
    D.hippoDrafts = drafts(D).filter(function(d){return d.id !== id;});
    saveReal(D);
    updateBadge();
  }
  /* Discard round (v1.4.113, the user's ask): a mis-tapped or unwanted round
     goes, from the "Round incomplete" pop-up or from Pending rounds. Its saved
     hands come out of the visit (and out of his account when signed in: the
     visit is sent again, newer), and its parked copy goes too. It asks first,
     saying the side-bet results go with it; it cannot be undone. */
  function discardSaved(D, roundId) {
    var touched = [], now = new Date().toISOString();
    Object.keys(D.sessions).forEach(function (id) {
      var v = D.sessions[id];
      if (!v || v.casino !== 'hippodrome' || !(v.lookups || []).some(function (e) { return e.round === roundId; })) return;
      v.lookups = v.lookups.filter(function (e) { return e.round !== roundId; });
      autoNet(v);
      v.updated_at = now;
      if (D.pending.indexOf(v.id) === -1) D.pending.push(v.id);
      touched.push(v.id);
    });
    D.hippoDrafts = drafts(D).filter(function (d) { return d.id !== roundId; });
    return touched;
  }
  function discardRound(roundId) {
    var D = loadReal(), touched = discardSaved(D, roundId);
    try { localStorage.setItem(RKEY, JSON.stringify(D)); } catch (err) { return false; }
    if (roundId === look.roundId) {
      history = [];
      pick = pend = null;
      armed = hint = '';
      newRound();
      keepRound();
      renderLookup();          // Lookup empty at once, even behind the tab he goes to
    }
    touched.forEach(function (id) { forgetReview(id + ':' + roundId); pushNow(id); });
    updateBadge();
    return true;
  }
  /** What discarding says first: the side bets' result goes with the round. */
  function discardWarning(side) {
    return 'Discard this round? Its cards ' + (side ? 'and its side-bet results (' + signedMoney(side) + ') ' : '')
      + 'are removed from Analysis' + (signedIn ? ' and your account' : '') + '. This cannot be undone.';
  }
  function draftListHTML() {
    var list = drafts(loadReal());
    if (!list.length) return '';
    return '<section class="hwaiting"><strong>Pending rounds (' + list.length + ')</strong>' +
      list.slice().reverse().map(function(d) {
        var cards = d.boxes.map(function(b){return b.hands.map(function(h) {
          return h.cards.map(function(c,i){return cardText(c,(h.suits || [])[i]);}).join(' ');
        }).join(' / ');}).filter(Boolean).join(' · ');
        return '<div class="draft-item"><b>' + esc(stamp(new Date(d.at),true)) + '</b> · ' +
          esc(cards || 'No player cards') + ' · Dealer ' + esc(d.dealer.map(function(c,i){
            return cardText(c,d.dealerSuits[i]);}).join(' ') || '—') +
          '<div>' + esc(d.label) + '</div><button type="button" data-draft="' + esc(d.id) +
          '">Complete round</button><button type="button" class="discard" data-discard="' + esc(d.id) +
          '">Discard round</button><div class="discard-warn" role="alert" hidden></div></div>';
      }).join('') + '<small>Saved on this device</small></section>';
  }
  function guardLeave(next) {
    if (!guardOn() || $('tab-lookup').hidden || !needsFinish()) { next(); return; }
    if ($('leaveRound')) return;
    var amount = 0, side = 0, settled = false;
    look.boxes.forEach(function(b) {
      b.hands.forEach(function(h){
        if (h.cards.length && !outcome(h)) amount += mainOf(b) * (h.doubled ? 2 : 1);
      });
      var sb = sideBets(b);
      if (sb && Object.keys(sb).length) { settled = true; side += sideNet(b); }
    });
    var dialog = document.createElement('dialog');
    dialog.id = 'leaveRound';
    dialog.setAttribute('aria-labelledby','leaveHeading');
    dialog.setAttribute('aria-describedby','leaveReason');
    dialog.innerHTML = '<h2 id="leaveHeading">Round incomplete</h2><p id="leaveReason">' +
      esc(missingInput().text) + '</p>' +
      (amount ? '<div>Main bet ' + money(amount) + ' · Pending</div>' : '') +
      (settled ? '<div>Settled side bets · ' + signedMoney(side) + '</div>' : '') +
      '<p>Finish now or save this round under Analysis on this device.</p>' +
      '<button type="button" id="finishNow" autofocus>Complete Now</button>' +
      '<button type="button" id="finishLater">I’ll Do It Later</button>' +
      '<button type="button" id="discardRound">Discard round</button><div role="alert"></div>';
    document.body.appendChild(dialog);
    dialog.onclose = function(){dialog.remove();};
    $('finishNow').onclick = function(){dialog.close(); focusMissing();};
    $('discardRound').onclick = function(){
      var alert = dialog.querySelector('[role=alert]'), btn = $('discardRound');
      if (!btn.dataset.armed) {
        btn.dataset.armed = '1';
        btn.textContent = 'Yes, discard round';
        alert.textContent = discardWarning(settled ? side : 0);
        return;
      }
      if (!discardRound(look.roundId)) {
        alert.textContent = 'Cannot save on this device. Your cards are still here.';
        return;
      }
      // Discarding starts afresh: he stays on Lookup, whichever tab he tapped (v1.4.115, the user's ask).
      dialog.close();
      showTab('lookup');
    };
    $('finishLater').onclick = function(){
      if (!parkRound()) {
        dialog.querySelector('[role=alert]').textContent = 'Cannot save on this device. Your cards are still here.';
        return;
      }
      dialog.close();
      next();
    };
    dialog.showModal();
  }
  function showTab(t) {
    if (TABS.indexOf(t) === -1) t = 'lookup';
    TABS.forEach(function (x) {
      $('tab-' + x).hidden = x !== t;
      var b = document.querySelector('[data-tab="' + x + '"]');
      if (b) { b.classList.toggle('on', x === t); b.setAttribute('aria-selected', String(x === t)); }
    });
    if (t === 'lookup') renderLookup();
    if (t === 'chart') renderChart();
    if (t === 'side') { betBox = look.active; renderSide(); }
    if (t === 'history') { renderHistory(); pullNights(); coachLoad(); }
  }

  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvent = e; var b = $('installBtn'); if (b) b.hidden = false; });

  document.addEventListener('click', function (e) {
    // The round pop-up (v1.4.79): its buttons, a bet in it (to Bets), × or outside it close it.
    var rp = $('roundPop');
    if (e.target.id === 'evLab' || e.target.id === 'evHelpClose') { evHelpOpen = e.target.id === 'evLab' ? !evHelpOpen : false; renderLookup(); return; }
    if (e.target.id === 'beforeDone') {
      try { localStorage.setItem(BDKEY, todayStr()); } catch (err) { /* storage off */ }
      var bdn = $('beforeDeal'); if (bdn) bdn.remove();
      return;
    }
    if (e.target.id === 'newShoe') { newShoe(); return; }
    if (e.target.id === 'undoShoe') { undoShoe(); return; }
    if (rp) {
      if (e.target.id === 'popNext') { closePop(); act(newRound); return; }
      // To Bets from the pop-up (v1.4.93) is on to the next round too: the table is
      // cleared, so back on Lookup it is ready for the new round at the new bets.
      if (e.target.id === 'popBets') { closePop(); act(newRound); showTab('side'); return; }
      if (e.target === rp) { closePop(); return; }        // a tap outside it: look at the table (no × since v1.4.94)
      var toTab = e.target.closest('#roundPop [data-tab]');
      if (toTab) { closePop(); if (toTab.dataset.tab === 'side') act(newRound); }
      else if (e.target.closest('#roundPop')) return;
    }
    if (hint && e.target.closest('button, [data-edit], [data-target]')) { hint = ''; var rn = $('roundNote'); if (rn) rn.remove(); }
    var ce = e.target.closest('[data-edit]');
    if (ce) {
      // A card on the felt: pick it to set (or change) its suit; tap it again to let go.
      var q = ce.dataset.edit.split(':'), np = q[0] === 'dealer' ? { who: 'dealer', i: +q[1] } : { who: 'you', box: +q[1], hand: +q[2], i: +q[3] };
      pend = pend && JSON.stringify(pend) === JSON.stringify(np) ? null : np;
      pick = null;
      armed = '';
      renderLookup();
      return;
    }
    var tg = e.target.closest('[data-target]');
    if (tg) { look.target = tg.dataset.target; pick = null; renderLookup(); return; }
    var t = e.target.closest('button');
    if (!t) return;
    if (t.matches('[data-resume-round],[data-finish-saved]')) { completeFromHistory(t); return; }
    if (t.dataset.draft) { resumeDraft(t.dataset.draft); return; }
    if (t.dataset.discard) {
      var warn = t.parentNode.querySelector('.discard-warn');
      if (!t.dataset.armed) {
        var dd = drafts(loadReal()).filter(function (x) { return x.id === t.dataset.discard; })[0], sd = 0;
        var rows = [];
        Object.values(loadReal().sessions).forEach(function (v) { (v.lookups || []).forEach(function (e) { if (e.round === t.dataset.discard) rows.push(e); }); });
        rows.forEach(function (e) { sd += e.side_money || 0; });
        t.dataset.armed = '1';
        t.textContent = 'Yes, discard round';
        if (warn) { warn.hidden = false; warn.textContent = discardWarning(dd && rows.some(function (e) { return e.side_money != null; }) ? sd : 0); }
        return;
      }
      if (!discardRound(t.dataset.discard) && warn) { warn.textContent = 'Cannot save on this device.'; return; }
      renderHistory();
      return;
    }
    if (t.dataset.tab) {
      if (t.dataset.tab === 'lookup') showTab('lookup');
      else guardLeave(function(){showTab(t.dataset.tab);});
      return;
    }
    if (t.dataset.betbox) { betBox = +t.dataset.betbox; renderSide(); return; }
    if (t.dataset.bstep) { var bi = Math.min(betBox, look.boxes.length - 1); setStake(bi, t.dataset.bstep, (stakeOf(bi)[t.dataset.bstep] || 0) + Number(t.dataset.d)); renderSide(); return; }
    if (t.dataset.bset) { setStake(Math.min(betBox, look.boxes.length - 1), t.dataset.bset, t.dataset.v); renderSide(); return; }
    if (t.dataset.you || t.dataset.dealer) {
      var pw = t.dataset.you ? 'you' : 'dealer', pr = t.dataset.you || t.dataset.dealer;
      var nb = pw === 'you' ? youBlocked() : dealerBlocked();
      if (nb) { hint = nb; renderLookup(); return; }
      if (armed) { if (pw === 'you') addCard(pr); else addDealer(pr); return; }
      pick = { r: pr, who: pw }; renderLookup(); return;            // the card first: ask its suit before it goes on the table
    }
    if (t.dataset.pickSuit) { var pp = pick; if (!pp) return; armed = t.dataset.pickSuit; if (pp.who === 'you') addCard(pp.r); else addDealer(pp.r); return; }
    if (t.id === 'pickBack') { pick = null; renderLookup(); return; }
    if (t.id === 'pickSkip') {
      var ps = pick; if (!ps) return;
      noSuit = true;
      try { if (ps.who === 'you') addCard(ps.r); else addDealer(ps.r); } finally { noSuit = false; }
      return;
    }
    if (t.dataset.suit) {
      if (pendCard()) { var pc = pend; act(function () { setCardSuit(pc, t.dataset.suit); }); return; }
      armed = armed === t.dataset.suit ? '' : t.dataset.suit; renderLookup(); return;
    }
    if (t.dataset.did) { doAction(t.dataset.did); return; }
    if (t.id === 'undoBtn' || t.id === 'undoNote') { undo(); return; }
    if (t.id === 'copyAll') { copyNow(false); return; }
    if (t.id === 'copyPicked') { copyNow(true); return; }
    if (t.id === 'coachRun') { runCoach(true); return; }
    if (t.id === 'analyseNow') { if (signedIn === false) { openSignIn(); return; } guardLeave(function(){showTab('history'); runCoach(true);}); return; }
    if (t.id === 'signInOpen' || t.id === 'stripSignIn') { openSignIn(); return; }
    if (t.id === 'siCancel') { closeSignIn(); return; }
    if (t.id === 'askToggle') { askOpen = !(askOpen || askEdit); askEdit = null; refreshCoach(); return; }
    if (t.id === 'askAdd') { askEdit = { i: -1 }; refreshCoach(); var an = $('askName'); if (an) an.focus(); return; }
    if (t.dataset.ask) { askEdit = { i: +t.dataset.ask }; refreshCoach(); return; }
    if (t.dataset.askRm) { var la = asks(); la.splice(+t.dataset.askRm, 1); keepAsks(la); askEdit = null; refreshCoach(); return; }
    if (t.dataset.sugg) {
      var sg = SUGGEST.filter(function (x) { return x.name === t.dataset.sugg; })[0], ls = asks();
      if (sg && ls.length < 8) { ls.push({ name: sg.name, text: sg.text }); keepAsks(ls); }
      refreshCoach(); return;
    }
    if (t.id === 'askCancel') { askEdit = null; refreshCoach(); return; }
    if (t.id === 'askSave') {
      var nm = (($('askName') || {}).value || '').trim(), tx = (($('askText') || {}).value || '').trim(), lv = asks();
      if (tx) {
        var item = { name: (nm || shortName(tx)).slice(0, 24), text: tx.slice(0, 300) };
        if (askEdit && askEdit.i >= 0) lv[askEdit.i] = item; else lv.push(item);
        keepAsks(lv);
      }
      askEdit = null; refreshCoach(); return;
    }
    if (t.dataset.rmbox) { removeBox(+t.dataset.rmbox); return; }
    if (t.dataset.box) { look.active = Math.min(+t.dataset.box, look.boxes.length - 1); look.target = 'you'; pick = null; renderLookup(); return; }
    if (t.id === 'addBox') { addBox(); return; }
    if (t.id === 'removeBox') { removeBox(); return; }
    if (t.id === 'clearBox') { act(function () { resetBox(box()); look.target = 'you'; }); return; }
    if (t.id === 'clearBtn' || t.id === 'nextRound' || t.id === 'nextRound2') {
      if (guardOn() && needsFinish()) guardLeave(renderLookup);
      else act(newRound);
      return;
    }
    if (t.id === 'installBtn' && installEvent) { installEvent.prompt(); installEvent = null; t.hidden = true; }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('idleSession')) closePop(); });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'signinForm') { e.preventDefault(); signIn(); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.dataset && e.target.dataset.pick) {
      picked[e.target.dataset.pick] = e.target.checked;
      var cp = $('copyPicked');
      if (cp) cp.textContent = 'Copy ticked (' + Object.keys(picked).filter(function (k) { return picked[k]; }).length + ')';
      return;
    }
    if (e.target.dataset && e.target.dataset.bfield) { setStake(Math.min(betBox, look.boxes.length - 1), e.target.dataset.bfield, e.target.value); renderSide(); return; }
  });

  // ------------------------------------------------------- table mode (v1.4.69)
  /* For the casino: a dark screen, the answer big, and the phone kept awake
     while the card is open (it may sleep again once he leaves the page or turns
     table mode off). Remembered on the phone. Every control stays where it is. */
  var TKEY = 'bjfHippo.table', wake = null, wakeState = '';
  function tableOn() { return document.body.classList.contains('table'); }
  function tableButton() {
    var b = $('tableMode');
    if (!b) return;
    var on = tableOn();
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
    b.innerHTML = on ? 'Table mode <b>ON</b>' + (wake ? '<small> · awake</small>' : '') : 'Table mode';
    b.title = !on ? 'Dark screen, big answer, the screen stays on'
      : wake ? 'The screen stays on while the card is open. Tap for the normal screen.'
        : wakeState === 'no' ? 'This phone may still dim the screen. Tap for the normal screen.' : 'Tap for the normal screen.';
  }
  function lockScreen() {
    if (!tableOn() || wake || document.visibilityState !== 'visible') return;
    if (!navigator.wakeLock || !navigator.wakeLock.request) { wakeState = 'no'; tableButton(); return; }
    navigator.wakeLock.request('screen').then(function (l) {
      wake = l; wakeState = 'on';
      l.addEventListener('release', function () { if (wake === l) wake = null; tableButton(); });
      if (!tableOn()) unlockScreen();
      tableButton();
    }).catch(function () { wakeState = 'no'; tableButton(); });
  }
  function unlockScreen() { var w = wake; wake = null; if (w) w.release().catch(function () { /* already let go */ }); }
  function setTable(on) {
    document.body.classList.toggle('table', on);
    document.documentElement.classList.toggle('table', on);   // the dark reaches the bottom of the screen (v1.4.85)
    try { localStorage.setItem(TKEY, on ? '1' : ''); } catch (e) { /* storage off */ }
    var tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute('content', on ? '#03120B' : '#073A26');
    if (on) lockScreen(); else unlockScreen();
    tableButton();
  }
  // The phone lets go of the screen when the page is hidden; it is asked again on the way back.
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') lockScreen(); });
  document.addEventListener('click', function (e) { if (e.target.closest('#tableMode')) setTable(!tableOn()); });
  var tableSaved = false;
  try { tableSaved = localStorage.getItem(TKEY) === '1'; } catch (e) { /* storage off */ }
  setTable(tableSaved);

  /* Tablets (v1.4.87): as on the practice game, a touch screen 900px or wider
     held upright is laid out at 800px and scaled to fill it (with the tablet
     sizes), instead of a narrow strip with wide margins. */
  function fitTablet() {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'viewport'; document.head.appendChild(meta); }
    if (!fitTablet.orig) fitTablet.orig = meta.getAttribute('content') || 'width=device-width, initial-scale=1';
    var touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var upright = !!(window.matchMedia && window.matchMedia('(orientation: portrait)').matches);
    var tablet = touch && upright && Math.min(screen.width, screen.height) >= 900;
    var want = tablet ? 'width=800' : fitTablet.orig;
    if (meta.getAttribute('content') !== want) meta.setAttribute('content', want);
    document.documentElement.style.zoom = '';
    document.documentElement.style.removeProperty('--fitz');
    // A browser that ignores it (a "desktop site" setting): zoom the page instead.
    if (tablet) setTimeout(function () {
      if (window.innerWidth >= 900) {
        var z = String(Math.round(Math.min(1.8, window.innerWidth / 800) * 100) / 100);
        document.documentElement.style.zoom = z;
        // Screen heights get zoomed too: the round pop-up divides by it to fit the screen (v1.4.103).
        document.documentElement.style.setProperty('--fitz', z);
      }
    }, 250);
  }
  fitTablet();
  window.addEventListener('orientationchange', function () { setTimeout(fitTablet, 200); });

  // A wall-clock deadline survives background throttling. Only user input
  // resets it, never sync, re-rendering, or bringing the app to the front.
  var idleMs = 30 * 60 * 1000, idleTimer, idleAt = Date.now();
  var idleKey = 'bjfHippo.lastInput';
  try {
    var prior = sessionStorage.getItem(idleKey);
    if (prior !== null && Number(prior) >= 0) idleAt = Math.min(Date.now(), Number(prior));
  } catch (err) { /* this page only */ }
  function armIdle(at) {
    idleAt = at;
    try { sessionStorage.setItem(idleKey,String(at)); } catch (err) { /* this page only */ }
    checkIdle();
  }
  function checkIdle() {
    clearTimeout(idleTimer);
    if (!idleAt || document.hidden || $('idleSession')) return;
    var left = idleMs - (Date.now() - idleAt);
    if (left > 0) { idleTimer = setTimeout(checkIdle,left); return; }
    if (document.querySelector('dialog[open]')) return;
    var dialog = document.createElement('dialog');
    dialog.id = 'idleSession';
    dialog.setAttribute('aria-labelledby','idleTitle');
    dialog.setAttribute('aria-describedby','idleText');
    dialog.innerHTML = '<h2 id="idleTitle">Are you still playing?</h2>' +
      '<p id="idleText">No activity for at least 30 minutes. Continue where you left off or end this session. Today’s rounds stay together, so your stop point still counts them.</p>' +
      (needsFinish() ? '<p>Your unfinished round will be saved under Analysis on this device if you end the session.</p>' : '') +
      '<button type="button" id="idleContinue" autofocus>Continue Session</button>' +
      '<button type="button" id="idleEnd">End Session</button><div role="alert"></div>';
    document.body.appendChild(dialog);
    function dismiss(at) { dialog.close(); dialog.remove(); armIdle(at); }
    dialog.oncancel = function(e){ e.preventDefault(); dismiss(Date.now()); };
    $('idleContinue').onclick = function(){dismiss(Date.now());};
    $('idleEnd').onclick = function(){
      var alert = dialog.querySelector('[role=alert]');
      // Today's visit stays open (v1.4.116, the user's choice): his next hand
      // joins it, so the stop point and the session advice still count every
      // round of the day. Only an unfinished round is put away, under Analysis.
      try {
        if (needsFinish() && !parkRound()) throw new Error('Cannot park round');
      } catch (err) {
        alert.textContent = 'Could not save on this device. Your cards are still here.';
        return;
      }
      closePop();
      history = [];
      pick = pend = null;
      armed = hint = '';
      if (look.dealer.length || look.boxes.some(function(b){return b.hands[0].cards.length;})) newRound();
      keepRound();
      renderLookup();          // Lookup empty at once, behind Analysis (as Discard round, v1.4.113)
      dismiss(0);
      showTab('history');
    };
    dialog.showModal();
  }
  function idleInput(e) {
    if ($('idleSession') || document.hidden) return;
    if (!idleAt && (!e.target.closest || !e.target.closest('#tab-lookup, [data-resume-round], [data-draft]'))) return;
    armIdle(Date.now());
  }
  ['pointerdown','keydown','input','click'].forEach(function(type){
    document.addEventListener(type,idleInput,true);
  });
  document.addEventListener('close',checkIdle,true);
  document.addEventListener('visibilitychange',checkIdle);
  window.addEventListener('pageshow',checkIdle);

  if (!restoreRound()) look.roundId = uid().slice(0, 12);
  else if (look.dealer.length === 1 && look.boxes.some(function (b) { return isBJ(b.hands[0]); })) toNextBox();
  showTab('lookup');
  updateBadge();
  armIdle(idleAt);
  coachLoad();
  loadPractice();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/hippodrome/sw.js', { scope: '/hippodrome/' }).catch(function () { /* offline is a bonus */ });
    });
  }
})();
