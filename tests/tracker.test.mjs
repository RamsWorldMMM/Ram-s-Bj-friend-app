// The live-table tracker (public/table/tracker.js): noisy per-frame corner reads
// in, dealt cards out. Fed plain streams of detections, as the camera loop does.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../public/table/tracker.js', import.meta.url), 'utf8'), ctx);
const Tracker = ctx.window.BJFTracker;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(62)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const pip = (code, x, y, conf = 0.8) => ({ code, conf, x, y, w: 20, h: 26 });
const E = () => ({ D: [], B1: [], B2: [] });          // every zone read, nothing there
function feed(t, frames, start = 0, step = 250) {
  const ev = [];
  frames.forEach((f, i) => ev.push(...t.update(f, start + i * step)));
  return ev;
}

console.log('\nTRACKER — reads in, dealt cards out');

{
  const t = new Tracker();
  const ev = feed(t, [{ D: [pip('KC', 100, 100)] }, { D: [pip('KC', 101, 99)] }, { D: [pip('KC', 100, 101)] }]);
  ok('a card read in 3 frames is dealt once', ev.length === 1 && ev[0].code === 'KC' && ev[0].zone === 'D', JSON.stringify(ev));
}
{
  const t = new Tracker();
  const ev = feed(t, [{ D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] }]);
  ok('2 frames are not enough', ev.length === 0);
}
{
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 6; i++) frames.push({ B1: [pip(i === 2 ? '9D' : 'QD', 200, 300)] });
  const ev = feed(t, frames);
  ok('a one-frame misread at the same spot is outvoted', ev.length === 1 && ev[0].code === 'QD', JSON.stringify(ev));
}
{
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 4; i++) frames.push({ B1: [pip('7C', 200, 300), pip('7C', 290, 430)] });
  const ev = feed(t, frames);
  ok('both corners of one card count once', ev.length === 1, JSON.stringify(ev));
}
{
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 4; i++) frames.push({ B1: [pip('7C', 200, 300)], B2: [pip('7C', 700, 300)] });
  const ev = feed(t, frames);
  ok('the same code in two boxes is two cards', ev.length === 2, JSON.stringify(ev));
}
{
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 4; i++) frames.push({ B1: [pip('9H', 200, 300), pip('3D', 230, 320)] });
  const ev = feed(t, frames);
  ok('two overlapping cards in a hand are both dealt', ev.length === 2 && ev.map((e) => e.code).sort().join() === '3D,9H', JSON.stringify(ev));
}
{
  const t = new Tracker();
  const ev = feed(t, [
    { D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] },
    E(), E(), E(), E(), E(), E(), E(), E(), E(), E(), E(),   // 11 empty frames x 250 ms
  ]);
  ok('an empty table for 2.5 s ends the round', ev.some((e) => e.type === 'roundEnd'), JSON.stringify(ev));
  const again = feed(t, [{ D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] }], 10000);
  ok('…and the next round counts the same code again', again.length === 1 && again[0].code === 'KC');
}
{
  const t = new Tracker();
  const ev = feed(t, [{ D: [pip('KC', 100, 100)] }, E(), E(), E(), E(), E(), { D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] }]);
  ok('a brief gap (a hand over the card) does not end the round', !ev.some((e) => e.type === 'roundEnd') && ev.length === 1, JSON.stringify(ev));
}
{
  // 8♦ dealt over 8♠ so closely that its corners sit where 8♠'s were. The
  // dealer's card is on the table, as it always is by then.
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 4; i++) frames.push({ D: [pip('6D', 100, 100)], B2: [pip('8S', 700, 400), pip('8S', 790, 530)] });
  for (let i = 0; i < 8; i++) frames.push({ D: [pip('6D', 100, 100)], B2: [pip('8D', 708, 405), pip('8D', 798, 535)] });
  const ev = feed(t, frames);
  ok('a card dealt right on top of another is still counted', ev.map((e) => e.code).join() === '6D,8S,8D', JSON.stringify(ev));
  ok('…and it is not mistaken for a new round', !ev.some((e) => e.type === 'roundEnd'), JSON.stringify(ev));
}
{
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 12; i++) frames.push({ B1: [pip(i % 4 === 1 ? '9D' : 'QD', 200, 300)] });
  const ev = feed(t, frames);
  ok('…but a settled card flickering now and then is not re-counted', ev.length === 1 && ev[0].code === 'QD', JSON.stringify(ev));
}
{
  // Only the zone that changed is read; the others keep their cards.
  const t = new Tracker();
  const ev = feed(t, [
    { D: [pip('KC', 100, 100)], B1: [], B2: [] }, { D: [pip('KC', 100, 100)] }, { D: [pip('KC', 100, 100)] },
    { B1: [pip('9H', 200, 300)] }, { B1: [pip('9H', 200, 300)] }, { B1: [pip('9H', 200, 300)] },
    {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {},   // 6 s of nothing read
  ]);
  ok('zones not read keep their cards: no round end, no forgetting', ev.map((e) => e.type + e.code).join() === 'cardKC,card9H', JSON.stringify(ev));
}
{
  const t = new Tracker();
  t.claim('B1', 'QD');
  const ev = feed(t, [{ B1: [pip('QD', 200, 300)] }, { B1: [pip('QD', 200, 300)] }, { B1: [pip('QD', 200, 300)] }]);
  ok('a card added by hand is not counted again when read', ev.length === 0, JSON.stringify(ev));
}
{
  const t = new Tracker();
  const ev1 = feed(t, [{ B1: [pip('9D', 200, 300)] }, { B1: [pip('9D', 200, 300)] }, { B1: [pip('9D', 200, 300)] }]);
  t.forget('B1', '9D');
  const ev2 = feed(t, [{ B1: [pip('9D', 200, 300)] }, { B1: [pip('9D', 200, 300)] }], 1000);
  ok('a removed misread is not re-counted from the same spot', ev1.length === 1 && ev2.length === 0, JSON.stringify(ev2));
}

{
  // The camera finds the table mid-round: a hand of three is first read all at once.
  const t = new Tracker();
  const f = { B1: [pip('5D', 260, 340), pip('10S', 200, 300), pip('6H', 230, 320)] };
  const ev = feed(t, [f, f, f]);
  ok('cards first read together are counted left to right (the order dealt)', ev.map((e) => e.code).join() === '10S,6H,5D', JSON.stringify(ev));
}

console.log('\nTRACKER — the next round dealt straight over the last');

// Round 1 on the table, then round 2 drawn in the same places with no empty
// table between: what the camera sees filming the practice game on a laptop.
const R1 = { D: [pip('KC', 100, 100)], B1: [pip('10S', 200, 300), pip('6H', 230, 320)], B2: [pip('5S', 700, 300), pip('6C', 730, 320)] };
const R2 = { D: [pip('9D', 100, 100)], B1: [pip('3C', 200, 300), pip('8H', 230, 320)], B2: [pip('QS', 700, 300), pip('2D', 730, 320)] };
const R2b = { D: [pip('9D', 100, 100)], B1: [pip('3C', 200, 300), pip('8H', 230, 320), pip('JD', 260, 340)], B2: [pip('QS', 700, 300), pip('2D', 730, 320)] };
const times = (f, n) => Array.from({ length: n }, () => f);
{
  const t = new Tracker();
  const ev = feed(t, [...times(R1, 4), ...times(R2, 8)]);
  const types = ev.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  const end = types.indexOf('END');
  ok('re-dealt over the last round: the round ends', end > 0, types.join(' '));
  ok('…every round-1 card before the end, every round-2 card after it',
    types.slice(0, end).sort().join() === ['D:KC', 'B1:10S', 'B1:6H', 'B2:5S', 'B2:6C'].sort().join()
    && types.slice(end + 1).sort().join() === ['D:9D', 'B1:3C', 'B1:8H', 'B2:QS', 'B2:2D'].sort().join(), types.join(' '));
  ok('…and only one end', types.filter((x) => x === 'END').length === 1, types.join(' '));
  const more = feed(t, times(R2b, 4), 5000);
  ok('…then a hit in the new round is a card in that round, not a new round',
    more.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code)).join() === 'B1:JD', JSON.stringify(more));
}
{
  // Six decks: round 2 deals box 1 a 6♥ again, but as its first card, where the 10♠ was.
  const R2same = { D: [pip('9D', 100, 100)], B1: [pip('6H', 200, 300), pip('3C', 230, 320)], B2: [pip('QS', 700, 300), pip('2D', 730, 320)] };
  const t = new Tracker();
  const ev = feed(t, [...times(R1, 4), ...times(R2same, 8)]);
  const types = ev.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  const end = types.indexOf('END');
  ok('re-dealt with the same code in the same box (another spot): still a new round', end > 0
    && types.slice(end + 1).sort().join() === ['D:9D', 'B1:6H', 'B1:3C', 'B2:QS', 'B2:2D'].sort().join(), types.join(' '));
}
{
  // Three rounds in a row, each straight over the last.
  const R3 = { D: [pip('AH', 100, 100)], B1: [pip('7S', 200, 300), pip('7D', 230, 320)], B2: [pip('4C', 700, 300), pip('9S', 730, 320)] };
  const t = new Tracker();
  const ev = feed(t, [...times(R1, 4), ...times(R2, 8), ...times(R3, 8)]);
  ok('three rounds dealt over each other: two round ends, 15 cards', ev.filter((e) => e.type === 'roundEnd').length === 2
    && ev.filter((e) => e.type === 'card').length === 15, JSON.stringify(ev.map((e) => e.code || 'END')));
}
{
  // A real dealer, quick: cards collected, the table empty for one second, the next round dealt elsewhere.
  const t = new Tracker();
  const R2elsewhere = { D: [pip('9D', 120, 90)], B1: [pip('3C', 180, 330)], B2: [pip('QS', 720, 280)] };
  const ev = feed(t, [...times(R1, 4), ...times(E(), 4), ...times(R2elsewhere, 6)]);
  const types = ev.map((e) => (e.type === 'roundEnd' ? 'END' : e.code));
  ok('a quick re-deal after a 1 s empty table also starts a new round', types.join() === 'KC,10S,6H,5S,6C,END,9D,3C,QS'
    || (types.indexOf('END') === 5 && types.length === 9), types.join());
}
{
  // Mid-round, a hand sweeps over the whole table for two reads; when it lifts,
  // the old cards are back and a hit card is on box 1.
  const t = new Tracker();
  const hit = { D: [pip('KC', 100, 100)], B1: [pip('10S', 200, 300), pip('6H', 230, 320), pip('5D', 260, 340)], B2: R1.B2 };
  const ev = feed(t, [...times(R1, 4), E(), E(), ...times(hit, 4)]);
  ok('a hand over the whole table, then a hit: no new round, the hit counted', !ev.some((e) => e.type === 'roundEnd')
    && ev.filter((e) => e.type === 'card').map((e) => e.code).pop() === '5D', JSON.stringify(ev.map((e) => e.code || 'END')));
}
{
  // Mid-round, only box 1's zone is read (it changed); the others keep their cards.
  const t = new Tracker();
  const ev = feed(t, [...times(R1, 4), ...times({ B1: [pip('10S', 200, 300), pip('6H', 230, 320), pip('5D', 260, 340)] }, 4)]);
  ok('a hit while the other zones are not re-read: no new round', !ev.some((e) => e.type === 'roundEnd')
    && ev.map((e) => e.code).pop() === '5D', JSON.stringify(ev.map((e) => e.code || 'END')));
}
{
  // The dealer's card entered by hand (the camera missed it), then the camera reads the boxes.
  const t = new Tracker();
  t.claim('D', 'KC');
  const ev = feed(t, times({ B1: [pip('10S', 200, 300), pip('6H', 230, 320)] }, 4));
  ok('a card entered by hand never seen by the camera does not start a new round', !ev.some((e) => e.type === 'roundEnd')
    && ev.length === 2, JSON.stringify(ev));
}
{
  // One-frame junk read where the old cards are, on the cleared table: not a new round by itself.
  const t = new Tracker();
  const ev = feed(t, [...times(R1, 4), { D: [], B1: [pip('4H', 400, 500)], B2: [] }, E(), E()]);
  ok('a one-frame stray read on an emptying table is not a new round', !ev.some((e) => e.type === 'roundEnd'), JSON.stringify(ev));
}

