// The live table's decision tracking and grading (public/table/session.js):
// rounds made of cards in the order the camera saw them, as the app stores them.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ['advisor.js', 'session.js']) {
  vm.runInContext(readFileSync(new URL(`../public/table/${f}`, import.meta.url), 'utf8'), ctx);
}
const A = ctx.window.BJFAdvisor, S = ctx.window.BJFSession;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(64)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};

/* Deal: [['B1','10S'], ['D','KC'], …] in the order seen. Returns the analysis. */
function play(deal, closed = true) {
  const round = { D: [], B1: [], B2: [] };
  const shoe = A.newShoe(6);
  deal.forEach(([z, c], i) => { round[z].push({ code: c, seq: i }); A.removeCard(shoe, c); });
  return { a: S.analyseRound(A, round, shoe, closed), round, shoe };
}
const dec = (a, box) => a.decisions.filter((d) => d.box === box);
const brief = (a) => JSON.stringify(a.decisions.map((d) => `${d.box}:${d.total}:${d.action}/${d.best}${d.graded ? (d.correct ? '✓' : '✗') : '·'}`));

console.log('\nSESSION — what he did, read from the cards');

{
  const { a } = play([['B1', '10S'], ['D', 'KC'], ['B1', '7H'], ['D', '8C']]);
  const d = dec(a, 'B1');
  ok('17 vs K, dealer draws: STAND, graded correct', d.length === 1 && d[0].action === 'S' && d[0].correct, brief(a));
  ok('…and the hand lost to 18 (−1 unit)', a.results.B1.result === 'lost' && a.results.B1.units === -1, JSON.stringify(a.results));
}
{
  const { a } = play([['B1', '10S'], ['D', 'KC'], ['B1', '6H'], ['D', '9C']]);
  const d = dec(a, 'B1')[0];
  ok('16 vs K, stood: a mistake (best was Hit)', d.action === 'S' && d.best === 'H' && d.correct === false, brief(a));
  ok('…with a cost in units, small and positive', d.cost > 0 && d.cost < 0.2, String(d.cost));
}
{
  const { a } = play([['B1', '10S'], ['D', 'KC'], ['B1', '6H'], ['B1', '4D'], ['D', '9C']]);
  ok('16 vs K hit to 20, then stood: two decisions, both right',
    dec(a, 'B1').map((d) => d.action + (d.correct ? '✓' : '✗')).join() === 'H✓,S✓', brief(a));
  ok('…20 beats 19: won', a.results.B1.result === 'won');
}
{
  // UK deal order: each box, then the dealer's card, then each box's second card.
  const { a } = play([['B1', '10S'], ['B2', '9H'], ['D', '6C'], ['B1', '3D'], ['B2', '9C'], ['D', '10H'], ['D', '9D']]);
  ok('UK deal order: 13 vs 6 stand ✓, 9,9 vs 6 split advised — he stood (graded)',
    dec(a, 'B1')[0].action === 'S' && dec(a, 'B1')[0].correct && dec(a, 'B2')[0].best === 'P' && dec(a, 'B2')[0].action === 'S', brief(a));
  ok('…dealer 6+10+9 busts: both boxes win', a.results.B1.result === 'won' && a.results.B2.result === 'won', JSON.stringify(a.results));
}
{
  const { a } = play([['B1', '6S'], ['D', '6C'], ['B1', '5H'], ['B1', '2D'], ['D', '10H'], ['D', '4D']]);
  const d = dec(a, 'B1');
  ok('11 vs 6 (Double advised), one card then nothing: not graded either way',
    d[0].action === 'H?' && !d[0].graded && d[1].action === 'S?' && !d[1].graded, brief(a));
  ok('…and the result is flagged as maybe doubled', a.results.B1.maybeDouble === true, JSON.stringify(a.results));
}
{
  const { a } = play([['B1', '6S'], ['D', '6C'], ['B1', '5H'], ['B1', '2D'], ['B1', '3C'], ['D', '10H'], ['D', '4D']]);
  const d = dec(a, 'B1');
  ok('11 vs 6 (Double advised) then TWO cards: it was a hit — graded as a mistake',
    d[0].action === 'H' && d[0].graded && !d[0].correct && d[0].cost > 0, brief(a));
}
{
  const { a } = play([['B1', '8S'], ['D', '6C'], ['B1', '8H'], ['B1', '3D'], ['B1', '10C'], ['D', '10H'], ['D', '4D']]);
  ok('8,8 vs 6 (Split advised) and a card lands: possible split, not graded', dec(a, 'B1')[0].action === 'P?' && !dec(a, 'B1')[0].graded, brief(a));
  ok('…the box is not followed further, and not settled', a.untracked.B1 === true && a.results.B1.result === 'untracked', JSON.stringify(a.results));
}
{
  const { a } = play([['B1', 'AS'], ['D', '9C'], ['B1', 'KH'], ['D', '7D']]);
  ok('a natural: no decision, paid 3:2', a.decisions.length === 0 && a.results.B1.units === 1.5, JSON.stringify(a));
}
{
  const { a } = play([['B1', 'AS'], ['D', 'AC'], ['B1', 'KH'], ['B2', '10D'], ['B2', '9H'], ['D', 'QD']]);
  ok('dealer blackjack (ENHC): natural pushes, 19 loses',
    a.results.B1.result === 'push' && a.results.B2.result === 'lost', JSON.stringify(a.results));
}
{
  const { a } = play([['B1', '10S'], ['D', '5C'], ['B1', '6H'], ['B1', '9D']]);
  ok('16 vs 5 hit and bust: graded mistake (stand was best), lost', dec(a, 'B1')[0].action === 'H' && !dec(a, 'B1')[0].correct && a.results.B1.result === 'lost', brief(a));
}
{
  const { a } = play([['B1', '10S'], ['D', '5C'], ['B1', '7H']]);
  ok('cleared before the dealer\'s cards were seen: stood, result unknown', dec(a, 'B1')[0].action === 'S' && a.results.B1.result === 'unknown', JSON.stringify(a.results));
}
{
  const { a } = play([['B1', '10S'], ['D', 'KC'], ['B1', '6H']], false);
  ok('round still open: the decision is pending, nothing graded yet', a.pending.B1 && a.pending.B1.best === 'H' && a.decisions.length === 0);
}
{
  // A misread fixed by hand: Q♥ read as 9♥. Grading follows the fix.
  const round = { D: [{ code: 'KC', seq: 1 }], B1: [{ code: '10S', seq: 0 }, { code: '9H', seq: 2 }], B2: [] };
  const shoe = A.newShoe(6); ['KC', '10S', '9H'].forEach((c) => A.removeCard(shoe, c));
  round.D.push({ code: '8D', seq: 3 }); A.removeCard(shoe, '8D');
  const before = S.analyseRound(A, round, shoe, true);
  A.returnCard(shoe, '9H'); A.removeCard(shoe, '6H'); round.B1[1] = { code: '6H', seq: 2 };
  const after = S.analyseRound(A, round, shoe, true);
  ok('fixing 9♥ → 6♥ turns "19 stood ✓" into "16 stood ✗"',
    before.decisions[0].correct === true && after.decisions[0].correct === false && after.decisions[0].total === 16, brief(after));
}

