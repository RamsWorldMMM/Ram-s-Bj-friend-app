/* Ram's BJ Friend — LIVE TABLE ADVISOR
 *
 * Pure maths, no DOM. Given the cards still unseen in the shoe, it answers the
 * questions Ram asks at a real table:
 *   - before the deal: what is my edge now, how much should I bet, is any side
 *     bet worth it right now?
 *   - at a decision: which play is best for THIS shoe, by how much, and does it
 *     differ from the basic strategy he trains on?
 *
 * The rules are the practice game's own (index.html, "Rules profile"):
 *   6 decks · S17 · ENHC with full loss (a dealer blackjack takes doubles and
 *   splits too) · double any two · DAS except split Aces · one card per split Ace
 *   · blackjack 3:2 · no surrender. Side-bet paytables are sideSettlement()'s.
 *
 * Method. Main-game odds draw each further card from the current unseen
 * composition (no further removal inside a hand), which is accurate to a few
 * hundredths of a percent with 100+ cards left and is instant. Side bets are
 * enumerated exactly, with removal, over every 2- or 3-card combination.
 * Splits are valued without re-splitting, so a split reads very slightly worse
 * than it is.
 *
 * Card codes are the vision model's: rank + suit letter, e.g. 'AS', '10H', 'QD'.
 */
