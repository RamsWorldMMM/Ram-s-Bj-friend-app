// End-to-end: the practice game keeps itself up to date (v1.4.28).
//
// Ram keeps the game open for days; on 17 Dec his phone was on 1.4.17 while
// 1.4.21 was live. Now the page asks which version is live when it comes back
// into view, and reloads itself when a newer one is out — between rounds only,
// never mid-hand, never while he is typing, and never twice for one version.
//
// The "newer version" is faked by answering /api/health in the browser, so it
// runs against any local Worker:
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   node tests/e2e/autoupdate.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
let live = null;                       // what /api/health says is live; null = the real answer
await page.route('**/api/health', async (route) => {
  if (!live) return route.continue();
  const res = await route.fetch();
  const body = await res.json();
  return route.fulfill({ response: res, json: { ...body, appVersion: live } });
});
let loads = 0;
page.on('load', () => { loads += 1; });

const ready = () => page.waitForFunction(() => typeof state !== 'undefined' && !!window.BJF_CHECK_UPDATE
  && !document.getElementById('bjfInPlayCover'), null, { timeout: 20000 });
const mark = () => page.evaluate(() => { window.__sameLoad = true; });
const sameLoad = () => page.evaluate(() => window.__sameLoad === true).catch(() => false);
const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/** Deals until a hand is waiting on him (not settled at once by a blackjack). */
const dealToDecision = async () => {
  for (let i = 0; i < 10; i++) {
    await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
    await page.waitForFunction(() => state.phase === 'ready');
    await page.evaluate(() => {
      document.getElementById('boxCount').value = '1';
      window.buildWagerCards();
      applyBet(0, { main: 200, pairs: 0, trilux: 0, super: 0 });
      updateExposure();
      document.getElementById('dealBtn').click();
    });
    await page.waitForFunction(() => state.phase === 'player' || state.phase === 'complete', null, { timeout: 8000 });
    if (await page.evaluate(() => state.phase === 'player')) return true;
  }
  return false;
};
const finishHand = async () => {
  for (let i = 0; i < 40; i++) {
    const phase = await page.evaluate(() => state.phase).catch(() => 'gone');
    if (phase !== 'player' && phase !== 'dealer') return;
    await page.evaluate(() => {
      if (state.phase !== 'player' || actionLocked) return;
      const b = document.querySelector('.action-grid button[data-action="S"]:not([disabled])');
      b && b.click();
    }).catch(() => {});
    await sleep(250);
  }
};

console.log('\nTHE PRACTICE GAME KEEPS ITSELF UP TO DATE');
await page.goto('/');
await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
await page.click('#cloudOfflineBtn');
await ready();
const version = await page.evaluate(() => document.querySelector('.cloud-pill') && window.BJF_CHECK_UPDATE && true);
ok('the page is up and watching', version === true);

await mark();
live = null;
await page.evaluate(() => window.BJF_CHECK_UPDATE());
await sleep(2500);
ok('same version live: no reload', await sameLoad());

const logBefore = await page.evaluate(() => window.BJF_ROUND_LOG().length);
ok('a hand is dealt and waiting on him', await dealToDecision());
const roundsBefore = await page.evaluate(() => state.rounds);     // counted at the deal
live = '9.9.9';
// Asked directly: coming back into view asks at most once a minute, and the
// page asked a moment ago.
await page.evaluate(() => window.BJF_CHECK_UPDATE());
await comeBack();
await sleep(4000);
ok('a newer version is out, but a hand is in play: no reload', await sameLoad() && await page.evaluate(() => state.phase === 'player'));

const loadsBefore = loads;
await finishHand();
// Wait for the reload itself to finish: a wait inside the page is cut short
// by the navigation it is waiting for.
for (let i = 0; i < 60 && loads <= loadsBefore; i++) await sleep(250);
ok('the hand settles: the page reloads by itself', loads > loadsBefore && !(await sameLoad()), String(loads - loadsBefore));
await ready();
ok('…and the game is all there: the hand he just played is in his round log, settled',
  await page.evaluate(([n, logN]) => {
    const log = window.BJF_ROUND_LOG(), last = log[log.length - 1];
    return state.rounds === n && log.length >= logN + 1 && !!last && typeof last.net === 'number' && state.phase !== 'player';
  }, [roundsBefore, logBefore]),
  JSON.stringify(await page.evaluate(() => ({ rounds: state.rounds, log: window.BJF_ROUND_LOG().length }))) + ' before ' + roundsBefore + '/' + logBefore);

await mark();
await page.evaluate(() => window.BJF_CHECK_UPDATE());
await comeBack();
await sleep(4000);
ok('still behind after the reload: it does not reload again (no loop)', await sameLoad());

console.log('\nOPENED WITH AN OLD PAGE');
{
  const p3 = await context.newPage();
  await p3.route('**/api/health', async (route) => {
    const res = await route.fetch();
    return route.fulfill({ response: res, json: { ...(await res.json()), appVersion: '9.9.11' } });
  });
  let p3loads = 0;
  p3.on('load', () => { p3loads += 1; });
  await p3.goto('/');
  await p3.waitForFunction(() => typeof state !== 'undefined' && !!window.BJF_CHECK_UPDATE, null, { timeout: 20000 });
  const t0 = Date.now();
  for (let i = 0; i < 40 && p3loads < 2; i++) await sleep(500);
  ok(`a page that is behind reloads by itself soon after opening (${Math.round((Date.now() - t0) / 1000)} s)`, p3loads >= 2, String(p3loads));
  await p3.close();
}

console.log('\nNOT WHILE HE IS TYPING');
const p2 = await context.newPage();
await p2.route('**/api/health', async (route) => {
  const res = await route.fetch();
  return route.fulfill({ response: res, json: { ...(await res.json()), appVersion: '9.9.10' } });
});
await p2.goto('/');
await p2.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
await p2.click('#cloudOfflineBtn');
await p2.waitForFunction(() => typeof state !== 'undefined' && !!window.BJF_CHECK_UPDATE, null, { timeout: 20000 });
await p2.evaluate(() => {
  window.__sameLoad = true;
  const t = document.createElement('textarea');
  t.id = 'e2eTyping'; t.value = 'Why did I lose round';
  document.body.appendChild(t); t.focus();
  window.BJF_CHECK_UPDATE();
});
await sleep(4000);
ok('a question half typed: it waits', await p2.evaluate(() => window.__sameLoad === true));
await p2.evaluate(() => document.getElementById('e2eTyping').blur());
await p2.waitForFunction(() => window.__sameLoad !== true, null, { timeout: 15000 }).catch(() => {});
ok('…and reloads once he has stopped', !(await p2.evaluate(() => window.__sameLoad === true).catch(() => false)));

ok('no page errors', errors.length === 0, errors.join(' | '));
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
