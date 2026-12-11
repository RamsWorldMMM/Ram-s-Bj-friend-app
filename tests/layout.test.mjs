// The live-table layout finder (public/table/layout.js): corner reads over the
// whole picture in, the dealer's and the boxes' zones out.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../public/table/layout.js', import.meta.url), 'utf8'), ctx);
const { find, same, tiles, dropStraddlers } = ctx.window.BJFLayout;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const pip = (code, x, y, w = 13, h = 27, conf = 0.8) => ({ code, conf, x, y, w, h });
// A card's two corners: top-left and bottom-right of a card centred at cx, cy.
const card = (code, cx, cy, cw = 60, ch = 86) => [pip(code, cx - 0.31 * cw, cy - 0.29 * ch), pip(code, cx + 0.31 * cw, cy + 0.29 * ch)];
const inside = (r, W, H, p) => p.x >= r.x * W && p.x <= (r.x + r.w) * W && p.y >= r.y * H && p.y <= (r.y + r.h) * H;
const zoneOf = (L, W, H, p) => ['D', 'B1', 'B2'].filter((z) => inside(L.rects[z], W, H, p));
const show = (L) => JSON.stringify(L && Object.fromEntries(Object.entries(L.rects).map(([k, r]) => [k, [r.x, r.y, r.w, r.h].map((v) => +v.toFixed(2))])));

console.log('\nLAYOUT — the practice game filmed off the laptop');

// Positions measured on a filmed practice frame (1148x572): the dealer's card top
// centre, box 1 at the far left, box 2 beside it, both in the left two-thirds.
const PW = 1148, PH = 572;
const dealerP = card('2D', 574, 124);
const box1P = [...card('4H', 74, 324), ...card('6H', 143, 324), ...card('6D', 212, 324)];
const box2P = [...card('8S', 448, 391), ...card('10H', 516, 391)];
{
  const L = find([...dealerP, ...box1P, ...box2P], PW, PH);
  ok('finds the dealer and two boxes', L && L.boxes === 2 && L.hands.D.join() === '2D'
    && L.hands.B1.join() === '4H,6H,6D' && L.hands.B2.join() === '8S,10H', JSON.stringify(L && L.hands));
  ok('it measures a card, corner to corner (for the tracker)', L && L.pair && Math.abs(L.pair.dx - 37.2) < 1 && Math.abs(L.pair.dy - 49.9) < 1, JSON.stringify(L && L.pair));
  ok('every corner is in its own zone, and only there', L && [['D', dealerP], ['B1', box1P], ['B2', box2P]].every(([z, ps]) =>
    ps.every((p) => zoneOf(L, PW, PH, p).join() === z)), show(L));
  // The default zones would have put box 2's first card in box 1.
  const DEF = { D: { x: 0.30, y: 0.02, w: 0.40, h: 0.42 }, B1: { x: 0.05, y: 0.47, w: 0.42, h: 0.50 }, B2: { x: 0.53, y: 0.47, w: 0.42, h: 0.50 } };
  ok('(the old fixed zones put box 2\'s 8♠ in box 1)', zoneOf({ rects: DEF }, PW, PH, box2P[0]).join() === 'B1');
  // Hits: box 1's fourth and fifth cards run towards box 2.
  const hits = [...card('2C', 281, 324), ...card('3C', 350, 324)];
  ok('box 1\'s 4th and 5th cards land in box 1, not box 2', L && hits.every((p) => zoneOf(L, PW, PH, p).join() === 'B1'), show(L));
  const hit2 = [...card('5C', 585, 391), ...card('7C', 654, 391)];
  ok('box 2\'s hits land in box 2', L && hit2.every((p) => zoneOf(L, PW, PH, p).join() === 'B2'), show(L));
  const draws = [...card('KC', 643, 124), ...card('9C', 505, 124)];
  ok('the dealer\'s draws, either side, land in the dealer\'s zone', L && draws.every((p) => zoneOf(L, PW, PH, p).join() === 'D'), show(L));
}
{
  // Mid-deal: one corner of each card read, the "Box 2" label misread as a 4♠ above box 2's cards.
  const reads = [dealerP[0], box1P[0], box1P[2], box2P[0], pip('4S', 439, 269, 22, 22, 0.51)];
  const L = find(reads, PW, PH);
  ok('one corner a card and a misread label: still the same table', L && L.boxes === 2 && L.hands.D.join() === '2D', JSON.stringify(L && L.hands));
}
{
  // Found mid-deal from top-left corners only (the card's size unknown): box 1's 4th card is still box 1's.
  const L = find([dealerP[0], box1P[0], box1P[2], box2P[0], box2P[2]], PW, PH);
  ok('found from top-left corners only: box 1\'s 4th card lands in box 1', L && card('2C', 281, 324).every((p) => zoneOf(L, PW, PH, p).join() === 'B1')
    && box2P.every((p) => zoneOf(L, PW, PH, p).join() === 'B2'), show(L));
}
{
  // The results screen: the dealer's cards in a row at the top left, box 1's
  // under them, box 2's under those: one column, not a table.
  const res = [...card('10S', 40, 50, 30, 43), ...card('6D', 80, 50, 30, 43), ...card('KC', 120, 50, 30, 43),
    ...card('10S', 120, 270, 30, 43), ...card('AC', 160, 270, 30, 43),
    ...card('9H', 120, 420, 30, 43), ...card('2C', 160, 420, 30, 43), ...card('JC', 200, 420, 30, 43)];
  ok('the results screen (hands one under another) is not taken for a table', find(res.map((p) => ({ ...p, w: 7, h: 13 })), PW, PH) === null);
}
{
  // The betting screen: last round's dealer cards in one row.
  const bet = [...card('3S', 180, 140), ...card('2D', 222, 140), ...card('KC', 264, 140)];
  ok('one row of cards (the betting screen) is not a table', find(bet, PW, PH) === null);
  ok('nothing read is not a table', find([], PW, PH) === null);
}