console.log('\nSESSION — the report');
{
  const rounds = [
    play([['B1', '10S'], ['D', 'KC'], ['B1', '7H'], ['D', '8C']]),                    // stand ✓, lost
    play([['B1', '10S'], ['D', 'KC'], ['B1', '6H'], ['D', '9C']]),                    // stand ✗, lost
    play([['B1', 'AS'], ['D', '9C'], ['B1', 'KH'], ['D', '7D']]),                     // blackjack
    play([['B1', '10S'], ['D', '6C'], ['B1', '9D'], ['D', '10H'], ['D', '9C']]),      // stand ✓, dealer busts: won
  ].map((x, i) => ({ n: i + 1, analysis: x.a }));
  const s = S.summary(rounds, 100);
  ok('4 rounds, 4 hands: 1 won, 2 lost, 1 blackjack', s.rounds === 4 && s.won === 1 && s.lost === 2 && s.blackjack === 1, JSON.stringify(s));
  ok('P/L at £100 a box: +100 −100 −100 +150 = +£50', s.pl === 50, String(s.pl));
  ok('3 graded decisions, 2 right: 66.7%', s.decisions === 3 && s.correct === 2 && Math.abs(s.accuracy - 2 / 3) < 1e-9);
  ok('the mistake is listed: round 2, stood on 16 vs K, Hit was best, cost in £', s.mistakes.length === 1
    && s.mistakes[0].round === 2 && s.mistakes[0].total === 16 && s.mistakes[0].best === 'H' && s.mistakes[0].cost > 0, JSON.stringify(s.mistakes));
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
