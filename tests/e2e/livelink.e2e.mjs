// End-to-end: two devices. A phone films the table ("Camera only") and a laptop
// shows the advice and the report ("Screen only"), paired by code through the
// Worker's relay (src/livelink.js, public/table/link.js).
//
// Checks: pairing; every card the phone counts reaches the laptop, once, and fast;
// the laptop's advice and grading for the dealt rounds; closing the laptop
// mid-round and reopening it loses nothing (the phone holds the cards until they
// are acknowledged); a fix made on the laptop reaches the phone's tracker.
//
//   python3 tests/e2e/livetable/make_video.py /tmp/deal       # once
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   BJF_E2E_VIDEO=/tmp/deal/deal.mjpeg node tests/e2e/livelink.e2e.mjs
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
const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 900 }, baseURL: BASE });
await phoneCtx.grantPermissions(['camera'], { origin: BASE });
const laptopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: BASE });
const errors = [];
const watch = (p, who) => p.on('pageerror', (e) => errors.push(`${who}: ${e}`));

console.log('\nTWO DEVICES — pairing');
let laptop = await laptopCtx.newPage(); watch(laptop, 'laptop');
await laptop.goto('/table');
await laptop.click('#roles [data-role="screen"]');
const code = (await laptop.textContent('#pairCode')).trim();
ok('the laptop (Screen only) shows a 6-character code', /^[A-Z2-9]{6}$/.test(code), code);
ok('…and hides the camera', await laptop.evaluate(() => getComputedStyle(document.getElementById('camPanel')).display === 'none'));

const phone = await phoneCtx.newPage(); watch(phone, 'phone');
await phone.goto('/table');
await phone.click('#roles [data-role="camera"]');
ok('the phone (Camera only) hides the advice and report', await phone.evaluate(() =>
  getComputedStyle(document.getElementById('advicePanel')).display === 'none'
  && getComputedStyle(document.getElementById('feedbackPanel')).display === 'none'));
const phoneBar = () => phone.evaluate(() => [...document.querySelectorAll('#moves .mv')]
  .map((e) => e.dataset.box + ':' + e.querySelector('.say').textContent).join(' '));
ok('…and its move bar asks to connect to the screen', /Connect to the screen/.test(await phoneBar()), await phoneBar());
await phone.fill('#pairInput', code);
await phone.click('#pairGo');
await phone.waitForFunction(() => /Connected to the screen/.test(document.getElementById('pairState').textContent), null, { timeout: 15000 });
await laptop.waitForFunction(() => /Phone connected/.test(document.getElementById('pair').textContent), null, { timeout: 15000 });
ok('they pair: "Connected to the screen" / "Phone connected"', true);

console.log('\nTWO DEVICES — the deal, filmed by the phone, shown on the laptop');
await phone.click('#camStart');
await phone.waitForFunction(() => /Reading|Looking for/.test(document.getElementById('camStatus').textContent), null, { timeout: 120000 });
const firstRead = await phone.evaluate(() => window.BJF_LIVE.vision().firstReadAt);
// Frame numbers stamped in the video tell when each frame reached the phone.
await phone.evaluate(() => {
  const v = document.getElementById('cam'), c = document.createElement('canvas');
  c.width = 180; c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true });
  window.__vt = { first: {}, last: -1, prev: -2 };
  const tick = () => {
    if (v.videoWidth) {
      g.drawImage(v, 0, 0, 180, 32, 0, 0, 180, 32);
      const d = g.getImageData(0, 0, 180, 32).data;
      let n = 0;
      for (let b = 0; b < 9; b++) { const i = (16 * 180 + 16 + 18 * b) * 4; if (d[i] + d[i + 1] + d[i + 2] > 384) n |= 1 << b; }
      if (n === window.__vt.prev && (window.__vt.last < 0 || (n > window.__vt.last && n - window.__vt.last < 40))) {
        if (!(n in window.__vt.first)) window.__vt.first[n] = Date.now();
        window.__vt.last = n;
      }
      window.__vt.prev = n;
    }
    v.requestVideoFrameCallback(tick);
  };
  v.requestVideoFrameCallback(tick);
});
const videoNow = () => phone.evaluate(() => (window.__vt.last < 0 ? 0 : window.__vt.last / 5));
const untilVideo = async (t) => { while ((await videoNow()) < t) await sleep(150); };
const laptopState = (p) => p.evaluate(() => {
  const st = window.BJF_LIVE.state();
  const z = (r, k) => r[k].map((c) => c.code).join();
  return { round: { D: z(st.round, 'D'), B1: z(st.round, 'B1'), B2: z(st.round, 'B2') },
           rounds: st.rounds.filter((r) => r.analysis).map((r) => ({ D: z(r.cards, 'D'), B1: z(r.cards, 'B1'), B2: z(r.cards, 'B2'),
             decisions: r.analysis.decisions.map((d) => `${d.box}:${d.total}:${d.action}/${d.best}${d.graded ? (d.correct ? '✓' : '✗') : '·'}`),
             results: Object.fromEntries(Object.entries(r.analysis.results).map(([k, v]) => [k, v.result])) })),
           times: st.rounds.concat([{ cards: st.round }]).flatMap((r) => r.cards ? ['D', 'B1', 'B2'].flatMap((k) => r.cards[k].map((c) => ({ zone: k, code: c.code, t: c.t }))) : []),
           advice: document.getElementById('advice').innerText };
});

