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

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
