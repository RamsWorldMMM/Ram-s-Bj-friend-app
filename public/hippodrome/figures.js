/* Ram's BJ Friend — THE HIPPODROME CARD'S FIGURES (v1.4.69).
 *
 * Worked out the same way on his phone (History) and on the server (what the
 * AI coach is told, src/card.js), from the hands he entered:
 *
 *  1. THE CARD CHECK. A six-deck shoe has six of each card (6 × 5♦) and 24 of
 *     each rank. A round with more than that in it (eight 5♦: a mis-tap) cannot
 *     have happened: it is flagged, and left out of every figure, so one wrong
 *     tap cannot make a session look £500,000 up.
 *  2. WHAT A PROFIT RESTS ON. The result with the main bets only, the side bets
 *     only, without the biggest winning round, and the side bets without their
 *     biggest hit: if it is a loss without the biggest win, the profit was one
 *     lucky round, not his game.
 *  3. BY THE DEALER'S UP-CARD. Per up-card: his hands, won and lost, what the
 *     main bets made (mostly luck), and what playing differently from the card
 *     gave up (his choices).
 *
 * Pure functions, no DOM. A visit is a real_sessions record: { played_on,
 * lookups: [entry] }, one entry per hand (public/hippodrome/app.js recordAll).
 */
(function (root) {
  'use strict';

  var DECKS = 6;
  var ICON = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var SIDES = [['pairs', 'Pairs'], ['trilux', 'TriLux'], ['super3', 'Super3']];
  /* What each named outcome pays, to 1 (card.js paytables). TriLux three of a
     kind pays 33 to 1 at the Hippodrome (its published table; v1.4.109): the
     practice game pays 30. */
  var PAYS = {
    pairs: { 'Perfect pair': 30, 'Colour pair': 10, 'Mixed pair': 5 },
    trilux: { 'Mini Royal': 100, 'Straight flush': 35, 'Three of a kind': 33, Straight: 10, Flush: 5 },
    super3: { 'Suited trips': 270, 'Straight flush': 180, 'Three of a kind': 90 },
  };
  var UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];

  function at(e) { return String(e && e.at || ''); }
  function r2(x) { return Math.round(x * 100) / 100; }

  /** The dealer's cards in a round: the longest line any of its hands kept
   *  (a hand saved before the dealer drew has only the up-card). */
  function dealerOf(hands) {
    var w = (hands || []).reduce(function (m, e) { return (e.dealer || []).length > (m.dealer || []).length ? e : m; }, (hands || [])[0] || {});
    if (w.dealer && w.dealer.length) return { cards: w.dealer.slice(), suits: (w.dealer_suits || (w.up_suit ? [w.up_suit] : [])).slice() };
    return { cards: w.up ? [w.up] : [], suits: w.up_suit ? [w.up_suit] : [] };
  }

  /** Cards no six-deck shoe can deal in one round: [{ card, label, count, max }].
   *  list: [{ r: rank, s: suit letter or '' }]. A card with no suit counts to its rank only. */
  function check(list) {
    var byCard = {}, byRank = {}, out = [];
    (list || []).forEach(function (c) {
      if (!c || !c.r) return;
      byRank[c.r] = (byRank[c.r] || 0) + 1;
      if (c.s) byCard[c.r + c.s] = (byCard[c.r + c.s] || 0) + 1;
    });
    Object.keys(byCard).forEach(function (k) {
      if (byCard[k] > DECKS) out.push({ card: k, label: k.slice(0, -1) + (ICON[k.slice(-1)] || ''), count: byCard[k], max: DECKS });
    });
    Object.keys(byRank).forEach(function (r) {
      if (byRank[r] > DECKS * 4) out.push({ card: r, label: r + 's', count: byRank[r], max: DECKS * 4 });
    });
    return out;
  }
  /** Every card in a round: the dealer's once, then each hand's (a split hand
   *  holds one of the pair each, so the pair is counted once). */
  function roundCards(hands) {
    var d = dealerOf(hands), list = [];
    d.cards.forEach(function (r, i) { list.push({ r: r, s: d.suits[i] || '' }); });
    (hands || []).forEach(function (e) { (e.cards || []).forEach(function (r, i) { list.push({ r: r, s: (e.suits || [])[i] || '' }); }); });
    return list;
  }
  /** "5♦ ×8": what is wrong, in a few characters. */
  function problemText(p) { return (p || []).map(function (x) { return x.label + ' ×' + x.count; }).join(', '); }

  /** The visit's hands, oldest first, gathered into rounds, each with what the
   *  card check found (problems; empty when the round is fine). */
  function rounds(visit) {
    var list = ((visit && visit.lookups) || []).slice().sort(function (a, b) { return at(a).localeCompare(at(b)); });
    var byId = {}, out = [];
    list.forEach(function (e, i) {
      var key = e.round || 'h' + i;
      if (!byId[key]) { byId[key] = { id: key, at: e.at, hands: [] }; out.push(byId[key]); }
      byId[key].hands.push(e);
    });
    out.forEach(function (r, i) { r.no = i + 1; r.problems = check(roundCards(r.hands)); });
    return out;
  }
  function good(r) { return !r.problems.length; }

  /** His main bet on a hand: kept on it since v1.4.51; before, the box's bet in
   *  that round, or what the hand made over its result. */
  function stakeOf(e, r) {
    if (e.stake) return e.stake;
    if (e.bet && e.bet.main) return e.bet.main;
    var first = (r.hands || []).filter(function (x) { return (x.box || 1) === (e.box || 1) && x.bet && x.bet.main; })[0];
    if (first) return first.bet.main;
    return e.units && e.money != null ? Math.abs(e.money / e.units) : null;
  }
  /** What one side bet on one hand did: { product, label, stake, name, net, hit } or null. */
  function sideOf(e, k) {
    var stake = e.bet && e.bet[k], name = e.side && e.side[k];
    if (!stake || !name) return null;
    var mult = PAYS[k][name] || 0, label = SIDES.filter(function (x) { return x[0] === k; })[0][1];
    // A three of a kind saved before v1.4.109 was settled at 30 to 1 (its saved
    // side_money says so): read it the same way, never repriced.
    if (k === 'trilux' && name === 'Three of a kind' && e.triluxTrips !== 33) mult = 30;
    return { product: k, label: label, stake: stake, name: name, net: mult ? stake * mult : -stake, hit: mult > 0 };
  }
  /** The dealer's up-card as the chart counts it: 10, J, Q and K are all 10. */
  function upOf(e) {
    var u = String(e.up || '');
    return u === 'J' || u === 'Q' || u === 'K' ? '10' : u;
  }

  /** Figures over some visits (one session, or all of them): the rounds that
   *  pass the card check only. null when there is nothing in them. */
  function figures(visits) {
    var all = [], left = [];
    (visits || []).forEach(function (v) {
      rounds(v).forEach(function (r) {
        if (good(r)) all.push(r);
        else left.push({ date: v.played_on, round: r.no, at: r.at, cards: problemText(r.problems) });
      });
    });
    if (!all.length && !left.length) return null;

    // 2. Money: what each round made, the main bets and side bets apart.
    var total = 0, main = 0, side = 0, withMoney = 0, best = null, bestHit = null;
    all.forEach(function (r) {
      var has = false, rm = 0, rs = 0;
      r.hands.forEach(function (e) {
        if (e.money != null) { has = true; rm += e.money; }
        if (e.side_money != null) { has = true; rs += e.side_money; }
        SIDES.forEach(function (k) {
          var s = sideOf(e, k[0]);
          if (s && s.hit && (!bestHit || s.net > bestHit.net)) bestHit = { product: s.label, name: s.name, net: s.net, at: r.at };
        });
      });
      if (!has) return;
      withMoney += 1; main += rm; side += rs;
      var net = rm + rs;
      total += net;
      if (net > 0 && (!best || net > best.net)) best = { net: r2(net), at: r.at };
    });
    var money = withMoney ? {
      rounds_with_money: withMoney,
      total: r2(total),
      main_bets_only: r2(main),
      side_bets_only: r2(side),
      biggest_winning_round: best,
      without_the_biggest_winning_round: r2(best ? total - best.net : total),
      biggest_side_bet_hit: bestHit ? { product: bestHit.product, name: bestHit.name, net: r2(bestHit.net), at: bestHit.at } : null,
      side_bets_without_their_biggest_hit: r2(bestHit ? side - bestHit.net : side),
    } : null;

    // 3. By the dealer's up-card.
    var by = {};
    all.forEach(function (r) {
      r.hands.forEach(function (e) {
        var u = upOf(e);
        if (UPS.indexOf(u) === -1) return;
        var x = by[u] || (by[u] = { up: u, hands: 0, won: 0, lost: 0, push: 0, main_net: 0, decisions: 0, off_card: 0, mistakes_cost: 0 });
        x.hands += 1;
        if (e.result === 'won' || e.result === 'blackjack') x.won += 1;
        else if (e.result === 'lost') x.lost += 1;
        else if (e.result === 'push') x.push += 1;
        if (e.money != null) x.main_net += e.money;
        var stake = stakeOf(e, r);
        (e.steps || []).forEach(function (s) {
          x.decisions += 1;
          if (s.did === s.answer) return;
          x.off_card += 1;
          if (typeof s.ev_cost === 'number' && stake) x.mistakes_cost += s.ev_cost * stake;
        });
      });
    });
    var byUp = UPS.filter(function (u) { return by[u]; }).map(function (u) {
      var x = by[u];
      x.main_net = r2(x.main_net); x.mistakes_cost = r2(x.mistakes_cost);
      return x;
    });

    return {
      sessions: (visits || []).length,
      rounds: all.length,
      rounds_left_out: left,
      money: money,
      by_dealer_up_card: byUp,
    };
  }

  /* ------------------------------------------- the simulation (v1.4.77)
     What the next rounds can look like at given bets. The side bets are
     exact: every way three cards (his two, the dealer's face-up card) can come
     out of a six-deck shoe, with what Pairs, TriLux and Super3 each pay on
     them together (they share cards, so they are drawn together). The main
     bet is drawn from its average (−0.68% played to the card) and its usual
     spread (1.15 bets a round). Then many sessions are played out. */
  var JOINT = null, PROB = { pair: 0, perfect: 0, straight: 0, flush: 0, trips: 0, straightFlush: 0, suitedTrips: 0, triluxPays: 0, super3Pays: 0 };
  function joint() {
    if (JOINT) return JOINT;
    var red = function (st) { return st === 1 || st === 2; };          // suits 0..3: S, H, D, C
    var val = function (r) { return r === 1 ? 14 : r; };               // ranks 1..13, Ace high for poker
    var acc = {};
    for (var a = 0; a < 52; a++) for (var b = 0; b < 52; b++) for (var c = 0; c < 52; c++) {
      var wb = 6 - (b === a ? 1 : 0), wc = 6 - (c === a ? 1 : 0) - (c === b ? 1 : 0);
      if (wb <= 0 || wc <= 0) continue;
      var w = (6 / 312) * (wb / 311) * (wc / 310);
      var r1 = a % 13 + 1, r2 = b % 13 + 1, r3 = c % 13 + 1, s1 = (a / 13) | 0, s2 = (b / 13) | 0, s3 = (c / 13) | 0;
      var pm = r1 !== r2 ? 0 : s1 === s2 ? 30 : red(s1) === red(s2) ? 10 : 5;
      var v = [val(r1), val(r2), val(r3)].sort(function (x, y) { return x - y; });
      var flush = s1 === s2 && s2 === s3, trips = v[0] === v[2];
      var straight = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 2 && v[1] === 3 && v[2] === 14);
      var royal = flush && v[0] === 12 && v[1] === 13 && v[2] === 14;
      var tm = royal ? 100 : flush && straight ? 35 : trips ? 33 : straight ? 10 : flush ? 5 : 0;
      var sm = flush && trips ? 270 : flush && straight ? 180 : trips ? 90 : 0;
      var k = pm + '|' + tm + '|' + sm;
      acc[k] = (acc[k] || 0) + w;
      // The plain chance of each kind of hand (v1.4.80), for "from your cards".
      if (r1 === r2) PROB.pair += w;
      if (pm === 30) PROB.perfect += w;
      if (straight) PROB.straight += w;
      if (flush) PROB.flush += w;
      if (trips) PROB.trips += w;
      if (flush && straight) PROB.straightFlush += w;
      if (flush && trips) PROB.suitedTrips += w;
      if (tm) PROB.triluxPays += w;
      if (sm) PROB.super3Pays += w;
    }
    var list = Object.keys(acc).map(function (k) { var m = k.split('|').map(Number); return { p: m[0], t: m[1], s: m[2], w: acc[k] }; });
    var cum = 0;
    list.forEach(function (x) { cum += x.w; x.cum = cum; });
    JOINT = list;
    return list;
  }
  /** Each side bet's paying hands, exact for a fresh six-deck shoe (v1.4.89):
   *  [{ product, label, hand, pays, p }]. Pairs on his two cards; TriLux and
   *  Super3 on those and the dealer's face-up card. */
  var CATS = null;
  function sideCategories() {
    if (CATS) return CATS;
    var J = joint(), sum = function (f) { return J.reduce(function (t, x) { return t + (f(x) ? x.w : 0); }, 0); };
    var list = [
      ['pairs', 'Pairs', 'Perfect pair', 30, function (x) { return x.p === 30; }],
      ['pairs', 'Pairs', 'Colour pair', 10, function (x) { return x.p === 10; }],
      ['pairs', 'Pairs', 'Mixed pair', 5, function (x) { return x.p === 5; }],
      ['trilux', 'TriLux', 'Mini Royal', 100, function (x) { return x.t === 100; }],
      ['trilux', 'TriLux', 'Straight flush', 35, function (x) { return x.t === 35; }],
      ['trilux', 'TriLux', 'Three of a kind', 33, function (x) { return x.t === 33; }],
      ['trilux', 'TriLux', 'Straight', 10, function (x) { return x.t === 10; }],
      ['trilux', 'TriLux', 'Flush', 5, function (x) { return x.t === 5; }],
      ['super3', 'Super3', 'Suited trips', 270, function (x) { return x.s === 270; }],
      ['super3', 'Super3', 'Straight flush', 180, function (x) { return x.s === 180; }],
      ['super3', 'Super3', 'Three of a kind', 90, function (x) { return x.s === 90; }],
    ];
    CATS = list.map(function (c) { return { product: c[0], label: c[1], hand: c[2], pays: c[3], p: sum(c[4]) }; });
    return CATS;
  }
  /** The chance of at least one in n hands (each hand on its own, so "about" with several boxes). */
  function atLeastOnce(p, n) { return 1 - Math.pow(1 - p, n); }

  /** Each side bet's average return per £1 (the exact figures; −0.0579 for Pairs). */
  function sideEdges() {
    var e = { pairs: 0, trilux: 0, super3: 0 };
    joint().forEach(function (x) { e.pairs += x.w * (x.p || -1); e.trilux += x.w * (x.t || -1); e.super3 += x.w * (x.s || -1); });
    return e;
  }
  function rng(seed) { var x = seed >>> 0 || 1; return function () { x = (x * 1664525 + 1013904223) >>> 0; return (x + 0.5) / 4294967296; }; }
  /** Plays out `sessions` sessions of `rounds` rounds at these stakes: the
   *  average, the range 8 in 10 land in, and how often it ends down. */
  function simulate(stakes, rounds, sessions, seed) {
    rounds = rounds || 50; sessions = sessions || 2000;
    var J = joint(), R = rng(seed || 20261224), m = stakes.main || 0, pa = stakes.pairs || 0, tr = stakes.trilux || 0, su = tr ? (stakes.super3 || 0) : 0;
    var out = [], sd = SWING_PER_ROUND * m, mean = -MAIN_COST_PER_100 / 100 * m;
    for (var i = 0; i < sessions; i++) {
      var tot = 0;
      for (var j = 0; j < rounds; j++) {
        if (m) { var u = R(), v = R(); tot += mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
        if (pa || tr) {
          var q = R(), lo = 0, hi = J.length - 1;
          while (lo < hi) { var mid = (lo + hi) >> 1; if (J[mid].cum < q) lo = mid + 1; else hi = mid; }
          var x = J[lo];
          if (pa) tot += x.p ? pa * x.p : -pa;
          if (tr) tot += x.t ? tr * x.t : -tr;
          if (su) tot += x.s ? su * x.s : -su;
        }
      }
      out.push(tot);
    }
    out.sort(function (a, b) { return a - b; });
    var at = function (f) { return Math.round(out[Math.min(out.length - 1, Math.floor(f * out.length))]); };
    var sum = out.reduce(function (a, b) { return a + b; }, 0);
    return { rounds: rounds, expected: Math.round(sum / out.length), low: at(0.1), high: at(0.9), down_pct: Math.round(out.filter(function (t) { return t < 0; }).length / out.length * 100) };
  }

  /* ------------------------------------------------ from your cards (v1.4.80)
     What his actual cards show, over the sessions given. WHAT HAPPENED, NEVER
     A PREDICTION: a shoe has no memory, so none of this makes any card or hand
     likelier next. It shows (1) where his own decisions cost him, by kind of
     hand; (2) how often the hands the side bets pay on came to him, against how
     often six decks give them, so their results can be seen as luck; (3) that
     the ranks and suits he entered look like a real shoe (else: mis-taps). */
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUITS4 = ['S', 'H', 'D', 'C'];
  function kindOf(sit) {
    sit = String(sit || '');
    if (/^Pair of/.test(sit)) return 'Pairs (split or not)';
    if (/^Soft/.test(sit)) return 'Soft hands (with an Ace)';
    var m = sit.match(/^Hard (\d+)/);
    if (!m) return 'Other';
    var t = +m[1];
    return t <= 11 ? 'Hard 11 or less' : t <= 16 ? 'Hard 12 to 16' : 'Hard 17 or more';
  }
  function rangeOf(n, p) {
    var e = n * p, sd = Math.sqrt(n * p * (1 - p));
    return { lambda: e, expected: e >= 1 ? Math.round(e * 10) / 10 : e >= 0.1 ? Math.round(e * 100) / 100 : e > 0 ? '<0.1' : 0,
      low: Math.max(0, Math.floor(e - 2 * sd)), high: Math.ceil(e + 2 * sd) };
  }
  /* How unusual k of them is, when about lambda were to be expected (Poisson):
     outside the 2.5% at either end is "more" or "fewer than usual". */
  function verdictOf(k, rg) {
    var l = rg.lambda, term = Math.exp(-l), below = 0;          // P(X < k)
    for (var i = 0; i < k; i++) { below += term; term *= l / (i + 1); }
    var atMost = below + term;                                    // P(X <= k)
    return 1 - below < 0.025 ? 'more than usual' : atMost < 0.025 ? 'fewer than usual' : 'about normal';
  }
  /** Two-sided: how likely a count this far from lambda is by chance alone (Poisson). */
  function pValue(k, l) {
    var term = Math.exp(-l), below = 0;
    for (var i = 0; i < k; i++) { below += term; term *= l / (i + 1); }
    var atLeast = 1 - below, atMost = below + term;
    return Math.min(1, 2 * Math.min(atLeast, atMost));
  }

  /** One key for a hand against the dealer's card (v1.4.99), as the card and
   *  the practice game label it: "P:10:10" (any 10-value pair), "H:16:10", "S:18:9". */
  function canonSit(label) {
    var t = String(label || ''), m = t.match(/^Pair (?:of )?(\w+?)s? v (\w+)$/);
    var ten = function (r) { return r === 'J' || r === 'Q' || r === 'K' || r === 'Js' || r === 'Qs' || r === 'Ks' ? '10' : r; };
    if (m) { var r = m[1] === 'Ace' || m[1] === 'Aces' || m[1] === 'A' ? 'A' : ten(m[1]); return 'P:' + r + ':' + ten(m[2]); }
    m = t.match(/^(Hard|Soft) (\d+)(?:, \d+ cards)? v (\w+)$/);
    return m ? (m[1] === 'Hard' ? 'H:' : 'S:') + m[2] + ':' + ten(m[3]) : '';
  }
  /** His practice decisions by key (from /api/card/practice), built once per payload. */
  function practiceIndex(pr) {
    if (!pr || !pr.situations) return null;
    if (pr._idx) return pr._idx;
    var idx = {};
    Object.keys(pr.situations).forEach(function (k) {
      var c = canonSit(k), x = pr.situations[k];
      if (!c) return;
      var y = idx[c] || (idx[c] = { n: 0, wrong: 0, correct: x.correct, label: k, chose: {} });
      y.n += x.n; y.wrong += x.wrong;
      Object.keys(x.chose || {}).forEach(function (a) { y.chose[a] = (y.chose[a] || 0) + x.chose[a]; });
    });
    Object.defineProperty(pr, '_idx', { value: idx, enumerable: false });
    return idx;
  }

  /* ---------------------------------------------- analysis confidence (v1.4.90)
     How far each pattern the analysis shows can be trusted AS A DESCRIPTION OF
     HIS PAST HANDS (could it be chance?), from how many verified hands are
     behind it, how complete they are (suits entered), how often the thing
     comes up, and how far from chance the finding is. It is NOT a measure of
     predicting the next round: no number of hands makes the next card
     predictable. No accuracy percentage is ever given. 1,000 verified hands is
     a milestone for clearer patterns, not a guarantee. */
  var LEVELS = ['Insufficient', 'Low', 'Moderate', 'High'];
  var MILESTONE = 1000;
  function confidence(cr, products, practice) {
    if (!cr) return null;
    var pix = practiceIndex(practice);
    var out = [];
    // Side-bet hands: by how many of them six decks would give in his hands (expected count).
    var TIERS = [1, 5, 20];                                   // expected count for Low, Moderate, High
    (cr.side_bet_hands || []).forEach(function (x) {
      if (!x.out_of) return;
      if (products && !products.some(function (pr) { return x.side_bet.indexOf(pr) !== -1; })) return;
      // "About normal": as sure as the hands behind it (how many six decks would give).
      // "More" or "fewer than usual": as sure as it is far from chance (with 20 hands at least).
      var byCount = x.lambda < TIERS[0] ? 0 : x.lambda < TIERS[1] ? 1 : x.lambda < TIERS[2] ? 2 : 3;
      var lvl = x.verdict === 'about normal' ? byCount
        : x.out_of < 20 ? 0 : x.p_value < 0.001 ? 3 : x.p_value < 0.01 ? 2 : x.p_value < 0.05 ? 1 : 0;
      var next = lvl < 3 ? Math.max(1, Math.ceil(TIERS[Math.min(byCount, 2)] / x.p) - x.out_of) : 0;
      out.push({ kind: 'side bet', pattern: x.hand, about: x.side_bet, finding: x.got + ' in ' + x.out_of + ' hands; six decks give ' + (x.six_decks_give === '<0.1' ? 'under 0.1' : 'about ' + x.six_decks_give) + ': ' + x.verdict,
        level: LEVELS[lvl], next_level: lvl < 3 ? LEVELS[lvl + 1] : null, more_hands: next });
    });
    // His decisions: by how often he has met the spot, at the casino and (signed in) in practice.
    var SPOT = [3, 5, 10];
    var spots = [], seen = {};
    var add = function (key, label) { if (!key || seen[key]) return; seen[key] = true; spots.push({ key: key, label: label }); };
    (cr.costliest_spots || []).forEach(function (y) { add(canonSit(y.spot), y.spot); });
    if (pix) Object.keys(pix).map(function (k) { return { k: k, x: pix[k] }; })
      .filter(function (o) { return o.x.wrong && o.x.n >= 3; })
      .sort(function (a2, b2) { return b2.x.wrong - a2.x.wrong || b2.x.wrong / b2.x.n - a2.x.wrong / a2.x.n; })
      .slice(0, 3).forEach(function (o) { add(o.k, o.x.label.replace(/^Pair (\w+) v/, 'Pair of $1 v').replace('Pair of As ', 'Pair of Aces ')); });
    spots.forEach(function (sp) {
      var c = (cr.spots || {})[sp.key] || { times: 0, off: 0 }, pr = pix && pix[sp.key];
      var t = c.times + (pr ? pr.n : 0), lvl = t < SPOT[0] ? 0 : t < SPOT[1] ? 1 : t < SPOT[2] ? 2 : 3;
      var parts = [];
      parts.push(c.times ? 'casino: off the card ' + c.off + ' of ' + c.times : 'casino: not met yet');
      if (pr) parts.push('practice: off ' + pr.wrong.toLocaleString('en-GB') + ' of ' + pr.n.toLocaleString('en-GB'));
      var slips = pr && pr.n >= 5 && c.times >= 2 && c.off / c.times >= 2 * (pr.wrong / pr.n) && c.off >= 2;
      out.push({ kind: 'decision', pattern: sp.label, about: 'your play' + (pr ? ', with practice' : ''), finding: parts.join(' · ') + (slips ? ': right in practice, it slips at the table' : ''),
        casino: c, practice: pr ? { n: pr.n, wrong: pr.wrong } : null,
        level: LEVELS[lvl], next_level: lvl < 3 ? LEVELS[lvl + 1] : null, more_times: lvl < 3 ? SPOT[lvl] - t : 0 });
    });
    return {
      hands: cr.starting_hands || 0, rounds: cr.rounds, rounds_left_out: cr.rounds_left_out || 0,
      with_suits: cr.with_suits || 0, milestone: MILESTONE, patterns: out,
      practice: practice && practice.situations ? { rounds: practice.rounds || 0, decisions: practice.decisions || 0, mistakes: practice.mistakes || 0 } : null,
      note: 'Confidence in what his past hands show, not in predicting the next round. No accuracy percentage; more hands never make the next card predictable.',
    };
  }

  function cardsReport(visits) {
    joint();
    var rs = [], leftOut = 0;
    (visits || []).forEach(function (v) { rounds(v).forEach(function (r) { if (good(r)) rs.push(r); else leftOut += 1; }); });
    // (1) Decisions by kind of hand, and the costliest spots.
    var kinds = {}, spots = {}, decisions = 0;
    rs.forEach(function (r) {
      r.hands.forEach(function (e) {
        var st = stakeOf(e, r);
        (e.steps || []).forEach(function (s) {
          decisions += 1;
          var k = kindOf(s.situation), x = kinds[k] || (kinds[k] = { kind: k, decisions: 0, off: 0, cost: 0 });
          x.decisions += 1;
          if (s.did === s.answer) return;
          x.off += 1;
          var c = typeof s.ev_cost === 'number' && st ? s.ev_cost * st : 0;
          x.cost += c;
          var y = spots[s.situation] || (spots[s.situation] = { spot: s.situation, times: 0, off: 0, card_says: s.answer, he_did: {}, cost: 0 });
          y.off += 1; y.cost += c; y.he_did[s.did] = (y.he_did[s.did] || 0) + 1;
        });
      });
    });
    // how often each costly spot came up at all
    rs.forEach(function (r) { r.hands.forEach(function (e) { (e.steps || []).forEach(function (s) { if (spots[s.situation]) spots[s.situation].times += 1; }); }); });
    var bySit = {};
    rs.forEach(function (r) { r.hands.forEach(function (e) { (e.steps || []).forEach(function (st) {
      var c = canonSit(st.situation); if (!c) return;
      var z = bySit[c] || (bySit[c] = { label: st.situation, times: 0, off: 0, card_says: st.answer });
      z.times += 1; if (st.did !== st.answer) z.off += 1;
    }); }); });
    var byKind = Object.keys(kinds).map(function (k) { var x = kinds[k]; x.cost = r2(x.cost); return x; })
      .sort(function (a, b) { return b.cost - a.cost || b.off - a.off; });
    var costly = Object.keys(spots).map(function (k) { var y = spots[k]; y.cost = r2(y.cost); return y; })
      .sort(function (a, b) { return b.cost - a.cost || b.off - a.off; }).slice(0, 3);

    // (2) The hands the side bets pay on: his first two cards per box, with the dealer's face-up card.
    var n2 = 0, n2s = 0, n3 = 0, n3s = 0, got = { pair: 0, perfect: 0, straight: 0, flush: 0, trips: 0, straightFlush: 0, suitedTrips: 0 };
    var val = function (r) { return r === 'A' ? 14 : r === 'K' ? 13 : r === 'Q' ? 12 : r === 'J' ? 11 : +r; };
    rs.forEach(function (r) {
      var byBox = {};
      r.hands.forEach(function (e) { (byBox[e.box || 1] = byBox[e.box || 1] || []).push(e); });
      Object.keys(byBox).forEach(function (bx) {
        var hs = byBox[bx].sort(function (a, b) { return (a.hand || 1) - (b.hand || 1); });
        var two;
        if (hs.length > 1 && hs[1].cards && hs[1].cards.length) two = [{ r: hs[0].cards[0], s: (hs[0].suits || [])[0] }, { r: hs[1].cards[0], s: (hs[1].suits || [])[0] }];
        else two = [{ r: hs[0].cards[0], s: (hs[0].suits || [])[0] }, { r: hs[0].cards[1], s: (hs[0].suits || [])[1] }];
        if (!two[0].r || !two[1].r) return;
        n2 += 1;
        if (two[0].r === two[1].r) got.pair += 1;
        if (two[0].s && two[1].s) { n2s += 1; if (two[0].r === two[1].r && two[0].s === two[1].s) got.perfect += 1; }
        var up = { r: hs[0].up, s: hs[0].up_suit };
        if (!up.r) return;
        var three = two.concat([up]);
        n3 += 1;
        var v = three.map(function (c) { return val(c.r); }).sort(function (a, b) { return a - b; });
        var straight = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 2 && v[1] === 3 && v[2] === 14), trips = v[0] === v[2];
        if (straight) got.straight += 1;
        if (trips) got.trips += 1;
        if (three.every(function (c) { return c.s; })) {
          n3s += 1;
          var flush = three[0].s === three[1].s && three[1].s === three[2].s;
          if (flush) got.flush += 1;
          if (flush && straight) got.straightFlush += 1;
          if (flush && trips) got.suitedTrips += 1;
        }
      });
    });
    var row = function (key, label, n, bet) {
      var rg = rangeOf(n, PROB[key]);
      return { hand: label, side_bet: bet, got: got[key], out_of: n, six_decks_give: rg.expected, normal_range: [rg.low, Math.max(rg.high, 1)], verdict: n ? verdictOf(got[key], rg) : 'no hands yet',
        p: PROB[key], lambda: rg.lambda, p_value: n ? pValue(got[key], rg.lambda) : 1 };
    };
    var sideHands = [
      row('pair', 'A pair (first two cards)', n2, 'Pairs'), row('perfect', 'A perfect pair (same suit)', n2s, 'Pairs'),
      row('flush', 'A flush (three cards, one suit)', n3s, 'TriLux'), row('straight', 'A straight (three in a row)', n3, 'TriLux'),
      row('trips', 'Three of a kind', n3, 'TriLux and Super3'), row('straightFlush', 'A straight flush', n3s, 'TriLux and Super3'),
      row('suitedTrips', 'Suited three of a kind', n3s, 'Super3'),
    ];

    // (3) Ranks and suits: every card once (the dealer's once a round).
    var rk = {}, su = {}, nr = 0, ns = 0;
    rs.forEach(function (r) { roundCards(r.hands).forEach(function (c) { if (RANKS.indexOf(c.r) === -1) return; rk[c.r] = (rk[c.r] || 0) + 1; nr += 1; if (c.s) { su[c.s] = (su[c.s] || 0) + 1; ns += 1; } }); });
    var chi = function (counts, keys, n) { var e = n / keys.length; return keys.reduce(function (t, k) { var o = counts[k] || 0; return t + (o - e) * (o - e) / e; }, 0); };
    var ranksOk = nr < 52 ? null : chi(rk, RANKS, nr) <= 21.03;          // 12 degrees of freedom, 5%
    var suitsOk = ns < 40 ? null : chi(su, SUITS4, ns) <= 7.81;          // 3 degrees of freedom, 5%
    var topSuit = SUITS4.slice().sort(function (a, b) { return (su[b] || 0) - (su[a] || 0); })[0];
    return {
      note: 'What happened with his cards; never a prediction. A shoe has no memory: none of this makes any card or hand likelier next.',
      rounds: rs.length, rounds_left_out: leftOut, starting_hands: n2, with_suits: n2s, decisions: decisions,
      decisions_by_hand: byKind, costliest_spots: costly, spots: bySit,
      side_bet_hands: sideHands,
      ranks: { cards: nr, counts: rk, looks_like_a_shoe: ranksOk },
      suits: { cards: ns, counts: su, looks_like_a_shoe: suitsOk, most: ns ? { suit: topSuit, label: ICON[topSuit], share_pct: Math.round((su[topSuit] || 0) / ns * 100) } : null },
    };
  }

  /* ------------------------------------------------ the bet advisor (v1.4.74)
     For each bet he has on: maintain, reduce or remove it, and whether to keep
     playing, take a break or stop for today. From the mathematics (what each
     bet costs per round on average, its share of what the table costs him, the
     normal swing) and from his behaviour (raising after losses or after a side
     bet paid, mistakes creeping in late, a long session, a stop-loss). Every
     bet here loses on average, so it never says raise one. Updated from his
     saved rounds, so it moves after every round. */
  var SIDE_COST_PER_100 = { pairs: 5.79, trilux: 4.41, super3: 11.07 };   // TriLux at the Hippodrome's 33 to 1 (v1.4.109)
  var MAIN_COST_PER_100 = 0.68;
  /* The card's lowest main bet (app.js MAIN_MIN, the Bets tab's £50): advice
     never tells him to go below it (v1.4.109). */
  var MAIN_MIN = 50;
  var SWING_PER_ROUND = 1.15;
  var STOP_LOSS_BETS = 20, LONG_SESSION = 150;
  function five(x) { return Math.max(5, Math.round(x / 5) * 5); }
  function money(n) { var a = Math.abs(n); return '£' + (Math.round(a) === a ? a.toLocaleString('en-GB') : a.toFixed(2)); }

  /** session: today's visit (or null); all: every visit (session among them);
   *  stakes: { main, pairs, trilux, super3 } on the box he is setting. */
  function advise(session, all, stakes, opts) {
    stakes = stakes || {};
    opts = opts || {};
    var rs = session ? rounds(session).filter(good) : [];
    // Round by round: the first box's bet and what the round made.
    var seq = rs.map(function (r) {
      var first = r.hands.filter(function (e) { return (e.box || 1) === 1 && (e.hand || 1) === 1 && e.bet; })[0] || r.hands.filter(function (e) { return e.bet; })[0];
      var hits = {};
      r.hands.forEach(function (e) { SIDES.forEach(function (k) { var x = sideOf(e, k[0]); if (x && x.hit) hits[k[0]] = true; }); });
      var has = r.hands.some(function (e) { return e.money != null || e.side_money != null; });
      return { bet: first ? first.bet : null, net: r.hands.reduce(function (n, e) { return n + (e.money || 0) + (e.side_money || 0); }, 0), has: has, hits: hits, r: r };
    });
    var chaseMain = 0, chaseSide = { pairs: 0, trilux: 0, super3: 0 }, prev = null, net = 0, mainSum = 0, mainN = 0, startMain = null;
    seq.forEach(function (x) {
      if (x.has) net += x.net;
      if (x.bet && x.bet.main) { mainSum += x.bet.main; mainN += 1; if (startMain == null) startMain = x.bet.main; }
      if (prev && prev.bet && x.bet) {
        if ((x.bet.main || 0) > (prev.bet.main || 0) && prev.has && prev.net < 0) chaseMain += 1;
        SIDES.forEach(function (k) { if ((x.bet[k[0]] || 0) > (prev.bet[k[0]] || 0) && prev.hits[k[0]]) chaseSide[k[0]] += 1; });
      }
      if (x.bet) prev = x;
    });
    // Mistakes: how many, what they cost a round, and whether they grow late in the session.
    var offs = [], recentErrors = [], mistakesCost = 0;
    rs.forEach(function (r, i) {
      r.hands.forEach(function (e) {
        var st = stakeOf(e, r);
        (e.steps || []).forEach(function (s) {
          if (s.did === s.answer) return;
          offs.push(i);
          if (i >= rs.length - 10) recentErrors.push({id:r.id, no:r.no, box:e.box || 1, hand:e.hand, st:s});
          if (typeof s.ev_cost === 'number' && st) mistakesCost += s.ev_cost * st;
        });
      });
    });
    var n = rs.length, half = Math.floor(n / 2);
    // Mistakes in his last 10 rounds (v1.4.77).
    var recentOff = recentErrors.length;
    // What he puts out a round now against how he started the session (v1.4.77).
    var outOf = function (bt) { return bt ? (bt.main || 0) + (bt.pairs || 0) + (bt.trilux || 0) + (bt.trilux ? bt.super3 || 0 : 0) : 0; };
    var startRounds = seq.filter(function (x) { return x.bet; }).slice(0, 5);
    var startOut = startRounds.length ? startRounds.reduce(function (t, x) { return t + outOf(x.bet); }, 0) / startRounds.length : 0;
    var nowOut = outOf(stakes);
    var creep = n >= 5 && startOut > 0 ? nowOut / startOut : 1;
    var early = offs.filter(function (i) { return i < half; }).length, late = offs.length - early;
    var tiring = n >= 20 && late >= 3 && late >= 2 * Math.max(1, early);
    var avgMain = mainN ? mainSum / mainN : (stakes.main || 0);
    var swing = avgMain && n ? SWING_PER_ROUND * avgMain * Math.sqrt(n) : 0;

    // What a round costs him on average, bet by bet, at the stakes he has on now.
    var main = stakes.main || 0;
    var cost = { main: main * MAIN_COST_PER_100 / 100, mistakes: n ? mistakesCost / n : 0 };
    SIDES.forEach(function (k) { cost[k[0]] = (k[0] === 'super3' && !stakes.trilux ? 0 : (stakes[k[0]] || 0)) * SIDE_COST_PER_100[k[0]] / 100; });
    var total = cost.main + cost.mistakes + cost.pairs + cost.trilux + cost.super3;
    // A bet's share of what his BETS cost (mistakes apart, v1.4.77): costly
    // mistakes must not make a side bet look small.
    var betsCost = cost.main + cost.pairs + cost.trilux + cost.super3;
    var share = function (c) { return betsCost > 0 ? Math.round(c / betsCost * 100) : 0; };

    // Every session he has played, for each side bet: staked, expected, actual.
    var life = {};
    SIDES.forEach(function (k) { life[k[0]] = { staked: 0, net: 0, bets: 0 }; });
    (all || []).forEach(function (v) {
      rounds(v).filter(good).forEach(function (r) {
        r.hands.forEach(function (e) { SIDES.forEach(function (k) { var x = sideOf(e, k[0]); if (x) { var L = life[k[0]]; L.staked += x.stake; L.net += x.net; L.bets += 1; } }); });
      });
    });

    var bets = [];
    // The main bet.
    var mb = { key: 'main', label: 'Main wager', stake: main, cost_per_round: r2(cost.main), share_pct: share(cost.main), reasons: [] };
    if (!main) { mb.advice = 'Not set'; mb.reasons.push('Set your main wager to see its cost.'); }
    else {
      mb.advice = 'Maintain';
      mb.reasons.push('Played to the card it costs about ' + money(r2(cost.main)) + ' a round (' + MAIN_COST_PER_100 + '% house edge): the cheapest bet on the table.');
      if (chaseMain) {
        var raised = 'You raised it straight after a losing round ' + chaseMain + ' time' + (chaseMain === 1 ? '' : 's') + ' this session: a loss does not make the next hand likelier to win.';
        var back = Math.max(MAIN_MIN, startMain && startMain < main ? startMain : five(main / 2));
        if (back < main) { mb.advice = 'Reduce'; mb.to = back; mb.reasons.push(raised + ' Go back to ' + money(back) + '.'); }
        else mb.reasons.push(raised + ' Stay at ' + money(main) + ', the lowest main bet.');
      }
      var start = Math.max(MAIN_MIN, startMain || 0);
      if (creep >= 1.5 && startMain && main > start) {
        mb.advice = 'Reduce'; mb.to = start;
        mb.reasons.push('Your bets are now ' + (Math.round(creep * 10) / 10) + '× what you started this session with: back to ' + money(start) + ' on the main.');
      }
      if (cost.mistakes > cost.main) mb.reasons.push('Your mistakes cost more than the house edge (about ' + money(r2(cost.mistakes)) + ' a round): follow the card on every hand.');
    }
    bets.push(mb);
    // The side bets.
    SIDES.forEach(function (k) {
      var key = k[0], label = k[1], st = stakes[key] || 0, L = life[key];
      var b = { key: key, label: label, stake: st, cost_per_round: r2(cost[key]), share_pct: share(cost[key]), reasons: [] };
      if (!st) {
        b.advice = 'Off';
        b.reasons.push('Not on. Good: it keeps about ' + money(SIDE_COST_PER_100[key]) + ' of every £100 put on it.');
      } else if (key === 'super3' && !stakes.trilux) {
        b.advice = 'Remove';
        b.reasons.push('Super3 only plays with TriLux; with no TriLux on, it does nothing.');
      } else {
        var sh = share(cost[key]);
        if (main) {
          /* One rule for every side bet (v1.4.102): no more on it than costs what
             his main bet costs a round. The user found "Reduce" beside "Remove"
             confusing; every costly side bet now gets a "Reduce to £X", £5 at least. */
          var cap = Math.max(5, Math.floor(cost.main / (SIDE_COST_PER_100[key] / 100) / 5) * 5);
          b.advice = st > cap ? 'Reduce' : 'Maintain';
          b.to = st > cap ? cap : null;
          b.reasons.push(st > cap
            ? 'At ' + money(st) + ' it costs about ' + money(r2(cost[key])) + ' a round on average, more than your main bet (' + money(r2(cost.main)) + '). At ' + money(cap) + ' it costs no more than your main bet.'
            : 'At ' + money(st) + ' it costs about ' + money(r2(cost[key])) + ' a round on average, no more than your main bet (' + money(r2(cost.main)) + ').');
          if (chaseSide[key]) {
            b.reasons.push('You raised it straight after it paid (' + chaseSide[key] + '×): a win does not make the next one likelier.');
            if (b.advice === 'Maintain' && five(st / 2) < st) { b.advice = 'Reduce'; b.to = Math.max(5, five(st / 2)); }
          }
        } else {
          // No main bet set yet: by its share of what his bets cost, as before.
          b.advice = sh >= 20 ? 'Reduce' : 'Maintain';
          b.to = b.advice === 'Reduce' ? Math.max(5, five(st / 2)) : null;
          b.reasons.push('Costs about ' + money(r2(cost[key])) + ' a round on average (' + SIDE_COST_PER_100[key] + '% of what you put on it): ' + sh + '% of what your bets cost you per round.');
        }
        if (L.bets) {
          var exp = L.staked * SIDE_COST_PER_100[key] / 100;
          b.reasons.push('All your sessions: ' + L.bets + ' bets, ' + money(r2(L.staked)) + ' staked; expected ' + (exp ? '−' : '') + money(r2(exp)) + ', actual ' + (L.net > 0 ? '+' : L.net < 0 ? '−' : '') + money(r2(L.net)) + '. The difference is luck, not a sign.');
        }
      }
      bets.push(b);
    });

    // From his cards (v1.4.80): what happened, added to each bet's reasons. It never changes the advice:
    // past cards do not make any hand likelier, so they cannot be a reason to bet more or less.
    var cr = opts.cards === false ? null : cardsReport(all || []);
    if (cr) {
      var hand = function (k) { return cr.side_bet_hands.filter(function (x) { return x.hand.indexOf(k) === 0; })[0]; };
      var said = function (x) { return x.got + ' in ' + x.out_of + ' hands; six decks give about ' + x.six_decks_give + ' (' + x.verdict + ')'; };
      bets.forEach(function (b) {
        if (b.key === 'main' && cr.costliest_spots.length && cr.costliest_spots[0].cost > 0) {
          var sp = cr.costliest_spots[0];
          b.reasons.push('From your cards: your costliest spot is ' + sp.spot + ' (off the card ' + sp.off + ' of ' + sp.times + ', ' + money(sp.cost) + ').');
        }
        var x = b.key === 'pairs' ? hand('A pair') : b.key === 'trilux' ? hand('A straight') : b.key === 'super3' ? hand('Three of a kind') : null;
        if (x && x.out_of >= 10 && b.stake) b.reasons.push('From your cards: ' + x.hand.toLowerCase() + ' came ' + said(x) + '. Luck either way: it does not change the odds next round.');
      });
    }

    // Keep playing, take a break, or stop for today.
    var why = [], verdict = 'Keep playing';
    if (avgMain && net <= -STOP_LOSS_BETS * avgMain) { verdict = 'Stop for today'; why.push('You are ' + money(-net) + ' down: ' + STOP_LOSS_BETS + ' main bets. Stop here; chasing it back is how sessions get worse.'); }
    if (chaseMain >= 3) { verdict = 'Stop for today'; why.push('You raised your main bet after losing rounds ' + chaseMain + ' times.'); }
    if (verdict !== 'Stop for today') {
      if (chaseMain === 2) { verdict = 'Take a break'; why.push('You raised your main bet after a loss twice.'); }
      if (tiring) { verdict = 'Take a break'; why.push('More mistakes in the second half of the session (' + late + ') than the first (' + early + '): you may be tired.'); }
      if (n >= LONG_SESSION) { verdict = 'Take a break'; why.push(n + ' rounds this session: a long one.'); }
      if (SIDES.some(function (k) { return chaseSide[k[0]] >= 2; })) { verdict = 'Take a break'; why.push('You keep raising side bets after they pay.'); }
      if (recentOff >= 3 && n >= 10) { verdict = 'Take a break'; why.push(recentOff + ' plays off the card in your last 10 rounds.'); }
      if (creep >= 2) { verdict = 'Take a break'; why.push('You are putting out ' + (Math.round(creep * 10) / 10) + '× a round what you started with.'); }
    }
    if (verdict === 'Keep playing') {
      why.push(n ? 'This session ' + (net >= 0 ? '+' : '−') + money(r2(net)) + ' over ' + n + ' round' + (n === 1 ? '' : 's') + (swing ? (Math.abs(net) <= swing ? ': within the normal swing (about ±' + money(Math.round(swing)) + ')'
        : ': more than a normal swing (about ±' + money(Math.round(swing)) + '), ' + (net < 0 ? 'bad' : 'good') + ' luck so far; what each bet costs has not changed') : '') + '. No chasing.' : 'No rounds yet this session.');
    }
    // The next 50 rounds, played out at these bets and at the advised ones.
    var advised = {};
    bets.forEach(function (bt) { advised[bt.key] = bt.advice === 'Remove' ? 0 : bt.advice === 'Reduce' && bt.to != null ? bt.to : bt.stake; });
    var changed = bets.some(function (bt) { return advised[bt.key] !== bt.stake; });
    var sim = !opts.noSim && (main || stakes.pairs || stakes.trilux) ? { now: simulate(stakes), advised: changed ? simulate(advised) : null } : null;
    return {
      simulation: sim, recent_mistakes: recentOff, recent_errors: recentErrors, bets_vs_start: r2(creep), cards: cr,
      verdict: verdict, why: why, bets: bets, rounds: n, net: r2(net),
      cost_per_round: r2(total), expected_per_100_rounds: r2(total * 100), normal_swing: Math.round(swing),
      updated: rs.length ? rs[rs.length - 1].at : null,
    };
  }

  // Apply once to fresh per-box advice. Amounts are pounds, costs are in
  // 1/10000 pounds until display. No writes to stakes or saved rounds.
  function combine(byBox, indices, drop) {
    var rates = {main: Math.round(MAIN_COST_PER_100 * 100)};
    SIDES.forEach(function (s) { rates[s[0]] = Math.round(SIDE_COST_PER_100[s[0]] * 100); });
    var before = 0, mainNow = 0, cap = 0, after = 0, rows = [], changes = [];
    indices.forEach(function (i) {
      var now = {}, next = {}, bets = byBox[i].bets;
      bets.forEach(function (b) {
        now[b.key] = b.stake || 0;
        next[b.key] = b.advice === 'Remove' ? 0 : b.advice === 'Reduce' && b.to != null
          ? Math.min(b.to, now[b.key]) : now[b.key];
      });
      if (!now.trilux) now.super3 = 0;
      if (!next.trilux) next.super3 = 0;
      mainNow += now.main * rates.main;
      SIDES.forEach(function (s) { before += now[s[0]] * rates[s[0]]; });
      if (i === drop) return;
      cap += next.main * rates.main;
      SIDES.forEach(function (s) { after += next[s[0]] * rates[s[0]]; });
      rows.push({i:i, bets:bets, now:now, next:next});
    });
    // Cut the most expensive pound first. Within one product trim the
    // largest stake first. Super3 is always exhausted before TriLux.
    var priority = SIDES.map(function (s) { return s[0]; }).sort(function (a,b) { return rates[b]-rates[a]; });
    priority.forEach(function (k) {
      while (after > cap) {
        var row = rows.reduce(function (best,r) {
          return !best || r.next[k] > best.next[k] ? r : best;
        }, null);
        if (!row || !row.next[k]) break;
        var cut = Math.min(row.next[k], 5);
        row.next[k] -= cut;
        after -= cut * rates[k];
      }
    });
    var pounds = function (v) { return Math.round(v / 100) / 100; };
    rows.forEach(function (r) {
      var result = byBox[r.i];
      r.bets.forEach(function (b) {
        var k = b.key, target = r.next[k];
        if (k === 'main' || target >= r.now[k]) return;
        if (b.advice !== 'Reduce' || b.to !== target) {
          b.advice = target ? 'Reduce' : 'Remove';
          b.to = target;
          b.reasons = [(!cap ? 'No main stake is set for the next round.' :
            'The combined side bets must fit within '+money(pounds(cap))+' of expected loss per round.')+
            ' '+b.label+' costs '+money(SIDE_COST_PER_100[k])+' per £100 on average.'].concat(b.reasons.slice(1));
        }
        changes.push({box:r.i+1,key:k,label:b.label,from:r.now[k],to:target});
      });
      if (result.simulation) result.simulation.advised = Object.keys(r.now).some(function(k) {
        return r.now[k] !== r.next[k];
      }) ? simulate(r.next) : null;
    });
    changes.sort(function(a,b) { return rates[b.key]-rates[a.key] || a.box-b.box; });
    return {before:pounds(before),after:pounds(after),main:pounds(mainNow),cap:pounds(cap),
      oldTotal:pounds(before+mainNow),newTotal:pounds(after+cap),changes:changes,count:rows.length};
  }

  /* ------------------------------------------------ his habits (v1.4.108)
     From his own practice games (signed in): the hands he plays off the card
     far more often than the rest, what he plays instead, and how he plays
     after a losing round against after a winning one. About his past play
     only: nothing here says anything about the next card. */
  /** 'P:8:9' -> '8,8 v 9', 'H:16:10' -> 'Hard 16 v 10'. */
  function sitName(key) {
    var p = String(key || '').split(':');
    if (p.length !== 3) return String(key || '');
    if (p[0] === 'P') return p[1] + ',' + p[1] + ' v ' + p[2];
    return (p[0] === 'S' ? 'Soft ' : 'Hard ') + p[1] + ' v ' + p[2];
  }
  var HABIT_MIN_OFF = 3;
  /** His habit hands, most often off the card first: at least 3 times off the
   *  card, and off it at least twice as often as his hands overall, so a hand
   *  he simply meets a lot is not called a habit. */
  function habits(pr, max) {
    var idx = practiceIndex(pr);
    if (!idx) return [];
    var n = 0, off = 0;
    Object.keys(idx).forEach(function (k) { n += idx[k].n; off += idx[k].wrong; });
    var base = n ? off / n : 0;
    return Object.keys(idx).map(function (k) {
      var x = idx[k];
      var usual = Object.keys(x.chose || {}).sort(function (a, b) { return x.chose[b] - x.chose[a]; })[0] || null;
      return { key: k, hand: sitName(k), times: x.n, off: x.wrong, rate: x.n ? x.wrong / x.n : 0, card_says: x.correct, usually: usual };
    }).filter(function (x) { return x.off >= HABIT_MIN_OFF && x.rate >= 2 * base; })
      .sort(function (a, b) { return b.rate - a.rate || b.off - a.off; })
      .slice(0, max || 3);
  }
  /** "1 time in 6" for 5 of 30; "5 of 30 times" when it is not near a round "1 in N". */
  function oneIn(off, times) {
    var k = off && times ? Math.round(times / off) : 0;
    return k >= 2 && Math.abs(times / off - k) / k < 0.15 ? '1 time in ' + k.toLocaleString('en-GB')
      : off + ' of ' + Number(times).toLocaleString('en-GB') + ' times';
  }
  var AFTER_MIN = 30;   // rounds on each side before anything is said
  /** After a loss against after a win, from /api/card/practice?after=1:
   *  { pace, off_card, raise } — each null unless his rounds show it clearly. */
  function afterView(after) {
    var w = after && after.win, l = after && after.loss;
    if (!w || !l || w.rounds < AFTER_MIN || l.rounds < AFTER_MIN) return null;
    var out = { rounds: w.rounds + l.rounds, pace: null, off_card: null, raise: null };
    if (w.seconds && l.seconds && w.timed >= AFTER_MIN && l.timed >= AFTER_MIN) {
      var gap = w.seconds - l.seconds;
      if (gap >= 0.5 && gap / w.seconds >= 0.1) out.pace = { after_win_s: w.seconds, after_loss_s: l.seconds, sooner_s: Math.round(gap * 10) / 10 };
    }
    if (w.decisions && l.decisions) {
      var lw = l.off_chart / l.decisions * 1000, ww = w.off_chart / w.decisions * 1000;
      if (l.off_chart >= 3 && lw >= 1.3 * Math.max(ww, 0.01)) {
        out.off_card = { after_loss_per_1000: Math.round(lw * 10) / 10, after_win_per_1000: Math.round(ww * 10) / 10,
                         times: ww > 0 ? Math.round(lw / ww * 10) / 10 : null };
      }
    }
    out.raise = { after_win_pct: Math.round(w.raised / w.rounds * 100), after_loss_pct: Math.round(l.raised / l.rounds * 100),
                  lowered_after_loss_pct: Math.round(l.lowered / l.rounds * 100) };
    return out;
  }
  /** Side bets' share of what he put out and of what the table cost him, in practice. */
  function costShare(pr) {
    var c = pr && pr.cost;
    if (!c) return null;
    var out = {};
    var staked = (c.staked_main || 0) + (c.staked_side || 0), exp = (c.expected_main || 0) + (c.expected_side || 0);
    out.side_staked_pct = staked > 0 ? Math.round(c.staked_side / staked * 100) : null;
    out.side_cost_pct = c.rounds_priced >= 50 && exp > 0 ? Math.round(c.expected_side / exp * 100) : null;
    return out.side_staked_pct == null ? null : out;
  }

  root.BJFCardFigures = {
    combine: combine,
    STOP_LOSS_BETS: STOP_LOSS_BETS, LONG_SESSION: LONG_SESSION, MAIN_MIN: MAIN_MIN,
    habits: habits, sitName: sitName, oneIn: oneIn, afterView: afterView, costShare: costShare,
    sideCategories: sideCategories, atLeastOnce: atLeastOnce,
    confidence: confidence, pValue: pValue, MILESTONE: MILESTONE,
    canonSit: canonSit, practiceIndex: practiceIndex,
    advise: advise, simulate: simulate, sideEdges: sideEdges, cardsReport: cardsReport, chances: function () { joint(); return PROB; }, SIDE_COST_PER_100: SIDE_COST_PER_100, MAIN_COST_PER_100: MAIN_COST_PER_100,
    DECKS: DECKS, UPS: UPS, PAYS: PAYS, SIDES: SIDES,
    check: check, roundCards: roundCards, problemText: problemText, rounds: rounds, dealerOf: dealerOf,
    stakeOf: stakeOf, sideOf: sideOf, upOf: upOf, figures: figures,
  };
})(typeof window !== 'undefined' ? window : globalThis);