console.log('\nTRACKER — the round drawn again elsewhere (the practice results screen)');

{
  // The round, then the screen turns to a results list: both boxes' cards drawn
  // again, smaller, one row under the other, all inside box 1's zone.
  const t = new Tracker();
  const results = { D: [], B1: [pip('10S', 150, 420), pip('6H', 175, 420), pip('5S', 150, 480), pip('6C', 175, 480)], B2: [] };
  const ev = feed(t, [...times(R1, 4), ...times(results, 8)]);
  const cards = ev.filter((e) => e.type === 'card').map((e) => e.zone + ':' + e.code);
  ok('box 2\'s cards drawn again in box 1\'s zone are not box 1\'s', cards.sort().join() === ['D:KC', 'B1:10S', 'B1:6H', 'B2:5S', 'B2:6C'].sort().join(), cards.join(' '));
  ok('…and the results screen is not a new round', !ev.some((e) => e.type === 'roundEnd'), JSON.stringify(ev));
  const next = feed(t, [...times(E(), 11), ...times({ D: [pip('9D', 100, 100)], B1: [pip('5S', 200, 300), pip('8H', 230, 320)], B2: [] }, 4)], 10000);
  ok('…the next round counts those codes again', next.filter((e) => e.type === 'card').map((e) => e.zone + ':' + e.code).sort().join() === 'B1:5S,B1:8H,D:9D', JSON.stringify(next));
}
{
  // 8 decks: the dealer shows K♣ and box 2 is dealt another K♣ beside its cards.
  const t = new Tracker();
  const hit = { ...R1, B2: [...R1.B2, pip('KC', 760, 340)] };
  const ev = feed(t, [...times(R1, 4), ...times(hit, 4)]);
  ok('the same code dealt to another hand while the first is in view counts', ev.filter((e) => e.type === 'card').map((e) => e.zone + ':' + e.code).pop() === 'B2:KC', JSON.stringify(ev));
}
{
  const t = new Tracker();
  t.claim('B2', '5S');                     // entered by hand: the camera never saw it in box 2
  const ev = feed(t, times({ D: [pip('KC', 100, 100)], B1: [pip('5S', 200, 300)], B2: [] }, 4));
  ok('a code entered by hand in another box does not hide a camera card', ev.some((e) => e.zone === 'B1' && e.code === '5S'), JSON.stringify(ev));
}

