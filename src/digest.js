/* Compact, model-readable summaries of stored play.
 *
 * These exist because ChatGPT reads Ram's GitHub repository but will not read a
 * 3.6 MB CSV — it skims it or refuses. Forty-odd KB of well-shaped summary it
 * reads completely and can reason over, so the small files are the better input
 * rather than a compromise.
 *
 * Written for a model, not for a database:
 *   · flat objects, no nesting to unpick
 *   · every figure already computed, so nothing has to be derived
 *   · units and meaning stated in the file itself
 *   · the awkward truths (shoes that were cut short, sessions with no detail)
 *     stated plainly rather than left to be inferred
 */

import { rowsForSession, roundsOf, hasRoundLog } from './export.js';
// The figures the app checks itself (books, exposure, side bets per product,
// skill and luck): the same code the phone runs, so both say the same thing.
import '../public/figures.js';

const FIG = globalThis.BJFFigures;

/** The session's books from the game's own totals: main + side bets must equal
 *  what the bankroll moved (top-ups excluded), and the boxes must add up to the
 *  main game. The same check as the phone's (cloud.js reconciliationNow). */
function booksFromState(st) {
  const main = Number(st.mainPL) || 0;
  const side = (Number(st.pairsPL) || 0) + (Number(st.triluxPL) || 0) + (Number(st.superPL) || 0);
  const session = (Number(st.bankroll) || 0) - (Number(st.start) || 0);
  const boxes = Object.values(st.boxStats || {}).reduce((n, b) => n + (Number(b.mainPL) || 0), 0);
  const delta = round2(main + side - session), boxDelta = round2(boxes - main);
  return {
    verdict: Math.abs(delta) < 0.005 && Math.abs(boxDelta) < 0.005 ? 'PASS' : 'FAIL',
    main_pl: round2(main), side_pl: round2(side), main_plus_side: round2(main + side),
    session_pl: round2(session), difference: delta, boxes_minus_main: boxDelta,
  };
}


const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
// One decimal place, except that a share short of the whole never reads 100:
// 2,661 of 2,662 is 99.96, which one decimal rounds up to 100.0. Precision is
// added only until it stops rounding up, as cloud.js does for the screen.
const pct = (part, whole) => {
  if (!(whole > 0)) return null;
  const p = (part / whole) * 100;
  let v = Math.round(p * 10) / 10;
  for (let f = 100; v >= 100 && part < whole && f <= 1e6; f *= 10) v = Math.round(p * f) / f;
  return v >= 100 && part < whole ? 99.999999 : v;
};

/** One record per session: the shape a trend question needs. */
function sessionRows(sessions) {
  return sessions.map((s) => {
    const decisions = Number(s.decisions) || 0;
    const correct = Number(s.correct) || 0;
    const sidePL = round2((Number(s.pairs_pl) || 0) + (Number(s.trilux_pl) || 0)
      + (Number(s.super_pl) || 0));
    return {
      session_id: s.id,
      started_at: s.started_at,
      updated_at: s.updated_at,
      app_version: s.app_version || null,
      rules_profile: s.rules_profile || null,
      rounds: Number(s.rounds) || 0,
      decisions,
      correct,
      mistakes: Number(s.mistakes_count) || 0,
      accuracy_pct: pct(correct, decisions),
      start_bankroll: round2(s.start_bankroll),
      end_bankroll: round2(s.bankroll),
      session_pl: round2((Number(s.bankroll) || 0) - (Number(s.start_bankroll) || 0)),
      main_pl: round2(s.main_pl),
      pairs_pl: round2(s.pairs_pl),
      trilux_pl: round2(s.trilux_pl),
      super_pl: round2(s.super_pl),
      side_pl: sidePL,
      max_drawdown: round2(s.max_drawdown),
      total_main_staked: round2(s.total_main_staked),
      total_side_staked: round2(s.total_side_staked),
      // Lean rows carry a flag instead of the blob; full rows carry the blob.
      has_round_detail: hasRoundLog(s) || Boolean(s.has_round_log),
    };
  }).sort((a, b) => String(a.started_at || '').localeCompare(String(b.started_at || '')));
}

/** Lifetime totals, so the commonest questions need no arithmetic at all. */
function lifetime(rows) {
  const sum = (k) => round2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
  const decisions = rows.reduce((a, r) => a + r.decisions, 0);
  const correct = rows.reduce((a, r) => a + r.correct, 0);
  const mainStaked = sum('total_main_staked');
  const sideStaked = sum('total_side_staked');
  return {
    sessions: rows.length,
    rounds: rows.reduce((a, r) => a + r.rounds, 0),
    decisions,
    correct,
    mistakes: rows.reduce((a, r) => a + r.mistakes, 0),
    accuracy_pct: pct(correct, decisions),
    main_pl: sum('main_pl'),
    pairs_pl: sum('pairs_pl'),
    trilux_pl: sum('trilux_pl'),
    super_pl: sum('super_pl'),
    side_pl: sum('side_pl'),
    total_pl: round2(sum('main_pl') + sum('side_pl')),
    total_main_staked: mainStaked,
    total_side_staked: sideStaked,
    main_roi_pct: mainStaked > 0 ? Math.round((sum('main_pl') / mainStaked) * 1000) / 10 : null,
    side_roi_pct: sideStaked > 0 ? Math.round((sum('side_pl') / sideStaked) * 1000) / 10 : null,
    worst_drawdown: rows.reduce((a, r) => Math.max(a, Number(r.max_drawdown) || 0), 0),
  };
}

/* Describe a hand the way basic strategy does, so mistakes group into patterns.
 * Grouping on the literal cards is useless: "4♣ 10♥" and "4♠ 10♦" are the same
 * decision, and every group ends up with a count of one. */
const RANK_VALUE = { A: 11, K: 10, Q: 10, J: 10, 10: 10 };

function describeHand(cardText) {
  const cards = String(cardText).trim().split(/\s+/)
    .map((c) => c.replace(/[^0-9AKQJ]/gi, '').toUpperCase())
    .filter(Boolean);
  if (!cards.length) return null;
  if (cards.length === 2 && cards[0] === cards[1]) {
    return `Pair of ${cards[0] === 'A' ? 'Aces' : cards[0] + 's'}`;
  }
  let total = 0, aces = 0;
  cards.forEach((r) => {
    const v = RANK_VALUE[r] ?? Number(r);
    if (!isFinite(v)) return;
    if (r === 'A') aces += 1;
    total += v;
  });
  while (total > 21 && aces > 0) { total -= 10; aces -= 1; }
  return `${aces > 0 ? 'Soft' : 'Hard'} ${total}`;
}

/** Ten-value cards play identically, so they are one column on the chart. */
function describeUpcard(card) {
  const r = String(card).replace(/[^0-9AKQJ]/gi, '').toUpperCase();
  return (r === 'K' || r === 'Q' || r === 'J') ? '10' : r;
}

/** Mistakes grouped by the situation, which is what makes a pattern visible. */
function mistakePatterns(allRows) {
  return mistakePatternsFrom(allRows
    .filter((r) => r.decisions && r.decisions_incorrect)
    .map((r) => r.decisions));
}

/** From the decision strings themselves, which is what a fragment keeps. */
function mistakePatternsFrom(decisionStrings) {
  const byCell = new Map();
  for (const line of decisionStrings) {
    String(line).split(' | ').forEach((entry) => {
      const m = entry.match(/^(.+?)\s+vs\s+(\S+):\s+(\S+)\s+\[should\s+([^\]]+)\]$/);
      if (!m) return;                         // graded correct, or an unknown shape
      const hand = describeHand(m[1]);
      const up = describeUpcard(m[2]);
      if (!hand) return;
      const key = `${hand}|${up}|${m[3]}|${m[4]}`;
      const hit = byCell.get(key) || {
        hand, dealer_card: up, chose: m[3], correct_play: m[4], times: 0,
      };
      hit.times += 1;
      byCell.set(key, hit);
    });
  }
  return [...byCell.values()]
    .sort((a, b) => b.times - a.times)
    .slice(0, 60);                            // the tail is noise, not a pattern
}

