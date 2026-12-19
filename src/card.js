/* Ram's BJ Friend — THE HIPPODROME CARD'S COACH: the facts (v1.4.50).
 *
 * Ram enters his hands on the Hippodrome card at the table, round by round:
 * his cards and the dealer's, what the card said and what he did, his bets and
 * what each hand and side bet made. These are kept in that night's visit
 * (real_sessions, lookups). This works out, from those, what the coach is told:
 * worked out here, so Gemini only puts it into words and never counts.
 *
 * No accuracy figure is made from remembered hands (that rule stands): these
 * are hands entered at the table as they were played, and the count of
 * decisions that matched the card says plainly that it covers only the hands
 * he entered.
 */

/* What each side bet loses on average per £100 on a full six-deck shoe, and
   the main bet played to the chart: the app's own engine (public/table/
   advisor.js); tests/card.test.mjs fails if these ever differ from it. */
export const SIDE_COST_PER_100 = { pairs: 5.79, trilux: 5.99, super3: 11.07 };
export const MAIN_COST_PER_100 = 0.68;

const SIDES = [['pairs', 'Pairs'], ['trilux', 'TriLux'], ['super3', 'Super3']];
/* What each named outcome pays, to 1 (card.js / index.html paytables). */
const PAYS = {
  pairs: { 'Perfect pair': 30, 'Colour pair': 10, 'Mixed pair': 5 },
  trilux: { 'Mini Royal': 100, 'Straight flush': 35, 'Three of a kind': 30, Straight: 10, Flush: 5 },
  super3: { 'Suited trips': 270, 'Straight flush': 180, 'Three of a kind': 90 },
};

/* A round of blackjack swings by about 1.15 times the bet (one standard
   deviation, doubles and splits included): the usual figure for these rules. */
export const SWING_PER_ROUND = 1.15;
const BOLD = { S: 0, H: 1, D: 2, P: 2 };

const at = (e) => String(e && e.at || '');
const r2 = (x) => Math.round(x * 100) / 100;

/** The visit's hands, oldest first, gathered into rounds (a hand saved before
 *  rounds were marked is a round of its own). */
export function roundsOf(visit) {
  const list = (visit && visit.lookups || []).slice().sort((a, b) => at(a).localeCompare(at(b)));
  const byId = new Map();
  const rounds = [];
  list.forEach((e, i) => {
    const key = e.round || 'h' + i;
    let r = byId.get(key);
    if (!r) { r = { id: key, at: e.at, hands: [] }; byId.set(key, r); rounds.push(r); }
    r.hands.push(e);
  });
  return rounds;
}

/** What one side bet on one box did: { stake, name, net } or null. */
function sideResult(e, k) {
  const stake = e.bet && e.bet[k];
  const name = e.side && e.side[k];
  if (!stake || !name) return null;
  const mult = PAYS[k][name] || 0;
  return { stake, name, net: mult ? stake * mult : -stake, hit: mult > 0 };
}

/** The facts for the coach about one night (the latest, or visitId), with his
 *  other Hippodrome nights beside it. null when there is nothing to look at. */