console.log('\nTRACKER — one corner of a card misread');
{
  // Practice cards: corners 37 px across and 51 down. The 3♥'s bottom corner reads as 5♥.
  const hand = (extra = []) => ({ B1: [pip('3H', 100, 300), pip('5H', 137, 351), ...extra] });
  const t = new Tracker(); t.pair = { dx: 37, dy: 51 };
  const ev = feed(t, times(hand(), 4));
  ok('a misread far corner of a counted card is not a second card', ev.map((e) => e.code).join() === '3H', JSON.stringify(ev));
  const more = feed(t, times(hand([pip('9S', 169, 300), pip('9S', 206, 351)]), 4), 2000);
  ok('…the next card beside it still counts', more.map((e) => e.code).join() === '9S', JSON.stringify(more));
  const u = new Tracker();
  const ev2 = feed(u, times(hand(), 4));
  ok('(without the card\'s size from the layout, both would count)', ev2.length === 2, JSON.stringify(ev2));
}
{
  // Real cards overlapping in a cascade (34, 20) apart; corners 88 across, 106 down.
  const t = new Tracker(); t.pair = { dx: 88, dy: 106 };
  const c = (code, k) => [pip(code, 356 + 34 * k, 447 + 20 * k), pip(code, 444 + 34 * k, 553 + 20 * k)];
  const ev = feed(t, times({ B1: [...c('10S', 0), ...c('6H', 1), ...c('5D', 2), ...c('2C', 3)] }, 4));
  ok('overlapping real cards in a hand are all counted', ev.map((e) => e.code).join() === '10S,6H,5D,2C', JSON.stringify(ev));
}

