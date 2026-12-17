/* MBS practice (public/mbs/rules.js): Marina Bay Sands "Blackjack Lucky 8".
 *
 * 1. The chart is Ram's card, cell for cell (copied below from the PDF he sent,
 *    "Ram's MBS Blackjack Ready Reckoner").
 * 2. Every cell is checked against the odds, worked out here independently for
 *    the MBS rules: 8 decks, dealer stands on soft 17, no hole card, a dealer
 *    blackjack takes only the original bet, early surrender except against an
 *    Ace, double any two, double after split.
 * 3. Rounds settle by the GRA rules (Version 5): blackjack 3:2, original bet
 *    only, surrender, split Aces, a split 21 is not a blackjack.
 * 4. Pair and Lucky 8 pay as rules 1.1.8, 1.1.9, 1.1.18 and 4.2 say.
 * 5. Thousands of rounds played by the chart: every bet adds up.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { crypto: globalThis.crypto };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../public/mbs/rules.js', import.meta.url), 'utf8'), ctx);
const M = ctx.BJFMbs;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

// ---------------------------------------------------------------- 1. the card
console.log('\nRAM\'S CARD, CELL FOR CELL (dealer 2 3 4 5 6 7 8 9 10 A)');
const CARD = {
  hard: {
    '4-8': 'H H H H H H H H H H', 9: 'H D D D D H H H H H', 10: 'D D D D D D D D H H', 11: 'D D D D D D D D D H',
    12: 'H H S S S H H H H H', 13: 'S S S S S H H H H H', 14: 'S S S S S H H H R H', 15: 'S S S S S H H H R H',
    16: 'S S S S S H H R R H', '17+': 'S S S S S S S S S S',
  },
  soft: {
    'A,2 / A,3': 'H H H D D H H H H H', 'A,4 / A,5': 'H H D D D H H H H H', 'A,6': 'H D D D D H H H H H',
    'A,7': 'S D D D D S S H H H', 'A,8': 'S S S S S S S S S S', 'A,9': 'S S S S S S S S S S',
  },
  softMany: { 'Soft 17 or less': 'H H H H H H H H H H', 'Soft 18': 'S S S S S S S H H H', 'Soft 19+': 'S S S S S S S S S S' },
  pairs: {
    'A,A': 'P P P P P P P P P P', '10,10': 'S S S S S S S S S S', '9,9': 'P P P P P S P P S S', '8,8': 'P P P P P P P P R P',
    '7,7': 'P P P P P P H H R H', '6,6': 'P P P P P H H H H H', '5,5': 'D D D D D D D D H H', '4,4': 'H H H P P H H H H H',
    '2,2 / 3,3': 'P P P P P P H H H H',
  },
};
const UPS = ['2', '3', '4', '5', '6', '7', '8', '9', 'K', 'A'];   // K stands for every ten-value card
const full = (cards, up) => ({ cards, up, canDouble: cards.length === 2, canSplit: cards.length === 2 && M.samePoints(cards[0], cards[1]), canSurrender: cards.length === 2 && M.upKey(up) !== 'A' });
const rowCheck = (label, row, hands) => {
  const want = row.split(' ');
  const bad = [];
  hands.forEach((h) => UPS.forEach((u, i) => {
    const got = M.recommend(full(h, u + 'D')).action;
    if (got !== want[i]) bad.push(`${h.join(',')} v ${u}: ${got} (card ${want[i]})`);
  }));
  ok(label, bad.length === 0, bad.slice(0, 4).join('; '));
};
// Every two-card hard hand without a pair or an Ace, for each total.
const hardHands = (t) => {
  const out = [];
  for (let a = 2; a <= 10; a++) for (let b = a + 1; b <= 10; b++) if (a + b === t) out.push([a + 'S', b + 'H']);
  return out;
};
rowCheck('hard 5-8 (4 is 2,2)', CARD.hard['4-8'], [5, 6, 7, 8].flatMap(hardHands));
[9, 10, 11, 12, 13, 14, 15, 16].forEach((t) => rowCheck(`hard ${t}`, CARD.hard[t], hardHands(t)));
rowCheck('hard 17-19', CARD.hard['17+'], [17, 18, 19].flatMap(hardHands));
rowCheck('A,2 / A,3', CARD.soft['A,2 / A,3'], [['AS', '2H'], ['AS', '3H']]);
rowCheck('A,4 / A,5', CARD.soft['A,4 / A,5'], [['AS', '4H'], ['AS', '5H']]);
rowCheck('A,6', CARD.soft['A,6'], [['AS', '6H']]);
rowCheck('A,7 (A,7 v 2 is Stand on his card)', CARD.soft['A,7'], [['AS', '7H']]);
rowCheck('A,8', CARD.soft['A,8'], [['AS', '8H']]);
rowCheck('A,9', CARD.soft['A,9'], [['AS', '9H']]);
rowCheck('soft 17 or less, 3+ cards', CARD.softMany['Soft 17 or less'], [['AS', '2H', '3D'], ['AS', '2H', '4D'], ['AS', '3H', '3D'], ['AS', 'AH', '4D']]);
rowCheck('soft 18, 3+ cards', CARD.softMany['Soft 18'], [['AS', '2H', '5D'], ['AS', '3H', '4D'], ['AS', 'AH', '6D']]);
rowCheck('soft 19+, 3+ cards', CARD.softMany['Soft 19+'], [['AS', '3H', '5D'], ['AS', '4H', '5D']]);
rowCheck('A,A', CARD.pairs['A,A'], [['AS', 'AH']]);
rowCheck('10,10 (and K,Q: same point value)', CARD.pairs['10,10'], [['10S', '10H'], ['KS', 'QH'], ['JS', 'JH']]);
['9,9', '8,8', '7,7', '6,6', '5,5', '4,4'].forEach((k) => rowCheck(k, CARD.pairs[k], [[k[0] + 'S', k[0] + 'H']]));
rowCheck('2,2 / 3,3', CARD.pairs['2,2 / 3,3'], [['2S', '2H'], ['3S', '3H']]);

// The card's notes.
const R = (cards, up, o = {}) => M.recommend({ ...full(cards, up), ...o }).action;
ok('"After 3+ cards: treat D or R as HIT" (11 v 5, 16 v 10)', R(['5S', '4H', '2D'], '5D') === 'H' && R(['10S', '4H', '2D'], 'KD') === 'H');
ok('"If not allowed: HIT, except A,7 v 3-6: STAND"', R(['AS', '6H'], '4D', { canDouble: false }) === 'H' && R(['AS', '7H'], '4D', { canDouble: false }) === 'S');
ok('"7,7 vs 10: surrender, otherwise HIT"', R(['7S', '7H'], 'KD', { canSurrender: false }) === 'H');
ok('"8,8 vs 10: surrender, otherwise SPLIT"', R(['8S', '8H'], 'KD', { canSurrender: false }) === 'P');
ok('"Dealer 9: surrender initial hard 16, except pair of 8s (SPLIT)"', R(['10S', '6H'], '9D') === 'R' && R(['8S', '8H'], '9D') === 'P');
ok('no surrender against an Ace: 16 v A is Hit', R(['10S', '6H'], 'AD') === 'H');
ok('a pair the table will not split again (4 hands): play the total', R(['8S', '8H'], '7D', { canSplit: false, canSurrender: false }) === 'H'
  && R(['9S', '9H'], '6D', { canSplit: false }) === 'S' && R(['2S', '2H'], '4D', { canSplit: false }) === 'H');
ok('after a split, 15 v 10 is Hit (no surrender), 11 v 6 Double (DAS)', R(['8S', '7H'], 'KD', { canSurrender: false }) === 'H' && R(['8S', '3H'], '6D', { canSurrender: false }) === 'D');

// ------------------------------------------------------- 2. against the odds
console.log('\nEVERY CELL AGAINST THE ODDS (8 decks, S17, no hole card, original bet only, early surrender except v A)');
/* Card classes 0..9 = 2..9, ten, Ace. Each further card is drawn from the shoe
   less the player's two cards and the dealer's card (no removal after that):
   within a few hundredths of a percent with 413 cards left. Splits are valued
   without re-splitting (slightly low). */