export function cardFacts(sessions, { visitId } = {}) {
  const visits = (sessions || []).filter((s) => s && s.casino === 'hippodrome' && (s.lookups || []).length)
    .sort((a, b) => at(lastOf(a)).localeCompare(at(lastOf(b))));
  if (!visits.length) return null;
  const night = (visitId && visits.find((v) => v.id === visitId)) || visits[visits.length - 1];
  const rounds = roundsOf(night);
  const hands = rounds.reduce((n, r) => n + r.hands.length, 0);

  // His main bet on a hand: kept on it since v1.4.51; before, the box's bet in
  // that round, or what the hand made over its result.
  const stakeOf = (e, r) => {
    if (e.stake) return e.stake;
    if (e.bet && e.bet.main) return e.bet.main;
    const first = r.hands.find((x) => (x.box || 1) === (e.box || 1) && x.bet && x.bet.main);
    if (first) return first.bet.main;
    return e.units && e.money != null ? Math.abs(e.money / e.units) : null;
  };

  // Decisions: what the card said, what he did, and what doing otherwise cost.
  let decisions = 0, matched = 0, mistakesCost = 0, cautious = 0, aggressive = 0;
  const off = {};
  for (const r of rounds) for (const e of r.hands) for (const s of e.steps || []) {
    decisions += 1;
    if (s.did === s.answer) { matched += 1; continue; }
    const k = s.situation || '?';
    const x = off[k] || (off[k] = { situation: k, times: 0, card_said: s.answer, he_did: {}, cost: 0, priced: 0 });
    x.times += 1;
    x.he_did[s.did] = (x.he_did[s.did] || 0) + 1;
    const way = (BOLD[s.did] ?? 1) < (BOLD[s.answer] ?? 1) ? 'too cautious' : 'too aggressive';
    x.leaning = way;
    if (way === 'too cautious') cautious += 1; else aggressive += 1;
    const stake = stakeOf(e, r);
    if (typeof s.ev_cost === 'number' && stake) { x.cost += s.ev_cost * stake; x.priced += 1; mistakesCost += s.ev_cost * stake; }
  }

  // Money: the main bets (hands with a result and a bet), the side bets.
  const results = { won: 0, lost: 0, push: 0, blackjack: 0 };
  let mainNet = 0, withMoney = 0;
  const side = {};
  for (const [k, label] of SIDES) side[k] = { label, bets: 0, staked: 0, net: 0, hits: {} };
  for (const r of rounds) for (const e of r.hands) {
    if (e.result && results[e.result] != null) results[e.result] += 1;
    if (e.money != null) { mainNet += e.money; withMoney += 1; }
    for (const [k] of SIDES) {
      const s = sideResult(e, k);
      if (!s) continue;
      side[k].bets += 1; side[k].staked += s.stake; side[k].net += s.net;
      if (s.hit) side[k].hits[s.name] = (side[k].hits[s.name] || 0) + 1;
    }
  }
  const sideNet = SIDES.reduce((n, [k]) => n + side[k].net, 0);

  // Where the money goes: what each part of his game costs over time, at his
  // stakes (expected), against what actually happened (the rest is luck).
  let mainStaked = 0, boxRounds = 0;
  for (const r of rounds) {
    const seen = new Set();
    for (const e of r.hands) {
      const b = e.box || 1;
      if (seen.has(b) || (e.hand || 1) !== 1) continue;
      seen.add(b);
      const st = stakeOf(e, r);
      if (st) { mainStaked += st; boxRounds += 1; }
    }
  }
  const house = mainStaked * MAIN_COST_PER_100 / 100;
  const sideCost = {};
  for (const [k] of SIDES) if (side[k].bets) sideCost[k] = r2(side[k].staked * SIDE_COST_PER_100[k] / 100);
  const sideCostTotal = Object.values(sideCost).reduce((a, b) => a + b, 0);
  const expected = house + mistakesCost + sideCostTotal;

  const pct = (x) => (expected > 0 ? Math.round(x / expected * 100) : 0);
  const actualTotal = withMoney || sideNet ? mainNet + sideNet : null;
  const moneyGoes = mainStaked || sideCostTotal ? {
    expected_cost_this_session: r2(expected),
    from_the_house_edge_on_main_bets: r2(house),
    from_mistakes: r2(mistakesCost),
    from_side_bets: r2(sideCostTotal),
    side_bets_each: sideCost,
    share_pct: { house_edge: pct(house), mistakes: pct(mistakesCost), side_bets: pct(sideCostTotal) },
    per_round: boxRounds ? { house_edge: r2(house / boxRounds), mistakes: r2(mistakesCost / boxRounds), side_bets: r2(sideCostTotal / boxRounds) } : null,
    actual_result: actualTotal == null ? null : r2(actualTotal),
    luck: actualTotal == null ? null : r2(actualTotal + expected),
    main_bet_average: boxRounds ? r2(mainStaked / boxRounds) : null,
    normal_swing_of_the_main_result: boxRounds ? r2(SWING_PER_ROUND * (mainStaked / boxRounds) * Math.sqrt(boxRounds)) : null,
  } : null;

  const sidePlayed = {};
  for (const [k] of SIDES) {
    if (!side[k].bets) continue;
    sidePlayed[k] = { ...side[k], staked: r2(side[k].staked), net: r2(side[k].net),
      cost_per_100_on_average: SIDE_COST_PER_100[k], expected_loss_on_what_he_staked: r2(side[k].staked * SIDE_COST_PER_100[k] / 100) };
  }

  // Behaviour, round by round: a bet raised straight after a losing round (main)
  // or straight after it paid (a side bet): chasing.
  let mainRaisedAfterLoss = 0, betChanges = 0;
  const sideRaisedAfterHit = { pairs: 0, trilux: 0, super3: 0 };
  let prev = null;
  for (const r of rounds) {
    const first = r.hands.find((e) => (e.box || 1) === 1 && (e.hand || 1) === 1 && e.bet) || r.hands.find((e) => e.bet);
    const bet = first ? first.bet : null;
    const net = r.hands.reduce((n, e) => n + (e.money || 0) + (e.side_money || 0), 0);
    const hits = {};
    for (const e of r.hands) for (const [k] of SIDES) { const s = sideResult(e, k); if (s && s.hit) hits[k] = true; }
    if (prev && prev.bet && bet) {
      if ((bet.main || 0) !== (prev.bet.main || 0)) betChanges += 1;
      if ((bet.main || 0) > (prev.bet.main || 0) && prev.net < 0) mainRaisedAfterLoss += 1;
      for (const [k] of SIDES) if ((bet[k] || 0) > (prev.bet[k] || 0) && prev.hits[k]) sideRaisedAfterHit[k] += 1;
    }
    if (bet) prev = { bet, net, hits };
  }

  return {
    session: {
      date: night.played_on,
      rounds: rounds.length,
      hands,
      hands_with_a_result: Object.values(results).reduce((a, b) => a + b, 0),
      results,
      decisions_entered: decisions,
      matched_card: matched,
      played_differently: Object.values(off).map((x) => ({ ...x, cost: r2(x.cost), cost_each: x.priced ? r2(x.cost / x.priced) : null }))
        .sort((a, b) => b.cost - a.cost || b.times - a.times).slice(0, 10),
      leaning: { too_cautious: cautious, too_aggressive: aggressive },
      where_the_money_goes: moneyGoes,
      money: withMoney || sideNet ? { main_net: r2(mainNet), side_net: r2(sideNet), total: r2(mainNet + sideNet), hands_counted: withMoney } : null,
      side_bets: sidePlayed,
      behaviour: { main_raised_after_a_losing_round: mainRaisedAfterLoss, side_bet_raised_straight_after_it_paid: sideRaisedAfterHit, main_bet_changes: betChanges },
    },
    earlier_sessions: visits.filter((v) => v !== night).slice(-10).map((v) => ({ date: v.played_on, result: v.net, hands: (v.lookups || []).length })),
    main_bet_cost_per_100_played_to_the_chart: MAIN_COST_PER_100,
    note: 'Only the hands he entered on the card. matched_card counts decisions that matched the card, of decisions_entered.',
  };
}

function lastOf(v) { const l = v.lookups || []; return l.reduce((m, e) => (at(e) > at(m) ? e : m), l[0]); }
