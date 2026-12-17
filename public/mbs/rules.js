/* Ram's BJ Friend — MBS PRACTICE: the rules, the chart and the round.
 *
 * A separate game from the practice game in index.html, which is never touched.
 * These are Marina Bay Sands' "Blackjack Lucky 8" rules (GRA-approved game
 * rules, Version 5, w.e.f. 27 September 2019) as Ram plays them, with the
 * strategy from his own card ("Ram's MBS Blackjack Ready Reckoner"):
 *
 *   8 decks, continuous shuffler: every round is dealt from a full 416-card shoe.
 *   Dealer gets one card; the second comes after the players (no hole card).
 *   Dealer stands on all 17s, soft 17 included (rule 3.34). Blackjack pays 3:2.
 *   Double any first two cards, after a split too, never on split Aces (3.26).
 *   Up to four hands from splits; Aces split once, one card each (3.22, 3.23).
 *   Early surrender of half the bet, before any more cards, not against an Ace,
 *   never after a split (3.25).
 *   Dealer blackjack: a doubled or split box loses only its original bet (4.5,
 *   3.24.3). A split hand's 21 is not a blackjack (1.1.1).
 *   Pair pays 11 to 1 on a same-rank first two cards (K-K yes, K-Q no) (1.1.9).
 *   Lucky 8 uses his two cards and the dealer's card: three 8s suited 1000 to 1,
 *   unsuited 100 to 1; two 8s suited 10 to 1, unsuited 5 to 1; any other two of a
 *   kind 3 to 1 (1.1.8, 1.1.18, 4.2). Only the best combination is paid. Both
 *   side bets stand even when the dealer has blackjack (3.15).
 *   No insurance or even money: Ram's card says his table does not offer them.
 *
 * Pure logic, no DOM: the page (app.js) and the tests both load this file.
 * Card codes are rank + suit letter, e.g. 'AS', '10H', 'QD' (as /table uses).
 */