/**
 * One record per shoe. The shoe_end marker is the point of this file: without
 * it a shoe cut short by the player quitting looks identical to one played to
 * the cut card, and treating the two alike has already produced one false
 * analytical result.
 */
function shoeRows(sessions) {
  return sessions.flatMap((s) => shoeRowsFor(s, roundsOf(s)));
}

/* One session's shoe rows, from rounds already in hand — so the fragment
 * builder can reuse it without parsing the log a second time. */
function shoeRowsFor(s, rounds) {
  const out = [];
  {
    if (!rounds.length) return out;

    const shoes = new Map();
    rounds.forEach((r) => {
      const n = Number(r.shoeNumber) || 1;
      const cur = shoes.get(n) || {
        session_id: s.id, started_at: s.started_at, shoe: n,
        rounds: 0, decisions: 0, mistakes: 0,
        main_net: 0, pairs_net: 0, trilux_net: 0, super_net: 0,
        played_to_cut_card: false, first_round: r.round, last_round: r.round,
        cards_left_at_end: null,
      };
      cur.rounds += 1;
      cur.last_round = r.round;
      cur.cards_left_at_end = r.cardsRemaining ?? cur.cards_left_at_end;
      if (r.shoeEnd === 'reshuffle') cur.played_to_cut_card = true;

      (r.boxes || []).forEach((box) => {
        const side = box.side || {};
        cur.main_net += Number(box.mainNet) || 0;
        cur.pairs_net += Number(side.pairs?.net) || 0;
        cur.trilux_net += Number(side.trilux?.net) || 0;
        cur.super_net += Number(side.super?.net) || 0;
        const decs = box.decisions || [];
        cur.decisions += decs.length;
        cur.mistakes += decs.filter((d) => !d.correct).length;
      });
      shoes.set(n, cur);
    });

    for (const v of shoes.values()) {
      v.main_net = round2(v.main_net);
      v.pairs_net = round2(v.pairs_net);
      v.trilux_net = round2(v.trilux_net);
      v.super_net = round2(v.super_net);
      v.side_net = round2(v.pairs_net + v.trilux_net + v.super_net);
      v.accuracy_pct = pct(v.decisions - v.mistakes, v.decisions);
      out.push(v);
    }
  }
  return out;
}

/** The two files, ready to write. */
export function buildDigests(sessions, meta = {}) {
  const rows = sessionRows(sessions);
  const detail = sessions.filter(hasRoundLog);
  const allRows = detail.flatMap((s) => rowsForSession(s));
  const shoes = shoeRows(sessions);
  const cut = shoes.filter((s) => s.played_to_cut_card).length;

  const summary = {
    what_this_is: 'Every blackjack session recorded by Ram\'s BJ Friend, summarised '
      + 'one row per session. Money is pounds. accuracy_pct is correct decisions as a '
      + 'percentage of decisions graded against basic strategy.',
    generated_at: meta.generatedAt || null,
    app_version: meta.appVersion || null,
    rules: sessions[0]?.rules_profile
      || '6 decks / dealer stands soft 17 / European No Hole Card, full loss on '
         + 'splits and doubles / double on any two / double after split',
    read_this_first: [
      'A top-up of the bankroll is capital, not winnings: session_pl already '
        + 'excludes deposits, so it stays a true profit-and-loss figure.',
      `${rows.filter((r) => !r.has_round_detail).length} of ${rows.length} session(s) `
        + 'have no per-round detail and appear in totals only.',
      'Side bets are decided the moment the cards are dealt, before any player '
        + 'decision, so they cannot be affected by how a hand was played.',
    ],
    lifetime: lifetime(rows),
    sessions: rows,
  };

  const shoeFile = {
    what_this_is: 'One row per shoe. A shoe is the 6-deck pack; it is reshuffled '
      + 'when the cut card is reached, roughly every 22 to 28 rounds.',
    generated_at: meta.generatedAt || null,
    read_this_first: [
      'played_to_cut_card tells you whether the shoe finished. false means the '
        + 'player stopped part-way through it, so that shoe is a fragment and is '
        + 'NOT comparable with a complete one. Mistakes are far denser in '
        + 'fragments, and treating the two alike has already produced one false '
        + 'result.',
      `${cut} of ${shoes.length} shoes here were played to the cut card.`,
      'Money figures are the net for that shoe in pounds.',
    ],
    shoes,
  };

  return {
    summary,
    shoes: shoeFile,
    mistakes: {
      what_this_is: 'Recurring strategy errors, grouped by the exact situation and '
        + 'ordered by how often each happened. hand is the player\'s cards, '
        + 'dealer_card is the up-card, chose is what was played and correct_play is '
        + 'what basic strategy says for these rules.',
      generated_at: meta.generatedAt || null,
      patterns: mistakePatterns(allRows),
    },
  };
}

/* ---------------------------------------------------------------- staking ---
 * Answers one question: did varying the side-bet stakes improve P/L or control
 * drawdown, against the same cards played flat?
 *
 * The counterfactual needs no replay engine. A side bet is settled from the
 * dealt cards alone — before any player decision, and without reference to what
 * was staked — so net = stake x mult, and re-staking the same cards is
 * arithmetic rather than simulation. That makes the comparison exact.
 *
 * The permutation test is the part that stops a false finding. Splitting ROI by
 * "after raising" versus "after lowering" produces dramatic-looking gaps out of
 * pure noise, because a 270-to-1 payout lets one card decide a column. Keeping
 * every stake and every outcome but shuffling which met which says how often
 * chance alone produces a gap this size.
 */

/* Must match sideSettlement() in index.html. Names are unique within a product;
 * 'Straight flush' and 'Three of a kind' pay differently in Trilux and Super,
 * which is why the table is keyed by product and never shared. */
const SIDE_MULT = {
  pairs: { 'No pair': 0, 'Perfect pair': 30, 'Colour pair': 10, 'Mixed pair': 5 },
  trilux: { 'No qualifying hand': 0, 'Mini Royal': 100, 'Straight flush': 35,
            'Three of a kind': 30, Straight: 10, Flush: 5 },
  super: { 'No qualifying hand': 0, 'Suited trips': 270, 'Straight flush': 180,
           'Three of a kind': 90 },
};
const SIDE_LABEL = { pairs: 'Pairs', trilux: 'Trilux', super: 'Trilux Super' };

/** Every placed side bet, in play order, as {product, stake, mult, box}.
 *  Rounds captured before stake was stored still resolve: a losing bet gives
 *  stake = -net, and a winning one divides net by the multiplier its name names. */
function sideBets(sessions) {
  const out = [];
  for (const s of sessions) {
    const rounds = roundsOf(s);
    rounds.slice().sort((a, b) => (a.round || 0) - (b.round || 0)).forEach((r) => {
      (r.boxes || []).forEach((box) => {
        const side = box.side || {};
        Object.keys(SIDE_MULT).forEach((p) => {
          const b = side[p];
          if (!b || !b.name || b.name === 'Not played') return;
          const mult = typeof b.mult === 'number' ? b.mult : SIDE_MULT[p][b.name];
          if (mult === undefined) return;                 // unrecognised outcome
          const net = Number(b.net) || 0;
          const stake = typeof b.stake === 'number' && b.stake > 0
            ? b.stake
            : (mult === 0 ? -net : net / mult);
          if (!(stake > 0)) return;
          out.push({ p, stake, mult, box: box.number, shoe: r.shoeNumber, round: r.round });
        });
      });
    });
  }
  return out;
}

