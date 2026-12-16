/* Ram's BJ Friend — FIGURES THE APP CHECKS ITSELF
 *
 * Four things the report used to leave to the AI, or not say at all, worked out
 * here from the round log so they are exact and the same everywhere — the
 * session report on the phone, the Gemini analysis and the ChatGPT summary:
 *
 *  1. BOOKS BALANCE — every round's money adds up: what left and came back to
 *     the bankroll equals what the boxes won and lost.
 *  2. EXPOSURE, three ways — the largest first main bet, the largest single
 *     hand once doubled or split, and the most money out in one round (every
 *     box, every hand, every side bet). One "largest wager" covered all three.
 *  3. SIDE BETS, per product — staked, returned, net, return %, hits.
 *  4. SKILL AND LUCK — what the mistakes cost in expected value, what perfect
 *     play would have expected from these bets, and the rest, which is luck:
 *       actual = expected with perfect play − cost of mistakes + luck.
 *     Priced with the live table's advisor (table/advisor.js), for this game's
 *     exact rules: 6 decks, S17, ENHC with full loss, DAS, no surrender. Each
 *     decision is valued against the full shoe less the cards in view, which is
 *     how the chart itself is built. Only rounds played since this was added
 *     carry the values; older rounds are counted and said to be missing.
 *
 * Read-only: nothing here touches the game. Pure functions, plus a running
 * total per session kept on the phone (so it covers the whole session even
 * when the round log on the phone has been trimmed). Also loaded by the
 * server (src/digest.js), which uses only the adding-up part.
 */
