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
  ok('Pairs £5.79, Super3 £11.07 of every £100 (advisor.js)', SIDE_COST_PER_100.pairs === p(sb.pairs) && SIDE_COST_PER_100.super3 === p(sb.super), JSON.stringify([p(sb.pairs), p(sb.super)]));
  // TriLux three of a kind pays 33 to 1 at the Hippodrome (v1.4.109); the game's engine pays 30.
  const C = globalThis.BJFCardFigures, E = C.sideEdges(), trips = C.chances().trips;
  ok('TriLux £4.41 of every £100 at the Hippodrome\'s 33 to 1 (figures.js, the card\'s own exact figures)', SIDE_COST_PER_100.trilux === p(E.trilux) && C.SIDE_COST_PER_100.trilux === p(E.trilux), String(p(E.trilux)));
  ok('…the engine\'s £5.99 at 30 to 1, less 3 × the chance of three of a kind (1 in 190)', Math.abs(-sb.trilux - 3 * trips - -E.trilux) < 1e-6 && p(sb.trilux) === 5.99 && Math.floor(1 / trips) === 190,
    JSON.stringify([-sb.trilux, 3 * trips, -E.trilux]));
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
  ok('…mistakes £900.54; side bets £21.78 (Pairs £17.37, TriLux £4.41 at 33 to 1)', W.from_mistakes === 900.54 && W.from_side_bets === 21.78
    && W.side_bets_each.pairs === 17.37 && W.side_bets_each.trilux === 4.41, JSON.stringify(W));
  ok('…in all £948.84 expected; mistakes 95% of it', W.expected_cost_this_session === 948.84 && W.share_pct.mistakes === 95 && W.share_pct.house_edge === 3 && W.share_pct.side_bets === 2, JSON.stringify(W.share_pct));
  ok('…he is +£3,000: £3,948.84 of luck', W.actual_result === 3000 && W.luck === 3948.84);
  ok('…per round: house £3.79, mistakes £128.65, side bets £3.11', JSON.stringify(W.per_round) === '{"house_edge":3.79,"mistakes":128.65,"side_bets":3.11}', JSON.stringify(W.per_round));
  ok('…and one normal swing of the main result over these rounds: £1,695.17', W.normal_swing_of_the_main_result === 1695.17, String(W.normal_swing_of_the_main_result));
  ok('unpriced (older) decisions still count, just without a £', cardFacts([night]).session.played_differently[0].cost_each === null);
}

console.log('\nWHAT A PROFIT RESTS ON, BY UP-CARD (v1.4.69)');
{
  const M = cardFacts([night]).session.money;
  ok('result £3,000: main bets £1,200, side bets £1,800', M.total === 3000 && M.main_net === 1200 && M.side_net === 1800, JSON.stringify(M));
  ok('…the biggest winning round (blackjack, +£1,200) out: +£1,800', M.biggest_winning_round === 1200 && M.without_the_biggest_winning_round === 1800, JSON.stringify(M));
  ok('…side bets without their biggest hit (Pairs colour pair, +£1,000): +£800', M.biggest_side_bet_hit.product === 'Pairs' && M.biggest_side_bet_hit.net === 1000
    && M.side_bets_without_their_biggest_hit === 800, JSON.stringify(M.biggest_side_bet_hit));
  const U = cardFacts([night]).session.by_dealer_up_card;
  ok('by up-card: 5, 6, 7, 9, 10 in order (J/Q/K count as 10)', U.map((x) => x.up).join() === '5,6,7,9,10', U.map((x) => x.up).join());
  const ten = U.find((x) => x.up === '10');
  ok('…v 10: 3 hands, won 1 lost 2, main −£400, 2 decisions both off the card', ten.hands === 3 && ten.won === 1 && ten.lost === 2 && ten.main_net === -400
    && ten.decisions === 2 && ten.off_card === 2, JSON.stringify(ten));
  ok('…v 6: the blackjack is a win, +£1,200; v 7: one push', U.find((x) => x.up === '6').won === 1 && U.find((x) => x.up === '6').main_net === 1200
    && U.find((x) => x.up === '7').push === 1);
  const priced = JSON.parse(JSON.stringify(night));
  priced.lookups.forEach((e) => (e.steps || []).forEach((st) => { st.ev_cost = st.did === st.answer ? 0 : 0.1; }));
  const U2 = cardFacts([priced]).session.by_dealer_up_card;
  ok('…mistakes priced at his stake: v 10 £90 (£400 and £500 at 10%), v 9 £60', U2.find((x) => x.up === '10').mistakes_cost === 90 && U2.find((x) => x.up === '9').mistakes_cost === 60,
    JSON.stringify(U2.map((x) => [x.up, x.mistakes_cost])));
  const A2 = cardFacts([earlier, night]).all_sessions;
  ok('all sessions beside it: 2 sessions, 8 rounds, the same money', A2.sessions === 2 && A2.rounds === 8 && A2.money.total === 3000, JSON.stringify(A2).slice(0, 200));
}