/** Final P/L and worst peak-to-trough fall, staking each bet by `stakeOf`. */
function runCurve(bets, stakeOf) {
  let cum = 0, peak = 0, dd = 0, low = 0;
  for (const b of bets) {
    const x = stakeOf(b.stake);
    cum += b.mult ? x * b.mult : -x;
    if (cum > peak) peak = cum;
    if (peak - cum > dd) dd = peak - cum;
    if (cum < low) low = cum;
  }
  return { pl: round2(cum), max_drawdown: round2(dd), worst_point: round2(low) };
}

/** How often chance alone produces a gap this large.
 *
 * This was 2,000 shuffles per product — 52 million multiplications across the
 * three, 351ms of the Worker's CPU, and the single reason /api/digests began
 * answering 503 as Ram's history grew. It does not need simulating.
 *
 * Pairing stakes with outcomes at random is sampling without replacement, and
 * the statistic T = sum(stake_i x payoff_pi(i)) has a known mean and variance
 * under that null:
 *
 *   E[T]   = n * mean(a) * mean(b)
 *   Var[T] = SS(a) * SS(b) / (n - 1)
 *
 * where SS is the sum of squared deviations. With thousands of bets per product
 * the distribution is near enough normal to read a p-value straight off, and it
 * costs one pass instead of two thousand.
 *
 * It is an approximation where the simulation was exact, which matters only if
 * a result sits near the threshold. The figures it reports are nowhere near it.
 */
function normalTwoSided(z) {
  // Abramowitz & Stegun 7.1.26 for erf; plenty for a p-value quoted to 2dp.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t
    - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return Math.max(0, Math.min(1, 1 - y));   // erf(x) = y, so 2*(1-Phi(|z|)) = 1-y
}

function permutationP(bets) {
  const n = bets.length;
  if (n < 2) return { p: null, method: 'too few bets' };
  const a = bets.map((b) => b.stake);
  const b = bets.map((x) => (x.mult ? x.mult : -1));   // payoff per pound staked
  const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  const ma = mean(a), mb = mean(b);
  const ss = (v, m) => v.reduce((acc, x) => acc + (x - m) * (x - m), 0);
  const variance = (ss(a, ma) * ss(b, mb)) / (n - 1);
  const actual = bets.reduce((acc, x) => acc + (x.mult ? x.stake * x.mult : -x.stake), 0);
  const expected = n * ma * mb;
  if (!(variance > 0)) return { p: null, method: 'no variation to test' };
  const z = (actual - expected) / Math.sqrt(variance);
  return {
    p: Math.round(normalTwoSided(z) * 1000) / 1000,
    z: Math.round(z * 100) / 100,
    null_mean: round2(expected),
    null_sd: round2(Math.sqrt(variance)),
    method: 'exact permutation moments, normal approximation',
  };
}

function stakingForProduct(bets, key) {
  const mine = bets.filter((b) => b.p === key);
  if (!mine.length) return null;
  const staked = mine.reduce((a, b) => a + b.stake, 0);
  const avg = staked / mine.length;
  const actual = runCurve(mine, (s) => s);
  const flat = runCurve(mine, () => avg);

  // Stake movement is only meaningful against this player's previous bet on the
  // same box; boxes are staked independently.
  const byBox = new Map();
  mine.forEach((b) => {
    const k = String(b.box);
    if (!byBox.has(k)) byBox.set(k, []);
    byBox.get(k).push(b);
  });
  const dir = { raised: [], held: [], lowered: [] };
  const moves = { up: [], down: [] };
  byBox.forEach((list) => {
    for (let i = 1; i < list.length; i += 1) {
      const d = list[i].stake - list[i - 1].stake;
      if (d > 0) { dir.raised.push(list[i]); moves.up.push(d); }
      else if (d < 0) { dir.lowered.push(list[i]); moves.down.push(-d); }
      else dir.held.push(list[i]);
    }
  });
  const roiOf = (list) => {
    if (!list.length) return null;
    const st = list.reduce((a, b) => a + b.stake, 0);
    const nt = list.reduce((a, b) => a + (b.mult ? b.stake * b.mult : -b.stake), 0);
    return { bets: list.length, staked: round2(st), net: round2(nt), roi_pct: pct(nt, st) };
  };
  const mean = (a) => (a.length ? round2(a.reduce((x, y) => x + y, 0) / a.length) : 0);
  const wins = mine.filter((b) => b.mult);
  const winAmounts = wins.map((b) => b.stake * b.mult).sort((a, b) => b - a);
  const grossWon = winAmounts.reduce((a, b) => a + b, 0);

  return {
    product: SIDE_LABEL[key],
    bets_placed: mine.length,
    total_staked: round2(staked),
    total_returned: round2(grossWon + mine.filter((b) => b.mult).reduce((a, b) => a + b.stake, 0)),
    net_pl: actual.pl,
    roi_pct: pct(actual.pl, staked),
    wager: { average: round2(avg), min: round2(Math.min(...mine.map((b) => b.stake))),
             max: round2(Math.max(...mine.map((b) => b.stake))) },
    peak_profit: round2(Math.max(0, ...(() => { let c = 0; return mine.map((b) => { c += b.mult ? b.stake * b.mult : -b.stake; return c; }); })())),
    max_drawdown: actual.max_drawdown,
    stake_changes: {
      raised: moves.up.length, lowered: moves.down.length, held: dir.held.length,
      average_rise: mean(moves.up), average_fall: mean(moves.down),
    },
    after_a_stake_change: {
      raised: roiOf(dir.raised), held: roiOf(dir.held), lowered: roiOf(dir.lowered),
    },
    counterfactual: {
      varying_stakes: actual,
      flat_at_same_average: flat,
      flat_5: runCurve(mine, () => 5),
      flat_10: runCurve(mine, () => 10),
      flat_25: runCurve(mine, () => 25),
      varying_gained_pl: round2(actual.pl - flat.pl),
      varying_added_drawdown: round2(actual.max_drawdown - flat.max_drawdown),
    },
    // Below this a permutation test says nothing useful, and a p-value printed
    // beside three bets reads as authority it has not earned.
    luck_test: mine.length >= 60 ? permutationP(mine) : { p: null, method: 'too few bets' },
    concentration: {
      winning_bets: wins.length,
      biggest_win_share_pct: grossWon > 0 ? pct(winAmounts[0] || 0, grossWon) : null,
      top_5_share_pct: grossWon > 0 ? pct(winAmounts.slice(0, 5).reduce((a, b) => a + b, 0), grossWon) : null,
    },
  };
}

/** The staking file. Separate per product, so a win in one cannot mask a loss
 *  in another — which is the whole reason the three are never pooled here. */
export function buildStakingDigest(sessions, meta = {}) {
  return stakingFrom(sideBets(sessions), meta);
}

