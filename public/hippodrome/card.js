/* Ram's BJ Friend — HIPPODROME CARD: the chart and the lookup.
 *
 * A pocket reference for the Hippodrome Casino, London (Ram's trip from 24 Dec
 * 2026), built from what Ram's ChatGPT made him ("RAM'S HIPPODROME — Chrome
 * Edition", 17 Dec 2026) but drawn from THIS app's chart, so the card and his
 * practice can never disagree. The Hippodrome is the practice game's own rule
 * set: 6 decks, dealer stands on soft 17, no hole card with full loss (a dealer
 * blackjack takes doubles and splits too), double any two, double after split,
 * one card to each split Ace, no surrender, blackjack 3:2.
 *
 * The tables below are index.html's locked matrix, copied; tests/hippodrome.test
 * fails if they ever differ from it (or from Ram's card).
 * Pure logic, no DOM. Card codes: rank + suit letter, e.g. 'AS', '10H', 'QD'.
 */
(function (root) {
  'use strict';

  var UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
  var HARD = {
    8: 'HHHHHHHHHH', 9: 'HDDDDHHHHH', 10: 'DDDDDDDDHH', 11: 'DDDDDDDDHH',
    12: 'HHSSSHHHHH', 13: 'SSSSSHHHHH', 14: 'SSSSSHHHHH', 15: 'SSSSSHHHHH',
    16: 'SSSSSHHHHH', 17: 'SSSSSSSSSS',
  };
  var SOFT = {
    13: 'HHHDDHHHHH', 14: 'HHHDDHHHHH', 15: 'HHDDDHHHHH', 16: 'HHDDDHHHHH',
    17: 'HDDDDHHHHH', 18: 'DDDDDSSHHH', 19: 'SSSSSSSSSS', 20: 'SSSSSSSSSS',
  };
  var PAIRS = {
    '2,2': 'PPPPPPHHHH', '3,3': 'PPPPPPHHHH', '4,4': 'HHHPPHHHHH', '5,5': 'DDDDDDDDHH',
    '6,6': 'PPPPPHHHHH', '7,7': 'PPPPPPHHHH', '8,8': 'PPPPPPPPHH', '9,9': 'PPPPPSPPSS',
    '10,10': 'SSSSSSSSSS', 'A,A': 'PPPPPPPPPH',
  };
  var NAMES = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split' };

  function rankOf(code) { return String(code).slice(0, -1); }
  function isTen(code) { var r = rankOf(code); return r === '10' || r === 'J' || r === 'Q' || r === 'K'; }
  function upKey(code) { return isTen(code) ? '10' : rankOf(code); }
  function points(code) { var r = rankOf(code); return r === 'A' ? 1 : isTen(code) ? 10 : Number(r); }
  function handValue(cards) {
    var hard = 0, aces = 0;
    cards.forEach(function (c) { hard += points(c); if (rankOf(c) === 'A') aces += 1; });
    var soft = aces > 0 && hard + 10 <= 21;
    return { total: soft ? hard + 10 : hard, soft: soft };
  }
  /** Two cards of the same value can be split (K-Q too): the chart's 10,10. */
  function pairKey(cards) {
    if (cards.length !== 2 || points(cards[0]) !== points(cards[1])) return null;
    var k = rankOf(cards[0]) === 'A' ? 'A' : String(points(cards[0]));
    return k + ',' + k;
  }

  /** The play for these cards against this dealer card.
   *  opts: { canDouble, canSplit } — what the table allows right now.
   *  Same fallbacks as the practice game: a Double that is not open is Hit,
   *  except soft 18 and 19, which Stand. A Split that is not open (the table's
   *  limit reached) is played by the hand's total. */
  function decide(cards, up, opts) {
    opts = opts || {};
    var canDouble = opts.canDouble !== false && cards.length === 2;
    var canSplit = opts.canSplit !== false;
    var c = UPS.indexOf(upKey(up));
    var v = handValue(cards);
    var out = function (a, kind, row, letter, note) { return { action: a, name: NAMES[a], kind: kind, row: row, letter: letter, note: note || '' }; };
    if (v.total >= 21) return out('S', 'total', String(v.total), 'S', v.total === 21 && cards.length === 2 ? 'Blackjack.' : 'Nothing to decide on 21.');
    var pk = pairKey(cards), letter;
    if (pk) {
      letter = PAIRS[pk][c];
      if (letter !== 'P' || canSplit) {
        if (letter === 'D' && !canDouble) return out('H', 'pair', pk, letter, 'Double is not open: hit.');
        return out(letter, 'pair', pk, letter);
      }
      // Split not open: fall through and play the total.
    }
    if (v.soft && v.total <= 12) return out('H', 'soft', String(v.total), 'H');   // A,A that cannot split
    if (v.soft && SOFT[v.total]) {
      letter = SOFT[v.total][c];
      if (letter === 'D' && !canDouble) return out(v.total >= 18 ? 'S' : 'H', cards.length === 2 ? 'soft' : 'soft-many', String(v.total), letter,
        v.total >= 18 ? 'Double is not open: stand.' : 'Double is not open: hit.');
      return out(letter, cards.length === 2 ? 'soft' : 'soft-many', String(v.total), letter);
    }
    if (v.total <= 8) return out('H', 'hard', String(v.total), 'H');
    if (v.total >= 17) return out('S', 'hard', String(v.total), 'S');
    letter = HARD[v.total][c];
    if (letter === 'D' && !canDouble) return out('H', 'hard', String(v.total), letter, 'Double is not open: hit.');
    return out(letter, 'hard', String(v.total), letter, pk ? 'The table will not split again: play it as ' + v.total + '.' : '');
  }

  function label(cards, up) {
    var v = handValue(cards), pk = pairKey(cards);
    var u = upKey(up);
    if (pk) return 'Pair of ' + (pk[0] === 'A' ? 'Aces' : pk.split(',')[0] + 's') + ' v ' + u;
    return (v.soft ? 'Soft ' : 'Hard ') + v.total + (cards.length > 2 ? ', ' + cards.length + ' cards' : '') + ' v ' + u;
  }

  /* The side bets as this app settles them (index.html sideSettlement), but
     TriLux three of a kind at 33 to 1 as the Hippodrome publishes it (v1.4.109;
     the practice game pays 30). */
  var SIDE = {
    pairs: [['Perfect pair (same rank and suit)', 30], ['Colour pair (same rank and colour)', 10], ['Mixed pair (same rank, red and black)', 5]],
    trilux: [['Mini Royal (suited A-K-Q)', 100], ['Straight flush', 35], ['Three of a kind', 33], ['Straight', 10], ['Flush', 5]],
    super: [['Suited three of a kind', 270], ['Straight flush', 180], ['Three of a kind', 90]],
  };

  /* What the side bets pay on cards he typed in with their suits (v1.4.39),
     settled exactly as index.html does (pairOutcome, classifyThree,
     triluxOutcome, superOutcome; tests/hippodrome.test compares every
     combination). Cards here are { r: 'K', s: 'H' }: the rank as dealt (a K
     and a Q are not a pair), the suit as S, H, D or C. */
  var SUIT_ICON = { S: '♠', H: '♥', D: '♦', C: '♣' };
  function isRed(s) { return s === 'H' || s === 'D'; }
  function pairOutcome(cards) {
    if (cards[0].r !== cards[1].r) return { name: 'No pair', mult: 0 };
    if (cards[0].s === cards[1].s) return { name: 'Perfect pair', mult: 30 };
    if (isRed(cards[0].s) === isRed(cards[1].s)) return { name: 'Colour pair', mult: 10 };
    return { name: 'Mixed pair', mult: 5 };
  }
  function pokerValues(cards) {
    return cards.map(function (c) { return c.r === 'A' ? 14 : c.r === 'K' ? 13 : c.r === 'Q' ? 12 : c.r === 'J' ? 11 : Number(c.r); })
      .sort(function (a, b) { return a - b; });
  }
  function classifyThree(cards) {
    var v = pokerValues(cards);
    var flush = cards.every(function (c) { return c.s === cards[0].s; }), trips = v[0] === v[2];
    var straight = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 2 && v[1] === 3 && v[2] === 14);
    return { flush: flush, trips: trips, straight: straight, straightFlush: flush && straight,
      miniRoyal: flush && v[0] === 12 && v[1] === 13 && v[2] === 14, suitedTrips: flush && trips };
  }
  function triluxOutcome(cards) {
    var x = classifyThree(cards);
    if (x.miniRoyal) return { name: 'Mini Royal', mult: 100 };
    if (x.straightFlush) return { name: 'Straight flush', mult: 35 };
    if (x.trips) return { name: 'Three of a kind', mult: 33 };
    if (x.straight) return { name: 'Straight', mult: 10 };
    if (x.flush) return { name: 'Flush', mult: 5 };
    return { name: 'No qualifying hand', mult: 0 };
  }
  function superOutcome(cards) {
    var x = classifyThree(cards);
    if (x.suitedTrips) return { name: 'Suited trips', mult: 270 };
    if (x.straightFlush) return { name: 'Straight flush', mult: 180 };
    if (x.trips) return { name: 'Three of a kind', mult: 90 };
    return { name: 'No qualifying hand', mult: 0 };
  }

  root.BJFHippo = {
    UPS: UPS, CHART: { hard: HARD, soft: SOFT, pairs: PAIRS }, NAMES: NAMES, SIDE: SIDE,
    rankOf: rankOf, upKey: upKey, handValue: handValue, pairKey: pairKey, decide: decide, label: label,
    SUIT_ICON: SUIT_ICON, isRed: isRed, pairOutcome: pairOutcome, triluxOutcome: triluxOutcome, superOutcome: superOutcome,
  };
})(typeof window !== 'undefined' ? window : globalThis);