console.log('\nTHE CARD CHECK (v1.4.69): no more of a card than six decks hold');
{
  const C = globalThis.BJFCardFigures;
  const five = (n, s = 'D') => Array.from({ length: n }, () => ({ r: '5', s }));
  ok('six 5♦ in a round can be; a seventh cannot', C.check(five(6)).length === 0 && C.problemText(C.check(five(7))) === '5♦ ×7');
  ok('without suits, 24 of a rank can be; 25 cannot', C.check(five(24, '')).length === 0 && C.problemText(C.check(five(25, ''))) === '5s ×25');
  ok('10, J, Q, K are different cards', C.check([...Array(6)].flatMap(() => [{ r: '10', s: 'S' }, { r: 'K', s: 'S' }])).length === 0);
  // The dealer's cards are on every hand of the round: counted once.
  const d = { dealer: ['5', '5', '5'], dealer_suits: ['D', 'D', 'D'], up: '5', up_suit: 'D' };
  const ok3 = [{ ...d, id: 'p', box: 1, cards: ['5', '5'], suits: ['D', 'D'] }, { ...d, id: 'q', box: 2, cards: ['10', '10'], suits: ['S', 'S'] }];
  ok('the dealer\'s cards count once, not once per hand (3 + 2 = five 5♦)', C.check(C.roundCards(ok3)).length === 0);
  const bad = [{ ...d, id: 'p', box: 1, cards: ['5', '5'], suits: ['D', 'D'] }, { ...d, id: 'q', box: 2, cards: ['5', '5', '5'], suits: ['D', 'D', 'D'] }];
  ok('…3 for the dealer and 5 on the boxes: eight 5♦, flagged', C.problemText(C.check(C.roundCards(bad))) === '5♦ ×8');

  // A session with that round in it (+£379,450 of Super3 on impossible suited trips).
  const T2 = (m) => `2026-12-19T23:${String(m).padStart(2, '0')}:00.000Z`;
  const tested = { id: 'visit-test', casino: 'hippodrome', played_on: '2026-12-19', net: 379450, net_source: 'card', lookups: [
    { id: 'g1', round: 'ok1', at: T2(1), box: 1, cards: ['10', '7'], up: '9', result: 'lost', units: -1, money: -500, bet: { main: 500 } },
    ...bad.map((e) => ({ ...e, round: 'bad', at: T2(16), result: 'lost', units: -1, money: -500, bet: { main: 500, trilux: 400, super3: 400 },
      side: { trilux: 'Three of a kind', super3: 'Suited trips' }, side_money: 400 * 30 + 400 * 270 })),
  ] };
  const G = cardFacts([tested]);
  ok('cardFacts leaves the impossible round out: 1 round, −£500', G.session.rounds === 1 && G.session.hands === 1 && G.session.money.total === -500, JSON.stringify(G.session.money));
  ok('…and says so: rounds_left_out names round 2, "5♦ ×8"', G.session.rounds_left_out.length === 1 && G.session.rounds_left_out[0].round === 2
    && G.session.rounds_left_out[0].cards === '5♦ ×8', JSON.stringify(G.session.rounds_left_out));
  ok('…no Super3 "suited trips" from it reaches the side-bet figures', !G.session.side_bets.super3 && !G.session.side_bets.trilux, JSON.stringify(G.session.side_bets));
  ok('…as the session before another: its result is the rounds that can be (−£500), not the +£379,450 saved',
    cardFacts([tested, night]).earlier_sessions[0].result === -500, JSON.stringify(cardFacts([tested, night]).earlier_sessions));
  ok('…all sessions count it left out', cardFacts([tested, night]).all_sessions.rounds_left_out === 1);
  ok('which visit it was is kept for the server, and not sent to the AI', G.visitId === 'visit-test' && !JSON.stringify(G).includes('visit-test'));
}