/** The same report, from bets already reduced out of the round logs. */
export function stakingFrom(bets, meta = {}) {
  const products = Object.keys(SIDE_MULT).map((k) => stakingForProduct(bets, k)).filter(Boolean);
  const staked = bets.reduce((a, b) => a + b.stake, 0);
  const avg = bets.length ? staked / bets.length : 0;
  const actual = runCurve(bets, (s) => s);
  const flat = runCurve(bets, () => avg);

  return {
    what_this_is: 'Did varying the Pairs, Trilux and Trilux Super stakes improve '
      + 'profit or reduce drawdown, compared with the same cards played at a flat '
      + 'stake? Money is pounds. Each product is reported separately.',
    generated_at: meta.generatedAt || null,
    read_this_first: [
      'A side bet is settled from the dealt cards alone, before any player '
        + 'decision and without reference to the stake. So the counterfactual is '
        + 'exact arithmetic on the same cards, not a simulation — nothing is '
        + 'reshuffled and no outcome changes.',
      'Compare varying against flat_at_same_average, NOT against flat_5 or '
        + 'flat_10. Those are smaller bets, so they lose less for a reason that '
        + 'has nothing to do with varying. Only the same-average comparison '
        + 'isolates the effect of moving the stake around.',
      'luck_test.p is how often chance alone produces a gap this large. Above '
        + 'about 0.05 the result is indistinguishable from noise, and the ROI '
        + 'split in after_a_stake_change should NOT be reported as a finding '
        + 'however dramatic it looks.',
      'Check concentration before trusting any product. Where a handful of wins '
        + 'carry most of the return, a single 270-to-1 card decides the figures.',
    ],
    combined: {
      bets_placed: bets.length,
      total_staked: round2(staked),
      average_stake: round2(avg),
      varying_stakes: actual,
      flat_at_same_average: flat,
      flat_5: runCurve(bets, () => 5),
      flat_10: runCurve(bets, () => 10),
      flat_25: runCurve(bets, () => 25),
      varying_gained_pl: round2(actual.pl - flat.pl),
      varying_added_drawdown: round2(actual.max_drawdown - flat.max_drawdown),
    },
    products,
  };
}

/* ---------------------------------------------------------------- reports ---
 * The session report Ram has been copying out of the app and pasting into
 * ChatGPT by hand, as JSON, one entry per session.
 *
 * It exists because the other digests do not carry it. summary.json reduces a
 * session to money and accuracy; this keeps the things that only make sense
 * within one session — which hands he was dealt, how he split his actions, how
 * each box did, how long the runs went — and the mistakes written out one by
 * one rather than grouped into patterns.
 *
 * Everything here is read from the stored `state` object, which is the same
 * object the app builds the on-screen report from. So this is the pasted report,
 * not a reconstruction of it.
 */

const MAX_MISTAKES_LISTED = 150;
const CHECKED_NOTE = 'To answer WHERE he is making mistakes use checked_by_app.leaks (most costly '
  + 'situations) and most_often_wrong. To answer whether he can INCREASE A SIDE BET use '
  + 'checked_by_app.side_bets.<product>: edge_pct and loss_per_extra_100 come from the strategy '
  + 'engine, luck is his result against expected, worth_it_rounds counts rounds where the shoe at '
  + 'the deal made it worth betting, and verdict is the app\'s answer; never recommend raising a '
  + 'side bet with a negative edge because of recent results. '
  + 'checked_by_app: books (every round\'s money adds up), exposure as three '
  + 'separate maxima (largest first main bet, largest single hand once doubled or split, '
  + 'most out in one round across every box and side bet), side bets per product (staked, '
  + 'returned, net, return %, hits), and skill_and_luck (actual = expected with perfect play '
  + '- cost of mistakes + luck; expected values for these rules, covering rounds_covered '
  + 'rounds, i.e. those played from 16 Dec 2026).';   // a bad session must not swell the file

function reportForSession(s) {
  let st = null;
  try { st = s.state_json ? JSON.parse(s.state_json) : null; } catch { return null; }
  if (!st) return null;

  const mix = st.decisionMix || {};
  const boxes = Object.entries(st.boxStats || {})
    .filter(([, b]) => (b.decisions > 0 || b.mainPL !== 0))
    .map(([box, b]) => ({
      box: Number(box),
      decisions: b.decisions || 0,
      correct: b.correct || 0,
      accuracy_pct: pct(b.correct || 0, b.decisions || 0),
      main_pl: round2(b.mainPL),
    }));

  const mainStaked = Number(st.totalMainStaked) || 0;
  const sideStaked = Number(st.totalSideStaked) || 0;
  const all = Array.isArray(st.mistakes) ? st.mistakes : [];

  return {
    session_id: s.id,
    started_at: s.started_at,
    rounds: Number(st.rounds) || 0,
    decisions: Number(st.decisions) || 0,
    correct: Number(st.correct) || 0,
    mistakes: all.length,
    accuracy_pct: pct(st.correct || 0, st.decisions || 0),

    // What he was actually asked to decide, and what he chose. Two sessions with
    // the same accuracy can be completely different hands.
    decision_mix: {
      hard_hands: mix.hard || 0, soft_hands: mix.soft || 0, pairs: mix.pair || 0,
      hit: mix.hit || 0, stand: mix.stand || 0, double: mix.double || 0, split: mix.split || 0,
    },
    box_performance: boxes,
    streaks: {
      longest_winning_rounds: Number(st.longestWinStreak) || 0,
      longest_losing_rounds: Number(st.longestLossStreak) || 0,
    },
    largest_main_wager: round2(st.largestMainBet),
    books_balance: booksFromState(st),
    bankroll: {
      start: round2(st.start), end: round2(st.bankroll),
      highest: round2(st.high), lowest: round2(st.low),
      range: round2((Number(st.high) || 0) - (Number(st.low) || 0)),
      max_drawdown: round2(st.maxDrawdown),
    },
    side_bet_share_of_stakes_pct: pct(sideStaked, mainStaked + sideStaked),

    mistakes_listed: Math.min(all.length, MAX_MISTAKES_LISTED),
    mistakes_detail: all.slice(0, MAX_MISTAKES_LISTED).map((m) => ({
      round: m.round, box: m.box,
      hand: m.hand, hand_value: m.label,
      dealer_card: m.dealer,
      chose: m.chosen, correct_play: m.correct,
    })),
  };
}

/** One report per session — the thing Ram used to paste, published instead. */
export function buildReportDigest(sessions, meta = {}) {
  const reports = sessions.map((s) => {
    const r = reportForSession(s);
    return r && { ...r, checked_by_app: FIG.summary(FIG.aggregate(roundsOf(s))) };
  }).filter(Boolean)
    .sort((a, b) => String(a.started_at || '').localeCompare(String(b.started_at || '')));
  const capped = reports.filter((r) => r.mistakes > r.mistakes_listed);

  return {
    what_this_is: 'The per-session report, one entry per session — the detail that '
      + 'only means anything inside a single session. Money is pounds. For totals '
      + 'across every session read summary.json instead; this file deliberately '
      + 'does not aggregate.',
    generated_at: meta.generatedAt || null,
    read_this_first: [
      'decision_mix is what he was dealt and what he chose, not what was correct. '
        + 'Two sessions at the same accuracy can be entirely different hands, and '
        + 'comparing accuracy without it hides that.',
      'mistakes_detail lists each mistake separately, unlike mistakes.json which '
        + 'groups them into repeating patterns. Use this to see a single session, '
        + 'that one to see a habit.',
      'bankroll.range is the high-water mark minus the low-water mark, which is '
        + 'NOT the same as max_drawdown — drawdown is the worst fall from a peak, '
        + 'and is the honest measure of how bad it got.',
      capped.length
        ? `${capped.length} session(s) had more mistakes than the ${MAX_MISTAKES_LISTED} `
          + 'listed here; mistakes is the true count and mistakes_listed is how many '
          + 'appear below.'
        : 'Every mistake is listed in full; none were truncated.',
    ],
    sessions: reports,
  };
}

/* -------------------------------------------------------------- deviations ---
 * One record per departure from basic strategy, carrying enough to judge it
 * without going back to the raw rounds.
 *
 * The question that matters is not "was it wrong" — the engine already says
 * that — but "did it change the shoe". A deviation that consumes the same
 * number of cards as the correct play leaves every later card where it was, so
 * its cost is exact arithmetic. One that consumes a different number shifts
 * every card that follows, and its cost can never be known. Reporting a
 * counterfactual for the second kind would be inventing a number.
 */

/** Cards a correct play would have consumed. Hit and Split are unknowable in
 *  advance — a hit may be one card or five — so they stay null rather than
 *  being guessed at. */