const TEN = 8, ACE = 9;
const val = (c) => (c === ACE ? 1 : c === TEN ? 10 : c + 2);
function probs(removed) {
  const n = Array.from({ length: 10 }, (_, c) => (c === TEN ? 128 : 32));
  removed.forEach((c) => { n[c] -= 1; });
  const tot = n.reduce((a, b) => a + b, 0);
  return n.map((x) => x / tot);
}
function dealerDist(up, p) {        // final totals 17..21 and bust (22), given no dealer blackjack
  const memo = new Map();
  const from = (hard, ace) => {
    const key = hard * 2 + (ace ? 1 : 0);
    if (memo.has(key)) return memo.get(key);
    const best = ace && hard + 10 <= 21 ? hard + 10 : hard;
    const out = new Array(23).fill(0);
    if (best >= 17) { out[Math.min(best, 22)] = 1; memo.set(key, out); return out; }
    for (let c = 0; c < 10; c++) {
      const h = hard + val(c);
      const sub = h > 21 ? (() => { const o = new Array(23).fill(0); o[22] = 1; return o; })() : from(h, ace || c === ACE);
      for (let i = 0; i < 23; i++) out[i] += p[c] * sub[i];
    }
    memo.set(key, out);
    return out;
  };
  const out = new Array(23).fill(0);
  let norm = 0;
  for (let c = 0; c < 10; c++) {
    if ((up === ACE && c === TEN) || (up === TEN && c === ACE)) continue;   // that would be blackjack
    norm += p[c];
    const hard = val(up) + val(c), ace = up === ACE || c === ACE;
    const best = ace && hard + 10 <= 21 ? hard + 10 : hard;
    const sub = best >= 17 ? (() => { const o = new Array(23).fill(0); o[best] = 1; return o; })() : from(hard, ace);
    for (let i = 0; i < 23; i++) out[i] += p[c] * sub[i];
  }
  return out.map((x) => x / norm);
}
function model(up, p) {
  const D = dealerDist(up, p);
  const stand = (t) => { if (t > 21) return -1; let e = D[22]; for (let d = 17; d <= 21; d++) e += d < t ? D[d] : d > t ? -D[d] : 0; return e; };
  const memo = new Map();
  const best = (hard, ace) => (ace && hard + 10 <= 21 ? hard + 10 : hard);
  const hit = (hard, ace) => {      // best of hit/stand after this card, no double
    const k = hard * 2 + (ace ? 1 : 0);
    if (memo.has(k)) return memo.get(k);
    let e = 0;
    for (let c = 0; c < 10; c++) {
      const h = hard + val(c), a = ace || c === ACE;
      e += p[c] * (h > 21 ? -1 : Math.max(stand(best(h, a)), best(h, a) >= 21 ? -Infinity : hit(h, a)));
    }
    memo.set(k, e);
    return e;
  };
  const dbl = (hard, ace) => { let e = 0; for (let c = 0; c < 10; c++) { const h = hard + val(c); e += p[c] * 2 * (h > 21 ? -1 : stand(best(h, ace || c === ACE))); } return e; };
  const split = (x) => {
    let e = 0;
    for (let c = 0; c < 10; c++) {
      const hard = val(x) + val(c), ace = x === ACE || c === ACE, t = best(hard, ace);
      e += p[c] * (x === ACE ? stand(t) : t >= 21 ? stand(t) : Math.max(stand(t), hit(hard, ace), dbl(hard, ace)));
    }
    return 2 * e;
  };
  return { stand, hit, dbl, split, best };
}
const classOf = (code) => { const r = M.rankOf(code); return r === 'A' ? ACE : M.isTen(code) ? TEN : Number(r) - 2; };
/* EVs of every play for a two-card hand, MBS-adjusted: on a dealer blackjack the
   hand loses its original bet only, whatever was doubled or split. */
