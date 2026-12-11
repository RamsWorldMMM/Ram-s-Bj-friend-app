// End-to-end: the next round dealt straight over the last, with no empty table
// between, as a phone camera filming the practice game on a laptop sees it.
//
// The live table used to end a round only after 2.5 s of empty table, so round
// 2's cards were added to round 1's hands: they bust, no move was left to give,
// and the voice fell silent after the first round. This checks that each round is
// its own, and that the moves are said in round 2 as well.
//
//   python3 tests/e2e/livetable/make_video.py /tmp/redeal --redeal
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   BJF_E2E_VIDEO=/tmp/redeal/deal.mjpeg node tests/e2e/redeal.e2e.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
const VIDEO = process.env.BJF_E2E_VIDEO;
if (!VIDEO) { console.error('Set BJF_E2E_VIDEO to the deal.mjpeg made by make_video.py --redeal'); process.exit(2); }
const TIMELINE = JSON.parse(readFileSync(join(dirname(VIDEO), 'timeline.json'), 'utf8')).timeline;
if (TIMELINE.some((e) => e.event === 'clear round 1')) { console.error('This video clears the table between rounds: build it with --redeal'); process.exit(2); }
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

console.log('\nRE-DEALT TABLE — round 2 drawn straight over round 1');
await page.goto('/table');
await page.evaluate(() => window.BJF_LIVE.closeRound());
// Voice on, with what it says recorded instead of spoken.
await page.evaluate(() => {
  window.__said = [];
  window.speechSynthesis.speak = (u) => window.__said.push({ text: u.text, at: Date.now() });
  window.speechSynthesis.cancel = () => {};
});
await page.click('#voiceBtn');
await page.click('#camStart');
await page.waitForFunction(() => /Reading|Looking for/.test(document.getElementById('camStatus').textContent), null, { timeout: 120000 });
// The frame number stamped in each video frame says how far the video has got.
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
           bar: [...document.querySelectorAll('#moves .mv')].map((e) => e.dataset.box + ':' + e.querySelector('.say').textContent).join(' ') };
});

// Mid-round 2, while it is held on the table: a round of its own, with its moves.
while ((await videoNow()) < at('hold round 2') + 2.5) await sleep(200);
let s = await state();
ok('round 1 closed when round 2 was dealt over it', s.rounds.length === 1, JSON.stringify(s.rounds));
ok('…with exactly round 1\'s cards: K♣ 7♣ / 10♠ 6♥ 5♦ / 5♠ 6♣',
  s.rounds[0] && s.rounds[0].D === 'KC,7C' && s.rounds[0].B1 === '10S,6H,5D' && s.rounds[0].B2 === '5S,6C', JSON.stringify(s.rounds[0]));
ok('round 2 is its own: 6♦ / A♠ 7♣ / 8♠ 8♦', s.round.D === '6D' && s.round.B1 === 'AS,7C' && s.round.B2 === '8S,8D', JSON.stringify(s.round));
ok('the move bar shows round 2\'s moves: Box 1 DOUBLE, Box 2 SPLIT', s.bar === 'B1:DOUBLE B2:SPLIT', s.bar);
const said = (await page.evaluate(() => window.__said)).map((x) => x.text);
ok('voice said round 1\'s moves ("Box 1, Hit")', said.some((x) => /Box 1, Hit/.test(x)), said.join(' | '));
ok('…and round 2\'s too ("Box 1, Double. Box 2, Split.")', said.some((x) => /Box 1, Double\. Box 2, Split/.test(x)), said.join(' | '));

// The end: the table cleared, round 2 closed, two rounds in all.
while ((await videoNow()) < at('end') + 1 || (await state()).rounds.length < 2) {
  if ((await videoNow()) >= at('end') + 15) break;
  await sleep(250);
}
s = await state();
ok('two rounds in all, round 2 closed when the table was cleared', s.rounds.length === 2
  && s.rounds[1].D === '6D' && s.rounds[1].B1 === 'AS,7C' && s.rounds[1].B2 === '8S,8D', JSON.stringify(s.rounds));
const graded = await page.evaluate(() => window.BJF_LIVE.summary());
ok('both rounds graded: 4 hands, results for each', graded.rounds === 2 && graded.hands === 4, JSON.stringify({ rounds: graded.rounds, hands: graded.hands }));
ok('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
