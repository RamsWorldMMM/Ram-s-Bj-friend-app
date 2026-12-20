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
  /* What each named outcome pays, to 1 (card.js paytables). */
  var PAYS = {
    pairs: { 'Perfect pair': 30, 'Colour pair': 10, 'Mixed pair': 5 },
    trilux: { 'Mini Royal': 100, 'Straight flush': 35, 'Three of a kind': 30, Straight: 10, Flush: 5 },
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

  root.BJFCardFigures = {
    DECKS: DECKS, UPS: UPS, PAYS: PAYS, SIDES: SIDES,
    check: check, roundCards: roundCards, problemText: problemText, rounds: rounds, dealerOf: dealerOf,
    stakeOf: stakeOf, sideOf: sideOf, upOf: upOf, figures: figures,
  };
})(typeof window !== 'undefined' ? window : globalThis);