function evs(cards, up) {
  const pc = cards.map(classOf), uc = classOf(up);
  const p = probs([...pc, uc]);
  const m = model(uc, p);
  const pBJ = uc === ACE ? p[TEN] : uc === TEN ? p[ACE] : 0;
  const hard = pc.reduce((a, c) => a + val(c), 0), ace = pc.includes(ACE), t = m.best(hard, ace);
  const adj = (e) => (1 - pBJ) * e - pBJ;
  const out = { S: adj(m.stand(t)), H: adj(m.hit(hard, ace)), D: adj(m.dbl(hard, ace)) };
  if (pc[0] === pc[1]) out.P = adj(m.split(pc[0]));
  if (uc !== ACE) out.R = -0.5;
  return out;
}
/* A total-dependent chart: a hard total's EVs are the average over every way of
   making it, weighted by how often each is dealt. */
function cellEVs(hands, up) {
  const sum = {}; let w = 0;
  hands.forEach((h) => {
    const wt = h.map(classOf).reduce((a, c) => a * (c === TEN ? 4 : 1), 1);
    const e = evs(h, up);
    Object.keys(e).forEach((k) => { sum[k] = (sum[k] || 0) + wt * e[k]; });
    w += wt;
  });
  Object.keys(sum).forEach((k) => { sum[k] /= w; });
  return sum;
}
const gaps = [];
const closeCalls = [];
function verify(label, hands, upCodes) {
  upCodes.forEach((up) => {
    const e = cellEVs(hands, up);
    const chart = M.recommend(full(hands[0], up)).action;
    const bestA = Object.keys(e).reduce((a, b) => (e[b] > e[a] ? b : a));
    const gap = e[bestA] - e[chart];
    const sorted = Object.values(e).sort((a, b) => b - a);
    if (gap > 1e-9) gaps.push({ cell: `${label} v ${M.upKey(up)}`, chart, best: bestA, gap });
    else if (sorted[0] - sorted[1] < 0.005) closeCalls.push(`${label} v ${M.upKey(up)} ${chart} by ${((sorted[0] - sorted[1]) * 100).toFixed(2)}%`);
  });
}
const upCodes = UPS.map((u) => u + 'C');
for (let t = 5; t <= 19; t++) verify(`hard ${t}`, hardHands(t), upCodes);
['2', '3', '4', '5', '6', '7', '8', '9'].forEach((x) => verify(`A,${x}`, [['AS', x + 'H']], upCodes));
['A', '2', '3', '4', '5', '6', '7', '8', '9', 'K'].forEach((x) => verify(`${x},${x}`, [[x + 'S', x + 'H']], upCodes));
const worst = gaps.slice().sort((a, b) => b.gap - a.gap);
ok('every cell of Ram\'s card is the best play, or within 0.25% of a bet', worst.every((g) => g.gap < 0.0025),
  worst.slice(0, 5).map((g) => `${g.cell}: card ${g.chart}, best ${g.best} by ${(g.gap * 100).toFixed(2)}%`).join('; '));