function alternativeCardCost(action) {
  if (action === 'Stand') return 0;
  if (action === 'Double') return 1;     // double takes exactly one card
  return null;                           // Hit, Split: not determinable
}

/** Match a decision to the finished hand it belongs to. Card text carries the
 *  suit, so a decision's cards are a unique prefix of exactly one final hand —
 *  which is what makes this reliable across splits, where the hand index
 *  recorded at decision time no longer matches the final array. */
function handForDecision(box, dec) {
  const want = (dec.hand || []).join(' ');
  const hands = box.hands || [];
  for (const h of hands) {
    const cards = (h.cards || []).join(' ');
    if (cards === want || cards.startsWith(want + ' ')) return h;
  }
  return null;
}

function deviationsForSession(s) {
  const rounds = roundsOf(s);
  const out = [];

  rounds.forEach((r) => {
    (r.boxes || []).forEach((box) => {
      const decs = box.decisions || [];
      decs.forEach((d, i) => {
        if (d.correct !== false) return;
        const hand = handForDecision(box, d);
        const before = (d.hand || []).length;

        // What this action actually consumed: the next decision on the SAME
        // hand shows the cards as they then stood; if there is none, the hand
        // finished, so the final composition does.
        let after = hand ? (hand.cards || []).length : null;
        for (let j = i + 1; j < decs.length; j += 1) {
          if (handForDecision(box, decs[j]) === hand) { after = (decs[j].hand || []).length; break; }
        }
        const consumed = after === null ? null : after - before;
        const altCost = alternativeCardCost(d.recommended);
        const flow = (consumed === null || altCost === null)
          ? 'not determinable'
          : (consumed === altCost ? 'neutral' : 'changed');

        out.push({
          session_id: s.id,
          round: r.round,
          box: box.number,
          hand_index: d.handIndex ?? null,
          shoe: r.shoeNumber ?? null,
          position_in_shoe: r.shoeRound ?? null,
          cards_remaining_at_decision: d.cardsRemaining ?? null,

          hand: (d.hand || []).join(' '),
          dealer_card: d.dealerFirst,
          chose: d.chosen,
          correct_play: d.recommended,

          cards_consumed: consumed,
          correct_play_would_consume: altCost,
          // The whole point: neutral means the cost is knowable, changed means
          // it never will be.
          shoe_effect: flow,
          // A different thing: what the choice gave up ON AVERAGE against the
          // correct play, priced by the strategy engine at the moment of the
          // decision (money). Always defined once recorded; null before then.
          expected_cost: typeof d.evCost === 'number' ? d.evCost : null,

          bankroll_available: d.bankrollAvailable ?? null,
          hand_bet: d.handBet ?? null,
          could_double: d.couldDouble ?? null,
          could_split: d.couldSplit ?? null,
          // null, not false, when the decision predates context capture. A
          // deviation that was actually unaffordable would otherwise be
          // reported as a free choice — which is how R18 was misread.
          forced_by_bankroll: (function () {
            const blocked = d.recommended === 'Double' ? d.doubleBlockedByBankroll
              : d.recommended === 'Split' ? d.splitBlockedByBankroll
              : false;
            if (d.recommended !== 'Double' && d.recommended !== 'Split') return false;
            return typeof blocked === 'boolean' ? blocked : null;
          }()),

          hand_result: hand ? hand.result : null,
          hand_net: hand ? round2(hand.net) : null,
          dealer_total: r.dealerTotal ?? null,
        });
      });
    });
  });
  return out;
}

/** Every deviation, across every session. */
export function buildDeviationDigest(sessions, meta = {}) {
  const all = sessions.flatMap(deviationsForSession)
    .sort((a, b) => String(a.session_id).localeCompare(String(b.session_id)) || a.round - b.round);
  const forced = all.filter((d) => d.forced_by_bankroll === true).length;
  const unknownForce = all.filter((d) => d.forced_by_bankroll === null).length;
  const neutral = all.filter((d) => d.shoe_effect === 'neutral').length;
  const changed = all.filter((d) => d.shoe_effect === 'changed').length;
  const noCtx = all.filter((d) => d.bankroll_available === null).length;

  return {
    what_this_is: 'Every departure from basic strategy, one record each, with '
      + 'what was possible at the time and whether the choice changed the order '
      + 'of the cards that followed.',
    generated_at: meta.generatedAt || null,
    read_this_first: [
      'shoe_effect is the field that decides what can be said about cost. '
        + '"neutral" means the correct play would have used the same number of '
        + 'cards, so every later card is unchanged and the difference is exact '
        + 'arithmetic. "changed" means every card after it moved, so the cost is '
        + 'permanently unknowable — do not estimate one.',
      'forced_by_bankroll true means the correct play was unaffordable at that '
        + 'moment. That is not a mistake in judgement and should not be counted '
        + 'as one.',
      'Intent — deliberate or accidental — is not recorded anywhere and cannot '
        + 'be inferred from the action. Only Ram can say.',
      noCtx
        ? `${noCtx} of ${all.length} deviations predate the capture of bankroll `
          + 'and legality, so could_double, could_split and forced_by_bankroll '
          + 'are null for those. They are not false; they are unknown.'
        : 'Every deviation carries the bankroll and legality of the moment.',
    ],
    totals: {
      deviations: all.length,
      forced_by_bankroll: forced,
      affordability_unknown: unknownForce,
      shoe_neutral: neutral,
      shoe_changed: changed,
      effect_not_determinable: all.length - neutral - changed,
      without_decision_context: noCtx,
    },
    deviations: all,
  };
}

/* ------------------------------------------------------------- raw export ---
 * The chronological record, one file per session.
 *
 * Per session rather than one file for everything, for two reasons. A model
 * reading a 1 MB file skims it and then answers as though it had read all of
 * it, which is worse than a summary because nothing signals the difference; at
 * this size it reads the whole session. And a finished session never changes,
 * so its file is written once and never rewritten — only the session still
 * being played comes back.
 */

const RAW_SCHEMA_VERSION = 1;

