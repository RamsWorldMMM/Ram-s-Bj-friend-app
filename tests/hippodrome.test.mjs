/* Hippodrome card (public/hippodrome/card.js).
 *
 * The card must say exactly what the practice game grades, or Ram practises one
 * thing and plays another. So: its tables are compared with the locked matrix in
 * public/index.html (read from the file, not retyped), and with the card Ram's
 * ChatGPT made him on 17 Dec ("RAM'S HIPPODROME — Chrome Edition"), and the
 * fallbacks are checked hand by hand.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../public/hippodrome/card.js', import.meta.url), 'utf8'), ctx);
const H = ctx.BJFHippo;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};

console.log('\nHIPPODROME CARD — the same chart as the practice game');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const grab = (name) => {
  const m = html.match(new RegExp(`const ${name}=(\\{[\\s\\S]*?\\});`));
  return m ? vm.runInNewContext('(' + m[1] + ')') : null;
};
const G = { HARD: grab('HARD'), SOFT: grab('SOFT'), PAIRS: grab('PAIRS') };
ok('read the game\'s locked matrix from index.html', !!(G.HARD && G.SOFT && G.PAIRS));
ok('hard totals: identical to the game', JSON.stringify(H.CHART.hard) === JSON.stringify(G.HARD), JSON.stringify(H.CHART.hard));
ok('soft totals: identical to the game', JSON.stringify(H.CHART.soft) === JSON.stringify(G.SOFT));
ok('pairs: identical to the game', JSON.stringify(H.CHART.pairs) === JSON.stringify(G.PAIRS));

// Ram's ChatGPT card, as it shipped (its script's own tables).
const RAM = {
  hard: { '5–8': 'HHHHHHHHHH', 9: 'HDDDDHHHHH', 10: 'DDDDDDDDHH', 11: 'DDDDDDDDHH', 12: 'HHSSSHHHHH', '13–16': 'SSSSSHHHHH', '17+': 'SSSSSSSSSS' },
  soft2: { 13: 'HHHDDHHHHH', 14: 'HHHDDHHHHH', 15: 'HHDDDHHHHH', 16: 'HHDDDHHHHH', 17: 'HDDDDHHHHH', 18: 'DDDDDSSHHH', 19: 'SSSSSSSSSS', 20: 'SSSSSSSSSS' },
  soft3: { 'S17 or less': 'HHHHHHHHHH', S18: 'SSSSSSSHHH', 'S19+': 'SSSSSSSSSS' },
  pairs: { 'A,A': 'PPPPPPPPPH', '10,10': 'SSSSSSSSSS', '9,9': 'PPPPPSPPSS', '8,8': 'PPPPPPPPHH', '7,7': 'PPPPPPHHHH', '6,6': 'PPPPPHHHHH', '5,5': 'DDDDDDDDHH', '4,4': 'HHHPPHHHHH', '3,3': 'PPPPPPHHHH', '2,2': 'PPPPPPHHHH' },
};
const ups = ['2', '3', '4', '5', '6', '7', '8', '9', 'K', 'A'];
const row = (cards) => ups.map((u) => H.decide(cards, u + 'D').action[0]).join('');
const hardHand = (t) => { for (let a = 2; a <= 10; a++) { const b = t - a; if (b > a && b <= 10) return [a + 'S', b + 'H']; } return null; };
const bad = [];
for (let t = 5; t <= 19; t++) {
  const want = t <= 8 ? RAM.hard['5–8'] : t >= 17 ? RAM.hard['17+'] : t >= 13 ? RAM.hard['13–16'] : RAM.hard[t];
  if (row(hardHand(t)) !== want) bad.push('hard ' + t);
}
for (let t = 13; t <= 20; t++) if (row(['AS', (t - 11) + 'H']) !== RAM.soft2[t]) bad.push('soft ' + t);
[['AS', '2H', '4D', 'S17 or less'], ['AS', '3H', '4D', 'S18'], ['AS', '4H', '4D', 'S19+'], ['AS', 'AH', '5D', 'S17 or less']]
  .forEach(([a, b, c, k]) => { if (row([a, b, c]) !== RAM.soft3[k]) bad.push('soft 3 cards ' + k); });
Object.keys(RAM.pairs).forEach((k) => { const r = k.split(',')[0]; if (row([r + 'S', r + 'H']) !== RAM.pairs[k]) bad.push('pair ' + k); });
ok('every cell matches Ram\'s ChatGPT card (hard, soft, soft 3+, pairs)', bad.length === 0, bad.join(', '));

console.log('\nTHE LOOKUP\'S FALLBACKS');
const d = (cards, up, o) => H.decide(cards, up, o).action;
ok('A,7 v 2 is Double (the game\'s locked cell)', d(['AS', '7H'], '2D') === 'D');
ok('no double open: hard 11 Hit, soft 17 Hit, soft 18 and 19 Stand',
  d(['6S', '5H'], '6D', { canDouble: false }) === 'H' && d(['AS', '6H'], '4D', { canDouble: false }) === 'H'
  && d(['AS', '7H'], '4D', { canDouble: false }) === 'S' && d(['AS', '8H'], '6D', { canDouble: false }) === 'S');
ok('three cards never double: 11 v 6 Hit, soft 18 v 4 Stand', d(['3S', '3H', '5D'], '6D') === 'H' && d(['AS', '2H', '5D'], '4D') === 'S');
ok('no split open: the pair is played by its total (9,9 v 6 Stand, 8,8 v 7 Hit, A,A v 6 Hit)',
  d(['9S', '9H'], '6D', { canSplit: false }) === 'S' && d(['8S', '8H'], '7D', { canSplit: false }) === 'H' && d(['AS', 'AH'], '6D', { canSplit: false }) === 'H');
ok('K,Q is a pair of 10s: Stand', H.pairKey(['KS', 'QH']) === '10,10' && d(['KS', 'QH'], '6D') === 'S');
ok('no-hole-card plays: 11 v 10 Hit, 8,8 v A Hit, A,A v A Hit', d(['6S', '5H'], 'KD') === 'H' && d(['8S', '8H'], 'AD') === 'H' && d(['AS', 'AH'], 'AD') === 'H');
ok('21 and blackjack: nothing to decide', d(['AS', 'KH'], '6D') === 'S' && d(['7S', '7H', '7D'], '6D') === 'S');

console.log('\nSIDE BETS — as the game settles them');
const sideLine = (name) => html.match(new RegExp(`function ${name}\\(cards\\)\\{[^\\n]*`))[0];
const mults = (line) => [...line.matchAll(/mult:(\d+)/g)].map((m) => Number(m[1])).filter((x) => x > 0);
// TriLux three of a kind: 33 to 1 at the Hippodrome (its published table, v1.4.109); the game pays 30. Everything else as the game.
ok('TriLux pays as the game, but three of a kind 33 (the Hippodrome): 100, 35, 33, 10, 5', JSON.stringify(mults(sideLine('triluxOutcome'))) === '[100,35,30,10,5]'
  && JSON.stringify(H.SIDE.trilux.map((r) => r[1])) === '[100,35,33,10,5]', JSON.stringify([H.SIDE.trilux.map((r) => r[1]), mults(sideLine('triluxOutcome'))]));
ok('Super3 pays as the game: 270, 180, 90', JSON.stringify(H.SIDE.super.map((r) => r[1])) === JSON.stringify(mults(sideLine('superOutcome'))));
ok('Pairs pays as the game: 30, 10, 5', /Perfect pair',mult:30/.test(html) && /Colour pair',mult:10/.test(html) && /Mixed pair',mult:5/.test(html)
  && JSON.stringify(H.SIDE.pairs.map((r) => r[1])) === '[30,10,5]');

console.log('\nSIDE BETS ON CARDS HE TYPES IN (v1.4.39) — every combination, against the game');
{
  // The game's own functions, read from index.html (its suits are ♠♥♦♣; the card's are S H D C).
  const src = ['pairOutcome', 'pokerValues', 'classifyThree', 'triluxOutcome', 'superOutcome'].map((n) => {
    const m = html.match(new RegExp(`function ${n}\\(cards\\)\\{[\\s\\S]*?\\n(?=function |\\n)`)) || html.match(new RegExp(`function ${n}\\(cards\\)\\{.*`));
    return m ? m[0] : '';
  }).join('\n');
  const game = {};
  vm.createContext(game);
  let loaded = true;
  try { vm.runInContext(src + '\nthis.G = { pairOutcome, triluxOutcome, superOutcome };', game); } catch (e) { loaded = false; console.log('   ', e.message); }
  ok('read the game\'s side-bet settlement from index.html', loaded && !!game.G);
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUITS = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const deck = [];
  for (const r of RANKS) for (const s of Object.keys(SUITS)) deck.push({ r, s });
  const g = (c) => ({ r: c.r, s: SUITS[c.s] });
  let pairsOff = 0, threeOff = 0, n3 = 0, first = '';
  for (const a of deck) for (const b of deck) {
    if (game.G && H.pairOutcome([a, b]).name !== game.G.pairOutcome([g(a), g(b)]).name) { pairsOff++; first = first || J([a, b]); }
    for (const c of deck) {
      n3++;
      if (!game.G) continue;
      const mine = [H.triluxOutcome([a, b, c]), H.superOutcome([a, b, c])], theirs = [game.G.triluxOutcome([g(a), g(b), g(c)]), game.G.superOutcome([g(a), g(b), g(c)])];
      if (theirs[0].name === 'Three of a kind' && theirs[0].mult === 30) theirs[0] = { ...theirs[0], mult: 33 };   // the Hippodrome's 33 to 1
      if (mine[0].name !== theirs[0].name || mine[0].mult !== theirs[0].mult || mine[1].name !== theirs[1].name || mine[1].mult !== theirs[1].mult) { threeOff++; first = first || J([a, b, c]); }
    }
  }
  ok('Pairs: all 2,704 two-card combinations settle as in the game', !!game.G && pairsOff === 0, `${pairsOff} differ, e.g. ${first}`);
  ok(`TriLux and Super3: all ${n3.toLocaleString('en-GB')} three-card combinations settle as in the game (three of a kind at 33)`, !!game.G && threeOff === 0, `${threeOff} differ, e.g. ${first}`);
  ok('a K and a Q are not a pair for the side bet (they are for the play)', H.pairOutcome([{ r: 'K', s: 'H' }, { r: 'Q', s: 'H' }]).name === 'No pair' && H.pairKey(['KH', 'QH']) === '10,10');
  ok('Q, K, A of one suit: TriLux Mini Royal 100, Super3 straight flush 180', H.triluxOutcome([{ r: 'Q', s: 'S' }, { r: 'K', s: 'S' }, { r: 'A', s: 'S' }]).mult === 100
    && H.superOutcome([{ r: 'Q', s: 'S' }, { r: 'K', s: 'S' }, { r: 'A', s: 'S' }]).mult === 180);
}
function J(x) { return JSON.stringify(x); }

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