(function (root) {
  'use strict';

  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUITS = ['C', 'D', 'H', 'S'];
  var CODES = [];
  RANKS.forEach(function (r) { SUITS.forEach(function (s) { CODES.push(r + s); }); });

  // Value classes 0..9 = 2,3,4,5,6,7,8,9,ten-value,Ace.
  var TEN = 8, ACE = 9;
  function rankOf(code) { return code.slice(0, -1); }
  function suitOf(code) { return code.slice(-1); }
  function classOf(code) {
    var r = rankOf(code);
    if (r === 'A') return ACE;
    if (r === '10' || r === 'J' || r === 'Q' || r === 'K') return TEN;
    return Number(r) - 2;
  }
  function hardValue(ci) { return ci === ACE ? 1 : ci === TEN ? 10 : ci + 2; }
  function isCode(code) { return CODES.indexOf(code) !== -1; }

  // ------------------------------------------------------------------- shoe

  function newShoe(decks) {
    var counts = {};
    CODES.forEach(function (c) { counts[c] = decks; });
    return { decks: decks, counts: counts, seen: 0 };
  }
  function removeCard(shoe, code) {
    if (!isCode(code) || shoe.counts[code] <= 0) return false;
    shoe.counts[code] -= 1; shoe.seen += 1;
    return true;
  }
  function returnCard(shoe, code) {
    if (!isCode(code) || shoe.counts[code] >= shoe.decks) return false;
    shoe.counts[code] += 1; shoe.seen -= 1;
    return true;
  }
  function cardsLeft(shoe) {
    var n = 0;
    CODES.forEach(function (c) { n += shoe.counts[c]; });
    return n;
  }
  function classProbs(shoe) {
    var p = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], n = 0;
    CODES.forEach(function (c) { p[classOf(c)] += shoe.counts[c]; n += shoe.counts[c]; });
    return p.map(function (x) { return n ? x / n : 0; });
  }

  /* Hi-Lo, the count most players learn: 2-6 +1, 7-9 0, tens and Aces -1. */
  function hiLo(code) { var ci = classOf(code); return ci <= 4 ? 1 : ci >= TEN ? -1 : 0; }
  function counts(shoe) {
    var rc = 0;
    CODES.forEach(function (c) { rc += (shoe.decks - shoe.counts[c]) * hiLo(c); });
    var left = cardsLeft(shoe), decksLeft = left / 52;
    return { cardsLeft: left, decksLeft: decksLeft, running: rc,
             trueCount: decksLeft > 0.25 ? rc / decksLeft : rc / 0.25 };
  }

  // ------------------------------------------------------------- the dealer

  // Final totals 17..21 then bust: index 0..5.
  function dealerDist(upCi, p) {
    var pBJ = upCi === ACE ? p[TEN] : upCi === TEN ? p[ACE] : 0;
    // The dealer's next card, given it does not complete a blackjack.
    var first = p.slice();
    if (upCi === ACE) first[TEN] = 0;
    if (upCi === TEN) first[ACE] = 0;
    var fs = first.reduce(function (a, b) { return a + b; }, 0);
    first = first.map(function (x) { return fs ? x / fs : 0; });

    var memo = {};
    function from(hard, ace) {
      var best = ace && hard + 10 <= 21 ? hard + 10 : hard;
      if (hard > 21) return [0, 0, 0, 0, 0, 1];
      if (best >= 17) { var o = [0, 0, 0, 0, 0, 0]; o[best - 17] = 1; return o; }  // S17
      var k = hard * 2 + (ace ? 1 : 0);
      if (memo[k]) return memo[k];
      var acc = [0, 0, 0, 0, 0, 0];
      for (var ci = 0; ci < 10; ci++) {
        if (!p[ci]) continue;
        var r = from(hard + hardValue(ci), ace || ci === ACE);
        for (var i = 0; i < 6; i++) acc[i] += p[ci] * r[i];
      }
      return (memo[k] = acc);
    }
    var dist = [0, 0, 0, 0, 0, 0];
    var upHard = hardValue(upCi), upAce = upCi === ACE;
    for (var ci = 0; ci < 10; ci++) {
      if (!first[ci]) continue;
      var r = from(upHard + hardValue(ci), upAce || ci === ACE);
      for (var i = 0; i < 6; i++) dist[i] += first[ci] * r[i];
    }
    return { pBJ: pBJ, dist: dist };
  }

  // ------------------------------------------------------------- the player

  function bestTotal(hard, ace) { return ace && hard + 10 <= 21 ? hard + 10 : hard; }

  /* Everything conditioned on the dealer NOT having blackjack; the blackjack
     case is applied once, per action, in withBlackjack(). */
  function playerModel(dealer, p) {
    var d = dealer.dist;
    function stand(total) {
      if (total > 21) return -1;
      var win = d[5], lose = 0;
      for (var t = 17; t <= 21; t++) {
        if (t < total) win += d[t - 17]; else if (t > total) lose += d[t - 17];
      }
      return win - lose;
    }
    var hitMemo = {};
    function hit(hard, ace) {               // best play after taking a card (no double)
      var k = hard * 2 + (ace ? 1 : 0);
      if (k in hitMemo) return hitMemo[k];
      var ev = 0;
      for (var ci = 0; ci < 10; ci++) {
        if (!p[ci]) continue;
        var h = hard + hardValue(ci), a = ace || ci === ACE;
        if (h > 21) { ev -= p[ci]; continue; }
        var t = bestTotal(h, a);
        ev += p[ci] * (t >= 21 ? stand(t) : Math.max(stand(t), hit(h, a)));
      }
      return (hitMemo[k] = ev);
    }
    function dbl(hard, ace) {
      var ev = 0;
      for (var ci = 0; ci < 10; ci++) {
        if (!p[ci]) continue;
        var h = hard + hardValue(ci), a = ace || ci === ACE;
        ev += p[ci] * (h > 21 ? -1 : stand(bestTotal(h, a)));
      }
      return 2 * ev;
    }
    function split(ci0) {                    // two hands; DAS except split Aces
      var one = 0;
      for (var ci = 0; ci < 10; ci++) {
        if (!p[ci]) continue;
        var h = hardValue(ci0) + hardValue(ci), a = ci0 === ACE || ci === ACE;
        var t = bestTotal(h, a), v;
        if (ci0 === ACE) v = stand(t);       // one card per split Ace
        else v = Math.max(stand(t), hit(h, a), dbl(h, a));
        one += p[ci] * v;
      }
      return 2 * one;
    }
    return { stand: stand, hit: hit, dbl: dbl, split: split };
  }

  /* ENHC full loss: on a dealer blackjack every bet on the hand is lost,
     doubles and splits included. */
  function withBlackjack(pBJ, evNoBJ, units) { return (1 - pBJ) * evNoBJ - pBJ * units; }

  function handState(codes) {
    var hard = 0, ace = false;
    codes.forEach(function (c) { var ci = classOf(c); hard += hardValue(ci); if (ci === ACE) ace = true; });
    return { hard: hard, ace: ace, total: bestTotal(hard, ace),
             soft: ace && hard + 10 <= 21 };
  }

  /* The best play for a hand, from the exact composition now. */
  function decide(shoe, handCodes, upCode, opts) {
    opts = opts || {};
    var p = classProbs(shoe);
    var up = classOf(upCode);
    var dealer = dealerDist(up, p);
    var m = playerModel(dealer, p);
    var hs = handState(handCodes);
    var two = handCodes.length === 2;
    var natural = two && hs.total === 21 && !opts.afterSplit;
    var out = { total: hs.total, soft: hs.soft, bust: hs.hard > 21, natural: natural,
                pDealerBJ: dealer.pBJ, evs: {}, best: null };
    if (out.bust) return out;
    if (natural) {
      out.evs.S = (1 - dealer.pBJ) * 1.5;   // push against a dealer blackjack
      out.best = 'S';
      return out;
    }
    out.evs.S = withBlackjack(dealer.pBJ, m.stand(hs.total), 1);
    if (hs.total < 21) out.evs.H = withBlackjack(dealer.pBJ, m.hit(hs.hard, hs.ace), 1);
    if (two && !opts.splitAces) out.evs.D = withBlackjack(dealer.pBJ, m.dbl(hs.hard, hs.ace), 2);
    if (two && rankOf(handCodes[0]) === rankOf(handCodes[1])) {
      out.evs.P = withBlackjack(dealer.pBJ, m.split(classOf(handCodes[0])), 2);
    }
    var best = null;
    Object.keys(out.evs).forEach(function (a) { if (best === null || out.evs[a] > out.evs[best]) best = a; });
    out.best = best;
    out.basic = basicAction(handCodes, upCode, opts);
    return out;
  }

  /* Main-game edge per unit staked, before the deal. */
  function edge(shoe) {
    var p = classProbs(shoe), total = 0;
    for (var u = 0; u < 10; u++) {
      if (!p[u]) continue;
      var dealer = dealerDist(u, p), m = playerModel(dealer, p);
      for (var x = 0; x < 10; x++) {
        if (!p[x]) continue;
        for (var y = x; y < 10; y++) {
          if (!p[y]) continue;
          var w = p[u] * p[x] * p[y] * (x === y ? 1 : 2);
          var hard = hardValue(x) + hardValue(y), ace = x === ACE || y === ACE;
          var t = bestTotal(hard, ace), v;
          if (t === 21) v = (1 - dealer.pBJ) * 1.5;
          else {
            v = Math.max(withBlackjack(dealer.pBJ, m.stand(t), 1),
                         withBlackjack(dealer.pBJ, m.hit(hard, ace), 1),
                         withBlackjack(dealer.pBJ, m.dbl(hard, ace), 2));
            if (x === y) v = Math.max(v, withBlackjack(dealer.pBJ, m.split(x), 2));
          }
          total += w * v;
        }
      }
    }
    return total;
  }

  /* A plain bet ramp: the minimum while the game is against him, then one more
     unit for each half-percent of edge, up to the spread he allows. */
  function betUnits(e, maxUnits) {
    if (!(e > 0.0025)) return 1;
    return Math.max(1, Math.min(maxUnits || 8, 1 + Math.round(e / 0.005)));
  }

  // -------------------------------------------------------------- side bets

  function pokerValue(r) { return r === 'A' ? 14 : r === 'K' ? 13 : r === 'Q' ? 12 : r === 'J' ? 11 : Number(r); }
  function red(s) { return s === 'H' || s === 'D'; }

  function pairMult(a, b) {
    if (rankOf(a) !== rankOf(b)) return 0;
    if (suitOf(a) === suitOf(b)) return 30;
    return red(suitOf(a)) === red(suitOf(b)) ? 10 : 5;
  }
  function threeClass(a, b, c) {
    var v = [pokerValue(rankOf(a)), pokerValue(rankOf(b)), pokerValue(rankOf(c))].sort(function (x, y) { return x - y; });
    var flush = suitOf(a) === suitOf(b) && suitOf(b) === suitOf(c);
    var trips = v[0] === v[2];
    var straight = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 2 && v[1] === 3 && v[2] === 14);
    return { flush: flush, trips: trips, straight: straight, sf: flush && straight,
             miniRoyal: flush && v[0] === 12 && v[1] === 13 && v[2] === 14, suitedTrips: flush && trips };
  }
  function triluxMult(x) {
    return x.miniRoyal ? 100 : x.sf ? 35 : x.trips ? 30 : x.straight ? 10 : x.flush ? 5 : 0;
  }
  function superMult(x) { return x.suitedTrips ? 270 : x.sf ? 180 : x.trips ? 90 : 0; }

  /* Exact expected return per £1 staked, given what is left. Pairs: his two
     cards. Trilux and Super: his two cards plus the dealer's first card. */
  function sideBets(shoe) {
    var n = CODES.map(function (c) { return shoe.counts[c]; });
    var N = n.reduce(function (a, b) { return a + b; }, 0);
    if (N < 3) return { pairs: null, trilux: null, super: null };
    var pairEV = 0;
    for (var i = 0; i < 52; i++) {
      if (!n[i]) continue;
      for (var j = 0; j < 52; j++) {
        var nj = n[j] - (i === j ? 1 : 0);
        if (nj <= 0) continue;
        var w = n[i] * nj, mult = pairMult(CODES[i], CODES[j]);
        pairEV += w * (mult ? mult : -1);
      }
    }
    pairEV /= N * (N - 1);

    // Three cards, ordered, with removal; classes cached per index triple.
    var tri = 0, sup = 0;
    for (var a = 0; a < 52; a++) {
      if (!n[a]) continue;
      for (var b = 0; b < 52; b++) {
        var nb = n[b] - (a === b ? 1 : 0);
        if (nb <= 0) continue;
        var wab = n[a] * nb;
        for (var c = 0; c < 52; c++) {
          var nc = n[c] - (c === a ? 1 : 0) - (c === b ? 1 : 0);
          if (nc <= 0) continue;
          var x = threeClass(CODES[a], CODES[b], CODES[c]);
          var w3 = wab * nc, tm = triluxMult(x), sm = superMult(x);
          tri += w3 * (tm ? tm : -1);
          sup += w3 * (sm ? sm : -1);
        }
      }
    }
    var d3 = N * (N - 1) * (N - 2);
    return { pairs: pairEV, trilux: tri / d3, super: sup / d3 };
  }

  // --------------------------------------------- the strategy he trains on

  // index.html's locked matrix (HIP-ENHC-S17-v1), copied for comparison only.
  var DEALER_ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
  var HARD = { 8: 'HHHHHHHHHH', 9: 'HDDDDHHHHH', 10: 'DDDDDDDDHH', 11: 'DDDDDDDDHH',
    12: 'HHSSSHHHHH', 13: 'SSSSSHHHHH', 14: 'SSSSSHHHHH', 15: 'SSSSSHHHHH',
    16: 'SSSSSHHHHH', 17: 'SSSSSSSSSS' };
  var SOFT = { 13: 'HHHDDHHHHH', 14: 'HHHDDHHHHH', 15: 'HHDDDHHHHH', 16: 'HHDDDHHHHH',
    17: 'HDDDDHHHHH', 18: 'DDDDDSSHHH', 19: 'SSSSSSSSSS', 20: 'SSSSSSSSSS' };
  var PAIRS = { '2': 'PPPPPPHHHH', '3': 'PPPPPPHHHH', '4': 'HHHPPHHHHH', '5': 'DDDDDDDDHH',
    '6': 'PPPPPHHHHH', '7': 'PPPPPPHHHH', '8': 'PPPPPPPPHH', '9': 'PPPPPSPPSS',
    '10': 'SSSSSSSSSS', 'A': 'PPPPPPPPPH' };

  function basicAction(handCodes, upCode, opts) {
    var upR = rankOf(upCode);
    var di = DEALER_ORDER.indexOf(['J', 'Q', 'K'].indexOf(upR) !== -1 ? '10' : upR);
    var hs = handState(handCodes), a;
    var pair = handCodes.length === 2 && rankOf(handCodes[0]) === rankOf(handCodes[1]);
    var pk = pair ? (['J', 'Q', 'K'].indexOf(rankOf(handCodes[0])) !== -1 ? null : rankOf(handCodes[0])) : null;
    if (pk && PAIRS[pk]) a = PAIRS[pk][di];
    else if (hs.soft && SOFT[hs.total]) a = SOFT[hs.total][di];
    else if (hs.total <= 8) a = 'H';
    else if (hs.total >= 17) a = 'S';
    else a = (HARD[hs.total] || 'SSSSSSSSSS')[di];
    if (a === 'D' && (handCodes.length !== 2 || (opts && opts.splitAces))) a = hs.soft && hs.total >= 18 ? 'S' : 'H';
    return a;
  }

  var api = {
    CODES: CODES, RANKS: RANKS, SUITS: SUITS,
    isCode: isCode, rankOf: rankOf, suitOf: suitOf,
    newShoe: newShoe, removeCard: removeCard, returnCard: returnCard,
    cardsLeft: cardsLeft, counts: counts, handState: handState,
    decide: decide, edge: edge, betUnits: betUnits, sideBets: sideBets,
    basicAction: basicAction, dealerDist: dealerDist, classProbs: classProbs,
  };
  root.BJFAdvisor = api;
})(typeof window !== 'undefined' ? window : globalThis);