export function buildSessionRaw(s, meta = {}) {
  const rounds = roundsOf(s);

  const out = rounds.map((r) => ({
    round: r.round,
    shoe: r.shoeNumber ?? null,
    position_in_shoe: r.shoeRound ?? null,
    cards_remaining_after: r.cardsRemaining ?? null,
    shoe_ended: r.shoeEnd ?? null,
    dealt_at: r.ts ?? null,
    mode: r.mode ?? null,
    dealer: {
      cards: r.dealer || [],
      total: r.dealerTotal ?? null,
      soft: r.dealerSoft ?? null,
      blackjack: r.dealerBlackjack ?? null,
      drew_extra: r.dealerDrew ?? null,
    },
    bankroll_before: round2(r.bankrollBefore),
    bankroll_after: round2(r.bankrollAfter),
    round_net: round2(r.net),
    // On the first round of a shoe only: every card of it in dealing order.
    ...(r.shoeOrder ? { shoe_order: r.shoeOrder } : {}),
    boxes: (r.boxes || []).map((box) => ({
      box: box.number,
      wagers: box.wager,
      hands: (box.hands || []).map((h, i) => ({
        hand_index: i,
        cards: h.cards || [],
        total: h.total, soft: h.soft, bust: h.bust,
        bet: round2(h.bet), is_split: !!h.isSplit,
        result: h.result, net: round2(h.net),
      })),
      // In the order they happened. Each entry shows the hand as it stood
      // BEFORE the action, which is what makes the draws recoverable: the next
      // entry for the same hand, or the finished hand, shows what arrived.
      actions: (box.decisions || []).map((d, i) => ({
        sequence: i + 1,
        hand_before: d.hand || [],
        hand_index: d.handIndex ?? null,
        dealer_card: d.dealerFirst,
        chose: d.chosen,
        basic_strategy: d.recommended,
        followed_strategy: d.correct,
        cards_remaining: d.cardsRemaining ?? null,
        bankroll_available: d.bankrollAvailable ?? null,
        hand_bet: d.handBet ?? null,
        could_double: d.couldDouble ?? null,
        could_split: d.couldSplit ?? null,
        expected_cost: typeof d.evCost === 'number' ? d.evCost : null,
      })),
      side_bets: Object.entries(box.side || {}).map(([product, b]) => ({
        product,
        stake: b.stake ?? null,
        outcome: b.name,
        multiplier: b.mult ?? null,
        net: round2(b.net),
        won: (Number(b.net) || 0) > 0,
      })),
      main_net: round2(box.mainNet),
      side_net: round2(box.sideNet),
      box_net: round2(box.totalNet),
    })),
  }));

  return {
    schema_version: RAW_SCHEMA_VERSION,
    what_this_is: 'Every round of one session in the order it was played, with '
      + 'the cards, the wagers, every action and every side-bet settlement. '
      + 'Totals across sessions are in summary.json; this file is the record, '
      + 'not a summary of it.',
    session_id: s.id,
    started_at: s.started_at,
    updated_at: s.updated_at,
    app_version: s.app_version || null,
    rules: s.rules_profile || null,
    generated_at: meta.generatedAt || null,
    rounds_in_file: out.length,
    rounds_recorded_by_engine: Number(s.rounds) || 0,
    read_this_first: [
      'An action shows the hand BEFORE it. The card it drew is the difference '
        + 'between it and the next action on the same hand, or the finished hand '
        + 'where there is no next action.',
      'Split children are separate hands. Match an action to its hand by the '
        + 'cards: card text carries the suit, so an action\'s cards are a unique '
        + 'prefix of exactly one finished hand.',
      'shoe_order, on the first round of a shoe (from 17 Dec 2026), is every card '
        + 'of that shoe in dealing order, first card first, recorded just before the '
        + 'round was dealt; complete:false means the page was opened mid-shoe and '
        + 'only the rest of it is there. With it a round can be replayed: a different '
        + 'decision would have drawn the next cards from this order.',
      'expected_cost on an action is what it gave up ON AVERAGE against basic '
        + 'strategy, in pounds, priced when it was made (0 when it was the chart '
        + 'play; null before 16 Dec 2026).',
      out.length === (Number(s.rounds) || 0)
        ? 'Every round the engine counted is present in this file.'
        : `The engine counted ${Number(s.rounds) || 0} rounds and this file holds `
          + `${out.length}. The difference was dropped by the round-log cap, not lost in play.`,
    ],
    rounds: out,
  };
}

/** The raw record split by shoe — the unit the game is actually played in, and
 *  the unit that reads whole. A session file runs to a megabyte; a shoe is
 *  around 100 KB, and a finished shoe never changes again. */
export function buildRawShoeFiles(sessions, meta = {}) {
  /* Which session is still being played. Only its shoes can still grow; every
   * other session is finished and its files can never change again.
   *
   * This matters because shoe_ended is stamped BACKWARDS — a shoe is only known
   * to have ended once the next one starts — so the last shoe of every finished
   * session never gets the flag. That left 77 shoes across 61 sessions looking
   * mutable, and the publish re-read the published ones on every single run.
   */
  const liveSession = sessions.reduce((newest, s) => (
    !newest || String(s.updated_at || '') > String(newest.updated_at || '') ? s : newest
  ), null);
  const liveId = liveSession ? liveSession.id : null;

  const files = [];
  for (const s of sessions) {
    const raw = buildSessionRaw(s, meta);
    if (!raw.rounds.length) continue;
    const byShoe = new Map();
    raw.rounds.forEach((r) => {
      const n = r.shoe ?? 1;
      if (!byShoe.has(n)) byShoe.set(n, []);
      byShoe.get(n).push(r);
    });
    for (const [shoe, rounds] of byShoe) {
      const last = rounds[rounds.length - 1];
      files.push({
        path: `data/rounds/${String(s.id).slice(0, 8)}-shoe${shoe}.json`,
        sessionId: s.id,
        shoe,
        rounds: rounds.length,
        startedAt: s.started_at,
        // Settled for good: either it was reshuffled past, or its session is no
        // longer the one being played. Both mean the file cannot change again.
        complete: last.shoe_ended === 'reshuffle' || s.id !== liveId,
        // Kept apart so a reader can still tell a shoe played to the cut card
        // from one that simply ended with the session.
        played_to_cut_card: last.shoe_ended === 'reshuffle',
        // Built on demand. A publish writes about twenty of these but there are
        // hundreds; materialising every body up front is what put the Worker
        // over its memory ceiling.
        build: () => ({
          schema_version: raw.schema_version,
          what_this_is: `One shoe of play, in order. Shoe ${shoe} of session `
            + `${String(s.id).slice(0, 8)}. Cards, wagers, every action and every `
            + 'side-bet settlement. Totals live in summary.json.',
          session_id: s.id,
          shoe,
          started_at: s.started_at,
          app_version: raw.app_version,
          rules: raw.rules,
          generated_at: meta.generatedAt || null,
          rounds_in_shoe: rounds.length,
          read_this_first: raw.read_this_first.slice(0, 2),
          rounds,
        }),
      });
    }
  }
  // Newest first: when a publish is capped, the useful end gets written.
  return files.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))
    || b.shoe - a.shoe);
}

/** What exists, what is published, and what is still queued — so a reader is
 *  never left guessing whether a gap is missing data or simply not yet written. */
export function buildRawIndex(files, writtenPaths, meta = {}) {
  const written = new Set(writtenPaths || []);
  return {
    what_this_is: 'Index of the raw per-shoe records under data/rounds/. Open the '
      + 'file for the shoe you want rather than reading them all.',
    generated_at: meta.generatedAt || null,
    read_this_first: [
      'published false means that shoe has not been written to the repository '
        + 'YET — publishes are capped so one press cannot fire hundreds of '
        + 'commits. It fills in on later publishes. It is not missing data.',
      'A shoe with complete false was still being played when this was written, '
        + 'so it is a fragment and is not comparable with a finished shoe.',
    ],
    shoes_total: files.length,
    shoes_published: files.filter((f) => written.has(f.path)).length,
    shoes: files.map((f) => ({
      file: f.path,
      session_id: f.sessionId,
      shoe: f.shoe,
      rounds: f.rounds,
      started_at: f.startedAt,
      complete: f.complete,
      played_to_cut_card: f.played_to_cut_card,
      published: written.has(f.path),
    })),
  };
}

/* ---------------------------------------------------------- session cache ---
 * A finished session's contribution to every digest is fixed forever, yet each
 * publish re-read its round log from D1 and re-parsed it. With 64 sessions that
 * is 37 MB fetched and parsed five times to recompute numbers that had not
 * moved in weeks — about 1.5s of the send on D1 alone, growing with every
 * session Ram plays.
 *
 * This reduces one session to the small set of things the digests actually
 * consume. The reduced form is a few KB where the round log is megabytes, and
 * only the session still being played ever needs rebuilding.
 */

const FRAGMENT_VERSION = 5;   // 4: figures; 5: mistake situations and side-bet verdicts