// Mid-round 1: the laptop's advice, as Ram would see it.
await untilVideo(at('hold round 1') + 1.5);
let s = await laptopState(laptop);
ok('round 1 on the laptop: dealer K♣, box 1 10♠ 6♥, box 2 5♠ 6♣',
  s.round.D === 'KC' && s.round.B1 === '10S,6H' && s.round.B2 === '5S,6C', JSON.stringify(s.round));
ok('…and it says HIT for both (16 vs K, 11 vs K)', /box 1[^]*?\nHIT/i.test(s.advice) && /box 2[^]*?\nHIT/i.test(s.advice), s.advice);
const barFor = (p) => p.evaluate(() => [...document.querySelectorAll('#moves .mv')]
  .map((e) => e.dataset.box + ':' + e.querySelector('.say').textContent).join(' '));
ok('the laptop\'s move bar: Box 1 HIT, Box 2 HIT', (await barFor(laptop)) === 'B1:HIT B2:HIT', await barFor(laptop));
await phone.waitForFunction(() => [...document.querySelectorAll('#moves .mv')].map((e) => e.textContent).join(' ').includes('HIT'), null, { timeout: 5000 }).catch(() => {});
ok('…and the same moves show on the phone, sent back by the laptop', (await barFor(phone)) === 'B1:HIT B2:HIT', await barFor(phone));

// Round 1 ends; then the laptop is closed before round 2 is dealt.
// The phone calls a round over 2.5 s after the table looks empty; wait for it,
// but only until the next round's first card.
while ((await videoNow()) < at('deal D 6D') - 0.5 && (await laptopState(laptop)).rounds.length < 1) await sleep(150);
s = await laptopState(laptop);
ok('round 1 closed on the laptop when the phone saw the table cleared', s.rounds.length === 1, JSON.stringify(s.rounds));
await laptop.close();
await untilVideo(at('deal B2 8S') + 2.5);
const queued = await phone.evaluate(() => window.BJF_LIVE.link().outbox);
ok(`laptop closed: the phone holds the cards it counted (${queued} waiting)`, queued >= 3, String(queued));

laptop = await laptopCtx.newPage(); watch(laptop, 'laptop (reopened)');
await laptop.goto('/table');
await laptop.waitForFunction(() => /Phone connected/.test(document.getElementById('pair').textContent), null, { timeout: 15000 });
await laptop.waitForFunction(() => window.BJF_LIVE.state().round.B2.length >= 1, null, { timeout: 10000 });
s = await laptopState(laptop);
ok('reopened: the laptop gets the cards dealt while it was closed', s.round.D === '6D' && s.round.B1.startsWith('AS') && s.round.B2.startsWith('8S'), JSON.stringify(s.round));

