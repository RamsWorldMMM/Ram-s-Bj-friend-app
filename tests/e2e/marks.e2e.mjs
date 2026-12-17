// End-to-end: on the live table, "I doubled" / "I split" under a hand grade the
// moves the cards cannot show (public/table/session.js, round.marks).
//
// Cards are entered by hand (no camera needed); any local Worker will do.
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   node tests/e2e/marks.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }
const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 900, height: 1000 }, baseURL: BASE });
const page = await context.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('/table');
await page.evaluate(() => localStorage.removeItem('bjfLiveTable.v1'));
await page.reload();
await page.waitForFunction(() => !!window.BJF_LIVE, null, { timeout: 15000 });
await page.click('button[data-role="screen"]').catch(() => {});
const add = (z, c) => page.evaluate(([z, c]) => window.BJF_LIVE.addCard(z, c), [z, c]);
const buttons = () => page.evaluate(() => [...document.querySelectorAll('#advice button[data-mark]')].map((b) => b.getAttribute('data-mark') + '=' + b.textContent));
const tap = (m) => page.$eval(`#advice button[data-mark="${m}"]`, (b) => b.click());
const lastRound = () => page.evaluate(() => { const r = window.BJF_LIVE.state().rounds; return r[r.length - 1]; });
const next = () => page.evaluate(() => window.BJF_LIVE.closeRound());

console.log('\nLIVE TABLE — "I doubled" and "I split"');
// 11 v 6: the double is advised; he taps it before the card comes.
await add('B1', '6S'); await add('D', '6C'); await add('B1', '5H');
ok('a two-card hand offers "I doubled" (no split: not a pair)', JSON.stringify(await buttons()) === JSON.stringify(['B1:D=I doubled']), JSON.stringify(await buttons()));
await tap('B1:D');
ok('tapped: it shows DOUBLED, one card to come, with an undo', /DOUBLED/.test(await page.textContent('#advice'))
  && JSON.stringify(await buttons()) === JSON.stringify(['B1:D=✓ Doubled (undo)']), JSON.stringify(await buttons()));
await add('B1', '2D'); await add('D', '10H'); await add('D', '9D');
await next();
let r = await lastRound();
let d = r.analysis.decisions.filter((x) => x.box === 'B1');
ok('the round is stored with the double graded right', d.length === 1 && d[0].action === 'D' && d[0].graded && d[0].correct, JSON.stringify(d));
ok('…and the box won two stakes (dealer bust)', r.analysis.results.B1.units === 2 && r.analysis.results.B1.doubled === true, JSON.stringify(r.analysis.results));

// 8,8 v 6: split advised; he taps it after the next card has landed.
await add('B1', '8S'); await add('D', '6D'); await add('B1', '8H');
ok('a pair offers both', JSON.stringify(await buttons()) === JSON.stringify(['B1:D=I doubled', 'B1:P=I split']), JSON.stringify(await buttons()));
await add('B1', '3D');
await tap('B1:P');
ok('a tap just after the card still counts: the box is a split', /Split — the two hands are not followed/.test(await page.textContent('#advice')));
await add('B1', '10C'); await add('D', '10S'); await add('D', '4H');
await next();
r = await lastRound();
d = r.analysis.decisions.filter((x) => x.box === 'B1');
ok('the split is graded', d.length >= 1 && d[0].action === 'P' && d[0].graded && d[0].correct, JSON.stringify(d));

// Undo: tapped by mistake, tapped again.
await add('B1', '9S'); await add('D', '5C'); await add('B1', '2H');
await tap('B1:D'); await tap('B1:D');
ok('a second tap undoes it', (await page.evaluate(() => (window.BJF_LIVE.state().round.marks || []).length)) === 0
  && JSON.stringify(await buttons()) === JSON.stringify(['B1:D=I doubled']), JSON.stringify(await buttons()));
await add('B1', '10D'); await add('D', '10C'); await add('D', '7S');
await next();
r = await lastRound();
d = r.analysis.decisions.filter((x) => x.box === 'B1');
ok('…and with no tap, one card then nothing reads "hit or doubled", ungraded', d[0].action === 'H?' && !d[0].graded, JSON.stringify(d));
const sum = await page.evaluate(() => window.BJF_LIVE.summary());
ok('the session counts the double and the split as graded moves', sum.decisions >= 2, JSON.stringify({ decisions: sum.decisions, ungraded: sum.ungraded }));
ok('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