export function buildSessionFragment(s) {
  const rounds = roundsOf(s);
  /* ONE ordered list, not three.
   *
   * Grouping by product and concatenating looked equivalent — the totals match
   * to the penny — but drawdown is a path, not a sum. Reordering the same bets
   * moved the combined figure from +£8,058 worse-than-flat to -£1,716
   * better-than-flat, which is the opposite conclusion from identical data.
   * Product is carried as an index to keep the fragment small. */
  const bets = [];
  const ORDER = Object.keys(SIDE_MULT);
  rounds.slice().sort((a, b) => (a.round || 0) - (b.round || 0)).forEach((r) => {
    (r.boxes || []).forEach((box) => {
      ORDER.forEach((p) => {
        const b = (box.side || {})[p];
        if (!b || !b.name || b.name === 'Not played') return;
        const mult = typeof b.mult === 'number' ? b.mult : SIDE_MULT[p][b.name];
        if (mult === undefined) return;
        const net = Number(b.net) || 0;
        const stake = (typeof b.stake === 'number' && b.stake > 0)
          ? b.stake : (mult === 0 ? -net : net / mult);
        if (!(stake > 0)) return;
        // [product index, stake, multiplier, box] in the order played.
        bets.push([ORDER.indexOf(p), round2(stake), mult, box.number]);
      });
    });
  });

  return {
    v: FRAGMENT_VERSION,
    session_id: s.id,
    rounds_seen: rounds.length,
    shoes: shoeRowsFor(s, rounds),
    bets,
    deviations: deviationsForSession(s),
    report: reportForSession(s),
    figures: FIG.aggregate(rounds),
    mistake_rows: rowsForSession(s)
      .filter((r) => r.decisions && r.decisions_incorrect)
      .map((r) => r.decisions),
  };
}

/** "2026-10-15T09:09:25.123Z" and "2026-10-15 09:05:04" -> "2026-10-15 09:09:25".
 *  Both stamps are UTC, so once they share a shape they sort chronologically. */
function stampKey(v) {
  if (!v) return '';
  return String(v).replace('T', ' ').replace(/\.\d+/, '').replace(/Z$/, '').trim();
}

/** Is this session's cached fragment still good? */
export function fragmentIsCurrent(s) {
  return fragmentIsCurrentWith(s, fragmentOf(s));
}

/** The same test, for a caller that has already parsed the fragment — which the
 *  publish path has, and which saves parsing every one of them twice. */
export function fragmentIsCurrentWith(s, f) {
  if (!s || !s.digest_cache_json || !s.digest_cache_at) return false;
  if (!f || f.v !== FRAGMENT_VERSION) return false;
  // Rebuilt at or after the last write to the session.
  //
  // The two stamps are written in DIFFERENT formats and were compared as raw
  // strings. digest_cache_at is toISOString() -> "2026-10-15T09:09:25.123Z";
  // updated_at is SQLite datetime('now') -> "2026-10-15 09:05:04". Character 10
  // is "T" against a space, and "T" sorts higher, so on any given day the
  // cache always looked newer than the session no matter what the clock said.
  // A session played after its fragment was built therefore kept publishing its
  // old figures until the date rolled over. Normalise, then compare.
  return stampKey(s.digest_cache_at) >= stampKey(s.updated_at);
}

export function fragmentOf(s) {
  try { return JSON.parse(s.digest_cache_json); } catch { return null; }
}

/**
 * The six published files, assembled from per-session fragments.
 *
 * Identical output to building from the round logs — the fragments hold the
 * same reduced numbers — but it reads 0.86 MB instead of 29.6 MB and parses
 * none of it five times over.
 *
 * summary.json is unaffected either way: it was always built from the
 * denormalised columns and never touched a round log.
 */
export function buildAllFromFragments(sessions, frags, meta = {}) {
  const generatedAt = meta.generatedAt || null;
  const rows = sessionRows(sessions);

  const shoes = frags.flatMap((f) => (f && f.shoes) || []);
  const cut = shoes.filter((x) => x.played_to_cut_card).length;
  /* Rebuilt in the order they were placed — drawdown is a path, so the order
   * is part of the data, not a presentation detail. */
  const PRODUCTS = Object.keys(SIDE_MULT);
  const bets = [];
  frags.forEach((f) => {
    if (!f || !Array.isArray(f.bets)) return;
    f.bets.forEach(([pi, stake, mult, box]) => {
      bets.push({ p: PRODUCTS[pi], stake, mult, box });
    });
  });

  const deviations = frags.flatMap((f) => (f && f.deviations) || [])
    .sort((a, b) => String(a.session_id).localeCompare(String(b.session_id)) || a.round - b.round);
  const forced = deviations.filter((d) => d.forced_by_bankroll === true).length;
  const unknownForce = deviations.filter((d) => d.forced_by_bankroll === null).length;
  const neutral = deviations.filter((d) => d.shoe_effect === 'neutral').length;
  const changed = deviations.filter((d) => d.shoe_effect === 'changed').length;
  const noCtx = deviations.filter((d) => d.bankroll_available === null).length;

  const reports = frags.map((f) => f && f.report
    && { ...f.report, checked_by_app: f.figures ? FIG.summary(f.figures) : null }).filter(Boolean)
    .sort((a, b) => String(a.started_at || '').localeCompare(String(b.started_at || '')));
  const capped = reports.filter((r) => r.mistakes > r.mistakes_listed);
  // Every session's figures as one lifetime total.
  const lifetimeFigures = frags.reduce((acc, f) => (f && f.figures ? FIG.merge(acc, f.figures) : acc), null);

  return {
    summary: {
      what_this_is: 'Every blackjack session recorded by Ram\'s BJ Friend, summarised '
        + 'one row per session. Money is pounds. accuracy_pct is correct decisions as a '
        + 'percentage of decisions graded against basic strategy.',
      generated_at: generatedAt,
      app_version: meta.appVersion || null,
      rules: sessions[0]?.rules_profile
        || '6 decks / dealer stands soft 17 / European No Hole Card, full loss on '
           + 'splits and doubles / double on any two / double after split',
      read_this_first: [
        'A top-up of the bankroll is capital, not winnings: session_pl already '
          + 'excludes deposits, so it stays a true profit-and-loss figure.',
        `${rows.filter((r) => !r.has_round_detail).length} of ${rows.length} session(s) `
          + 'have no per-round detail and appear in totals only.',
        'Side bets are decided the moment the cards are dealt, before any player '
          + 'decision, so they cannot be affected by how a hand was played.',
      ],
      lifetime: lifetime(rows),
      checked_by_app_lifetime: lifetimeFigures ? FIG.summary(lifetimeFigures) : null,
      checked_by_app_note: CHECKED_NOTE,
      sessions: rows,
    },
    shoes: {
      what_this_is: 'One row per shoe. A shoe is the 6-deck pack; it is reshuffled '
        + 'when the cut card is reached, roughly every 22 to 28 rounds.',
      generated_at: generatedAt,
      read_this_first: [
        'played_to_cut_card tells you whether the shoe finished. false means the '
          + 'player stopped part-way through it, so that shoe is a fragment and is '
          + 'NOT comparable with a complete one.',
        `${cut} of ${shoes.length} shoes here were played to the cut card.`,
        'Money figures are the net for that shoe in pounds.',
      ],
      shoes,
    },
    mistakes: {
      what_this_is: 'Recurring strategy errors, grouped by the exact situation and '
        + 'ordered by how often each happened.',
      generated_at: generatedAt,
      patterns: mistakePatternsFrom(frags.flatMap((f) => (f && f.mistake_rows) || [])),
    },
    staking: stakingFrom(bets, { generatedAt }),
    reports: {
      what_this_is: 'The per-session report, one entry per session — the detail that '
        + 'only means anything inside a single session.',
      generated_at: generatedAt,
      read_this_first: [
        'decision_mix is what he was dealt and what he chose, not what was correct.',
        'mistakes_detail lists each mistake separately, unlike mistakes.json which '
          + 'groups them into repeating patterns.',
        'bankroll.range is the high-water mark minus the low-water mark, which is '
          + 'NOT the same as max_drawdown.',
        capped.length
          ? `${capped.length} session(s) had more mistakes than the ${MAX_MISTAKES_LISTED} listed.`
          : 'Every mistake is listed in full; none were truncated.',
        'books_balance and checked_by_app are worked out by the app and are authoritative. '
          + CHECKED_NOTE,
      ],
      sessions: reports,
    },
    deviations: {
      what_this_is: 'Every departure from basic strategy, one record each, with '
        + 'what was possible at the time and whether the choice changed the order '
        + 'of the cards that followed.',
      generated_at: generatedAt,
      read_this_first: [
        'shoe_effect decides what can be said about cost. "neutral" means the '
          + 'correct play would have used the same number of cards, so the '
          + 'difference is exact arithmetic. "changed" means every card after it '
          + 'moved, so the cost is permanently unknowable — do not estimate one.',
        'forced_by_bankroll true means the correct play was unaffordable at that '
          + 'moment. That is not a mistake in judgement.',
        'Intent — deliberate or accidental — is not recorded and cannot be '
          + 'inferred from the action. Only Ram can say.',
        'expected_cost is a different measure from shoe_effect: what the choice gave '
          + 'up on average against the correct play, priced by the strategy engine at '
          + 'the moment of the decision. It is an expectation, not what actually '
          + 'happened, so it exists even where shoe_effect is "changed". null means the '
          + 'decision predates the pricing (16 Dec 2026).',
        noCtx
          ? `${noCtx} of ${deviations.length} deviations predate the capture of `
            + 'bankroll and legality, so those fields are null — unknown, not false.'
          : 'Every deviation carries the bankroll and legality of the moment.',
      ],
      totals: {
        deviations: deviations.length,
        forced_by_bankroll: forced,
        affordability_unknown: unknownForce,
        shoe_neutral: neutral,
        shoe_changed: changed,
        effect_not_determinable: deviations.length - neutral - changed,
        without_decision_context: noCtx,
      },
      deviations,
    },
  };
}