console.log(`        cells where the odds lean the other way (all tiny): ${worst.length ? worst.map((g) => `${g.cell} ${g.chart}→${g.best} ${(g.gap * 100).toFixed(2)}%`).join(', ') : 'none'}`);
console.log(`        close calls (under 0.5% of a bet): ${closeCalls.length}`);
ok('the MBS-only plays pay here: 11 v 10 Double, A,A v A Split, 8,8 v A Split', (() => {
  const a = evs(['6S', '5H'], 'KC'), b = evs(['AS', 'AH'], 'AC'), c = evs(['8S', '8H'], 'AC');
  return a.D > a.H && b.P > b.H && c.P > c.H;
})());
ok('surrender beats playing on 16 v 10, 15 v 10, 14 v 10 and 16 v 9', (() => {
  return [['10S', '6H', 'KC'], ['10S', '5H', 'KC'], ['10S', '4H', 'KC'], ['10S', '6H', '9C']].every(([a, b, u]) => {
    const e = evs([a, b], u); return e.R > Math.max(e.H, e.S);
  });
})());
ok('…but not 13 v 10 or 15 v 9', (() => [['10S', '3H', 'KC'], ['10S', '5H', '9C']].every(([a, b, u]) => { const e = evs([a, b], u); return e.R < Math.max(e.H, e.S); }))());