console.log('\nTRACKER — filmed off the practice game (the trace of a real run)');
{
  // Round 3: box 1 K♠ 3♥, box 2 6♣ 7♥, dealer K♦. The betting screen is up for
  // under two seconds (nothing read), then round 4 deals box 1 another K♠,
  // where round 3's 3♥ was. That one repeated code must not hold the round open.
  const r3 = { D: [pip('KD', 300, 60)], B1: [pip('KS', 57, 300), pip('KS', 92, 349), pip('3H', 124, 299), pip('3H', 161, 349)], B2: [pip('6C', 420, 300), pip('7H', 487, 300)] };
  const r4 = { D: [pip('9C', 300, 60)], B1: [pip('10D', 59, 299), pip('10D', 90, 349), pip('KS', 126, 299), pip('KS', 161, 349)], B2: [pip('2S', 420, 300), pip('JS', 487, 300)] };
  // In the run round 3's spots were last read 7 s before (the results screen
  // came between), long forgotten: here they are forgotten sooner.
  const t = new Tracker({ expireMs: 2000 });
  const ev = feed(t, [...times(r3, 4), E(), E(), E(), ...times(r4, 4)], 0, 700);
  const types = ev.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  const end = types.indexOf('END');
  ok('table empty under 2.5 s, then a new deal repeating one code: a new round', end > 0
    && types.slice(end + 1).sort().join() === ['D:9C', 'B1:10D', 'B1:KS', 'B2:2S', 'B2:JS'].sort().join(), types.join(' '));
  ok('(without the empty-table rule it stayed one round)', (() => {
    const u = new Tracker({ expireMs: 2000 }); u.afterEmpty = () => false;
    return !feed(u, [...times(r3, 4), E(), E(), E(), ...times(r4, 4)], 0, 700).some((e) => e.type === 'roundEnd');
  })());
  // The betting screen read only once (this run's second take): still a new round.
  const t1 = new Tracker({ expireMs: 2000 });
  const ev1 = feed(t1, [...times(r3, 4), E(), E(), ...times(r4, 4)], 0, 900);
  const ty1 = ev1.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  ok('…with the empty table read only once', ty1.indexOf('END') > 0
    && ty1.slice(ty1.indexOf('END') + 1).sort().join() === ['D:9C', 'B1:10D', 'B1:KS', 'B2:2S', 'B2:JS'].sort().join(), ty1.join(' '));
  // The results screen, then the next deal straight away (the betting screen never read).
  const results = { D: [], B1: [pip('KS', 107, 261), pip('5H', 148, 261), pip('6C', 104, 412), pip('7H', 150, 412)], B2: [] };
  const t2 = new Tracker({ expireMs: 2000 });
  const ev5a = feed(t2, [...times(r3, 4), ...times(results, 3)], 0, 900);
  ok('…the results screen itself is not a new round', !ev5a.some((e) => e.type === 'roundEnd'), JSON.stringify(ev5a));
  const ev5 = feed(t2, times(r4, 4), 7 * 900);
  const ty2 = ev5.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  ok('…the deal straight after the results screen: a new round', ty2[0] === 'END'
    && ty2.slice(1).sort().join() === ['D:9C', 'B1:10D', 'B1:KS', 'B2:2S', 'B2:JS'].sort().join(), ty2.join(' '));
  // A one-look blank mid-round (the phone moved), then the same cards and a hit.
  const t3 = new Tracker({ expireMs: 2000 });
  const hit3 = { ...r3, B2: [...r3.B2, pip('9S', 554, 300)] };
  const ev3 = feed(t3, [...times(r3, 4), E(), ...times(hit3, 4)], 0, 900);
  ok('…a one-look blank mid-round, then the same cards: the same round', !ev3.some((e) => e.type === 'roundEnd')
    && ev3.filter((e) => e.type === 'card').pop().code === '9S', JSON.stringify(ev3));
  // The phone looks away for two seconds and comes back to the same cards, plus a hit.
  const u = new Tracker({ expireMs: 2000 });
  const hit = { ...r3, B1: [...r3.B1, pip('9S', 191, 300), pip('9S', 228, 349)] };
  const ev2 = feed(u, [...times(r3, 4), E(), E(), E(), ...times(hit, 4)], 0, 700);
  ok('…but the same cards back after a look away: the same round, the hit counted',
    !ev2.some((e) => e.type === 'roundEnd') && ev2.filter((e) => e.type === 'card').pop().code === '9S', JSON.stringify(ev2));
}
{
  // The results screen: box 1's 3♥ drawn small reads as 5♥, among box 2's cards.
  const play = { D: [pip('KD', 300, 60)], B1: [pip('KS', 57, 300), pip('3H', 124, 299)], B2: [pip('6C', 420, 300), pip('7H', 487, 300)] };
  const results = { D: [], B1: [pip('KS', 107, 261), pip('5H', 148, 261), pip('6C', 104, 412), pip('7H', 150, 412)], B2: [] };
  const t = new Tracker();
  const ev = feed(t, [...times(play, 4), ...times(results, 5)]);
  ok('a misread on the results screen is not a card', !ev.some((e) => e.code === '5H'), JSON.stringify(ev));
  const flicker = { ...results, B1: results.B1.slice(0, 2) };     // one look shows box 1's row only
  const ev2 = feed(t, [flicker, results], 3000);
  ok('…nor once the screen flickers to box 1\'s cards alone', !ev2.some((e) => e.code === '5H'), JSON.stringify(ev2));
}
{
  // Box 1 is done: the practice game slides its cards 70 px down, and the 3♥'s
  // corner there reads as 5♥. The Q♠ it busted on is first read down there.
  const t = new Tracker(); t.pair = { dx: 37, dy: 50 };
  const up = { B1: [pip('KS', 57, 300), pip('KS', 92, 349), pip('3H', 124, 299), pip('3H', 161, 349)] };
  const down = { B1: [pip('KS', 57, 370), pip('5H', 122, 369), pip('QS', 191, 370), pip('QS', 226, 418)] };
  const ev = feed(t, [...times(up, 4), ...times(down, 4)]);
  ok('the hand slid down: a misread corner there is not a card, the new Q♠ is', ev.map((e) => e.code).join() === 'KS,3H,QS', JSON.stringify(ev));
  const u = new Tracker(); u.pair = { dx: 37, dy: 50 }; u.moved = () => false;
  ok('(without the moved rule the 5♥ counted)', feed(u, [...times(up, 4), ...times(down, 4)]).some((e) => e.code === '5H'));
}
{
  // Round 4's results screen draws box 2's 2♠ J♠ in box 1's zone, a row low;
  // round 5 is dealt straight after, box 1's 10♥ corner landing on that 2♠ spot.
  const play = { D: [pip('9C', 300, 60)], B1: [pip('KS', 57, 300), pip('KS', 92, 349)], B2: [pip('2S', 420, 300), pip('JS', 487, 300)] };
  const results = { B1: [pip('KS', 107, 261), pip('2S', 104, 412), pip('JS', 150, 412)], B2: [] };
  const first = { D: [], B1: results.B1 };               // the first look: box 2 not read yet
  const r5 = { D: [pip('8S', 300, 60)], B1: [pip('10H', 57, 370), pip('10H', 92, 419)], B2: [pip('3S', 420, 370), pip('7S', 487, 370)] };
  const t = new Tracker({ expireMs: 8000 });
  const ev = feed(t, [...times(play, 4), first, ...times(results, 3), ...times(r5, 4)], 0, 900);
  const types = ev.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  ok('the results screen\'s spots do not lend their codes to the next round', types.includes('B1:10H') && !types.includes('B1:2S'), types.join(' '));
}
{
  // A misread corner refused in one round (the 3♥'s far corner read 5♥) keeps
  // its spot; the next round deals a 9♠ there, read only at that corner.
  const t = new Tracker(); t.pair = { dx: 37, dy: 51 };
  const a = { D: [pip('KC', 300, 60)], B1: [pip('3H', 100, 300), pip('5H', 137, 351)] };
  const b = { D: [pip('9D', 300, 60)], B1: [pip('9S', 137, 351)] };
  const ev = feed(t, [...times(a, 4), ...times(b, 5)]);
  const types = ev.map((e) => (e.type === 'roundEnd' ? 'END' : e.zone + ':' + e.code));
  ok('a corner refused last round does not hold its spot against a new card', types.join() === 'B1:3H,D:KC,END,B1:9S,D:9D', types.join(' '));
}
{
  // A slow phone: box 2's cards read once where they lay, then the practice game
  // slides them 70 px up as box 2's turn comes, and they are read there.
  const low = { B2: [pip('10H', 420, 370), pip('10H', 457, 419), pip('8S', 487, 370), pip('8S', 524, 419)] };
  const up = { B2: low.B2.map((d) => ({ ...d, y: d.y - 70 })) };
  const t = new Tracker({ minSeen: 2 });
  const ev = feed(t, [low, up], 0, 1500);
  ok('a hand read once, then once more after it slid: counted (read twice)', ev.map((e) => e.code).join() === '10H,8S', JSON.stringify(ev));
  const u = new Tracker({ minSeen: 2 }); u.carryOver = () => {};
  ok('(without carrying the reads over it waited for another look)', feed(u, [low, up], 0, 1500).length === 0);
  // One card gone and the same code read once elsewhere: no move to agree on.
  const v = new Tracker({ minSeen: 2 });
  const ev2 = feed(v, [{ B1: [pip('7C', 100, 300)] }, { B1: [pip('7C', 300, 420)] }], 0, 1500);
  ok('…one lone code seen at two places is not a move', ev2.length === 0, JSON.stringify(ev2));
}
{
  // A real table: the dealer's hand covers box 1 for a look while dealing a hit.
  const t = new Tracker(); t.pair = { dx: 88, dy: 106 };
  const c = (code, k) => [pip(code, 356 + 34 * k, 447 + 20 * k), pip(code, 444 + 34 * k, 553 + 20 * k)];
  const two = { B1: [...c('10S', 0), ...c('6H', 1)] };
  const ev = feed(t, [...times(two, 4), { B1: [] }, ...times({ B1: [...c('10S', 0), ...c('6H', 1), ...c('5D', 2)] }, 4)]);
  ok('a hit dealt while the hand hid the box for a look counts', ev.map((e) => e.code).join() === '10S,6H,5D', JSON.stringify(ev));
}
{
  // The phone bumped: every card of the hand 60 px to the right, one corner misread.
  const t = new Tracker(); t.pair = { dx: 88, dy: 106 };
  const c = (code, k, s = 0) => [pip(code, 356 + 34 * k + s, 447 + 20 * k), pip(code, 444 + 34 * k + s, 553 + 20 * k)];
  const ev = feed(t, [...times({ B1: [...c('10S', 0), ...c('6H', 1)] }, 4), ...times({ B1: [...c('10S', 0, 60), pip('8H', 390 + 60, 467), pip('6H', 478 + 60, 573)] }, 4)]);
  ok('a bumped phone: the hand moved, a misread there is not a card', ev.map((e) => e.code).join() === '10S,6H', JSON.stringify(ev));
}