/* ------------------------------------------------- raw shoes, from fragments ---
 * Enumerating the archive and WRITING part of it are different jobs with very
 * different costs. The index needs to know every shoe that exists; the write
 * needs the rounds of six of them. Building all the bodies to answer the first
 * question is what made the manual send take half a minute.
 *
 * The fragment already carries one row per shoe, so the index comes from that —
 * no round logs at all. Bodies are built only for the shoes actually going up,
 * from blobs loaded for just those sessions.
 */
/** Every session at once, from the cached fragments, for the lifetime figures
 *  and the lifetime analysis. Leaner than buildAllFromFragments: no staking
 *  statistics (the permutation test is the costly part), no shoe list. */
export function lifetimeViewFromFragments(sessions, frags) {
  const rows = sessionRows(sessions);
  const figures = frags.reduce((acc, f) => (f && f.figures ? FIG.merge(acc, f.figures) : acc), null);
  return {
    lifetime: lifetime(rows),
    checked_by_app_lifetime: figures ? FIG.summary(figures) : null,
    checked_by_app_note: CHECKED_NOTE,
    sessions: rows,
    mistake_patterns: mistakePatternsFrom(frags.flatMap((f) => (f && f.mistake_rows) || [])).slice(0, 40),
  };
}

/** His practice decisions hand by hand (v1.4.99), for the Hippodrome card's
 *  analysis: how often each hand came up against each dealer card, how often
 *  he played it off the chart, and the chart's play. Decisions only: no money,
 *  no cards (the practice shoe is the app's own, so its cards say nothing of
 *  the casino). Keys as the practice game labels them ("Pair 10s v 10"). */
export function practiceFromFragments(sessions, frags) {
  const fig = frags.reduce((acc, f) => (f && f.figures ? FIG.merge(acc, f.figures) : acc), null);
  const situations = {};
  let decisions = 0, mistakes = 0;
  Object.keys((fig && fig.situations) || {}).forEach((k) => {
    const x = fig.situations[k];
    situations[k] = { n: x.n, wrong: x.wrong, correct: x.correct };
    // What he played instead, when he went off the chart (v1.4.106, his habits).
    if (x.wrong && x.chose && Object.keys(x.chose).length) situations[k].chose = { ...x.chose };
    decisions += x.n; mistakes += x.wrong;
  });
  // What the table cost him in practice (v1.4.106): money out on main and side
  // bets, and what perfect play expected each to cost for the rounds that
  // recorded it. For "side bets are N% of what you put out, M% of the cost".
  const sk = (fig && fig.skill) || {};
  const sum = (k) => Math.round(sessions.reduce((t, s) => t + (Number(s[k]) || 0), 0) * 100) / 100;
  const cost = {
    staked_main: sum('total_main_staked'), staked_side: sum('total_side_staked'),
    rounds_priced: Number(sk.rounds) || 0,
    expected_main: Math.round(-(Number(sk.expectedMain) || 0) * 100) / 100,
    expected_side: Math.round(-(Number(sk.expectedSide) || 0) * 100) / 100,
  };
  return { sessions: sessions.length, rounds: (fig && fig.rounds) || 0, decisions, mistakes, situations, cost };
}

/** After a winning round against after a losing one (v1.4.106), from his
 *  practice rounds kept round by round: how soon the next round came, how often
 *  he played off the chart in it, and whether his main bet went up or down.
 *  Worked out by the database (one row each), so the Worker parses no round
 *  logs. `rows` is what practiceAfterRows returns. */
export function practiceAfterFrom(rows) {
  const out = {};
  (rows || []).forEach((r) => {
    if (r.after !== 'win' && r.after !== 'loss') return;
    out[r.after] = {
      rounds: Number(r.rounds) || 0,
      decisions: Number(r.decisions) || 0,
      off_chart: Number(r.slips) || 0,
      raised: Number(r.raised) || 0,
      lowered: Number(r.lowered) || 0,
      timed: Number(r.timed) || 0,
      seconds: r.ms == null ? null : Math.round(Number(r.ms) / 100) / 10,
    };
  });
  return out.win || out.loss ? out : null;
}

export function shoeIndexFromFragments(sessions, frags) {
  const live = sessions.reduce((newest, s) => (
    !newest || String(s.updated_at || '') > String(newest.updated_at || '') ? s : newest
  ), null);
  const liveId = live ? live.id : null;

  const out = [];
  frags.forEach((f) => {
    if (!f || !Array.isArray(f.shoes)) return;
    f.shoes.forEach((row) => {
      out.push({
        path: `data/rounds/${String(row.session_id).slice(0, 8)}-shoe${row.shoe}.json`,
        sessionId: row.session_id,
        shoe: row.shoe,
        rounds: row.rounds,
        startedAt: row.started_at,
        played_to_cut_card: !!row.played_to_cut_card,
        // Settled for good: reshuffled past, or its session is no longer live.
        complete: !!row.played_to_cut_card || row.session_id !== liveId,
      });
    });
  });
  return out.sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)) || a.shoe - b.shoe);
}

/** One shoe's file, from that session's rounds. */
export function buildShoeBody(session, shoe, meta = {}) {
  const raw = buildSessionRaw(session, meta);
  const rounds = raw.rounds.filter((r) => (r.shoe ?? 1) === shoe);
  return {
    schema_version: raw.schema_version,
    what_this_is: `One shoe of play, in order. Shoe ${shoe} of session `
      + `${String(session.id).slice(0, 8)}. Cards, wagers, every action and every `
      + 'side-bet settlement. Totals live in summary.json.',
    session_id: session.id,
    shoe,
    started_at: session.started_at,
    app_version: raw.app_version,
    rules: raw.rules,
    generated_at: meta.generatedAt || null,
    rounds_in_shoe: rounds.length,
    read_this_first: raw.read_this_first.slice(0, 2),
    rounds,
  };
}
