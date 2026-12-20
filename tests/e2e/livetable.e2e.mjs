// End-to-end: the live table (/table) reading a dealt game through a camera.
//
// Chrome's fake camera plays a video of two rounds dealt card by card onto a felt
// table (tests/e2e/livetable/make_video.py builds it from real card images). The
// real page loads the real model, reads the zones, and this checks which cards it
// counted, how soon after each was dealt, the advice it gave at each decision,
// that rounds end when the table is cleared, the count, fixing a card by hand,
// and that the practice page links to it.
//
//   python3 tests/e2e/livetable/make_video.py /tmp/deal       # once: deal.mjpeg + timeline.json
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   BJF_E2E_VIDEO=/tmp/deal/deal.mjpeg node tests/e2e/livetable.e2e.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
const VIDEO = process.env.BJF_E2E_VIDEO;
if (!VIDEO) { console.error('Set BJF_E2E_VIDEO to the deal.mjpeg made by tests/e2e/livetable/make_video.py'); process.exit(2); }
const TIMELINE = JSON.parse(readFileSync(join(dirname(VIDEO), 'timeline.json'), 'utf8')).timeline;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(64)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
         `--use-file-for-fake-video-capture=${VIDEO}`],
});
const context = await browser.newContext({ viewport: { width: 412, height: 900 }, baseURL: BASE });
await context.grantPermissions(['camera'], { origin: BASE });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const S = () => page.evaluate(() => {
  const st = window.BJF_LIVE.state();
  const z = (k) => st.round[k].map((c) => c.code);
  return { D: z('D'), B1: z('B1'), B2: z('B2'), rounds: st.rounds.filter((r) => r.cards).map((r) => r.cards),
           seen: st.shoe.seen, advice: document.getElementById('advice').innerText,
           status: document.getElementById('camStatus').textContent,
           video: window.__vt ? { at: window.__vt.last / 5, frames: window.__vt.frames } : null,
           cardTimes: ['D', 'B1', 'B2'].flatMap((k) => st.round[k].map((c) => ({ zone: k, code: c.code, t: c.t, src: c.src }))) };
});

console.log('\nLIVE TABLE — before the camera');
await page.goto('/table');
ok('the page is cross-origin isolated (threads for the reader)', await page.evaluate(() => crossOriginIsolated));
const before = await S();
ok('before the deal: bet the minimum on a fresh shoe', /1 unit/.test(before.advice), before.advice);
ok('…and every side bet says Skip', (before.advice.match(/Skip/g) || []).length === 3, before.advice);

console.log('\nLIVE TABLE — camera on, model loaded');
const t0 = Date.now();
await page.click('#camStart');
await page.waitForFunction(() => /Reading|Looking for/.test(document.getElementById('camStatus').textContent), null, { timeout: 120000 });
const camOn = await page.evaluate(() => window.BJF_LIVE.vision().startedAt);
const firstRead = await page.evaluate(() => window.BJF_LIVE.vision().firstReadAt);
/* Each video frame carries its number as a 9-bit code (make_video.py). Record
   when each frame reached the page, so delays are measured from the moment a card
   was on camera, however fast or slow the browser plays the file. */