// ------------------------------------------------------------- 3. the round
console.log('\nA ROUND SETTLES BY THE MBS RULES');
const play = (cards, bets, moves) => {
  M.clearStack(); M.stack(cards);
  const r = M.deal(bets);
  (moves || []).forEach((m) => M.act(r, m));
  M.clearStack();
  return r;
};
const B = (main = 100, pair = 0, lucky8 = 0) => ({ main, pair, lucky8 });
// Deal order (3.18): box 1, box 2 …, the dealer's card, then box 1's and box 2's second cards.
let r = play(['10S', '9D', 'AS'], [B()]);
ok('deal order: a card to the box, one to the dealer, then the box\'s second', r.boxes[0].hands[0].cards.join() === '10S,AS' && r.dealer[0] === '9D');
r = play(['AS', '7D', 'KH', '10C', '8C'], [B()]);
ok('blackjack pays 3 to 2', r.boxes[0].hands[0].result === 'blackjack' && r.net.main === 150, JSON.stringify(r.net));
r = play(['AS', 'AD', 'KH', 'KC'], [B()]);
ok('blackjack against a dealer blackjack is a stand-off', r.boxes[0].hands[0].result === 'push' && r.net.main === 0 && r.dealer.length === 2);
r = play(['6S', 'KD', '5H', '3C', 'AC'], [B()], ['D']);
ok('11 doubled, dealer blackjack: only the original bet is lost (4.5.1)', r.dealerBlackjack && r.net.main === -100, JSON.stringify(r.net));
r = play(['8S', 'AD', '8H', '3C', '2C', 'KC'], [B()], ['P', 'S', 'S']);
ok('8s split against an Ace, dealer blackjack: the original bet only (4.5.2)', r.boxes[0].hands.length === 2 && r.net.main === -100, JSON.stringify(r.boxes[0].hands.map((h) => [h.cards.join(), h.net])));
r = play(['8S', 'AD', '8H', '8C', '3C', '2C', '2H', '9C', 'KC'], [B()], ['P', 'P', 'D', 'S', 'S']);
ok('split twice and doubled, dealer blackjack: still the original bet only (3.24.3)', r.boxes[0].hands.length === 3 && r.net.main === -100, JSON.stringify(r.boxes[0].hands.map((h) => [h.cards.join(), h.stake, h.net])));
r = play(['8S', 'AD', '8H', '9C', '5C', '3H', 'KC'], [B()], ['P', 'H', 'S']);
ok('split, one hand busts, dealer blackjack: the bust was the original bet, the rest comes back', r.net.main === -100, JSON.stringify(r.boxes[0].hands.map((h) => [h.result, h.net])));
r = play(['10S', 'KD', '6H', 'AC'], [B()], ['R']);
ok('surrender gives up half the bet, even if the dealer then has blackjack', r.boxes[0].hands[0].result === 'surrender' && r.net.main === -50);
r = play(['10S', 'AD', '6H'], [B()]);
ok('no surrender against an Ace', M.legal(r).R === false && M.legal(r).H === true);
r = play(['8S', '6D', '8H', '3C', '9H'], [B()], ['P']);
ok('no surrender after a split; double after split is open', M.legal(r).R === false && M.legal(r).D === true && M.legal(r).P === false);
r = play(['AS', '6D', 'AH', 'KC', '9H', '10D', 'KS'], [B()], ['P']);
ok('split Aces: one card each, a 21 there is not a blackjack and pays 1 to 1', r.phase === 'done' && r.boxes[0].hands[0].result === 'win' && r.boxes[0].hands[0].net === 100 && r.net.main === 200,
  JSON.stringify(r.boxes[0].hands.map((h) => [h.cards.join(), h.result, h.net])) + ' dealer ' + r.dealer.join());