console.log('\nLAYOUT — a real table');

// The test video's table (1280x720): cards 105x147, the dealer at the top, two boxes below.
const RW = 1280, RH = 720;
const real = (code, cx, cy) => [pip(code, cx - 44, cy - 53, 14, 30), pip(code, cx + 44, cy + 53, 14, 30)];
const D1 = real('KC', 640, 150), B1r = [...real('10S', 400, 500), ...real('6H', 434, 520)], B2r = [...real('5S', 880, 500), ...real('6C', 914, 520)];
{
  const L = find([...D1, ...B1r, ...B2r], RW, RH);
  ok('dealer above, two boxes below: found', L && L.boxes === 2 && L.hands.B1.join() === '10S,6H' && L.hands.B2.join() === '5S,6C', JSON.stringify(L && L.hands));
  ok('…each card in its own zone', L && [['D', D1], ['B1', B1r], ['B2', B2r]].every(([z, ps]) => ps.every((p) => zoneOf(L, RW, RH, p).join() === z)), show(L));
  ok('…a hit card overlapping box 1\'s hand is in box 1', L && real('5D', 468, 540).every((p) => zoneOf(L, RW, RH, p).join() === 'B1'), show(L));
}
{
  // Found mid-deal from one corner a card (the top-left ones): the rest of each
  // card, and the cards still to come, are inside the zones all the same.
  const L = find([D1[0], B1r[0], B2r[0]], RW, RH);
  const later = [...D1, ...real('7C', 674, 170), ...B1r, ...real('5D', 468, 540), ...B2r];
  ok('found from top-left corners only: every corner of every card still lands', L && [['D', [...D1, ...real('7C', 674, 170)]],
    ['B1', [...B1r, ...real('5D', 468, 540)]], ['B2', B2r]].every(([z, ps]) => ps.every((p) => zoneOf(L, RW, RH, p).join() === z)), show(L));
  const M = find([D1[1], B1r[1], B2r[1]], RW, RH);
  ok('…and from bottom-right corners only', M && [['D', D1], ['B1', B1r], ['B2', B2r]].every(([z, ps]) => ps.every((p) => zoneOf(M, RW, RH, p).join() === z)), show(M));
}
{
  // Ram's two boxes in the middle, other players' hands either side.
  const others = [...real('2H', 130, 480), ...real('3H', 164, 500), ...real('9S', 1150, 480), ...real('4D', 1184, 500)];
  const L = find([...D1, ...B1r, ...B2r, ...others], RW, RH);
  ok('other players\' hands either side: his are the two in the middle', L && L.hands.B1.join() === '10S,6H' && L.hands.B2.join() === '5S,6C', JSON.stringify(L && L.hands));
}
{
  const L = find([...D1, ...B1r], RW, RH);
  ok('one box: it is box 1, and box 2 is beside it', L && L.boxes === 1 && L.hands.B1.join() === '10S,6H'
    && B1r.every((p) => zoneOf(L, RW, RH, p).join() === 'B1') && L.rects.B2.w > 0.1, show(L));
}
{
  // A stray read off to the side above the boxes (a chip, a label read as a card).
  const L = find([...D1, ...B1r, ...B2r, pip('7S', 1100, 40, 14, 30)], RW, RH);
  ok('a lone stray read beside the dealer is left out', L && L.hands.D.join() === 'KC' && L.boxes === 2, show(L));
  // A second real hand up there (two full cards): not a clear deal, keep looking.
  const M = find([...D1, ...B1r, ...B2r, ...real('7S', 1100, 150)], RW, RH);
  ok('two hands above the boxes: not sure which is the dealer, keep looking', M === null, show(M));
  // A chip near the camera read as a card, below everything.
  const C = find([...D1, ...B1r, ...B2r, pip('2S', 640, 700, 14, 30)], RW, RH);
  ok('a lone stray read below the boxes is left out', C && C.hands.B1.join() === '10S,6H' && C.hands.B2.join() === '5S,6C' && C.hands.D.join() === 'KC', JSON.stringify(C && C.hands));
  // A stray beside the boxes: still his two boxes.
  const N = find([...D1, ...B1r, ...B2r, pip('3D', 1200, 520, 14, 30)], RW, RH);
  ok('a lone stray read beside the boxes is left out', N && N.hands.B1.join() === '10S,6H' && N.hands.B2.join() === '5S,6C', JSON.stringify(N && N.hands));
}
{
  // The camera closer: everything twice the size, same answer.
  const big = (ps) => ps.map((p) => ({ ...p, x: p.x * 2, y: p.y * 2, w: p.w * 2, h: p.h * 2 }));
  const a = find([...D1, ...B1r, ...B2r], RW, RH), b = find(big([...D1, ...B1r, ...B2r]), RW * 2, RH * 2);
  ok('the same table filmed closer gives the same zones', same(a, b, 0.01), show(a) + ' vs ' + show(b));
}

