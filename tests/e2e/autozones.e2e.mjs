// End-to-end: the camera finds the dealer and the boxes itself.
//
// The live table read three fixed zones, placed where we guessed a table would
// be. Filming the practice game they did not fit: both boxes sat in the box 1
// zone, box 2's cards were counted as box 1's, box 2 never had a move, and box 1
// went BUST. This video lays real cards out the same way (make_video.py
// --practice) and checks that, with nothing set by hand, each card goes to its own
// box and the moves are given for both.
//
//   python3 tests/e2e/livetable/make_video.py /tmp/prac --practice
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   BJF_E2E_VIDEO=/tmp/prac/deal.mjpeg node tests/e2e/autozones.e2e.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
const VIDEO = process.env.BJF_E2E_VIDEO;
if (!VIDEO) { console.error('Set BJF_E2E_VIDEO to the deal.mjpeg made by make_video.py --practice'); process.exit(2); }
const TIMELINE = JSON.parse(readFileSync(join(dirname(VIDEO), 'timeline.json'), 'utf8')).timeline;
const at = (event) => TIMELINE.find((e) => e.event === event).t;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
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

console.log('\nAUTO ZONES — a table laid out like the practice game');
await page.goto('/table');
await page.evaluate(() => localStorage.removeItem('bjfLiveTable.v1'));
await page.reload();
ok('a fresh page finds the zones itself (Auto zones: on)', await page.evaluate(() =>
  window.BJF_LIVE.layout().auto && document.getElementById('autoBtn').getAttribute('aria-pressed') === 'true'));
await page.evaluate(() => {
  window.__said = [];
  window.speechSynthesis.speak = (u) => window.__said.push(u.text);
  window.speechSynthesis.cancel = () => {};
});
await page.click('#voiceBtn');
await page.click('#camStart');
await page.waitForFunction(() => /Reading|Looking for/.test(document.getElementById('camStatus').textContent), null, { timeout: 120000 });
await page.evaluate(() => {
  const v = document.getElementById('cam'), c = document.createElement('canvas');
  c.width = 180; c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true });
  window.__vt = { last: -1, prev: -2 };
  const tick = () => {
    if (v.videoWidth) {
      g.drawImage(v, 0, 0, 180, 32, 0, 0, 180, 32);
      const d = g.getImageData(0, 0, 180, 32).data;
      let n = 0;
      for (let b = 0; b < 9; b++) { const i = (16 * 180 + 16 + 18 * b) * 4; if (d[i] + d[i + 1] + d[i + 2] > 384) n |= 1 << b; }
      if (n === window.__vt.prev && (window.__vt.last < 0 || (n > window.__vt.last && n - window.__vt.last < 40))) window.__vt.last = n;
      window.__vt.prev = n;
    }
    v.requestVideoFrameCallback(tick);
  };
  v.requestVideoFrameCallback(tick);
});
const videoNow = () => page.evaluate(() => (window.__vt.last < 0 ? 0 : window.__vt.last / 5));
const state = () => page.evaluate(() => {
  const st = window.BJF_LIVE.state();
  const z = (r, k) => r[k].map((c) => c.code).join();
  return { rounds: st.rounds.filter((r) => r.cards).map((r) => ({ D: z(r.cards, 'D'), B1: z(r.cards, 'B1'), B2: z(r.cards, 'B2') })),
           round: { D: z(st.round, 'D'), B1: z(st.round, 'B1'), B2: z(st.round, 'B2') },
           layout: window.BJF_LIVE.layout(),
           bar: [...document.querySelectorAll('#moves .mv')].map((e) => e.dataset.box + ':' + e.querySelector('.say').textContent).join(' ') };
});

// Round 1 held on the table: where are the zones, and what is counted.
while ((await videoNow()) < at('hold round 1') + 3) await sleep(200);
let s = await state();
const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const where = (x, y) => ['D', 'B1', 'B2'].filter((z) => inside(s.layout.rects[z], x / 1280, y / 720)).join();
ok('the zones were found', s.layout.found, JSON.stringify(s.layout));
// Card centres in the video (make_video.py --practice): the dealer at (640,140), box 1 from (130,470), box 2 from (520,540).
ok('the dealer\'s card is in the dealer\'s zone', where(640, 140) === 'D', where(640, 140));
ok('box 1\'s cards are in box 1\'s zone', where(130, 470) === 'B1' && where(212, 470) === 'B1', where(130, 470) + ' ' + where(212, 470));
ok('box 2\'s cards are in box 2\'s zone (the old fixed zones put them in box 1)', where(520, 540) === 'B2' && where(602, 540) === 'B2', where(520, 540) + ' ' + where(602, 540));
ok('round 1 so far: K♣ / 10♠ 6♥ / 5♠ 6♣', s.round.D === 'KC' && s.round.B1 === '10S,6H' && s.round.B2 === '5S,6C', JSON.stringify(s.round));
ok('the move bar has a move for each box: Box 1 HIT, Box 2 HIT', s.bar === 'B1:HIT B2:HIT', s.bar);

// The whole video: two rounds, each card in its own box.
while ((await videoNow()) < at('end') + 1 || (await state()).rounds.length < 2) {
  if ((await videoNow()) >= at('end') + 15) break;
  await sleep(250);
}
s = await state();
ok('round 1: K♣ 7♣ / 10♠ 6♥ 5♦ / 5♠ 6♣', s.rounds[0] && s.rounds[0].D === 'KC,7C' && s.rounds[0].B1 === '10S,6H,5D' && s.rounds[0].B2 === '5S,6C', JSON.stringify(s.rounds[0]));
ok('round 2: 6♦ / A♠ 7♣ / 8♠ 8♦, and only two rounds', s.rounds.length === 2 && s.rounds[1].D === '6D' && s.rounds[1].B1 === 'AS,7C' && s.rounds[1].B2 === '8S,8D', JSON.stringify(s.rounds));
const said = await page.evaluate(() => window.__said);
ok('voice gave both boxes\' moves in round 1 ("Box 1, Hit. Box 2, Hit.")', said.some((x) => /Box 1, Hit\. Box 2, Hit/.test(x)), said.join(' | '));
ok('…and in round 2 ("Box 1, Double. Box 2, Split.")', said.some((x) => /Box 1, Double\. Box 2, Split/.test(x)), said.join(' | '));
ok('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