console.log('\nTHE BET ADVISOR (v1.4.74)');
{
  const C = globalThis.BJFCardFigures;
  ok('its costs are the coach\'s (src/card.js, checked against the engine above)', JSON.stringify(C.SIDE_COST_PER_100) === JSON.stringify(SIDE_COST_PER_100) && C.MAIN_COST_PER_100 === MAIN_COST_PER_100);
  const at = (i) => new Date(Date.UTC(2026, 11, 24, 20, 0) + i * 60000).toISOString();
  const mk = (list) => ({ id: 'adv-visit', casino: 'hippodrome', played_on: '2026-12-24', lookups: list.map((x, i) => ({ id: 'a' + i, round: 'r' + i, at: at(i), box: 1, cards: ['10', '7'], up: '9', answer: 'S',
    situation: 'Hard 17 v 9', stake: x.main, bet: { main: x.main, ...(x.side || {}) }, result: x.money > 0 ? 'won' : x.money < 0 ? 'lost' : 'push', units: Math.sign(x.money), money: x.money, ...(x.extra || {}) })) });
  // A calm session: £400 main, £100 Pairs, no chasing.
  const calm = mk(Array.from({ length: 10 }, (_, i) => ({ main: 400, money: i % 2 ? -400 : 400 })));
  let A = C.advise(calm, [calm], { main: 400, pairs: 100, trilux: 0, super3: 0 });
  const by = (k) => A.bets.find((b) => b.key === k);
  ok('calm session: Keep playing, within the normal swing', A.verdict === 'Keep playing' && /normal swing/.test(A.why.join(' ')), JSON.stringify(A.why));
  ok('main £400: Maintain, about £2.72 a round', by('main').advice === 'Maintain' && by('main').cost_per_round === 2.72);
  ok('Pairs £100 at a £400 main: Reduce to £45, where it costs no more than the main bet (£2.72 a round) (v1.4.102)', by('pairs').advice === 'Reduce' && by('pairs').to === 45
    && /more than your main bet \(£2\.72\)\. At £45 it costs no more than your main bet\./.test(by('pairs').reasons[0]), JSON.stringify(by('pairs')));
  ok('TriLux and Super3 off: "Off"', by('trilux').advice === 'Off' && by('super3').advice === 'Off');
  A = C.advise(calm, [calm], { main: 1500, pairs: 25, trilux: 25, super3: 0 });
  ok('main £1,500 with £25 side bets (each 6% of the cost): Maintain', by('pairs').advice === 'Maintain' && by('trilux').advice === 'Maintain', JSON.stringify(A.bets.map((b) => [b.key, b.advice, b.share_pct])));
  A = C.advise(calm, [calm], { main: 1500, pairs: 0, trilux: 50, super3: 25 });
  ok('£1,500 main: TriLux £50 and Super3 £25 both Maintain (each costs less a round than the main bet)', by('trilux').advice === 'Maintain' && by('super3').advice === 'Maintain',
    JSON.stringify(A.bets.map((b) => [b.key, b.advice, b.to])));
  A = C.advise(calm, [calm], { main: 200, pairs: 100, trilux: 100, super3: 100 });
  ok('one rule for every side bet, no "Remove" beside "Reduce": £200 main → Pairs £20, TriLux £30 (33 to 1), Super3 £10', ['pairs', 'trilux', 'super3'].every((k) => by(k).advice === 'Reduce')
    && by('pairs').to === 20 && by('trilux').to === 30 && by('super3').to === 10, JSON.stringify(A.bets.map((b) => [b.key, b.advice, b.to])));
  A = C.advise(calm, [calm], { main: 50, pairs: 10, trilux: 100, super3: 100 });
  ok('…never below £5 (a £50 main: £5 each)', ['pairs', 'trilux', 'super3'].every((k) => by(k).to === 5), JSON.stringify(A.bets.map((b) => [b.key, b.advice, b.to])));
  A = C.advise(calm, [calm], { main: 400, pairs: 0, trilux: 0, super3: 100 });
  ok('Super3 without TriLux: Remove (it does nothing)', by('super3').advice === 'Remove');
  ok('it never says raise anything', ![C.advise(calm, [calm], { main: 50, pairs: 5, trilux: 5, super3: 5 })].some((x) => x.bets.some((b) => /raise|increase/i.test(b.advice))));
  // The £50 floor (v1.4.109): the card's lowest main bet, so the advice never goes below it.
  ok('the floor is the Bets tab\'s lowest main bet: £50', C.MAIN_MIN === 50 && /MAIN_MIN = 50\b/.test(readFileSync(new URL('../public/hippodrome/app.js', import.meta.url), 'utf8')));
  const low = mk([{ main: 50, money: -50 }, { main: 100, money: -100 }, { main: 50, money: 50 }]);
  A = C.advise(low, [low], { main: 50 });
  ok('at £50 after raising once after a loss: Maintain, "Stay at £50, the lowest main bet", never £25', by('main').advice === 'Maintain' && by('main').to == null
    && /a loss does not make the next hand likelier to win\. Stay at £50, the lowest main bet\./.test(by('main').reasons.join(' ')) && !/£25/.test(by('main').reasons.join(' ')), JSON.stringify(by('main')));
  A = C.advise(low, [low], { main: 75 });
  ok('…at £75: Reduce to £50, not £40', by('main').advice === 'Reduce' && by('main').to === 50 && /Go back to £50\./.test(by('main').reasons.join(' ')), JSON.stringify(by('main')));
  const old25 = mk([{ main: 25, money: 25 }, { main: 25, money: -25 }, { main: 25, money: 25 }, { main: 25, money: -25 }, { main: 25, money: 25 }, { main: 100, money: 100 }]);
  A = C.advise(old25, [old25], { main: 100 });
  ok('…a session that began at £25 (before the £50 chips): bets creeping up go back to £50, not £25', by('main').advice === 'Reduce' && by('main').to === 50 && /back to £50 on the main/.test(by('main').reasons.join(' ')), JSON.stringify(by('main')));
  ok('…a raise straight after a loss above the floor still goes back to where he started (£400 → £3,000: £400)', (() => { const up = mk([{ main: 400, money: -400 }, { main: 3000, money: -3000 }]); return C.advise(up, [up], { main: 3000 }).bets[0].to === 400; })());
  // TriLux three of a kind (v1.4.109): 33 to 1 when saved at the Hippodrome's 33, 30 for rounds saved before (their side_money says 30).
  const trips = (x) => C.sideOf({ bet: { main: 50, trilux: 100 }, side: { trilux: 'Three of a kind' }, ...x }, 'trilux');
  ok('TriLux three of a kind: +£3,300 on £100 at 33 to 1; a round saved before 1.4.109 stays +£3,000', trips({ triluxTrips: 33 }).net === 3300 && trips({}).net === 3000 && trips({ triluxTrips: 30 }).net === 3000,
    JSON.stringify([trips({ triluxTrips: 33 }), trips({})]));
  ok('…every other TriLux hand as before: straight 10, flush 5, Mini Royal 100', C.sideOf({ bet: { trilux: 10 }, side: { trilux: 'Straight' } }, 'trilux').net === 100
    && C.sideOf({ bet: { trilux: 10 }, side: { trilux: 'Flush' } }, 'trilux').net === 50 && C.sideOf({ bet: { trilux: 10 }, side: { trilux: 'Mini Royal' } }, 'trilux').net === 1000);
  // Chasing: main raised after losing rounds.
  const chase = mk([{ main: 400, money: -400 }, { main: 800, money: -800 }, { main: 1500, money: -1500 }, { main: 3000, money: -3000 }]);
  A = C.advise(chase, [chase], { main: 3000 });
  ok('main raised after 3 losing rounds: Stop for today; main Reduce back to £400', A.verdict === 'Stop for today' && by('main').advice === 'Reduce' && by('main').to === 400, JSON.stringify([A.verdict, by('main')]));
  // Stop-loss: 20 main bets down.
  const down = mk(Array.from({ length: 25 }, () => ({ main: 100, money: -100 })));
  A = C.advise(down, [down], { main: 100 });
  ok('down £2,500 at £100 (25 bets): Stop for today', A.verdict === 'Stop for today' && /20 main bets/.test(A.why.join(' ')), JSON.stringify(A.why));
  // Tiring: mistakes pile up in the second half.
  const tired = mk(Array.from({ length: 24 }, (_, i) => ({ main: 100, money: i % 2 ? 100 : -100,
    extra: i >= 18 ? { steps: [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10', ev_cost: 0.01 }] } : {} })));
  A = C.advise(tired, [tired], { main: 100 });
  ok('6 mistakes late, none early: Take a break', A.verdict === 'Take a break' && /second half/.test(A.why.join(' ')), JSON.stringify(A.why));
  const bad3 = mk([{ main: 400, money: -400 }, { main: 400, money: -400 }, { main: 400, money: -400 }]);
  ok('down £1,200 in 3 rounds at £400 (swing ±£797): "more than a normal swing", not "within"', /more than a normal swing \(about ±£797\), bad luck/.test(C.advise(bad3, [bad3], { main: 400 }).why.join(' ')), C.advise(bad3, [bad3], { main: 400 }).why.join(' '));
  // v1.4.77: the simulation, bets creeping up, mistakes lately.
  const E = C.sideEdges();
  ok('the simulation\'s side bets are exact: −5.79% Pairs, −5.99% TriLux, −11.07% Super3 (the engine\'s)', Math.round(-E.pairs * 10000) / 100 === SIDE_COST_PER_100.pairs
    && Math.round(-E.trilux * 10000) / 100 === SIDE_COST_PER_100.trilux && Math.round(-E.super3 * 10000) / 100 === SIDE_COST_PER_100.super3, JSON.stringify(E));
  const S1 = C.simulate({ main: 400, pairs: 100, trilux: 100, super3: 100 }), S2 = C.simulate({ main: 400 });
  ok('50 rounds at £400 + £100 on each side bet: on average about −£1,280 (±10%); the main alone about −£136 (±£200)', Math.abs(S1.expected + 1278) < 130 && Math.abs(S2.expected + 136) < 200, JSON.stringify([S1, S2]));
  ok('…the side bets widen the range (8 in 10 between) and make a losing session likelier', S1.high - S1.low > S2.high - S2.low && S1.down_pct > S2.down_pct, JSON.stringify([S1, S2]));
  ok('…and the same figures every time (a fixed seed: the advice does not flicker)', JSON.stringify(C.simulate({ main: 400, pairs: 100 })) === JSON.stringify(C.simulate({ main: 400, pairs: 100 })));
  A = C.advise(calm, [calm], { main: 400, pairs: 100, trilux: 0, super3: 0 });
  ok('the advisor plays out the next 50 rounds at his bets and at the advised ones (Pairs off)', A.simulation && A.simulation.now.rounds === 50 && A.simulation.advised
    && A.simulation.advised.expected > A.simulation.now.expected, JSON.stringify(A.simulation));
  const creepV = mk([...Array.from({ length: 6 }, () => ({ main: 200, money: 200 }))]);
  A = C.advise(creepV, [creepV], { main: 500 });
  ok('started at £200 a round, now £500 (2.5×): Take a break; main back to £200', A.verdict === 'Take a break' && by('main').advice === 'Reduce' && by('main').to === 200
    && /2\.5×/.test(A.why.join(' ')), JSON.stringify([A.verdict, A.why, by('main')]));
  const lately = mk(Array.from({ length: 12 }, (_, i) => ({ main: 100, money: 0,
    extra: i >= 8 ? { steps: [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10', ev_cost: 0.01 }] } : {} })));
  A = C.advise(lately, [lately], { main: 100 });
  ok('4 plays off the card in the last 10 rounds: Take a break', A.verdict === 'Take a break' && /last 10 rounds/.test(A.why.join(' ')), JSON.stringify(A.why));
  const FB = cardFacts([calm], { stakes: { main: 400, pairs: 100 } }).bet_advisor;
  ok('the coach is told the advisor\'s decisions, reasons and the next 50 rounds', FB && FB.bets.find((b) => b.bet === 'Pairs').advice === 'Reduce' && FB.bets.find((b) => b.bet === 'Pairs').to === 45 && FB.next_50_rounds.now.rounds === 50
    && FB.session_call === 'Keep playing', JSON.stringify(FB).slice(0, 300));
  ok('…without stakes sent, at his last round\'s bets (£400)', cardFacts([calm]).bet_advisor.bets[0].stake === 400);
  ok('no session yet: Keep playing, "No rounds yet"', C.advise(null, [], { main: 400 }).verdict === 'Keep playing');
}

console.log('\nFROM YOUR CARDS (v1.4.80): what happened, never a prediction');
{
  const C = globalThis.BJFCardFigures, P = C.chances();
  ok('six decks: a pair 7.40%, a perfect pair 1.61%, three of a kind 0.52%, suited trips 0.021%', Math.round(P.pair * 10000) === 740 && Math.round(P.perfect * 10000) === 161
    && Math.round(P.trips * 10000) === 52 && Math.round(P.suitedTrips * 100000) === 21, JSON.stringify(P));
  const at = (i) => new Date(Date.UTC(2026, 11, 24, 20, 0) + i * 60000).toISOString();
  const S = ['S', 'H', 'D', 'C'];
  // 40 rounds with real-looking cards; 4 pairs (one perfect); 16 v 10 stood 3 times (card: Hit).
  const L = [];
  const pick = (i, k) => ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'][(i * 7 + k * 5) % 13];
  for (let i = 0; i < 40; i++) {
    const pair = i % 10 === 0, c1 = pick(i, 1), c2 = pair ? c1 : pick(i, 2);
    const e = { id: 'c' + i, round: 'q' + i, at: at(i), box: 1, cards: [c1, c2], suits: [S[i % 4], S[(i + (i === 0 ? 0 : 1)) % 4]], up: pick(i, 3), up_suit: S[(i + 2) % 4],
      answer: 'S', situation: 'Hard 17 v 9', stake: 100, bet: { main: 100 }, result: 'lost', units: -1, money: -100 };
    if (i < 3) e.steps = [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10', ev_cost: 0.02 }];
    L.push(e);
  }
  const V = { id: 'cards-visit', casino: 'hippodrome', played_on: '2026-12-24', lookups: L };
  const R = C.cardsReport([V]);
  ok('decisions by kind of hand: Hard 12 to 16, 3 of 3 off the card, −£6', R.decisions_by_hand[0].kind === 'Hard 12 to 16' && R.decisions_by_hand[0].off === 3 && R.decisions_by_hand[0].cost === 6, JSON.stringify(R.decisions_by_hand));
  ok('…the costliest spot: Hard 16 v 10, stood 3 of 3, the card says Hit', R.costliest_spots[0].spot === 'Hard 16 v 10' && R.costliest_spots[0].off === 3 && R.costliest_spots[0].times === 3 && R.costliest_spots[0].he_did.S === 3, JSON.stringify(R.costliest_spots));
  const pr = R.side_bet_hands.find((x) => x.hand.startsWith('A pair'));
  ok('the hands the side bets pay on: 4 pairs in 40 starting hands, six decks give about 3, "about normal"', pr.got === 4 && pr.out_of === 40 && pr.six_decks_give === 3 && pr.verdict === 'about normal', JSON.stringify(pr));
  ok('…with the perfect pair among them (same suit: 1)', R.side_bet_hands.find((x) => x.hand.startsWith('A perfect')).got === 1);
  ok('it says it is not a prediction', /never a prediction/.test(R.note));
  // Test taps: the same pair over and over, all hearts.
  const T = { id: 'taps', casino: 'hippodrome', played_on: '2026-12-24', lookups: Array.from({ length: 30 }, (_, i) => ({ id: 't' + i, round: 't' + i, at: at(i), box: 1,
    cards: ['7', '7'], suits: ['H', 'H'], up: '7', up_suit: 'H', answer: 'P', situation: 'Pair of 7s v 7' })) };
  const R2 = C.cardsReport([T]);
  ok('test taps (30 × 7♥ 7♥ v 7♥): pairs "more than usual", ranks and suits do not look like a shoe, ♥ 100%', R2.side_bet_hands[0].verdict === 'more than usual'
    && R2.ranks.looks_like_a_shoe === false && R2.suits.looks_like_a_shoe === false && R2.suits.most.label === '♥' && R2.suits.most.share_pct === 100, JSON.stringify([R2.ranks, R2.suits]));
  const one = C.cardsReport([{ id: 'sf', casino: 'hippodrome', played_on: '2026-12-24', lookups: [{ id: 's1', round: 's1', at: at(1), box: 1, cards: ['7', '8'], suits: ['H', 'H'], up: '9', up_suit: 'H', answer: 'S', situation: 'Hard 15 v 9' },
    ...Array.from({ length: 4 }, (_, i) => ({ id: 's' + (i + 2), round: 's' + (i + 2), at: at(i + 2), box: 1, cards: ['2', 'K'], suits: ['S', 'D'], up: '6', up_suit: 'C', answer: 'S', situation: 'Hard 12 v 6' }))] }]);
  const sf = one.side_bet_hands.find((x) => x.hand === 'A straight flush');
  ok('one straight flush in 5 hands (about 1 in 100): "more than usual", six decks give "<0.1"', sf.got === 1 && sf.verdict === 'more than usual' && sf.six_decks_give === '<0.1', JSON.stringify(sf));
  ok('…no pair in 5 (about 0.37 expected): "about normal"', one.side_bet_hands[0].got === 0 && one.side_bet_hands[0].verdict === 'about normal', JSON.stringify(one.side_bet_hands[0]));
  const A = C.advise(V, [V], { main: 100, pairs: 25 });
  ok('the bet advice is the same with or without the cards (past cards never change it)', JSON.stringify(A.bets.map((b) => [b.key, b.advice, b.to])) === JSON.stringify(C.advise(V, [V], { main: 100, pairs: 25 }, { cards: false }).bets.map((b) => [b.key, b.advice, b.to])));
  ok('…but each bet says what its cards did: Pairs "4 in 40 hands; six decks give about 3 (about normal)"', /From your cards: a pair \(first two cards\) came 4 in 40 hands; six decks give about 3 \(about normal\)\. Luck either way/.test(A.bets.find((b) => b.key === 'pairs').reasons.join(' ')),
    A.bets.find((b) => b.key === 'pairs').reasons.join(' '));
  ok('…and the main bet names the costliest spot', /From your cards: your costliest spot is Hard 16 v 10 \(off the card 3 of 3, £6\)/.test(A.bets[0].reasons.join(' ')), A.bets[0].reasons.join(' '));
  const FC = cardFacts([V]).from_your_cards;
  ok('the coach is told from_your_cards, with the note that it is never a prediction', FC && FC.costliest_spots[0].spot === 'Hard 16 v 10' && /never a prediction/.test(FC.note) && FC.side_bet_hands.length >= 3);
}

console.log('\nTHE PLAN\'S FIXED PARTS (v1.4.83): worked out by the app, not the model');
{
  const priced = JSON.parse(JSON.stringify(night));
  const price = { 'Hard 16 v 10': 0.0006, 'Pair of 10s v 9': 1.5 };
  priced.lookups.forEach((e) => (e.steps || []).forEach((st) => { st.ev_cost = st.did === st.answer ? 0 : price[st.situation]; }));
  const G = cardFacts([priced], { stakes: { main: 50 } });
  ok('hands to remember, costliest first, with the card\'s own play: Pair of 10s v 9 → Stand (you hit, £900), Hard 16 v 10 → Hit (you stood, twice)',
    G.hand_rules[0].hand === 'Pair of 10s v 9' && G.hand_rules[0].play === 'Stand' && G.hand_rules[0].he_did === 'Hit' && G.hand_rules[0].cost === 900
    && G.hand_rules[1].hand === 'Hard 16 v 10' && G.hand_rules[1].play === 'Hit' && G.hand_rules[1].times_off === 2 && G.hand_rules[1].scope === 'this session', JSON.stringify(G.hand_rules));
  ok('the stop point at £50 main: stop at −£1,000 (20 bets); break after round 150; he is +£3,000 now', JSON.stringify(G.limits) === JSON.stringify({ stop_if_down: 1000, session_now: 3000, left_before_stop: 1000, rounds_played: 7, break_at_round: 150 }), JSON.stringify(G.limits));
  ok('…no main bet set: no stop point', cardFacts([priced], { stakes: { main: 0 } }).limits === null);
  ok('followed the card on everything: no hands to remember', cardFacts([earlier]).hand_rules.length === 0);
}

console.log('\nANALYSIS CONFIDENCE (v1.4.90): about his past hands, never a prediction');
{
  const C = globalThis.BJFCardFigures;
  const at = (i) => new Date(Date.UTC(2026, 11, 24, 20, 0) + i * 60000).toISOString();
  const S = ['S', 'H', 'D', 'C'], RK = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const mkv = (n, pairEvery, spotTimes) => ({ id: 'conf' + n, casino: 'hippodrome', played_on: '2026-12-24', lookups: Array.from({ length: n }, (_, i) => {
    const c1 = RK[(i * 7) % 13], c2 = pairEvery && i % pairEvery === 0 ? c1 : RK[(i * 7 + 5) % 13];
    const e = { id: 'v' + i, round: 'q' + i, at: at(i), box: 1, cards: [c1, c2], suits: [S[i % 4], S[(i + 1) % 4]], up: RK[(i * 3 + 2) % 13], up_suit: S[(i + 2) % 4], answer: 'S', situation: 'Hard 17 v 9' };
    if (i < spotTimes) e.steps = [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10', ev_cost: 0.0006 }];
    return e;
  }) });
  const few = C.confidence(C.cardsReport([mkv(10, 0, 1)]));
  const pr = (cf) => cf.patterns.find((x) => x.pattern.startsWith('A pair'));
  ok('10 hands, no pair (six decks give 0.7): "Insufficient", about 4 more hands for Low', pr(few).level === 'Insufficient' && pr(few).more_hands === 4 && few.hands === 10, JSON.stringify(pr(few)));
  const mid = C.confidence(C.cardsReport([mkv(100, 13, 4)]));
  ok('100 hands, 8 pairs (about 7.4): "about normal", "Moderate", about 171 more hands for High', /about normal/.test(pr(mid).finding) && pr(mid).level === 'Moderate' && pr(mid).more_hands === 171, JSON.stringify(pr(mid)));
  const sp = mid.patterns.find((x) => x.kind === 'decision');
  ok('a spot met 4 times: "Low"; meet it 1 more time for Moderate', sp.pattern === 'Hard 16 v 10' && sp.level === 'Low' && sp.more_times === 1, JSON.stringify(sp));
  const taps = C.confidence(C.cardsReport([mkv(60, 2, 0)]));
  ok('30 pairs in 60 hands (about 4.4): "more than usual", far from chance: "High"', /more than usual/.test(pr(taps).finding) && pr(taps).level === 'High', JSON.stringify(pr(taps)));
  ok('the milestone is 1,000 hands; the note says it is not a prediction; no accuracy percentage anywhere', mid.milestone === 1000 && /not in predicting the next round/.test(mid.note)
    && !/\d%/.test(JSON.stringify(mid.patterns)), mid.note);
  ok('only the bets he plays when asked (Pairs: the two pair rows, and his spots)', C.confidence(C.cardsReport([mkv(100, 13, 4)]), ['Pairs']).patterns.filter((x) => x.kind === 'side bet').length === 2);
}

console.log('\nHIS PRACTICE COUNTS FOR HIS PLAY (v1.4.99), kept apart from the casino');
{
  const C = globalThis.BJFCardFigures;
  ok('the same hand however it is labelled: "Pair of 10s v 10" = "Pair 10s v 10" = "Pair Ks v K"; "Hard 14, 4 cards v 2" = "Hard 14 v 2"',
    C.canonSit('Pair of 10s v 10') === C.canonSit('Pair 10s v 10') && C.canonSit('Pair Ks v K') === 'P:10:10' && C.canonSit('Hard 14, 4 cards v 2') === C.canonSit('Hard 14 v 2')
    && C.canonSit('Pair of Aces v 2') === C.canonSit('Pair As v 2'));
  const at = (i) => new Date(Date.UTC(2026, 11, 24, 20, 0) + i * 60000).toISOString();
  const V = { id: 'pv', casino: 'hippodrome', played_on: '2026-12-24', lookups: Array.from({ length: 4 }, (_, i) => ({ id: 'p' + i, round: 'p' + i, at: at(i), box: 1, cards: ['10', 'K'],
    suits: ['S', 'D'], up: 'K', up_suit: 'H', answer: 'S', situation: 'Pair of 10s v 10', stake: 100,
    steps: [{ cards: ['10', 'K'], answer: 'S', did: i < 3 ? 'P' : 'S', situation: 'Pair of 10s v 10', ev_cost: 0.2 }] })) };
  const practice = { rounds: 1200, decisions: 2600, mistakes: 9, situations: { 'Pair 10s v 10': { n: 40, wrong: 0, correct: 'Stand' }, 'Soft 18 v 9': { n: 30, wrong: 6, correct: 'Hit' }, 'Hard 12 v 3': { n: 2, wrong: 1, correct: 'Hit' } } };
  const CF = C.confidence(C.cardsReport([V]), null, practice);
  const ten = CF.patterns.find((x) => x.pattern === 'Pair of 10s v 10');
  ok('a casino mistake with his practice beside it: "casino: off the card 3 of 4 · practice: off 0 of 40: right in practice, it slips at the table"; High (44 times)',
    ten.finding === 'casino: off the card 3 of 4 · practice: off 0 of 40: right in practice, it slips at the table' && ten.level === 'High' && ten.about === 'your play, with practice', JSON.stringify(ten));
  const soft = CF.patterns.find((x) => x.pattern === 'Soft 18 v 9');
  ok('a practice habit not yet met at the casino: "casino: not met yet · practice: off 6 of 30", High', soft && soft.finding === 'casino: not met yet · practice: off 6 of 30' && soft.level === 'High', JSON.stringify(soft));
  ok('…practice spots met under 3 times are left out; the totals are given (1,200 rounds, 2,600 decisions)', !CF.patterns.find((x) => /Hard 12 v 3/.test(x.pattern))
    && CF.practice.rounds === 1200 && CF.practice.decisions === 2600);
  ok('without practice (signed out): the casino hands only, as before', C.confidence(C.cardsReport([V])).practice === null
    && C.confidence(C.cardsReport([V])).patterns.find((x) => x.pattern === 'Pair of 10s v 10').finding === 'casino: off the card 3 of 4');
  ok('his practice never touches the side-bet rows (the practice shoe is the app\'s own)', JSON.stringify(CF.patterns.filter((x) => x.kind === 'side bet'))
    === JSON.stringify(C.confidence(C.cardsReport([V])).patterns.filter((x) => x.kind === 'side bet')));
}

console.log('\nHIS HABITS (v1.4.108), from his practice');
{
  const C = globalThis.BJFCardFigures;
  // 10,000 decisions, 30 off the card overall (0.3%): his base rate.
  const practice = { rounds: 4000, decisions: 10000, mistakes: 30, situations: {
    'Pair 8s v 9': { n: 30, wrong: 5, correct: 'Split', chose: { Hit: 5 } },
    'Hard 10 v 9': { n: 202, wrong: 6, correct: 'Hit', chose: { Hit: 6 } },
    'Hard 12 v 4': { n: 480, wrong: 5, correct: 'Stand', chose: { Hit: 5 } },
    'Hard 16 v 10': { n: 2300, wrong: 7, correct: 'Hit', chose: { Stand: 7 } },        // 0.3%: his base rate, not a habit
    'Soft 18 v 9': { n: 40, wrong: 2, correct: 'Hit', chose: { Stand: 2 } },           // 5%, but only 2 times
    'Hard 20 v 6': { n: 6948, wrong: 5, correct: 'Stand', chose: { Hit: 5 } },
  } };
  const hs = C.habits(practice, 3);
  ok('habits: most often off the card first: 8,8 v 9, then Hard 10 v 9, then Hard 12 v 4', hs.map((x) => x.hand).join(' | ') === '8,8 v 9 | Hard 10 v 9 | Hard 12 v 4', JSON.stringify(hs));
  ok('…not a habit: a hand met often at his usual rate (16 v 10, 7 of 2,300), or off the card only twice', !C.habits(practice, 9).some((x) => /16 v 10|Soft 18/.test(x.hand)));
  ok('…each with what he usually played instead (8,8 v 9: Hit)', hs[0].usually === 'Hit' && hs[0].off === 5 && hs[0].times === 30 && hs[0].key === 'P:8:9');
  ok('…no practice (signed out): no habits', C.habits(null).length === 0 && C.habits({ situations: {} }).length === 0);
  ok('"1 time in 6" for 5 of 30, "1 time in 275" for 4 of 1,100, "1 time in 34" for 6 of 202; "3 of 7 times" (not near a round 1 in N)',
    C.oneIn(5, 30) === '1 time in 6' && C.oneIn(4, 1100) === '1 time in 275' && C.oneIn(6, 202) === '1 time in 34' && C.oneIn(3, 7) === '3 of 7 times',
    [C.oneIn(5, 30), C.oneIn(4, 1100), C.oneIn(6, 202), C.oneIn(3, 7)].join(' / '));
  ok('sitName: P:A:A "A,A v A", S:18:10 "Soft 18 v 10", H:16:10 "Hard 16 v 10"', C.sitName('P:A:A') === 'A,A v A' && C.sitName('S:18:10') === 'Soft 18 v 10' && C.sitName('H:16:10') === 'Hard 16 v 10');

  const after = { win: { rounds: 4400, decisions: 13000, off_chart: 12, raised: 1500, lowered: 480, timed: 4300, seconds: 12.8 },
                  loss: { rounds: 4700, decisions: 14000, off_chart: 22, raised: 550, lowered: 900, timed: 4600, seconds: 10.2 } };
  const av = C.afterView(after);
  ok('after a loss: 2.6 s sooner (10.2 s against 12.8 s)', av.pace && av.pace.sooner_s === 2.6 && av.pace.after_loss_s === 10.2, JSON.stringify(av.pace));
  ok('…off the card 1.7× as often (1.6 against 0.9 per 1,000 decisions)', av.off_card && av.off_card.times === 1.7 && av.off_card.after_loss_per_1000 === 1.6 && av.off_card.after_win_per_1000 === 0.9, JSON.stringify(av.off_card));
  ok('…raises after a win 34%, after a loss 12%', av.raise.after_win_pct === 34 && av.raise.after_loss_pct === 12, JSON.stringify(av.raise));
  const same = C.afterView({ win: { ...after.win }, loss: { ...after.loss, seconds: 12.6, off_chart: 13 } });
  ok('no difference worth saying: no pace line, no off-the-card line (the raise figures stay)', same && same.pace === null && same.off_card === null && same.raise);
  ok('under 30 rounds after a win or a loss: nothing said', C.afterView({ win: { ...after.win, rounds: 29 }, loss: after.loss }) === null && C.afterView(null) === null);

  const cs = C.costShare({ cost: { staked_main: 85000, staked_side: 20000, rounds_priced: 925, expected_main: 360, expected_side: 760 } });
  ok('side bets: 19% of what he put out, 68% of what the table cost him', cs.side_staked_pct === 19 && cs.side_cost_pct === 68, JSON.stringify(cs));
  ok('…too few priced rounds: the cost share is left out', C.costShare({ cost: { staked_main: 100, staked_side: 30, rounds_priced: 10, expected_main: 1, expected_side: 3 } }).side_cost_pct === null);
}

console.log('\nHIS PRACTICE ON THE SERVER (v1.4.108): what he played instead, the cost, after a win / a loss');
{
  const { practiceFromFragments, practiceAfterFrom } = await import('../src/digest.js');
  const frag = (sit) => ({ figures: { v: 2, rounds: 10, firstRound: 1, lastRound: 10, exposure: { initialMain: { amount: 0, round: null }, hand: { amount: 0, round: null }, round: { amount: 0, round: null } },
    side: {}, books: { checked: 0, mismatched: 0, firstMismatch: null }, situations: sit,
    skill: { rounds: 10, decisions: 20, priced: 20, mistakes: 1, pricedMistakes: 1, mistakesCost: 1, expectedMain: -6.8, expectedSide: -17.4, actualMain: 0, actualSide: 0 } } });
  const P = practiceFromFragments([{ id: 'a', total_main_staked: 1000, total_side_staked: 300 }, { id: 'b', total_main_staked: 500, total_side_staked: 0 }],
    [frag({ 'Pair 8s v 9': { n: 3, wrong: 1, cost: 0, priced: 0, correct: 'Split', chose: { Hit: 1 } } }),
     frag({ 'Pair 8s v 9': { n: 2, wrong: 1, cost: 0, priced: 0, correct: 'Split', chose: { Hit: 1 } }, 'Hard 20 v 6': { n: 4, wrong: 0, cost: 0, priced: 0, correct: 'Stand', chose: {} } })]);
  ok('what he played instead, added up across sessions (Hit 2 of 5), only where he went off the card', JSON.stringify(P.situations['Pair 8s v 9']) === '{"n":5,"wrong":2,"correct":"Split","chose":{"Hit":2}}'
    && !('chose' in P.situations['Hard 20 v 6']), JSON.stringify(P.situations));
  ok('the cost: £1,500 main and £300 side put out; £13.60 and £34.80 expected over 20 priced rounds', P.cost.staked_main === 1500 && P.cost.staked_side === 300
    && P.cost.expected_main === 13.6 && P.cost.expected_side === 34.8 && P.cost.rounds_priced === 20, JSON.stringify(P.cost));
  const AF = practiceAfterFrom([{ after: 'loss', rounds: 40, decisions: 100, slips: 3, raised: 4, lowered: 9, timed: 38, ms: 10234 },
    { after: 'win', rounds: 42, decisions: 110, slips: 1, raised: 14, lowered: 2, timed: 41, ms: 12811 }]);
  ok('after a loss / a win from the database rows: seconds to one decimal', AF.loss.seconds === 10.2 && AF.win.seconds === 12.8 && AF.loss.off_chart === 3 && AF.win.raised === 14, JSON.stringify(AF));
  ok('…no rows (no practice kept round by round): null', practiceAfterFrom([]) === null);
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
