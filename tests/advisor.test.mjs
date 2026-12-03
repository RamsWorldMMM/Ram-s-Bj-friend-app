// The live-table advisor's maths (public/table/advisor.js), checked against
// answers worked out independently: the side-bet returns enumerated from the
// paytables for a full 6-deck shoe, the house edge for these rules, and plays the
// practice game's locked matrix makes under ENHC full loss.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../public/table/advisor.js', import.meta.url), 'utf8'), ctx);
const A = ctx.window.BJFAdvisor;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(62)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const pct = (x) => (x * 100).toFixed(2) + '%';

console.log('\nADVISOR — side bets, edge, decisions');

const full = A.newShoe(6);
const sb = A.sideBets(full);
ok('Pairs on a full shoe: -5.79%', Math.abs(sb.pairs * 100 + 5.79) < 0.01, pct(sb.pairs));
ok('Trilux on a full shoe: -5.99%', Math.abs(sb.trilux * 100 + 5.99) < 0.01, pct(sb.trilux));
ok('Trilux Super on a full shoe: -11.07%', Math.abs(sb.super * 100 + 11.07) < 0.01, pct(sb.super));

const e = A.edge(full);
ok('main game on a full shoe is a house edge of 0.4-0.8%', e < -0.004 && e > -0.008, pct(e));
ok('…so the bet advice is the minimum', A.betUnits(e, 8) === 1);

const d = (hand, up) => A.decide(A.newShoe(6), hand, up);
const cases = [
  [['10S', '6H'], 'KD', 'H', '16 vs 10: hit'],
  [['10S', '2H'], '4D', 'S', '12 vs 4: stand'],
  [['6S', '5H'], '6D', 'D', '11 vs 6: double'],
  [['AS', 'AH'], '6D', 'P', 'A,A vs 6: split'],
  [['10S', 'KH'], '6D', 'S', '10,K vs 6: stand'],
  [['AS', '7H'], '9D', 'H', 'soft 18 vs 9: hit'],
  [['8S', '8H'], 'KD', 'H', '8,8 vs 10: hit (ENHC full loss, as the matrix)'],
  [['AS', 'AH'], 'AD', 'H', 'A,A vs A: hit (ENHC full loss, as the matrix)'],
  [['9S', '9H'], '7D', 'S', '9,9 vs 7: stand'],
  [['AS', '7H', '2C'], '9D', 'S', 'three-card hard... soft 20 vs 9: stand'],
];
for (const [hand, up, want, name] of cases) {
  const r = d(hand, up);
  ok(name, r.best === want, `${r.best} ${JSON.stringify(r.evs)}`);
}
ok('a natural is paid, not played', d(['AS', 'KH'], '6D').natural === true);
ok('a bust hand has no advice', d(['10S', '6H', '9C'], '6D').bust === true);
ok('basic strategy agrees on 16 vs 10', d(['10S', '6H'], 'KD').basic === 'H');

// A rich shoe: 60 small cards gone. The count rises and the edge turns positive.
const rich = A.newShoe(6);
let removed = 0;
for (const r of ['2', '3', '4', '5', '6']) for (const s of A.SUITS) for (let k = 0; k < 3; k++) { A.removeCard(rich, r + s); removed++; }
const c = A.counts(rich);
ok('Hi-Lo running count after 60 small cards is +60', c.running === 60, String(c.running));
ok('…true count about +12 (5 decks left)', Math.abs(c.trueCount - 60 / (252 / 52)) < 1e-9, String(c.trueCount));
const er = A.edge(rich);
ok('…and the edge is clearly positive', er > 0.03, pct(er));
ok('…so the bet advice goes to the top of the spread', A.betUnits(er, 8) === 8);
ok('16 vs 10 in that shoe: stand (a count play)', A.decide(rich, ['10S', '6H'], 'KD').best === 'S');

// Removal is undone exactly.
const back = A.newShoe(6);
A.removeCard(back, 'QH'); A.returnCard(back, 'QH');
ok('a card returned to the shoe restores it', A.cardsLeft(back) === 312 && back.counts.QH === 6);
ok('a seventh copy cannot be removed from 6 decks', (() => {
  const s = A.newShoe(6); for (let i = 0; i < 6; i++) A.removeCard(s, '7C'); return A.removeCard(s, '7C') === false;
})());

const t0 = Date.now(); for (let i = 0; i < 20; i++) A.edge(rich); const tEdge = (Date.now() - t0) / 20;
const t1 = Date.now(); A.sideBets(rich); const tSide = Date.now() - t1;
const t2 = Date.now(); for (let i = 0; i < 200; i++) A.decide(rich, ['10S', '6H'], 'KD'); const tDec = (Date.now() - t2) / 200;
ok(`fast: edge ${tEdge.toFixed(1)} ms, side bets ${tSide} ms, decision ${tDec.toFixed(2)} ms`, tEdge < 50 && tSide < 400 && tDec < 5);

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