r = play(['AS', '6D', 'AH', 'AC'], [B()], ['P']);
ok('Aces split once only: a third Ace is not split again', r.boxes[0].hands.length === 2 && r.boxes[0].hands.every((h) => h.cards.length === 2 && h.done));
r = play(['8S', '6D', '8H', '8C', '8D', '8C', '2H', '2D', '2S', '2C', '10D', '10H'], [B()], ['P', 'P', 'P']);
ok('no more than four hands from one box', r.boxes[0].hands.length === 4 && M.legal(r).P === false, String(r.boxes[0].hands.length));
r = play(['10S', '6D', '7H', 'AC', '10C'], [B()], ['S']);
ok('dealer stands on soft 17', r.dealer.join() === '6D,AC' && r.boxes[0].hands[0].result === 'push');
r = play(['10S', '6D', '8H', '10C', '5C'], [B()], ['S']);
ok('dealer draws to 16', r.dealer.join() === '6D,10C,5C' && r.boxes[0].hands[0].result === 'lose');
r = play(['10S', '6D', '6H', 'KC'], [B()], ['H']);
ok('a bust loses at once, and the dealer draws nothing for a busted table', r.boxes[0].hands[0].result === 'bust' && r.dealer.length === 1 && r.net.main === -100);
// Box 1 is 10,6 and box 2 is 7,10; the dealer shows 5.
r = play(['10S', '7S', '5D', '6H', '10H', '4C', '9C', 'KC'], [B(), B()], ['H', 'S', 'S']);
ok('two boxes, played in order: box 1 then box 2', r.decisions.map((d) => d.box).join() === '0,0,1' && r.phase === 'done'
  && r.boxes[0].hands[0].result === 'win' && r.boxes[1].hands[0].result === 'win', JSON.stringify(r.decisions.map((d) => [d.box, d.cards.join()])));

// ------------------------------------------------------------ 4. side bets
console.log('\nPAIR AND LUCKY 8');
const P = (a, b) => M.pairResult(a, b);
ok('Pair: same rank wins 11 to 1 (10-10, K-K, A-A)', P('10S', '10H').win && P('KS', 'KD').win && P('AS', 'AC').win && P('KS', 'KD').odds === 11);
ok('Pair: K-Q and 10-K are not pairs (1.1.9, 3.4.3)', !P('KS', 'QS').win && !P('10S', 'KS').win);
const L = (a, b, d) => M.lucky8Result(a, b, d);
ok('three suited 8s 1000 to 1', L('8S', '8S', '8S').odds === 1000);
ok('three 8s 100 to 1 (only the best is paid)', L('8S', '8S', '8H').odds === 100 && L('8S', '8H', '8D').odds === 100);
ok('two suited 8s 10 to 1 — his two, or one of his and the dealer\'s', L('8H', '8H', '5C').odds === 10 && L('8H', '3C', '8H').odds === 10);
ok('two 8s 5 to 1', L('8H', '8S', '5C').odds === 5 && L('3C', '8S', '8D').odds === 5);
ok('two of a kind 3 to 1 — his two, or one of his and the dealer\'s', L('5H', '5S', '9C').odds === 3 && L('5H', 'KS', 'KC').odds === 3 && L('AH', '2S', 'AD').odds === 3);
ok('two of a kind is by rank: K and Q, or 10 and K, do not count', !L('KS', '2H', 'QD').win && !L('10S', '2H', 'KD').win);
ok('nothing matching: Lucky 8 loses', !L('2S', '5H', '9D').win);
const E = M.sideEdges();
ok('exact edges over a full 8-deck shoe: Pair -10.36%, Lucky 8 -3.96%', near(E.pair, -0.10361, 1e-4) && near(E.lucky8, -0.03958, 1e-4), JSON.stringify(E));
r = play(['8S', '5D', '8H', 'AC'], [B(100, 25, 25)], ['P', 'S']);
ok('side bets settle on the deal and stand whatever happens to the hand', r.boxes[0].side.pair.net === 275 && r.boxes[0].side.lucky8.net === 125, JSON.stringify(r.boxes[0].side));
r = play(['5S', 'AD', '5H', 'KC'], [B(100, 25, 25)], ['S']);
ok('…even when the dealer has blackjack (3.15)', r.dealerBlackjack && r.net.main === -100 && r.boxes[0].side.pair.net === 275 && r.boxes[0].side.lucky8.net === 75, JSON.stringify(r.boxes[0].side));

