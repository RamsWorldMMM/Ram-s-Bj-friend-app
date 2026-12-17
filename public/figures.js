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

  /* ---------------------------------------------------------- situations --- */

  var VALUE = { A: 11, K: 10, Q: 10, J: 10 };
  function rankOfName(n) { return String(n).slice(0, -1); }
  /** "Hard 16", "Soft 18", "Pair 8s" from the cards as decided on. */
  function handLabel(cards) {
    var rs = (cards || []).map(rankOfName);
    if (rs.length === 2 && rs[0] === rs[1]) return 'Pair ' + rs[0] + 's';
    var t = 0, aces = 0;
    rs.forEach(function (r) { t += VALUE[r] || Number(r) || 0; if (r === 'A') aces += 1; });
    while (t > 21 && aces) { t -= 10; aces -= 1; }
    return (aces ? 'Soft ' : 'Hard ') + t;
  }
  function upLabel(card) {
    var r = rankOfName(card);
    return r === 'K' || r === 'Q' || r === 'J' ? '10' : r;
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

  /** Each side bet's value per unit for the shoe as it was at the deal (the
   *  cards left in it, by code), worked out after the round so the deal never
   *  waits. Null when the shoe is not known. */
  function sideValueAtDeal(A, counts) {
    if (!counts) return null;
    var shoe = A.newShoe(6), left = 0;
    A.CODES.forEach(function (c) { shoe.counts[c] = Number(counts[c]) || 0; left += shoe.counts[c]; });
    shoe.seen = 312 - left;
    if (left < 10) return null;
    var v = A.sideBets(shoe);
    return { pairs: r6(v.pairs), trilux: r6(v.trilux), super: r6(v.super) };
  }

  /* --------------------------------------------------------- adding up --- */

  function emptySide() {
    return { bets: 0, staked: 0, net: 0, hits: 0,
             // rounds that recorded what perfect play expects (16 Dec on)
             stakedCovered: 0, netCovered: 0, expected: 0,
             // rounds whose shoe at the deal is known (17 Dec on)
             checkedAtDeal: 0, worthIt: 0, stakedWorthIt: 0, stakedNotWorth: 0, expectedAtDeal: 0 };
  }
  function empty() {
    return {
      v: 2, rounds: 0, firstRound: null, lastRound: null,
      exposure: {
        initialMain: { amount: 0, round: null },   // largest first main bet on a box
        hand: { amount: 0, round: null },          // largest single hand, doubled/split
        round: { amount: 0, round: null },         // most money out in one round
      },
      side: { pairs: emptySide(), trilux: emptySide(), super: emptySide() },
      books: { checked: 0, mismatched: 0, firstMismatch: null },
      // "Hard 16 v 10" -> { n, wrong, cost, correct, chose: { Stand: 3 } }
      situations: {},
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
    upgrade(agg);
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
        if (r.expected && typeof r.expected[p] === 'number') {
          s.stakedCovered = r2(s.stakedCovered + st); s.netCovered = r2(s.netCovered + net);
        }
        var atDeal = r.sideEvAtDeal && r.sideEvAtDeal[p];
        if (typeof atDeal === 'number') {
          s.checkedAtDeal += 1;
          s.expectedAtDeal = r6(s.expectedAtDeal + st * atDeal);
          if (atDeal > 0) { s.worthIt += 1; s.stakedWorthIt = r2(s.stakedWorthIt + st); }
          else s.stakedNotWorth = r2(s.stakedNotWorth + st);
        }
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
    if (r.expected) PRODUCTS.forEach(function (p) {
      if (typeof r.expected[p] === 'number') agg.side[p].expected = r6(agg.side[p].expected + r.expected[p]);
    });

    // Every decision by situation: how often it comes up, how often it is
    // wrong, and what the wrong ones gave up.
    r.boxes.forEach(function (box) {
      (box.decisions || []).forEach(function (d) {
        if (!d.hand || !d.dealerFirst) return;
        var key = handLabel(d.hand) + ' v ' + upLabel(d.dealerFirst);
        var x = agg.situations[key] || (agg.situations[key] = { n: 0, wrong: 0, cost: 0, priced: 0, correct: d.recommended, chose: {} });
        x.n += 1;
        if (d.correct === false) {
          x.wrong += 1;
          x.chose[d.chosen] = (x.chose[d.chosen] || 0) + 1;
          if (typeof d.evCost === 'number') { x.priced += 1; x.cost = r2(x.cost + d.evCost); }
        }
      });
    });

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

  /** A running total from before 17 Dec (v1) gains the newer fields in place,
   *  so a session in progress keeps what it has counted. */
  function upgrade(agg) {
    if (!agg || agg.v === 2) return agg;
    agg.situations = agg.situations || {};
    PRODUCTS.forEach(function (p) { agg.side[p] = Object.assign(emptySide(), agg.side[p] || {}); });
    agg.v = 2;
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
      var x = a.side[p] || emptySide(), y = b.side[p] || emptySide(), z = emptySide();
      Object.keys(z).forEach(function (k) { z[k] = r6(num(x[k]) + num(y[k])); });
      ['staked', 'net', 'stakedCovered', 'netCovered', 'stakedWorthIt', 'stakedNotWorth'].forEach(function (k) { z[k] = r2(z[k]); });
      m.side[p] = z;
    });
    [a.situations || {}, b.situations || {}].forEach(function (src) {
      Object.keys(src).forEach(function (key) {
        var x = src[key], y = m.situations[key] || (m.situations[key] = { n: 0, wrong: 0, cost: 0, priced: 0, correct: x.correct, chose: {} });
        y.n += x.n; y.wrong += x.wrong; y.priced += x.priced || 0; y.cost = r2(y.cost + x.cost);
        Object.keys(x.chose || {}).forEach(function (c) { y.chose[c] = (y.chose[c] || 0) + x.chose[c]; });
      });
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
    var s = upgrade(agg) || empty();
    var side = {};
    PRODUCTS.forEach(function (p) {
      var x = Object.assign(emptySide(), s.side[p]);
      var edge = x.stakedCovered > 0 ? (x.expected / x.stakedCovered) * 100 : null;   // % of stake, negative = loss
      var lossPer100 = edge === null ? null : Math.round(-edge * 100) / 100;
      var luck = x.stakedCovered > 0 ? r2(x.netCovered - x.expected) : null;
      var verdict = null;
      if (x.bets && edge !== null) {
        if (edge < 0) {
          verdict = 'Do not raise it for profit: on average every £100 more on ' + LABEL[p] + ' loses £'
            + lossPer100.toFixed(2) + '.'
            + (luck !== null ? ' Your result so far is ' + money(luck) + ' against what was expected, which is luck, not a sign it pays.' : '')
            + (x.checkedAtDeal ? ' The cards left in the shoe made it worth betting in ' + x.worthIt + ' of '
              + x.checkedAtDeal + ' rounds you bet it' + (x.worthIt ? '; raising it is only worth it in rounds like those.' : '.') : '');
        } else {
          verdict = LABEL[p] + ' has had a positive expectation on these shoes (' + edge.toFixed(2) + '% of stake).';
        }
      }
      side[p] = {
        label: LABEL[p], bets: x.bets, staked: r2(x.staked), returned: r2(x.staked + x.net), net: r2(x.net),
        return_pct: x.staked > 0 ? Math.round(((x.staked + x.net) / x.staked) * 1000) / 10 : null,
        roi_pct: x.staked > 0 ? Math.round((x.net / x.staked) * 1000) / 10 : null,
        hits: x.hits,
        // From the strategy engine, for the rounds that recorded it.
        expected: x.stakedCovered > 0 ? r2(x.expected) : null,
        edge_pct: edge === null ? null : Math.round(edge * 100) / 100,
        loss_per_extra_100: lossPer100,
        luck: luck,
        rounds_checked_at_deal: x.checkedAtDeal, worth_it_rounds: x.worthIt,
        staked_when_worth_it: r2(x.stakedWorthIt), staked_when_not_worth_it: r2(x.stakedNotWorth),
        verdict: verdict,
      };
    });

    // Where the mistakes are: the situations that cost the most, and the ones
    // most often wrong (seen at least three times).
    var sits = Object.keys(s.situations || {}).map(function (key) {
      var x = s.situations[key];
      var usual = Object.keys(x.chose).sort(function (a, b) { return x.chose[b] - x.chose[a]; })[0] || null;
      return { situation: key, correct_play: x.correct, decisions: x.n, wrong: x.wrong,
               wrong_pct: x.n ? Math.round((x.wrong / x.n) * 1000) / 10 : 0, usually_chose: usual,
               expected_cost: r2(x.cost), priced: x.priced };
    });
    var leaks = sits.filter(function (x) { return x.wrong; })
      .sort(function (a, b) { return b.expected_cost - a.expected_cost || b.wrong - a.wrong; }).slice(0, 8);
    var oftenWrong = sits.filter(function (x) { return x.wrong && x.decisions >= 3; })
      .sort(function (a, b) { return b.wrong_pct - a.wrong_pct || b.wrong - a.wrong; }).slice(0, 5);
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
      leaks: leaks,
      most_often_wrong: oftenWrong,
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

  /* ---------------------------------------------------------- behaviour --- */

  /* What his play says about him, measured, for the quick coach: tiredness
     (accuracy early, middle, late), chasing (the main bet after a loss and after
     a win), side bets raised straight after they hit, pace, and whether his
     mistakes lean too cautious (a weaker play than the chart's: stand for hit,
     hit for double) or too aggressive. From the rounds given, in order. */
  var BOLD = { Stand: 0, Hit: 1, Double: 2, Split: 2 };
  function behaviour(rounds) {
    var rs = (rounds || []).filter(function (r) { return r && Array.isArray(r.boxes); })
      .slice().sort(function (a, b) { return num(a.round) - num(b.round); });
    if (!rs.length) return null;
    var out = { rounds: rs.length, first_round: rs[0].round, last_round: rs[rs.length - 1].round };
    var t0 = num(rs[0].ts), t1 = num(rs[rs.length - 1].ts);
    if (t0 && t1 > t0) {
      out.minutes = Math.round((t1 - t0) / 60000);
      out.rounds_per_hour = Math.round(rs.length / ((t1 - t0) / 3600000));
    }
    var parts = [[], [], []];
    rs.forEach(function (r, i) { parts[Math.min(2, Math.floor((i * 3) / rs.length))].push(r); });
    out.accuracy_early_middle_late = parts.map(function (p) {
      var n = 0, c = 0;
      p.forEach(function (r) { r.boxes.forEach(function (bx) { (bx.decisions || []).forEach(function (d) { n += 1; if (d.correct) c += 1; }); }); });
      return n ? Math.round((c / n) * 1000) / 10 : null;
    });
    var mainOf = function (r) { return r.boxes.reduce(function (t, bx) { return t + num(bx.wager && bx.wager.main); }, 0); };
    var sideOf = function (r, p) { return r.boxes.reduce(function (t, bx) { return t + sideStake(bx, p); }, 0); };
    var hitOn = function (r, p) { return r.boxes.some(function (bx) { return num(bx.side && bx.side[p] && bx.side[p].net) > 0; }); };
    var after = { loss: { raised: 0, same: 0, lowered: 0 }, win: { raised: 0, same: 0, lowered: 0 } };
    var sideRaisedAfterHit = 0, sideHits = 0;
    for (var i = 0; i + 1 < rs.length; i += 1) {
      var r = rs[i], nx = rs[i + 1];
      if (num(nx.round) !== num(r.round) + 1) continue;
      var k = num(r.net) < 0 ? 'loss' : num(r.net) > 0 ? 'win' : null;
      if (k) {
        var a = mainOf(r), b = mainOf(nx);
        after[k][b > a ? 'raised' : b < a ? 'lowered' : 'same'] += 1;
      }
      PRODUCTS.forEach(function (p) {
        if (!hitOn(r, p)) return;
        sideHits += 1;
        if (sideOf(nx, p) > sideOf(r, p)) sideRaisedAfterHit += 1;
      });
    }
    out.main_bet_after_a_loss = after.loss;
    out.main_bet_after_a_win = after.win;
    out.side_bet_hits_followed = sideHits;
    out.side_bets_raised_straight_after_a_hit = sideRaisedAfterHit;
    var cautious = 0, aggressive = 0;
    rs.forEach(function (r) {
      r.boxes.forEach(function (bx) {
        (bx.decisions || []).forEach(function (d) {
          if (d.correct !== false || !(d.chosen in BOLD) || !(d.recommended in BOLD)) return;
          if (BOLD[d.chosen] < BOLD[d.recommended]) cautious += 1;
          else if (BOLD[d.chosen] > BOLD[d.recommended]) aggressive += 1;
        });
      });
    });
    out.mistakes_too_cautious = cautious;
    out.mistakes_too_aggressive = aggressive;
    return out;
  }

  /* ---------------------------------------------------------- the phone --- */

  function store() { try { return root.localStorage; } catch (e) { return null; } }

  /** The running total for this session, or a fresh one for a new session. */
  function ledger(sessionId) {
    var ls = store(), l = null;
    try { l = ls ? JSON.parse(ls.getItem(LEDGER_KEY) || 'null') : null; } catch (e) { l = null; }
    if (l && l.agg && l.agg.v === 1) upgrade(l.agg);
    if (!l || l.sessionId !== sessionId || !l.agg || l.agg.v !== 2) l = { sessionId: sessionId, agg: empty() };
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
  function reportLines(sum, recon, rounds, title) {
    var L = [];
    L.push('');
    L.push(title || 'Checked by the app');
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
    if (!sum.rounds) { L.push('(No rounds recorded for this yet.)'); return L; }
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
    if (sum.leaks && sum.leaks.length) {
      L.push('Where the mistakes are (most costly first):');
      sum.leaks.slice(0, 3).forEach(function (x) {
        L.push('  ' + x.situation + ': ' + (x.usually_chose || 'other') + ' instead of ' + x.correct_play + ' — '
          + x.wrong + ' of ' + x.decisions + ' wrong' + (x.priced ? ', cost ' + money(-x.expected_cost) + ' on average' : ''));
      });
    }
    var raiseLines = PRODUCTS.map(function (p) { return sum.side_bets[p]; }).filter(function (x) { return x.bets && x.verdict; });
    if (raiseLines.length) {
      L.push('Side bets — should you raise them?');
      raiseLines.forEach(function (x) { L.push('  ' + x.label + ': ' + x.verdict); });
    }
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
    sideValueAtDeal: sideValueAtDeal, handLabel: handLabel, behaviour: behaviour,
    empty: empty, addRound: addRound, aggregate: aggregate, merge: merge, summary: summary,
    ledger: ledger, ledgerAdd: ledgerAdd, reportLines: reportLines, money: money,
  };
})(typeof window !== 'undefined' ? window : globalThis);