await page.evaluate(() => {
  const v = document.getElementById('cam'), c = document.createElement('canvas');
  c.width = 180; c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true });
  window.__vt = { first: {}, last: -1 };
  const tick = () => {
    if (v.videoWidth) {
      g.drawImage(v, 0, 0, 180, 32, 0, 0, 180, 32);
      const d = g.getImageData(0, 0, 180, 32).data;
      let n = 0;
      for (let b = 0; b < 9; b++) { const i = (16 * 180 + 16 + 18 * b) * 4; if (d[i] + d[i + 1] + d[i + 2] > 384) n |= 1 << b; }
      // A code counts once it is read twice running (a frame caught mid-decode
      // can read as anything), and the video only moves forward.
      if (n === window.__vt.prev && (window.__vt.last < 0 || (n > window.__vt.last && n - window.__vt.last < 40))) {
        if (!(n in window.__vt.first)) window.__vt.first[n] = Date.now();
        window.__vt.last = n;
      }
      window.__vt.prev = n;
      window.__vt.frames = (window.__vt.frames || 0) + 1;
    }
    v.requestVideoFrameCallback(tick);
  };
  v.requestVideoFrameCallback(tick);
});
await sleep(3000);
const status = await page.evaluate(() => document.getElementById('camStatus').textContent);
console.log(`        model ready and camera on in ${((camOn - t0) / 1000).toFixed(1)} s; first read ${((firstRead - camOn) / 1000).toFixed(1)} s later; steady: ${status}`);
ok('the reader starts', true);
ok('…and the "Start camera" cover is gone from the picture', await page.evaluate(() => {
  const b = document.getElementById('camStart'), i = document.getElementById('camIdle');
  return getComputedStyle(i).display === 'none' && !(b.offsetWidth || b.offsetHeight); }));

const FPS_DISTINCT = 5;
const at = (event) => TIMELINE.find((e) => e.event === event).t;          // seconds of video
const videoNow = () => page.evaluate(() => (window.__vt.last < 0 ? 0 : window.__vt.last / 5));
/* Wait until the page shows what the deal shows, but only until the video
   reaches `deadline` (the next card lands then). */
async function by(deadline, test) {
  for (;;) {
    const s = await S();
    if (test(s) || (await videoNow()) >= deadline) return s;
    await sleep(150);
  }
}
const codes = (cards) => (cards || []).map((c) => c.code).join();

/* The camera's job: count exactly the cards dealt, in the right places, and end
   each round when the table is cleared. Judged once the whole deal has played
   (plus time to catch up), so a busy test machine cannot turn into a failure. */
const done = await by(at('end') + 20, (s) => s.rounds.length >= 2 && (s.video && s.video.at >= at('end')));
const R1 = done.rounds[0], R2 = done.rounds[1];
ok('round 1 by camera: dealer K♣ 7♣', R1 && codes(R1.D) === 'KC,7C', JSON.stringify(R1));
ok('round 1 by camera: box 1 10♠ 6♥ then the hit 5♦', R1 && codes(R1.B1) === '10S,6H,5D', JSON.stringify(R1 && R1.B1));
ok('round 1 by camera: box 2 5♠ 6♣', R1 && codes(R1.B2) === '5S,6C', JSON.stringify(R1 && R1.B2));
ok('round 2 by camera: dealer 6♦, box 1 A♠ 7♣, box 2 8♠ 8♦ (8♦ dealt over 8♠)',
  R2 && codes(R2.D) === '6D' && codes(R2.B1) === 'AS,7C' && codes(R2.B2) === '8S,8D', JSON.stringify(R2));
ok('each cleared table ended its round, and only two rounds were made', done.rounds.length === 2, String(done.rounds.length));

// How long from a card appearing on camera to it being counted: the frame where
// it was dealt reached the page at first[frame]; it was counted at c.t.
const firstSeen = await page.evaluate(() => window.__vt.first);
const all = [...done.rounds.flatMap((r) => ['D', 'B1', 'B2'].flatMap((z) => r[z].map((c) => ({ ...c, zone: z }))))];
const lat = all.filter((c) => c.src === 'camera').map((c) => {
  const frame = Math.round(at(`deal ${c.zone} ${c.code}`) * FPS_DISTINCT);
  const shown = firstSeen[frame];
  return shown && shown > firstRead ? (c.t - shown) / 1000 : null;
}).filter((x) => x !== null).sort((a, b) => a - b);
const played = await page.evaluate(() => { const f = window.__vt.first; const k = Object.keys(f).map(Number).sort((a, b) => a - b);
  return { video: (k[k.length - 1] - k[0]) / 5, wall: (f[k[k.length - 1]] - f[k[0]]) / 1000 }; });