// ------------------------------------------------------- 5. many rounds
console.log('\nTWENTY THOUSAND ROUNDS PLAYED BY THE CHART');
M.clearStack();
let rounds = 0, sum = 0, side = 0, bad = 0, decisions = 0, wrong = 0, hands = 0;
for (let i = 0; i < 20000; i++) {
  const rr = M.deal([B(100, 25, 25), B(100, 25, 25)]);
  let guard = 0;
  while (rr.phase === 'play' && guard++ < 40) {
    const rec = M.recommend(M.contextOf(rr));
    M.act(rr, rec.action);
  }
  rounds += 1;
  if (rr.phase !== 'done') bad++;
  const net = rr.net;
  if (!Number.isFinite(net.total) || Math.abs(net.main + net.pair + net.lucky8 - net.total) > 1e-9) bad++;
  rr.boxes.forEach((b) => { hands += b.hands.length; if (b.hands.length > 4) bad++; if (Math.abs(b.net.main - b.hands.reduce((t, h) => t + h.net, 0)) > 1e-9) bad++; });
  decisions += rr.decisions.length; wrong += rr.decisions.filter((d) => !d.correct).length;
  sum += net.main; side += net.pair + net.lucky8;
}
ok('every round finishes and every bet adds up', bad === 0, String(bad));
ok('playing the chart is graded 100% right', wrong === 0 && decisions > 20000, `${wrong} of ${decisions}`);
const edge = sum / (rounds * 200);
ok(`main game result near the expected -0.4% (${(edge * 100).toFixed(2)}% over ${rounds * 2} hands)`, edge > -0.02 && edge < 0.012);
console.log(`        side bets returned ${(side / (rounds * 100) * 100).toFixed(2)}% (expected about ${(((E.pair + E.lucky8) / 2) * 100).toFixed(2)}%)`);