(function (root) {
  'use strict';

  var PRODUCTS = ['pairs', 'trilux', 'super'];
  var LABEL = { pairs: 'Pairs', trilux: 'Trilux', super: 'Trilux Super' };
  var SUIT = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C', S: 'S', H: 'H', D: 'D', C: 'C' };
  var ACTION = { Hit: 'H', Stand: 'S', Double: 'D', Split: 'P', H: 'H', S: 'S', D: 'D', P: 'P' };
  var LEDGER_KEY = 'bjfFiguresLedger';

  function num(v) { v = Number(v); return isFinite(v) ? v : 0; }
  function r2(v) { return Math.round(num(v) * 100) / 100; }
  function r6(v) { return Math.round(num(v) * 1e6) / 1e6; }

  /** An engine card ({r, s}) or its name ("K♣") as the advisor's code ("KC"). */
  function codeOf(card) {
    if (card && typeof card === 'object') return String(card.r) + (SUIT[card.s] || card.s);
    var s = String(card);
    return s.slice(0, -1) + (SUIT[s.slice(-1)] || s.slice(-1));
  }

  /* ------------------------------------------------------------ pricing --- */

  var baseCache = null;
  /** Perfect play on a full six-deck shoe, per unit staked: the main game's
   *  expectation and each side bet's. Worked out once. */
  function baseline(A) {
    if (baseCache) return baseCache;
    var shoe = A.newShoe(6);
    var side = A.sideBets(shoe);
    baseCache = { mainEdge: A.edge(shoe), side: { pairs: side.pairs, trilux: side.trilux, super: side.super } };
    return baseCache;
  }

  /** What a decision was worth against the chart's play, at this hand.
   *  Returns { evChosen, evChart, cost } — cost in money, positive when the
   *  chosen play was worse — or null when it cannot be priced. */
  function decisionValue(A, handCards, upCard, chosen, chart, bet, opts) {
    var c = ACTION[chosen], k = ACTION[chart];
    if (!c || !k || !(num(bet) > 0)) return null;
    var hand = handCards.map(codeOf), up = codeOf(upCard);
    var shoe = A.newShoe(6);
    hand.concat([up]).forEach(function (x) { A.removeCard(shoe, x); });
    var d = A.decide(shoe, hand, up, opts || {});
    if (!(c in d.evs) || !(k in d.evs)) return null;
    return { evChosen: r6(d.evs[c]), evChart: r6(d.evs[k]), cost: r2((d.evs[k] - d.evs[c]) * num(bet)) };
  }

  function sideStake(box, p) {
    var s = box.side && box.side[p];
    if (s && typeof s.stake === 'number') return num(s.stake);
    var w = box.wager || {};
    return num(w[p]);
  }

  /** What perfect play expects from a round's bets, before a card is dealt. */
  function roundExpectation(A, round) {
    var b = baseline(A), main = 0, side = { pairs: 0, trilux: 0, super: 0 };
    (round.boxes || []).forEach(function (box) {
      main += num(box.wager && box.wager.main) * b.mainEdge;
      PRODUCTS.forEach(function (p) { side[p] += sideStake(box, p) * b.side[p]; });
    });
    return { main: r6(main), pairs: r6(side.pairs), trilux: r6(side.trilux), super: r6(side.super) };
  }

  /* --------------------------------------------------------- adding up --- */

  function emptySide() { return { bets: 0, staked: 0, net: 0, hits: 0 }; }
  function empty() {
    return {
      v: 1, rounds: 0, firstRound: null, lastRound: null,
      exposure: {
        initialMain: { amount: 0, round: null },   // largest first main bet on a box
        hand: { amount: 0, round: null },          // largest single hand, doubled/split
        round: { amount: 0, round: null },         // most money out in one round
      },
      side: { pairs: emptySide(), trilux: emptySide(), super: emptySide() },
      books: { checked: 0, mismatched: 0, firstMismatch: null },
      skill: { rounds: 0, decisions: 0, priced: 0, mistakes: 0, pricedMistakes: 0, mistakesCost: 0,
               expectedMain: 0, expectedSide: 0, actualMain: 0, actualSide: 0 },
    };
  }

  function bump(slot, amount, round) {
    if (amount > slot.amount) { slot.amount = r2(amount); slot.round = round; }
  }

  /** Adds one round record (the round log's shape) to a running total. */
  function addRound(agg, r) {
    if (!r || !Array.isArray(r.boxes)) return agg;
    var n = num(r.round);
    agg.rounds += 1;
    if (agg.firstRound === null || n < agg.firstRound) agg.firstRound = n;
    if (agg.lastRound === null || n > agg.lastRound) agg.lastRound = n;

    var roundOut = 0, boxNet = 0, mainNet = 0, sideNet = 0;
    r.boxes.forEach(function (box) {
      bump(agg.exposure.initialMain, num(box.wager && box.wager.main), n);
      (box.hands || []).forEach(function (h) {
        bump(agg.exposure.hand, num(h.bet), n);
        roundOut += num(h.bet);
      });
      PRODUCTS.forEach(function (p) {
        var st = sideStake(box, p);
        if (!(st > 0)) return;
        roundOut += st;
        var s = agg.side[p], net = num(box.side && box.side[p] && box.side[p].net);
        s.bets += 1; s.staked = r2(s.staked + st); s.net = r2(s.net + net);
        if (net > 0) s.hits += 1;
      });
      boxNet += num(box.totalNet);
      mainNet += num(box.mainNet);
      sideNet += num(box.sideNet);
    });
    bump(agg.exposure.round, roundOut, n);

    // Books: what the bankroll moved by equals what the boxes made.
    if (typeof r.bankrollBefore === 'number' && typeof r.bankrollAfter === 'number') {
      agg.books.checked += 1;
      var moved = r.bankrollAfter - r.bankrollBefore;
      if (Math.abs(moved - boxNet) >= 0.005) {
        agg.books.mismatched += 1;
        if (agg.books.firstMismatch === null) agg.books.firstMismatch = n;
      }
    }

    // Skill and luck: only rounds that carry their expected values.
    if (r.expected && typeof r.expected.main === 'number') {
      var k = agg.skill;
      k.rounds += 1;
      k.expectedMain = r6(k.expectedMain + r.expected.main);
      k.expectedSide = r6(k.expectedSide + num(r.expected.pairs) + num(r.expected.trilux) + num(r.expected.super));
      k.actualMain = r2(k.actualMain + mainNet);
      k.actualSide = r2(k.actualSide + sideNet);
      r.boxes.forEach(function (box) {
        (box.decisions || []).forEach(function (d) {
          k.decisions += 1;
          var priced = typeof d.evCost === 'number';
          if (priced) k.priced += 1;
          if (d.correct === false) {
            k.mistakes += 1;
            if (priced) { k.pricedMistakes += 1; k.mistakesCost = r2(k.mistakesCost + d.evCost); }
          }
        });
      });
    }
    return agg;
  }

  function aggregate(rounds) {
    var agg = empty();
    (rounds || []).forEach(function (r) { addRound(agg, r); });
    return agg;
  }

  /** Two totals as one — sessions into a lifetime. */
  function merge(a, b) {
    if (!a) return b; if (!b) return a;
    var m = empty();
    m.rounds = a.rounds + b.rounds;
    m.firstRound = a.firstRound; m.lastRound = b.lastRound;
    ['initialMain', 'hand', 'round'].forEach(function (k) {
      var x = a.exposure[k], y = b.exposure[k];
      m.exposure[k] = y.amount > x.amount ? { amount: y.amount, round: y.round } : { amount: x.amount, round: x.round };
    });
    PRODUCTS.forEach(function (p) {
      var x = a.side[p], y = b.side[p];
      m.side[p] = { bets: x.bets + y.bets, staked: r2(x.staked + y.staked), net: r2(x.net + y.net), hits: x.hits + y.hits };
    });
    m.books = { checked: a.books.checked + b.books.checked, mismatched: a.books.mismatched + b.books.mismatched,
                firstMismatch: a.books.firstMismatch !== null ? a.books.firstMismatch : b.books.firstMismatch };
    Object.keys(m.skill).forEach(function (k) { m.skill[k] = r6(num(a.skill[k]) + num(b.skill[k])); });
    m.skill.actualMain = r2(m.skill.actualMain); m.skill.actualSide = r2(m.skill.actualSide);
    m.skill.mistakesCost = r2(m.skill.mistakesCost);
    return m;
  }

  /** The figures as reported: derived values filled in, money rounded. */
  function summary(agg) {
    var s = agg || empty();
    var side = {};
    PRODUCTS.forEach(function (p) {
      var x = s.side[p];
      side[p] = {
        label: LABEL[p], bets: x.bets, staked: r2(x.staked), returned: r2(x.staked + x.net), net: r2(x.net),
        return_pct: x.staked > 0 ? Math.round(((x.staked + x.net) / x.staked) * 1000) / 10 : null,
        roi_pct: x.staked > 0 ? Math.round((x.net / x.staked) * 1000) / 10 : null,
        hits: x.hits,
      };
    });
    var k = s.skill;
    var expectedMain = r2(k.expectedMain), expectedSide = r2(k.expectedSide);
    return {
      rounds: s.rounds, first_round: s.firstRound, last_round: s.lastRound,
      books: {
        verdict: s.books.checked === 0 ? 'NOT CHECKED' : (s.books.mismatched ? 'FAIL' : 'PASS'),
        rounds_checked: s.books.checked, rounds_not_adding_up: s.books.mismatched,
        first_round_not_adding_up: s.books.firstMismatch,
      },
      exposure: {
        largest_first_main_bet: s.exposure.initialMain,
        largest_single_hand: s.exposure.hand,
        largest_round_total: s.exposure.round,
      },
      side_bets: side,
      skill_and_luck: {
        rounds_covered: k.rounds,
        rounds_not_covered: s.rounds - k.rounds,
        decisions: k.decisions, mistakes: k.mistakes, mistakes_priced: k.pricedMistakes,
        mistakes_cost: r2(k.mistakesCost),
        main: {
          expected_with_perfect_play: expectedMain,
          cost_of_mistakes: r2(k.mistakesCost),
          luck: r2(k.actualMain - (expectedMain - k.mistakesCost)),
          actual: r2(k.actualMain),
        },
        side_bets: {
          expected: expectedSide,
          luck: r2(k.actualSide - expectedSide),
          actual: r2(k.actualSide),
        },
      },
    };
  }

  /* ---------------------------------------------------------- the phone --- */

  function store() { try { return root.localStorage; } catch (e) { return null; } }

  /** The running total for this session, or a fresh one for a new session. */
  function ledger(sessionId) {
    var ls = store(), l = null;
    try { l = ls ? JSON.parse(ls.getItem(LEDGER_KEY) || 'null') : null; } catch (e) { l = null; }
    if (!l || l.sessionId !== sessionId || !l.agg || l.agg.v !== 1) l = { sessionId: sessionId, agg: empty() };
    return l;
  }

  /** Adds a settled round to this session's running total (once per round). */
  function ledgerAdd(sessionId, round) {
    var l = ledger(sessionId);
    if (l.agg.lastRound !== null && num(round.round) <= l.agg.lastRound) return l;
    addRound(l.agg, round);
    var ls = store();
    try { if (ls) ls.setItem(LEDGER_KEY, JSON.stringify(l)); } catch (e) { /* quota: the next round retries */ }
    return l;
  }

  /* ------------------------------------------------------------ wording --- */

  function money(v) {
    var n = r2(v), sign = n < 0 ? '−' : (n > 0 ? '+' : '');
    return sign + '£' + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function plain(v) { return '£' + Math.abs(r2(v)).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

  /** Lines for the session report. `recon` is the session-level check worked
   *  out from the game's own totals (cloud.js); `rounds` is the session's
   *  round count, to say what the running total covers. */
  function reportLines(sum, recon, rounds) {
    var L = [];
    L.push('');
    L.push('Checked by the app');
    if (recon) {
      L.push('Books balance: ' + recon.verdict + ' — main ' + money(recon.mainPL) + ' + side bets '
        + money(recon.sidePLTotal) + ' = ' + money(recon.mainPlusSide) + ' against session '
        + money(recon.sessionPL) + (recon.verdict === 'PASS' ? '' : ' (difference ' + money(recon.differenceFromSessionPL) + ')'));
    }
    if (sum.rounds && sum.books.verdict !== 'NOT CHECKED') {
      L.push('Round by round: ' + sum.books.verdict + ' — ' + sum.books.rounds_checked + ' rounds checked'
        + (sum.books.rounds_not_adding_up ? ', ' + sum.books.rounds_not_adding_up + ' not adding up (first: round '
          + sum.books.first_round_not_adding_up + ')' : ', every one adds up'));
    }
    if (!sum.rounds) { L.push('(No rounds recorded on this phone for this session yet.)'); return L; }
    var cover = rounds && sum.rounds < rounds
      ? ' (rounds ' + sum.first_round + '–' + sum.last_round + ', the ' + sum.rounds + ' played on this phone)' : '';
    var e = sum.exposure;
    L.push('Largest first main bet: ' + plain(e.largest_first_main_bet.amount) + ' (round ' + e.largest_first_main_bet.round + ')' + cover);
    L.push('Largest single hand, doubled or split: ' + plain(e.largest_single_hand.amount) + ' (round ' + e.largest_single_hand.round + ')');
    L.push('Most out in one round, all boxes and side bets: ' + plain(e.largest_round_total.amount) + ' (round ' + e.largest_round_total.round + ')');
    PRODUCTS.forEach(function (p) {
      var x = sum.side_bets[p];
      if (!x.bets) return;
      L.push(x.label + ': ' + x.bets + ' bets, staked ' + plain(x.staked) + ', returned ' + plain(x.returned)
        + ', net ' + money(x.net) + ' (' + x.return_pct + '% returned), ' + x.hits + ' hit' + (x.hits === 1 ? '' : 's'));
    });
    var k = sum.skill_and_luck;
    if (k.rounds_covered) {
      L.push('Skill and luck, main game (' + k.rounds_covered + ' rounds; expected values for these rules):');
      L.push('  Expected with perfect play: ' + money(k.main.expected_with_perfect_play));
      L.push('  Cost of mistakes: ' + money(-k.main.cost_of_mistakes) + ' (' + k.mistakes_priced + ' of '
        + k.mistakes + ' mistakes priced)');
      L.push('  Luck: ' + money(k.main.luck));
      L.push('  Actual: ' + money(k.main.actual));
      if (sum.side_bets.pairs.bets || sum.side_bets.trilux.bets || sum.side_bets.super.bets) {
        L.push('Side bets: expected ' + money(k.side_bets.expected) + ', luck ' + money(k.side_bets.luck)
          + ', actual ' + money(k.side_bets.actual));
      }
      if (k.rounds_not_covered) L.push('  (' + k.rounds_not_covered + ' earlier rounds were played before these values were recorded.)');
    } else {
      L.push('Skill and luck: counted from the next round played.');
    }
    return L;
  }

  root.BJFFigures = {
    codeOf: codeOf, baseline: baseline, decisionValue: decisionValue, roundExpectation: roundExpectation,
    empty: empty, addRound: addRound, aggregate: aggregate, merge: merge, summary: summary,
    ledger: ledger, ledgerAdd: ledgerAdd, reportLines: reportLines, money: money,
  };
})(typeof window !== 'undefined' ? window : globalThis);