console.log('\nLAYOUT — keeping the zones in use');
{
  const { fits } = ctx.window.BJFLayout;
  const L = find([...dealerP, ...box1P, ...box2P], PW, PH);
  ok('a table fits its own zones', L && fits(L.rects, L));
  const later = find([...dealerP, ...box1P, ...card('2C', 281, 324), ...card('3C', 350, 324), ...box2P], PW, PH);
  ok('the next deal with a 5-card box 1 still fits: the zones stay', L && later && fits(L.rects, later), show(later));
  const onlyBox2 = find([...dealerP, ...box2P], PW, PH);
  ok('a round with box 2 only (found as one box) fits: the zones stay', L && onlyBox2 && onlyBox2.boxes === 1 && fits(L.rects, onlyBox2));
  const shifted = (ps) => ps.map((p) => ({ ...p, x: p.x + 200, y: p.y - 30 }));
  const moved = find([...shifted(dealerP), ...shifted(box1P), ...shifted(box2P)], PW, PH);
  ok('the phone moved: the new deal does not fit, the zones move', L && moved && !fits(L.rects, moved), show(moved));
  const OLD = { D: { x: 0.30, y: 0.02, w: 0.40, h: 0.42 }, B1: { x: 0.05, y: 0.47, w: 0.42, h: 0.50 }, B2: { x: 0.53, y: 0.47, w: 0.42, h: 0.50 } };
  ok('the old fixed zones do not fit the practice game: they are replaced', L && !fits(OLD, L));
}