// ------------------------------------------------------------- 6. the drill
console.log('\nTHE DRILL');
vm.runInContext(readFileSync(new URL('../public/mbs/drill.js', import.meta.url), 'utf8'), ctx);
const Dr = ctx.BJFMbsDrill;
const valid = (c) => M.RANKS.includes(M.rankOf(c)) && M.SUITS.includes(M.suitOf(c));
['mixed', 'hard', 'soft', 'pairs', 'surrender', 'mbs', 'many'].forEach((id) => {
  const st = Dr.empty(), bad = [];
  for (let i = 0; i < 2000; i++) {
    const h = Dr.next(id, st);
    if (!h || !h.cards.every(valid) || !valid(h.up)) { bad.push('invalid ' + JSON.stringify(h)); continue; }
    const v = M.handValue(h.cards);
    if (v.total >= 21 || (h.cards.length === 2 && v.total === 21)) bad.push('nothing to decide: ' + h.cards.join());
    if (id === 'soft' && !(h.cards.length === 2 && v.soft)) bad.push('not soft: ' + h.cards.join());
    if (id === 'pairs' && !M.samePoints(h.cards[0], h.cards[1])) bad.push('not a pair: ' + h.cards.join());
    if (id === 'hard' && (v.soft || M.samePoints(h.cards[0], h.cards[1]))) bad.push('not hard: ' + h.cards.join());
    if (id === 'many' && h.cards.length < 3) bad.push('too few cards: ' + h.cards.join());
  }
  ok(`drill "${id}": 2,000 hands, every one a real decision of that kind`, bad.length === 0, bad.slice(0, 3).join('; '));
});
{
  const st = Dr.empty();
  const seen = new Set();
  for (let i = 0; i < 3000; i++) { const h = Dr.next('mbs', st); seen.add(M.situationKey(h.cards, h.up) + '=' + M.recommend({ cards: h.cards, up: h.up, canDouble: true, canSplit: M.samePoints(h.cards[0], h.cards[1]), canSurrender: M.upKey(h.up) !== 'A' }).action); }
  const want = ['hard:11:10=D', 'pair:A:A=P', 'pair:8:A=P', 'soft:18:2=S', 'hard:14:10=R', 'hard:15:10=R', 'hard:16:10=R', 'hard:16:9=R', 'pair:7:10=R', 'pair:8:10=R'];
  ok('"MBS differences" covers the plays that differ from the practice game', want.every((w) => seen.has(w)), want.filter((w) => !seen.has(w)).join(', '));
  const sur = new Set();
  for (let i = 0; i < 3000; i++) { const h = Dr.next('surrender', st); sur.add(M.recommend({ cards: h.cards, up: h.up, canDouble: true, canSplit: M.samePoints(h.cards[0], h.cards[1]), canSurrender: M.upKey(h.up) !== 'A' }).action); }
  ok('"Surrender" mixes in look-alikes that are not surrendered', sur.has('R') && sur.has('H') && sur.has('S') && sur.has('P'), [...sur].join());
}
{
  const st = Dr.empty();
  const h = { cards: ['10S', '6H'], up: 'KD', drill: 'surrender' };
  let g = Dr.grade(h, 'H', st);
  ok('a wrong answer: graded, with the card\'s play and why', !g.right && g.best === 'R' && /half/.test(g.why) && st.answered === 1 && st.correct === 0 && st.streak === 0, JSON.stringify(g));
  ok('…and it goes on the missed list', Dr.missedList(st).length === 1 && Dr.next('missed', st) && M.situationKey(Dr.next('missed', st).cards, Dr.next('missed', st).up) === 'hard:16:10');
  g = Dr.grade({ ...h, drill: 'missed' }, 'R', st);
  ok('one right answer keeps it on the list…', g.right && Dr.missedList(st).length === 1 && st.streak === 1);
  Dr.grade({ ...h, drill: 'missed' }, 'R', st);
  ok('…two in a row take it off', Dr.missedList(st).length === 0 && Dr.next('missed', st) === null && st.best === 2);
  ok('most missed lists it with its count', Dr.mostMissed(st)[0].label === 'Hard 16 v 10' && Dr.mostMissed(st)[0].wrong === 1 && Dr.mostMissed(st)[0].n === 3);
  ok('the drill offers only what the table would: no surrender v Ace, split only on pairs, nothing on 3 cards',
    !Dr.options({ cards: ['10S', '6H'], up: 'AD' }).R && !Dr.options({ cards: ['10S', '6H'], up: 'KD' }).P && Dr.options({ cards: ['8S', '8H'], up: 'KD' }).P
    && !Dr.options({ cards: ['5S', '4H', '2D'], up: 'KD' }).D && !Dr.options({ cards: ['5S', '4H', '2D'], up: 'KD' }).R);
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
