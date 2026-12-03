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
  // 8♦ dealt over 8♠ so closely that its corners sit where 8♠'s were.
  const t = new Tracker();
  const frames = [];
  for (let i = 0; i < 4; i++) frames.push({ B2: [pip('8S', 700, 400), pip('8S', 790, 530)] });
  for (let i = 0; i < 8; i++) frames.push({ B2: [pip('8D', 708, 405), pip('8D', 798, 535)] });
  const ev = feed(t, frames);
  ok('a card dealt right on top of another is still counted', ev.map((e) => e.code).join() === '8S,8D', JSON.stringify(ev));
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

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
