/* The Hippodrome card's coach: the facts it is told (src/card.js, v1.4.50).
 * A night of rounds as the card saves them; what the coach must be told about
 * it; and the cost figures checked against the app's own engine. */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cardFacts, roundsOf, SIDE_COST_PER_100, MAIN_COST_PER_100 } from '../src/card.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };

console.log('\nTHE COST FIGURES ARE THE ENGINE\'S');
{
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../public/table/advisor.js', import.meta.url), 'utf8'), ctx);
  const A = ctx.BJFAdvisor, shoe = A.newShoe(6), sb = A.sideBets(shoe);
  const p = (x) => Math.round(-x * 10000) / 100;
  ok('Pairs £5.79, TriLux £5.99, Super3 £11.07 of every £100 (advisor.js)', SIDE_COST_PER_100.pairs === p(sb.pairs) && SIDE_COST_PER_100.trilux === p(sb.trilux)
    && SIDE_COST_PER_100.super3 === p(sb.super), JSON.stringify([p(sb.pairs), p(sb.trilux), p(sb.super)]));
  ok('the main bet played to the chart: £0.68 of every £100', MAIN_COST_PER_100 === p(A.edge(shoe)), String(p(A.edge(shoe))));
}

console.log('\nA NIGHT OF ROUNDS');
const T = (m) => `2026-12-24T21:${String(m).padStart(2, '0')}:00.000Z`;
const night = {
  id: 'visit-night-0001', casino: 'hippodrome', played_on: '2026-12-24', net: 1100, net_source: 'card',
  lookups: [
    // Round 1: £400 and Pairs £100; 16 v 10 stood (card said Hit), lost; Pairs colour pair paid.
    { id: 'a', round: 'r1', at: T(1), box: 1, cards: ['10', '6'], up: '10', answer: 'H', situation: 'Hard 16 v 10', result: 'lost', units: -1, money: -400,
      bet: { main: 400, pairs: 100 }, side: { pairs: 'Colour pair' }, side_money: 1000,
      steps: [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10' }] },
    // Round 2: he raised Pairs straight after it paid (chasing) and the main after… a winning round (not chasing).
    { id: 'b', round: 'r2', at: T(3), box: 1, cards: ['5', '6', '9'], up: '5', answer: 'D', situation: 'Hard 11 v 5', result: 'won', units: 2, money: 1000, doubled: true,
      bet: { main: 500, pairs: 200 }, side: { pairs: 'No pair' }, side_money: -200,
      steps: [{ cards: ['5', '6'], answer: 'D', did: 'D', situation: 'Hard 11 v 5' }] },
    // Round 3: two boxes; Box 2 has no bet of its own saved; 16 v 10 stood again.
    { id: 'c', round: 'r3', at: T(5), box: 1, cards: ['10', '7'], up: '10', answer: 'S', situation: 'Hard 17 v 10', result: 'lost', units: -1, money: -500,
      bet: { main: 500 }, steps: [] },
    { id: 'd', round: 'r3', at: T(5), box: 2, cards: ['9', '7'], up: '10', answer: 'H', situation: 'Hard 16 v 10', result: 'won', units: 1, money: 500,
      steps: [{ cards: ['9', '7'], answer: 'H', did: 'S', situation: 'Hard 16 v 10' }] },
    // Round 4: raised the main after a… round 3 net 0 (not a loss), TriLux £100 straight.
    { id: 'e', round: 'r4', at: T(7), box: 1, cards: ['8', '9'], up: '7', answer: 'S', situation: 'Hard 17 v 7', result: 'push', units: 0, money: 0,
      bet: { main: 600, trilux: 100 }, side: { trilux: 'Straight' }, side_money: 1000, steps: [{ cards: ['8', '9'], answer: 'S', did: 'S', situation: 'Hard 17 v 7' }] },
    // Round 5: lost round 4? No (+1000). Then a lost round 5 and a raise in round 6 = chasing.
    { id: 'f', round: 'r5', at: T(9), box: 1, cards: ['10', '10', '5'], up: '9', answer: 'S', situation: 'Hard 20 v 9', result: 'lost', units: -1, money: -600,
      bet: { main: 600 }, steps: [{ cards: ['10', '10'], answer: 'S', did: 'H', situation: 'Pair of 10s v 9' }] },
    { id: 'g', round: 'r6', at: T(11), box: 1, cards: ['A', 'K'], up: '6', answer: 'S', situation: 'Soft 21 v 6', result: 'blackjack', units: 1.5, money: 1200,
      bet: { main: 800 }, steps: [] },
    // A hand saved before rounds were marked: a round of its own.
    { id: 'h', at: T(12), box: 1, cards: ['9', '9'], up: '7', answer: 'S', situation: 'Pair of 9s v 7' },
  ],
};
const earlier = { id: 'visit-night-0000', casino: 'hippodrome', played_on: '2026-12-23', net: -300, lookups: [{ id: 'z', at: '2026-12-23T20:00:00.000Z', cards: ['10', '6'], up: '9', answer: 'H' }] };
const mbs = { id: 'visit-mbs-0001', casino: 'mbs', played_on: '2026-11-02', net: 1100, lookups: [] };

const R = roundsOf(night);
ok('rounds: 7 (round 3 has two boxes; an unmarked hand is its own round)', R.length === 7 && R[2].hands.length === 2 && R[6].hands[0].id === 'h', JSON.stringify(R.map((r) => r.hands.length)));
const F = cardFacts([mbs, earlier, night]);
const N = F.session;
ok('the latest Hippodrome night is the one looked at (not MBS, not the night before)', N.date === '2026-12-24' && N.rounds === 7 && N.hands === 8);
ok('results counted: won 2 (one doubled), lost 3, push 1, blackjack 1', JSON.stringify(N.results) === '{"won":2,"lost":3,"push":1,"blackjack":1}', JSON.stringify(N.results));
ok('decisions: 5 entered, 2 matched the card', N.decisions_entered === 5 && N.matched_card === 2, `${N.decisions_entered} / ${N.matched_card}`);
ok('played differently: Hard 16 v 10 twice (card Hit, he stood), then Pair of 10s v 9 (he hit)', N.played_differently[0].situation === 'Hard 16 v 10' && N.played_differently[0].times === 2
  && N.played_differently[0].he_did.S === 2 && N.played_differently[1].situation === 'Pair of 10s v 9', JSON.stringify(N.played_differently));
ok('money: main +£1,200, side bets +£1,800, in all +£3,000 (7 hands with a bet)', N.money.main_net === 1200 && N.money.side_net === 1800 && N.money.total === 3000 && N.money.hands_counted === 7,
  JSON.stringify(N.money));
ok('side bets: Pairs 2 bets, £300 staked, +£800, a colour pair; TriLux 1 bet, +£1,000, a straight', N.side_bets.pairs.bets === 2 && N.side_bets.pairs.staked === 300 && N.side_bets.pairs.net === 800
  && N.side_bets.pairs.hits['Colour pair'] === 1 && N.side_bets.trilux.net === 1000 && N.side_bets.trilux.hits.Straight === 1 && !N.side_bets.super3, JSON.stringify(N.side_bets));
ok('…each with what it loses on average (Pairs £5.79 per £100: £17.37 on £300)', N.side_bets.pairs.cost_per_100_on_average === 5.79 && N.side_bets.pairs.expected_loss_on_what_he_staked === 17.37);
ok('chasing: Pairs raised straight after it paid (once); main raised after a losing round (once)', N.behaviour.side_bet_raised_straight_after_it_paid.pairs === 1
  && N.behaviour.main_raised_after_a_losing_round === 1, JSON.stringify(N.behaviour));
ok('…and the main bet changed 3 times (400, 500, 600, 800)', N.behaviour.main_bet_changes === 3, String(N.behaviour.main_bet_changes));
ok('the night before beside it; the main bet\'s cost played to the chart', F.earlier_sessions.length === 1 && F.earlier_sessions[0].result === -300 && F.main_bet_cost_per_100_played_to_the_chart === 0.68);
ok('a night can be asked for by its id', cardFacts([earlier, night], { visitId: 'visit-night-0000' }).session.date === '2026-12-23');
ok('no Hippodrome hands at all: nothing to look at', cardFacts([mbs]) === null && cardFacts([]) === null);

console.log('\nWHERE THE MONEY GOES (v1.4.51): costs over time, not tonight\'s luck');
{
  // The same night, each decision priced by the engine (per £1 bet).
  const priced = JSON.parse(JSON.stringify(night));
  const price = { 'Hard 16 v 10': 0.0006, 'Pair of 10s v 9': 1.5 };
  priced.lookups.forEach((e) => (e.steps || []).forEach((st) => { st.ev_cost = st.did === st.answer ? 0 : price[st.situation]; }));
  const G = cardFacts([priced]).session, W = G.where_the_money_goes;
  ok('mistakes by what they cost: Pair of 10s v 9 (£900 at £600) before Hard 16 v 10 (£0.54 over two)', G.played_differently[0].situation === 'Pair of 10s v 9'
    && G.played_differently[0].cost === 900 && G.played_differently[0].cost_each === 900 && G.played_differently[1].cost === 0.54, JSON.stringify(G.played_differently));
  ok('…each says which way it leans: 16 v 10 stood is too cautious, hitting 20 too aggressive', G.played_differently[1].leaning === 'too cautious' && G.played_differently[0].leaning === 'too aggressive'
    && G.leaning.too_cautious === 2 && G.leaning.too_aggressive === 1, JSON.stringify(G.leaning));
  ok('the house edge on £3,900 of main bets over 7 box-rounds: £26.52', W.from_the_house_edge_on_main_bets === 26.52 && W.main_bet_average === 557.14, JSON.stringify(W));
  ok('…mistakes £900.54; side bets £23.36 (Pairs £17.37, TriLux £5.99)', W.from_mistakes === 900.54 && W.from_side_bets === 23.36
    && W.side_bets_each.pairs === 17.37 && W.side_bets_each.trilux === 5.99, JSON.stringify(W));
  ok('…in all £950.42 expected; mistakes 95% of it', W.expected_cost_this_session === 950.42 && W.share_pct.mistakes === 95 && W.share_pct.house_edge === 3 && W.share_pct.side_bets === 2, JSON.stringify(W.share_pct));
  ok('…he is +£3,000: £3,950.42 of luck', W.actual_result === 3000 && W.luck === 3950.42);
  ok('…per round: house £3.79, mistakes £128.65, side bets £3.34', JSON.stringify(W.per_round) === '{"house_edge":3.79,"mistakes":128.65,"side_bets":3.34}', JSON.stringify(W.per_round));
  ok('…and one normal swing of the main result over these rounds: £1,695.17', W.normal_swing_of_the_main_result === 1695.17, String(W.normal_swing_of_the_main_result));
  ok('unpriced (older) decisions still count, just without a £', cardFacts([night]).session.played_differently[0].cost_each === null);
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
