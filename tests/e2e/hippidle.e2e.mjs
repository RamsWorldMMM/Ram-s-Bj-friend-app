// End-to-end (v1.4.116, ChatGPT's Idle-Analysis review): after 30 minutes
// without a tap the Hippodrome card asks "Are you still playing?" (Continue
// Session / End Session). End Session puts an unfinished round under Analysis
// and opens Analysis; today's visit stays open (the user's choice), so the
// next hand joins it and the stop point still counts every round of the day.
// And each finished round's advice (the pop-up: result, Quick advisor, Behind
// the Advice) is kept on the phone, read-only, under Analysis.
// Signed out, every /api call refused, a simulated clock (page.clock).
//
// Not part of `npm test`: it needs a browser and a running local Worker.
//
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   node tests/e2e/hippidle.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const errors = [];
const MIN = 60 * 1000;

/** A phone-sized card on a simulated clock. */
async function card({ pop = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE, serviceWorkers: 'block' });
  await context.addInitScript(([p]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('bjfHippo.bets', JSON.stringify([{ main: 100, pairs: 0, trilux: 0, super3: 0 }]));
      localStorage.setItem('bjfHippo.beforeDone', '2026-12-24');
      if (!p) localStorage.setItem('bjfHippo.roundPop', 'off');
      sessionStorage.setItem('seeded', '1');
    }
  }, [pop]);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/**', (r) => r.abort());
  await page.clock.install({ time: new Date('2026-12-24T20:00:00Z') });
  await page.goto('/hippodrome/');
  await page.waitForSelector('#keys');
  const key = async (who, rank, suit) => {
    await page.click(`#keys [data-${who}="${rank}"]`);
    await page.click(`#pickRow [data-pick-suit="${suit}"]`);
  };
  const text = async (sel) => ((await page.innerText(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const idle = () => page.$('#idleSession[open]');
  const later = (min) => page.clock.fastForward(min * MIN);
  /** Waits, polling from Node (the page's timers run on the simulated clock), until sel's text matches re. */
  const until = async (sel, re) => { for (let i = 0; i < 60; i++) { if (re.test(await text(sel))) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
  const visits = () => page.evaluate(() => Object.values(JSON.parse(localStorage['bjfReal.v1'] || '{"sessions":{}}').sessions).filter((v) => v.casino === 'hippodrome'));
  /** 10♠ 9♦ v 7♣, stood, the dealer draws 10♥: 19 v 17, won £100. */
  const round = async () => { await key('you', '10', 'S'); await key('dealer', '7', 'C'); await key('you', '9', 'D'); await page.click('[data-did="S"]'); await key('dealer', '10', 'H'); };
  return { context, page, key, text, idle, later, visits, round, until };
}

console.log('\n30 MINUTES WITHOUT A TAP: "ARE YOU STILL PLAYING?"');
{
  const { context, page, text, idle, later } = await card();
  await later(29);
  ok('29 minutes: nothing', !(await idle()));
  await page.click('.tabs [data-tab="chart"]');
  await later(29);
  ok('a tap (Chart), 29 more minutes: still nothing (the tap reset it)', !(await idle()));
  await later(2);
  ok('31 minutes after the tap: "Are you still playing?"', /^Are you still playing\? No activity for at least 30 minutes\. Continue where you left off or end this session\. Today’s rounds stay together, so your stop point still counts them\. Continue Session ?End Session/.test(await text('#idleSession')), await text('#idleSession'));
  await page.click('#idleContinue');
  ok('Continue Session: gone, still on the chart', !(await idle()) && !(await page.isHidden('#tab-chart')));
  await later(31);
  ok('…and 31 minutes later it asks again', !!(await idle()));
  await page.keyboard.press('Escape');
  ok('Escape: carries on, as Continue', !(await idle()) && !(await page.isHidden('#tab-chart')));
  await context.close();
}

console.log('\nAWAY FROM THE PHONE: IT ASKS WHEN HE COMES BACK');
{
  const { context, page, idle, later } = await card();
  const shown = (hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  await shown(true);
  await later(45);
  ok('in the background 45 minutes: nothing shown meanwhile', !(await idle()));
  await shown(false);
  ok('back on the card: "Are you still playing?"', !!(await idle()));
  await page.click('#idleContinue');
  await context.close();
}

console.log('\nEND SESSION: THE UNFINISHED ROUND PUT AWAY, TODAY\'S VISIT KEPT');
{
  const { context, page, key, text, idle, later, visits, round } = await card();
  await round();
  await page.click('#clearBtn');
  await key('you', 'A', 'H'); await page.click('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H');
  await later(31);
  ok('mid-round, 31 minutes: it says the unfinished round will be saved under Analysis', /Your unfinished round will be saved under Analysis on this device if you end the session\./.test(await text('#idleSession')), await text('#idleSession'));
  await page.click('#idleEnd');
  ok('End Session: Analysis opens, the round under Pending rounds (A♥ K♥ · Dealer Q♥)', !(await idle()) && !(await page.isHidden('#tab-history')) && /A♥ K♥ · Dealer Q♥/.test(await text('.draft-item')), await text('.draft-item'));
  ok('…Lookup is empty', (await page.locator('.felt .card').count()) === 0);
  await later(40);
  ok('no taps on Lookup since: it does not ask again', !(await idle()));
  await page.click('.tabs [data-tab="lookup"]');
  await key('you', '10', 'C'); await key('dealer', '9', 'D'); await key('you', '8', 'C'); await page.click('[data-did="S"]');
  const vs = await visits();
  ok('a new hand: it joins today\'s visit (one visit, its rounds all there)', vs.length === 1 && vs[0].lookups.length === 3, JSON.stringify(vs.map((v) => [v.id, (v.lookups || []).length])));
  await later(31);
  ok('…and the 30 minutes run again from that hand', !!(await idle()));
  await page.click('#idleContinue');
  await context.close();
}

console.log('\nEACH ROUND\'S ADVICE KEPT ON THE PHONE, READ-ONLY, UNDER ANALYSIS');
{
  const { context, page, text, round, until } = await card({ pop: true });
  await round();
  await page.waitForSelector('#popBig');
  const popped = await text('#popBig');
  ok('the round pop-up: "You won £100"', popped === 'You won £100', popped);
  await page.click('#popNext');
  await page.click('.tabs [data-tab="history"]');
  const top = page.locator('#tab-history > .saved-review').first();
  await until('#tab-history > .saved-review', /Original advice|No original advice/);
  const body = (await top.innerText()).replace(/\s+/g, ' ');
  ok('Analysis, at the top, open: "Latest completed round · #1"', (await top.getAttribute('open')) !== null && /^Latest completed round · #1/.test(body), body.slice(0, 80));
  ok('…"Original advice · … · Saved on this device", the result as it was, "Quick advisor"', /Original advice · .* · Saved on this device/.test(body) && /You won £100/.test(body) && /Quick advisor/.test(body), body.slice(0, 300));
  ok('…"Behind the Advice" there too, folded', /Behind the Advice/.test(body));
  ok('…read-only: no buttons, no links, no ids in it', await page.evaluate(() => { const s = document.querySelector('#tab-history > .saved-review .pop-box'); return !s.querySelector('button, a, input, [id]'); }));
  ok('the round in the list: "View round advice"', /View round advice/.test(await text('.hround .saved-review summary')), await text('.hround .saved-review summary'));
  await page.click('.hround .saved-review summary');
  await until('.hround .saved-review', /Original advice|No original advice/);
  ok('…opened: the same advice', /You won £100/.test(await text('.hround .saved-review')) && /Quick advisor/.test(await text('.hround .saved-review')));
  await page.reload(); await page.waitForSelector('#keys');
  await page.click('.tabs [data-tab="history"]');
  await until('#tab-history > .saved-review', /Original advice|No original advice/);
  ok('reloaded: still there (kept on the phone)', /Original advice · .* · Saved on this device/.test(await text('#tab-history > .saved-review')) && /You won £100/.test(await text('#tab-history > .saved-review')), await text('#tab-history > .saved-review'));
  await page.evaluate(() => new Promise((res) => { const r = indexedDB.deleteDatabase('bjfHippo.reviews'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload(); await page.waitForSelector('#keys');
  await page.click('.tabs [data-tab="history"]');
  await until('#tab-history > .saved-review', /Original advice|No original advice/);
  ok('nothing kept for a round (another phone, or before this version): "No original advice saved on this device for this round."', /No original advice saved on this device for this round\./.test(await text('#tab-history > .saved-review')), await text('#tab-history > .saved-review'));
  await context.close();
}

console.log('\nTHE ROUND POP-UP SWITCHED OFF: THE ADVICE IS STILL KEPT');
{
  const { context, page, text, round, until } = await card({ pop: false });
  await round();
  ok('no pop-up', !(await page.$('#popBig')));
  await page.click('#clearBtn');
  await page.click('.tabs [data-tab="history"]');
  await until('#tab-history > .saved-review', /Original advice|No original advice/);
  ok('Analysis: "Latest completed round · #1" with its advice', /^Latest completed round · #1 Original advice/.test(await text('#tab-history > .saved-review')) && /You won £100/.test(await text('#tab-history > .saved-review')), await text('#tab-history > .saved-review'));
  await context.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