(function (root) {
  'use strict';

  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUITS = ['S', 'H', 'D', 'C'];
  var DECKS = 8;
  var UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];   // chart columns
  var PAYS = { blackjack: 1.5, pair: 11, lucky8: { three_suited_8s: 1000, three_8s: 100, two_suited_8s: 10, two_8s: 5, two_of_a_kind: 3 } };
  var LIMITS = { main: [200, 1000, 50], pair: [25, 200, 25], lucky8: [25, 100, 25] };   // min, max, step (S$)
  var DEFAULT_BETS = { boxes: 2, main: 500, pair: 100, lucky8: 50 };

  // ------------------------------------------------------------------ cards

  function rankOf(code) { return String(code).slice(0, -1); }
  function suitOf(code) { return String(code).slice(-1); }
  function isTen(code) { var r = rankOf(code); return r === '10' || r === 'J' || r === 'Q' || r === 'K'; }
  /** The chart column: '2'..'10' or 'A' (J, Q and K are '10'). */
  function upKey(code) { var r = rankOf(code); return isTen(code) ? '10' : r; }
  function pointsOf(code) { var r = rankOf(code); return r === 'A' ? 1 : isTen(code) ? 10 : Number(r); }
  /** Splitting goes by point value (1.1.14): K-Q may be split. */
  function samePoints(a, b) { return pointsOf(a) === pointsOf(b); }
  /** The Pair bet and "two of a kind" go by rank: K-K counts, K-Q and 10-K do not (1.1.9, 3.4.3). */
  function sameRank(a, b) { return rankOf(a) === rankOf(b); }

  function handValue(cards) {
    var hard = 0, aces = 0;
    cards.forEach(function (c) { hard += pointsOf(c); if (rankOf(c) === 'A') aces += 1; });
    var soft = aces > 0 && hard + 10 <= 21;
    return { total: soft ? hard + 10 : hard, soft: soft, hard: hard };
  }
  function isBlackjack(cards, fromSplit) {
    return !fromSplit && cards.length === 2 && handValue(cards).total === 21;
  }

  // ------------------------------------------------------------------- shoe

  /** A random whole number below n, from crypto where there is one. */
  function randomBelow(n) {
    var c = root.crypto;
    if (c && c.getRandomValues) {
      var a = new Uint32Array(1), lim = Math.floor(4294967296 / n) * n;
      do { c.getRandomValues(a); } while (a[0] >= lim);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  /* Cards the tests (and nothing else) put on top of the shoe, in order. */
  var stacked = [];
  function stack(codes) { stacked = stacked.concat(codes || []); }
  function clearStack() { stacked = []; }

  /** The next card from a continuous shuffler: a full 8-deck shoe less the
   *  cards already on the table this round. */
  function drawCard(inPlay) {
    if (stacked.length) return stacked.shift();
    var used = {};
    (inPlay || []).forEach(function (c) { used[c] = (used[c] || 0) + 1; });
    var left = 52 * DECKS - (inPlay || []).length;
    var k = randomBelow(left);
    for (var r = 0; r < RANKS.length; r++) {
      for (var s = 0; s < SUITS.length; s++) {
        var code = RANKS[r] + SUITS[s];
        var n = DECKS - (used[code] || 0);
        if (k < n) return code;
        k -= n;
      }
    }
    return 'AS';   // unreachable
  }

  // -------------------------------------------------------------- the chart
  /* Ram's card, cell for cell. Columns: dealer 2 3 4 5 6 7 8 9 10 A.
     H hit, S stand, D double, P split, R surrender. */
  var HARD = {
    4: 'HHHHHHHHHH', 5: 'HHHHHHHHHH', 6: 'HHHHHHHHHH', 7: 'HHHHHHHHHH', 8: 'HHHHHHHHHH',
    9: 'HDDDDHHHHH', 10: 'DDDDDDDDHH', 11: 'DDDDDDDDDH',
    12: 'HHSSSHHHHH', 13: 'SSSSSHHHHH', 14: 'SSSSSHHHRH', 15: 'SSSSSHHHRH', 16: 'SSSSSHHRRH',
    17: 'SSSSSSSSSS',
  };
  var SOFT = {   // the first two cards: A,2 is soft 13 … A,9 soft 20 (12 only if A,A cannot split)
    12: 'HHHHHHHHHH', 13: 'HHHDDHHHHH', 14: 'HHHDDHHHHH', 15: 'HHDDDHHHHH', 16: 'HHDDDHHHHH',
    17: 'HDDDDHHHHH', 18: 'SDDDDSSHHH', 19: 'SSSSSSSSSS', 20: 'SSSSSSSSSS', 21: 'SSSSSSSSSS',
  };
  var SOFT_MANY = { 18: 'SSSSSSSHHH' };   // after 3+ cards: soft 17 or less hit, 18 this, 19+ stand
  var PAIRS = {
    A: 'PPPPPPPPPP', 10: 'SSSSSSSSSS', 9: 'PPPPPSPPSS', 8: 'PPPPPPPPRP', 7: 'PPPPPPHHRH',
    6: 'PPPPPHHHHH', 5: 'DDDDDDDDHH', 4: 'HHHPPHHHHH', 3: 'PPPPPPHHHH', 2: 'PPPPPPHHHH',
  };
  var ACTION_NAMES = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split', R: 'Surrender' };

  function col(up) { return UPS.indexOf(upKey(up)); }
  function pairKey(code) { return rankOf(code) === 'A' ? 'A' : String(pointsOf(code)); }

  /** What the card says for this hand, and the chart letter it came from.
   *  ctx: { cards, up, canDouble, canSplit, canSurrender }. */
  function recommend(ctx) {
    var cards = ctx.cards, c = col(ctx.up), two = cards.length === 2;
    var v = handValue(cards);
    var out = function (action, kind, row, letter, note) {
      return { action: action, kind: kind, row: row, letter: letter, note: note || '', up: upKey(ctx.up) };
    };
    if (v.total >= 21) return out('S', v.soft ? 'soft' : 'hard', String(v.total), 'S', 'No decision on 21.');

    if (two && samePoints(cards[0], cards[1])) {
      var pk = pairKey(cards[0]);
      var L = PAIRS[pk][c];
      if (L === 'P' && ctx.canSplit) return out('P', 'pair', pk, L);
      if (L === 'R') {
        if (ctx.canSurrender) return out('R', 'pair', pk, L);
        if (pk === '8' && ctx.canSplit) return out('P', 'pair', pk, L, 'Surrender is not open, so split.');
        return out('H', 'pair', pk, L, 'Surrender is not open, so hit.');
      }
      if (L === 'D') return out(ctx.canDouble ? 'D' : 'H', 'pair', pk, L);
      if (L === 'H' || L === 'S') return out(L, 'pair', pk, L);
      // A split the table no longer allows (four hands already): play the total.
    }

    if (v.soft) {
      if (two) {
        var S2 = SOFT[v.total][c];
        if (S2 === 'D' && !ctx.canDouble) {
          return out(v.total === 18 ? 'S' : 'H', 'soft', String(v.total), S2, 'Double is not open.');
        }
        return out(S2, 'soft', String(v.total), S2);
      }
      var M = v.total <= 17 ? 'H' : v.total === 18 ? SOFT_MANY[18][c] : 'S';
      return out(M, 'soft-many', String(v.total), M);
    }

    var row = Math.max(4, Math.min(17, v.total));
    var H = HARD[row][c];
    if (H === 'D') return out(two && ctx.canDouble ? 'D' : 'H', two ? 'hard' : 'hard-many', String(v.total), H,
      two ? '' : 'Double is only for your first two cards.');
    if (H === 'R') return out(two && ctx.canSurrender ? 'R' : 'H', two ? 'hard' : 'hard-many', String(v.total), H,
      two ? 'Surrender is not open, so hit.' : 'Surrender is only for your first two cards.');
    return out(H, two ? 'hard' : 'hard-many', String(v.total), H);
  }

  function cardLabel(code) {
    var r = rankOf(code);
    return r === 'A' ? 'A' : isTen(code) ? '10' : r;
  }
  /** "Hard 16 v 10", "Soft 18 (A,7) v 2", "Pair of 8s v 10", "Hard 16, 3 cards v 10". */
  function situation(cards, up) {
    var v = handValue(cards), u = upKey(up) === 'A' ? 'A' : upKey(up);
    if (cards.length === 2 && samePoints(cards[0], cards[1])) {
      var k = pairKey(cards[0]);
      return 'Pair of ' + (k === 'A' ? 'Aces' : k + 's') + ' v ' + u;
    }
    var base = (v.soft ? 'Soft ' : 'Hard ') + v.total;
    if (cards.length === 2 && v.soft) {
      var other = cards.filter(function (c) { return rankOf(c) !== 'A'; })[0];
      base += ' (A,' + (other ? cardLabel(other) : 'A') + ')';
    }
    if (cards.length > 2) base += ', ' + cards.length + ' cards';
    return base + ' v ' + u;
  }
  /** A key that groups the same decision: used for "most missed". */
  function situationKey(cards, up) {
    var v = handValue(cards), u = upKey(up);
    if (cards.length === 2 && samePoints(cards[0], cards[1])) return 'pair:' + pairKey(cards[0]) + ':' + u;
    return (v.soft ? 'soft' : 'hard') + (cards.length > 2 ? '3' : '') + ':' + v.total + ':' + u;
  }

  /* A short reason, in Ram's language, for the right play. */
  function explain(rec, cards, up) {
    var a = rec.action, u = rec.up, t = handValue(cards).total, soft = handValue(cards).soft;
    var weak = ['2', '3', '4', '5', '6'].indexOf(u) !== -1;
    if (rec.letter !== a && ACTION_NAMES[rec.letter] && rec.letter !== 'P') {
      // The chart's play is not open to this hand: say why, and what comes next.
      var why = rec.letter === 'D' ? 'you can only double on your first two cards'
        : cards.length > 2 ? 'you can only surrender your first two cards' : 'you cannot surrender after a split';
      return 'The chart says ' + ACTION_NAMES[rec.letter].toLowerCase() + ', but ' + why + ', so '
        + ACTION_NAMES[a].toLowerCase() + (a === 'P' ? ': two hands from 8 still beat playing 16.' : '.');
    }
    if (rec.kind === 'pair') {
      if (rec.row === 'A') return u === 'A' || u === '10'
        ? 'Always split Aces. At MBS a dealer blackjack takes only your original bet, so splitting against ' + u + ' costs nothing extra.'
        : 'Always split Aces: each one starts a strong hand.';
      if (rec.row === '8') {
        if (a === 'R') return 'Against a 10 a pair of 8s loses more than half the bet on average: surrendering half is cheaper.';
        return u === 'A' ? 'Split 8s against an Ace too: 16 is the worst hand, and MBS only takes your original bet on a dealer blackjack.'
          : 'Split 8s: 16 is the worst hand; two hands starting with 8 do better.';
      }
      if (rec.row === '10') return 'Never split 10s: 20 already wins most of the time.';
      if (rec.row === '5') return a === 'D' ? 'Never split 5s: play them as 10 and double.' : 'Never split 5s: play them as 10, and hit against ' + u + '.';
      if (a === 'P') return 'Split against ' + u + ': two hands starting with ' + rec.row + ' win more than one hand of ' + t + '.';
      if (rec.row === '7' && a === 'R') return 'Against a 10 a pair of 7s (14) loses more than half the bet on average: surrender.';
      return 'Do not split against ' + u + ': play it as ' + t + ' and ' + ACTION_NAMES[a].toLowerCase() + '.';
    }
    if (a === 'R') return 'Hard ' + t + ' against ' + u + ' loses more than half the bet on average: giving up half is cheaper. Surrender is only on your first two cards, and never against an Ace.';
    if (a === 'D') {
      if (t === 11 && u === '10') return 'At MBS a dealer blackjack takes only your original bet, so doubling 11 against a 10 pays.';
      if (soft) return 'Soft ' + t + ' cannot bust with one card, and the dealer\'s ' + u + ' busts often: double.';
      return t + ' makes a strong hand with one card more, and the dealer\'s ' + u + ' is weak enough: double.';
    }
    if (soft) {
      if (a === 'S' && t === 18 && u === '2') return 'Soft 18 against a 2: stand. It beats a 2 often enough; doubling earns less (MBS card).';
      if (a === 'S') return 'Soft ' + t + ' is strong enough to stand against ' + u + '.';
      if (t === 18) return 'Soft 18 loses to a dealer ' + u + ' too often; one more card cannot bust you, so hit.';
      return 'Soft ' + t + ' cannot bust with one card: hit to improve it.';
    }
    if (a === 'S') {
      if (t >= 17) return 'Stand on hard ' + t + '.';
      return weak ? 'The dealer\'s ' + u + ' busts often: stand on ' + t + ' and let the dealer take the risk.'
        : 'Stand.';
    }
    if (t <= 11) return t + ' cannot bust: hit.';
    if (t === 12 && (u === '2' || u === '3')) return '12 against ' + u + ': hit. The dealer busts less often with a 2 or 3 than you would think.';
    return 'The dealer\'s ' + u + ' makes 17 or more often: standing on ' + t + ' loses more than hitting.';
  }

  // ------------------------------------------------------------- side bets

  /** Pair: same rank on the first two cards (K-K yes, K-Q and 10-K no). */
  function pairResult(p1, p2) {
    return sameRank(p1, p2) ? { win: true, kind: 'pair', odds: PAYS.pair, label: 'Pair' } : { win: false, kind: null, odds: 0, label: 'No pair' };
  }

  /** Lucky 8: the best combination from his two cards and the dealer's card. */
  function lucky8Result(p1, p2, d) {
    var is8 = function (c) { return rankOf(c) === '8'; };
    if (is8(p1) && is8(p2) && is8(d)) {
      return suitOf(p1) === suitOf(p2) && suitOf(p2) === suitOf(d)
        ? { win: true, kind: 'three_suited_8s', odds: PAYS.lucky8.three_suited_8s, label: 'Three suited 8s' }
        : { win: true, kind: 'three_8s', odds: PAYS.lucky8.three_8s, label: 'Three 8s' };
    }
    var duos = [[p1, p2], [p1, d], [p2, d]];
    var best = { win: false, kind: null, odds: 0, label: 'No win' };
    duos.forEach(function (x) {
      var r;
      if (is8(x[0]) && is8(x[1])) {
        r = suitOf(x[0]) === suitOf(x[1])
          ? { win: true, kind: 'two_suited_8s', odds: PAYS.lucky8.two_suited_8s, label: 'Two suited 8s' }
          : { win: true, kind: 'two_8s', odds: PAYS.lucky8.two_8s, label: 'Two 8s' };
      } else if (sameRank(x[0], x[1])) {
        r = { win: true, kind: 'two_of_a_kind', odds: PAYS.lucky8.two_of_a_kind, label: 'Two of a kind' };
      }
      if (r && r.odds > best.odds) best = r;
    });
    return best;
  }

  /* The side bets' long-run return, exact over a full 8-deck shoe (worked out
     once, the first time it is asked for). */
  var sideEdgeCache = null;
  function sideEdges() {
    if (sideEdgeCache) return sideEdgeCache;
    var codes = [];
    RANKS.forEach(function (r) { SUITS.forEach(function (s) { codes.push(r + s); }); });
    var N = 52 * DECKS, pairEV = 0, l8EV = 0, l8Win = 0;
    codes.forEach(function (a, i) {
      codes.forEach(function (b, j) {
        var wab = DECKS * (DECKS - (i === j ? 1 : 0));
        var pr = pairResult(a, b);
        pairEV += wab * (pr.win ? pr.odds : -1);
        codes.forEach(function (c, k) {
          var w = wab * (DECKS - (k === i ? 1 : 0) - (k === j ? 1 : 0));
          var l = lucky8Result(a, b, c);
          l8EV += w * (l.win ? l.odds : -1);
          if (l.win) l8Win += w;
        });
      });
    });
    pairEV /= N * (N - 1);
    var d3 = N * (N - 1) * (N - 2);
    sideEdgeCache = { pair: pairEV, lucky8: l8EV / d3, lucky8Hit: l8Win / d3 };
    return sideEdgeCache;
  }

  // ------------------------------------------------------------- the round

  function newHand(cards, stake, extra) {
    var h = { cards: cards.slice(), stake: stake, doubled: false, surrendered: false, busted: false,
      done: false, fromSplit: false, splitAces: false, blackjack: false, acted: false, result: null, net: 0 };
    Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
    return h;
  }

  function cardsInPlay(round) {
    var out = round.dealer.slice();
    round.boxes.forEach(function (b) { b.hands.forEach(function (h) { out = out.concat(h.cards); }); });
    return out;
  }
  function draw(round) { return drawCard(cardsInPlay(round)); }

  /** A new round with these bets: [{ main, pair, lucky8 }, …] (one per box).
   *  The initial deal follows rule 3.18: a card to each box, one to the dealer,
   *  a second card to each box. Side bets settle on the initial deal. */
  function deal(bets) {
    var round = { boxes: [], dealer: [], phase: 'play', active: null, decisions: [], settled: false };
    bets.forEach(function (b) {
      round.boxes.push({ bet: { main: b.main, pair: b.pair || 0, lucky8: b.lucky8 || 0 }, hands: [newHand([], b.main)], side: {} });
    });
    round.boxes.forEach(function (b) { b.hands[0].cards.push(draw(round)); });
    round.dealer.push(draw(round));
    round.boxes.forEach(function (b) { b.hands[0].cards.push(draw(round)); });

    var up = round.dealer[0];
    round.boxes.forEach(function (b) {
      var h = b.hands[0], p1 = h.cards[0], p2 = h.cards[1];
      if (b.bet.pair) {
        var pr = pairResult(p1, p2);
        b.side.pair = { stake: b.bet.pair, win: pr.win, label: pr.label, odds: pr.odds, net: pr.win ? b.bet.pair * pr.odds : -b.bet.pair };
      }
      if (b.bet.lucky8) {
        var l8 = lucky8Result(p1, p2, up);
        b.side.lucky8 = { stake: b.bet.lucky8, win: l8.win, label: l8.label, kind: l8.kind, odds: l8.odds, net: l8.win ? b.bet.lucky8 * l8.odds : -b.bet.lucky8 };
      }
      if (isBlackjack(h.cards, false)) { h.blackjack = true; h.done = true; }
    });
    advance(round);
    return round;
  }

  /** Which plays the active hand has. */
  function legal(round) {
    if (round.phase !== 'play' || !round.active) return { H: false, S: false, D: false, P: false, R: false };
    var b = round.boxes[round.active.box], h = b.hands[round.active.hand];
    var v = handValue(h.cards), two = h.cards.length === 2;
    return {
      H: v.total < 21,
      S: true,
      D: two && !h.splitAces && v.total < 21,
      P: two && samePoints(h.cards[0], h.cards[1]) && b.hands.length < 4 && !h.splitAces,
      R: two && !h.fromSplit && !h.acted && b.hands.length === 1 && upKey(round.dealer[0]) !== 'A',
    };
  }

  function contextOf(round) {
    var L = legal(round), h = round.boxes[round.active.box].hands[round.active.hand];
    return { cards: h.cards.slice(), up: round.dealer[0], canDouble: L.D, canSplit: L.P, canSurrender: L.R };
  }

  /** Moves to the next hand that needs a decision, dealing a split hand its
   *  second card when it is reached (3.23); to the dealer when none is left. */
  function advance(round) {
    for (var bi = 0; bi < round.boxes.length; bi++) {
      var b = round.boxes[bi];
      for (var hi = 0; hi < b.hands.length; hi++) {
        var h = b.hands[hi];
        if (h.done) continue;
        if (h.cards.length === 1) {
          h.cards.push(draw(round));
          if (h.splitAces) { h.done = true; continue; }
        }
        if (handValue(h.cards).total >= 21) { h.done = true; continue; }
        round.active = { box: bi, hand: hi };
        return round;
      }
    }
    round.active = null;
    round.phase = 'dealer';
    dealerPlay(round);
    return round;
  }

  /** Applies Ram's play to the active hand and grades it against the card. */
  function act(round, action) {
    var L = legal(round);
    if (!L[action]) throw new Error('Not allowed now: ' + action);
    var at = round.active, b = round.boxes[at.box], h = b.hands[at.hand];
    var ctx = contextOf(round), rec = recommend(ctx);
    round.decisions.push({
      box: at.box, hand: at.hand, cards: ctx.cards, up: ctx.up, chosen: action, best: rec.action,
      correct: action === rec.action, situation: situation(ctx.cards, ctx.up), key: situationKey(ctx.cards, ctx.up),
      why: explain(rec, ctx.cards, ctx.up), cell: { kind: rec.kind, row: rec.row, up: rec.up },
    });
    h.acted = true;
    if (action === 'H') {
      h.cards.push(draw(round));
      var t = handValue(h.cards).total;
      if (t > 21) { h.busted = true; h.done = true; } else if (t === 21) h.done = true;
    } else if (action === 'S') {
      h.done = true;
    } else if (action === 'D') {
      h.stake += b.bet.main;
      h.doubled = true;
      h.cards.push(draw(round));
      if (handValue(h.cards).total > 21) h.busted = true;
      h.done = true;
    } else if (action === 'R') {
      h.surrendered = true;
      h.done = true;
    } else if (action === 'P') {
      var aces = rankOf(h.cards[0]) === 'A';
      var h1 = newHand([h.cards[0]], b.bet.main, { fromSplit: true, splitAces: aces, acted: false });
      var h2 = newHand([h.cards[1]], b.bet.main, { fromSplit: true, splitAces: aces, acted: false });
      b.hands.splice(at.hand, 1, h1, h2);
      if (aces) {            // one card to each Ace, then nothing more (3.23.1)
        h1.cards.push(draw(round)); h1.done = true;
        h2.cards.push(draw(round)); h2.done = true;
      }
    }
    advance(round);
    return rec;
  }

  function dealerPlay(round) {
    var live = [], bjWaiting = false;
    round.boxes.forEach(function (b) {
      b.hands.forEach(function (h) {
        if (h.busted || h.surrendered) return;
        if (h.blackjack) bjWaiting = true; else live.push(h);
      });
    });
    var up = upKey(round.dealer[0]);
    if (live.length) {
      round.dealer.push(draw(round));
      if (!isBlackjack(round.dealer, false)) {
        while (handValue(round.dealer).total < 17) round.dealer.push(draw(round));
      }
    } else if (bjWaiting && (up === 'A' || up === '10')) {
      round.dealer.push(draw(round));      // only to see whether it is a blackjack (3.35)
    }
    settle(round);
  }

  /** Every bet's result. On a dealer blackjack a box that doubled or split loses
   *  only its original bet (4.5, 3.24.3); a hand that went bust had already lost
   *  its stake (3.32), and counts towards that original bet. */
  function settle(round) {
    var d = round.dealer, dv = handValue(d), dealerBJ = isBlackjack(d, false);
    var totals = { main: 0, pair: 0, lucky8: 0, total: 0 };
    round.boxes.forEach(function (b) {
      var main = b.bet.main, bustLoss = 0, obo = main;
      b.hands.forEach(function (h) {
        if (h.surrendered) { h.result = 'surrender'; h.net = -main / 2; }
        else if (h.busted) { h.result = 'bust'; h.net = -h.stake; bustLoss += h.stake; }
      });
      obo = Math.max(0, main - bustLoss);
      b.hands.forEach(function (h) {
        if (h.surrendered || h.busted) return;
        var pv = handValue(h.cards).total;
        if (h.blackjack) {
          if (dealerBJ) { h.result = 'push'; h.net = 0; } else { h.result = 'blackjack'; h.net = main * PAYS.blackjack; }
        } else if (dealerBJ) {
          h.result = 'dealer blackjack';
          h.net = -Math.min(obo, h.stake); obo += h.net;    // the original bet once; the rest is returned
        } else if (dv.total > 21 || pv > dv.total) { h.result = 'win'; h.net = h.stake; }
        else if (pv === dv.total) { h.result = 'push'; h.net = 0; }
        else { h.result = 'lose'; h.net = -h.stake; }
      });
      b.net = {
        main: b.hands.reduce(function (t, h) { return t + h.net; }, 0),
        pair: b.side.pair ? b.side.pair.net : 0,
        lucky8: b.side.lucky8 ? b.side.lucky8.net : 0,
      };
      b.net.total = b.net.main + b.net.pair + b.net.lucky8;
      totals.main += b.net.main; totals.pair += b.net.pair; totals.lucky8 += b.net.lucky8;
    });
    totals.total = totals.main + totals.pair + totals.lucky8;
    round.dealerBlackjack = dealerBJ;
    round.net = totals;
    round.phase = 'done';
    round.settled = true;
    return round;
  }

  root.BJFMbs = {
    RANKS: RANKS, SUITS: SUITS, DECKS: DECKS, UPS: UPS, PAYS: PAYS, LIMITS: LIMITS, DEFAULT_BETS: DEFAULT_BETS,
    CHART: { hard: HARD, soft: SOFT, softMany: SOFT_MANY, pairs: PAIRS }, ACTION_NAMES: ACTION_NAMES,
    rankOf: rankOf, suitOf: suitOf, isTen: isTen, upKey: upKey, pointsOf: pointsOf, samePoints: samePoints, sameRank: sameRank,
    handValue: handValue, isBlackjack: isBlackjack, drawCard: drawCard, stack: stack, clearStack: clearStack,
    recommend: recommend, situation: situation, situationKey: situationKey, explain: explain,
    pairResult: pairResult, lucky8Result: lucky8Result, sideEdges: sideEdges,
    deal: deal, legal: legal, contextOf: contextOf, act: act, settle: settle,
  };
})(typeof window !== 'undefined' ? window : globalThis);