console.log('\nLAYOUT — tiles and comparing layouts');
{
  for (const [W, H] of [[1920, 1080], [1080, 1920]]) {
    const T = tiles(W, H);
    let covered = true;
    for (let y = 0; y <= 1; y += 0.02) for (let x = 0; x <= 1; x += 0.02) {
      // every point sits inside a tile with room around it for a corner
      if (!T.some((t) => x >= t.x - 1e-9 && x <= t.x + t.w + 1e-9 && y >= t.y - 1e-9 && y <= t.y + t.h + 1e-9
        && (x - t.x > 0.04 || t.x === 0) && (t.x + t.w - x > 0.04 || t.x + t.w >= 1 - 1e-9)
        && (y - t.y > 0.04 || t.y === 0) && (t.y + t.h - y > 0.04 || t.y + t.h >= 1 - 1e-9))) covered = false;
    }
    const long = Math.max(...T.map((t) => Math.max(t.w * W, t.h * H)));
    ok(`${W}x${H}: ${T.length} tiles cover the picture with overlap, each ≤ 1000 px`, covered && long <= 1000 && T.length === 6, `${T.length} tiles, longest ${long}`);
  }
  const a = find([...D1, ...B1r, ...B2r], RW, RH);
  const moved = find([...D1, ...B1r, ...B2r].map((p) => ({ ...p, x: p.x + 160 })), RW, RH);
  ok('the same layout is the same', same(a, a));
  ok('the camera moved: a different layout', !same(a, moved), show(a) + ' vs ' + show(moved));
}

console.log('\nLAYOUT — a card lying across two zones\' border');
{
  // The auto-zones test (1280x720): box 1's zone ends at x 492, through box 2's
  // first card; its top corner (5♠ at 477,485) falls in box 1, its bottom in box 2.
  const rects = { D: { x: 0.28, y: 0, w: 0.45, h: 0.42 }, B1: { x: 0, y: 0.42, w: 0.384, h: 0.58 }, B2: { x: 0.384, y: 0.42, w: 0.47, h: 0.58 } };
  const pair = { dx: 94, dy: 100 };
  const reads = { B1: [pip('10S', 83, 420), pip('10S', 176, 520), pip('5S', 477, 485)], B2: [pip('5S', 563, 592), pip('8C', 646, 592)] };
  const out = dropStraddlers(reads, reads, rects, 1280, 720, pair);
  ok('the corner across the border is dropped from box 1', out.B1.map((d) => d.code).join() === '10S,10S', JSON.stringify(out.B1.map((d) => d.code)));
  ok('…and box 2 keeps its own corner', out.B2.map((d) => d.code).join() === '5S,8C');
  // Box 2 not read this cycle (its picture had not changed): its last read pairs.
  const only = dropStraddlers({ B1: reads.B1 }, reads, rects, 1280, 720, pair);
  ok('…also when box 2 was not read this cycle (its last read is used)', only.B1.length === 2 && !('B2' in only), JSON.stringify(only));
  // Box 1's own card whose bottom corner reaches into box 2: stays in box 1.
  const reach = { B1: [pip('9H', 420, 420)], B2: [pip('9H', 514, 520)] };
  const r2 = dropStraddlers(reach, reach, rects, 1280, 720, pair);
  ok('a card whose middle is in box 1 stays in box 1 (its far corner dropped from box 2)', r2.B1.length === 1 && r2.B2.length === 0, JSON.stringify(r2));
  // Two different codes a card apart are two cards; without a card size, nothing moves.
  const two = { B1: [pip('5S', 477, 485)], B2: [pip('6C', 563, 592)] };
  ok('different codes are left alone', dropStraddlers(two, two, rects, 1280, 720, pair).B1.length === 1);
  ok('without the card size, nothing is dropped', dropStraddlers(reads, reads, rects, 1280, 720, null) === reads);
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