console.log(`        seconds from a card appearing on camera to it being counted (${lat.length} cards): ${lat.map((x) => x.toFixed(1)).join(', ')}`);
console.log(`        (the fake camera played ${played.video.toFixed(0)} s of video in ${played.wall.toFixed(0)} s; reader now: ${done.status})`);
ok('typical card counted within 2 s of appearing (median)', lat.length >= 8 && lat[lat.length >> 1] < 2, String(lat));

const count = await page.evaluate(() => window.BJFAdvisor.counts(window.BJF_LIVE.state().shoe));
ok('12 cards out of the shoe, 300 left', count.cardsLeft === 300, String(count.cardsLeft));
ok('running count +2 (Hi-Lo over the 12 cards)', count.running === 2, String(count.running));
await page.evaluate(() => document.getElementById('camStop').click());

/* The advice, for the same two deals, entered by hand so it is checked at the
   exact moment of each decision. */
console.log('\nLIVE TABLE — advice at each decision');
async function enter(zone, code) {
  await page.click(`#zones .chip.add[data-zone="${zone}"]`);
  await page.click(`#padSuits [data-ps="${code.slice(-1)}"]`);
  await page.click(`#padRanks [data-pr="${code.slice(0, -1)}"]`);
  await page.click('#padClose');
}
const advice = () => page.evaluate(() => document.getElementById('advice').innerText);
// The move bar pinned to the top: each tile's box and what it says.
const bar = () => page.evaluate(() => [...document.querySelectorAll('#moves .mv')]
  .map((e) => e.dataset.box + ':' + e.querySelector('.say').textContent).join(' '));
// Voice: record what would be said instead of saying it.
const canSpeak = await page.evaluate(() => {
  if (!window.speechSynthesis) return false;
  window.__said = [];
  window.speechSynthesis.speak = (u) => window.__said.push(u.text);
  window.speechSynthesis.cancel = () => {};
  return true;
});
if (canSpeak) await page.click('#voiceBtn');
const said = () => page.evaluate(() => (window.__said || []).join(' | '));
await page.evaluate(() => window.BJF_LIVE.closeRound());
ok('move bar before the deal: "Waiting for the deal"', /^bet:Waiting for the deal$/.test(await bar()), await bar());
for (const [z, c] of [['D', 'KC'], ['B1', '10S'], ['B2', '5S'], ['B1', '6H'], ['B2', '6C']]) await enter(z, c);
let a = await advice();
ok('16 vs K: HIT', /box 1[^]*?\nHIT/i.test(a), a);
ok('11 vs K: HIT (ENHC: no doubling into a possible blackjack)', /box 2[^]*?\nHIT/i.test(a), a);
ok('move bar: Box 1 HIT, Box 2 HIT', (await bar()) === 'B1:HIT B2:HIT', await bar());
if (canSpeak) ok('voice says "Box 1, Hit" and "Box 2, Hit"', /Box 1, Hit/.test(await said()) && /Box 2, Hit/.test(await said()), await said());
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
const pinned = await page.evaluate(() => { const r = document.getElementById('moveBar').getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, h: innerHeight, scrolled: scrollY }; });
ok('the move bar stays on screen when the page is scrolled down', pinned.scrolled > 100 && pinned.top >= 0 && pinned.bottom < pinned.h * 0.35, JSON.stringify(pinned));
await page.evaluate(() => window.scrollTo(0, 0));
const saidBefore = (await said()).split(' | ').length;
await enter('B1', '5D');
ok('after a hit to 21 on box 1: Box 1 "21", Box 2 still HIT', (await bar()) === 'B1:21 B2:HIT', await bar());
if (canSpeak) ok('…and nothing new to say, so nothing is said again', (await said()).split(' | ').length === saidBefore, await said());
await page.click('#nextRoundBtn');
for (const [z, c] of [['D', '6D'], ['B1', 'AS'], ['B2', '8S'], ['B1', '7C'], ['B2', '8D']]) await enter(z, c);
a = await advice();
ok('soft 18 vs 6: DOUBLE', /box 1[^]*?\nDOUBLE/i.test(a), a);
ok('8,8 vs 6: SPLIT', /box 2[^]*?\nSPLIT/i.test(a), a);
ok('move bar: Box 1 DOUBLE, Box 2 SPLIT', (await bar()) === 'B1:DOUBLE B2:SPLIT', await bar());
if (canSpeak) ok('voice ends on both current moves: "Box 1, Double. Box 2, Split."',
  (await said()).split(' | ').pop() === 'Box 1, Double. Box 2, Split.', await said());