console.log('\nTRACKER — real cards laid out like the practice game (the auto-zones test)');
{
  // Box 2's second card: its bottom corner (upside down) is read first, as 8♣;
  // then its upright top corner, 6♣. The card is a 6♣.
  const t = new Tracker(); t.pair = { dx: 94, dy: 100 };
  const ev = feed(t, [...times({ B2: [pip('5S', 563, 592), pip('8C', 646, 592)] }, 4),
                      ...times({ B2: [pip('5S', 563, 592), pip('8C', 646, 592), pip('6C', 559, 486)] }, 4)]);
  const types = ev.map((e) => (e.type === 'fix' ? `fix ${e.from}>${e.to}` : e.zone + ':' + e.code));
  ok('an upright corner corrects a card counted from its misread other corner', types.join() === 'B2:5S,B2:8C,fix 8C>6C', types.join(' '));
  ok('…and the corrected code is not counted again', feed(t, times({ B2: [pip('5S', 563, 592), pip('8C', 646, 592), pip('6C', 559, 486)] }, 6), 5000).length === 0);
  // The other way round: the upright corner counted first, the misread one later, refused.
  const u = new Tracker(); u.pair = { dx: 94, dy: 100 };
  const ev2 = feed(u, [...times({ B2: [pip('6C', 559, 486)] }, 4), ...times({ B2: [pip('6C', 559, 486), pip('8C', 646, 592)] }, 4)]);
  ok('…an upside-down misread after the upright corner is refused', ev2.map((e) => e.code).join() === '6C', JSON.stringify(ev2));
}
{
  // Box 2's first card lies across the border: its top corner (5♠) in box 1's
  // zone, its bottom corner in box 2's, which sometimes misses it. That one card
  // is not a results screen: box 1's next card still counts.
  const t = new Tracker(); t.pair = { dx: 94, dy: 100 };
  const deal = { D: [pip('KC', 593, 90)], B1: [pip('10S', 83, 420), pip('10S', 176, 520), pip('5S', 477, 485)], B2: [pip('5S', 563, 592)] };
  const hit = { D: [pip('KC', 593, 90)], B1: [...deal.B1, pip('5D', 252, 414), pip('5D', 335, 524)], B2: [pip('8C', 646, 592)] };
  const ev = feed(t, [...times(deal, 4), ...times(hit, 5)]);
  ok('a card across the box border does not freeze box 1', ev.some((e) => e.zone === 'B1' && e.code === '5D'), JSON.stringify(ev.map((e) => e.zone + ':' + e.code)));
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