await untilVideo(at('hold round 2') + 1.5);
s = await laptopState(laptop);
ok('round 2 on the laptop: 6♦ / A♠ 7♣ / 8♠ 8♦', s.round.D === '6D' && s.round.B1 === 'AS,7C' && s.round.B2 === '8S,8D', JSON.stringify(s.round));
ok('…DOUBLE on soft 18 vs 6, SPLIT on 8,8 vs 6', /box 1[^]*?\nDOUBLE/i.test(s.advice) && /box 2[^]*?\nSPLIT/i.test(s.advice), s.advice);
await phone.waitForFunction(() => /DOUBLE/.test(document.getElementById('moves').textContent), null, { timeout: 5000 }).catch(() => {});
ok('the phone shows DOUBLE / SPLIT too, from the reopened laptop', (await barFor(phone)) === 'B1:DOUBLE B2:SPLIT', await barFor(phone));

await untilVideo(at('end'));
await laptop.waitForFunction(() => window.BJF_LIVE.state().rounds.filter((r) => r.analysis).length >= 2, null, { timeout: 15000 });
s = await laptopState(laptop);
const [R1, R2] = s.rounds;
ok('each card exactly once: round 1 KC,7C / 10S,6H,5D / 5S,6C', R1.D === 'KC,7C' && R1.B1 === '10S,6H,5D' && R1.B2 === '5S,6C', JSON.stringify(R1));
ok('round 2 6D / AS,7C / 8S,8D', R2 && R2.D === '6D' && R2.B1 === 'AS,7C' && R2.B2 === '8S,8D', JSON.stringify(R2));

console.log('\nTWO DEVICES — what he did, graded from the cards');
ok('box 1 hit 16 vs K: right', R1.decisions.includes('B1:16:H/H✓'), JSON.stringify(R1.decisions));
ok('box 2 stood on 11 vs K: a mistake (Hit)', R1.decisions.includes('B2:11:S/H✗'), JSON.stringify(R1.decisions));
ok('round 1 results: 21 won, 11 lost to 17', R1.results.B1 === 'won' && R1.results.B2 === 'lost', JSON.stringify(R1.results));
ok('round 2: stood where Double / Split were best — graded as mistakes',
  R2.decisions.includes('B1:18:S/D✗') && R2.decisions.includes('B2:16:S/P✗'), JSON.stringify(R2.decisions));
const sum = await laptop.evaluate(() => window.BJF_LIVE.summary());
ok('the report: 4 moves graded, 1 right, 3 mistakes listed', sum.decisions === 4 && sum.correct === 1 && sum.mistakes.length === 3, JSON.stringify(sum));
const fb = await laptop.evaluate(() => document.getElementById('feedback').innerText);
ok('"How you\'re playing" shows it', /Right moves/i.test(fb) && /1\/4/.test(fb) && /was better/.test(fb), fb);

const firstSeen = await phone.evaluate(() => window.__vt.first);
const dealtWhileClosed = new Set(['D 6D', 'B1 AS', 'B2 8S']);
const lat = s.times.filter((c) => !dealtWhileClosed.has(`${c.zone} ${c.code}`) && TIMELINE.some((e) => e.event === `deal ${c.zone} ${c.code}`))
  .map((c) => { const shown = firstSeen[Math.round(at(`deal ${c.zone} ${c.code}`) * 5)]; return shown && shown > firstRead ? (c.t - shown) / 1000 : null; })
  .filter((x) => x !== null).sort((a, b) => a - b);
console.log(`        seconds from a card appearing on the phone's camera to it showing on the laptop (${lat.length} cards): ${lat.map((x) => x.toFixed(1)).join(', ')}`);
ok('typical card on the laptop within 2 s of appearing on camera (median)', lat.length >= 6 && lat[lat.length >> 1] < 2, String(lat));

console.log('\nTWO DEVICES — fixes on the laptop reach the phone');
await phone.evaluate(() => { window.BJF_LIVE.state(); });
await laptop.click('#zones .chip.add[data-zone="B1"]');
await laptop.click('#padSuits [data-ps="C"]');
await laptop.click('#padRanks [data-pr="2"]');
await laptop.click('#padClose');
await sleep(800);
ok('a card added by hand on the laptop is claimed on the phone (no double count)',
  await phone.evaluate(() => !!(window.BJF_LIVE.tracker.counted.B1 && window.BJF_LIVE.tracker.counted.B1['2C'])));
await laptop.click('#nextRoundBtn');
await sleep(800);
ok('Next round on the laptop resets the phone\'s tracker', await phone.evaluate(() => window.BJF_LIVE.tracker.roundCards === 0));
ok('no page errors on either device', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