await page.click('#nextRoundBtn');
a = await advice();
ok('back to "before the deal" once the round is closed', /unit/.test(a) && /Pairs/.test(a), a);
ok('…and the move bar is back to "Waiting for the deal"', /^bet:Waiting for the deal$/.test(await bar()), await bar());
if (canSpeak) await page.click('#voiceBtn');

console.log('\nLIVE TABLE — fixing a card by hand');
await page.evaluate(() => window.BJF_LIVE.closeRound());
const base = await page.evaluate(() => window.BJFAdvisor.counts(window.BJF_LIVE.state().shoe));
await page.click('#zones .chip.add[data-zone="D"]');
await page.click('#padSuits [data-ps="H"]');
await page.click('#padRanks [data-pr="Q"]');
await page.click('#padClose');
let m = await S();
const c1 = await page.evaluate(() => window.BJFAdvisor.counts(window.BJF_LIVE.state().shoe));
ok('+ add puts Q♥ on the dealer, and counts it (-1)', m.D.join() === 'QH' && c1.cardsLeft === base.cardsLeft - 1 && c1.running === base.running - 1);
await page.click('#zones .chip[data-zone="D"][data-i="0"]');
await page.click('#padRanks [data-pr="9"]');
m = await S();
ok('tapping it and choosing 9 fixes it to 9♥', m.D.join() === '9H');
const c2 = await page.evaluate(() => window.BJFAdvisor.counts(window.BJF_LIVE.state().shoe));
ok('…and the shoe counts the 9♥ (0), not the Q♥', c2.cardsLeft === base.cardsLeft - 1 && c2.running === base.running, JSON.stringify(c2));
await page.click('#zones .chip[data-zone="D"][data-i="0"]');
await page.click('#padRemove');
const c3 = await page.evaluate(() => window.BJFAdvisor.counts(window.BJF_LIVE.state().shoe));
ok('removing it puts it back in the shoe', c3.cardsLeft === base.cardsLeft && c3.running === base.running && (await S()).D.length === 0);

await page.reload();
const kept = await page.evaluate(() => window.BJFAdvisor.counts(window.BJF_LIVE.state().shoe));
ok('the shoe survives a reload', kept.cardsLeft === base.cardsLeft && kept.running === base.running, JSON.stringify(kept));
ok('no page errors on the live table', errors.length === 0, errors.join(' | '));

console.log('\nPRACTICE — the way in');
const p2 = await context.newPage();
const perr = [];
p2.on('pageerror', (e) => perr.push(String(e)));
await p2.goto('/');
await p2.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
await p2.click('#cloudOfflineBtn');                 // signed out, as Ram often is
await p2.waitForSelector('#liveTableLink', { state: 'attached', timeout: 15000 });
// The button is hidden for now (v1.4.84); the page still works at /table.
ok('the practice header keeps "Use app live" (BETA) but hidden for now; /table still opens', /Use app live/.test(await p2.textContent('#liveTableLink'))
  && /BETA/.test(await p2.textContent('#liveTableLink')) && !(await p2.isVisible('#liveTableLink')));
await p2.goto('/table');
await p2.waitForURL(/\/table$/);
ok('…and it opens the live table', /\/table$/.test(p2.url()));
ok('no page errors on practice', perr.length === 0, perr.join(' | '));

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
