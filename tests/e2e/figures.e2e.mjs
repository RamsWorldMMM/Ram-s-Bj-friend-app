// End-to-end: the figures the app checks itself (public/figures.js), in the real
// game — books, exposure, side bets per product, and skill vs luck — on the
// session report, in the round log, and in what Gemini is sent.
//
// Not part of `npm test`: it needs a browser and a running local Worker.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/figures.e2e.mjs
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const STATE = process.env.BJF_E2E_STATE;
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
if (!STATE) { console.error('Set BJF_E2E_STATE to the --persist-to directory the local Worker is using.'); process.exit(2); }

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'rams-bj-friend',
  '--local', '--persist-to', STATE, '--json', '--command', sql],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

const PW = 'e2e-figures-123';
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations)
      VALUES ('u-e2e-fig', 'figures', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash,
        password_salt = excluded.password_salt, iterations = excluded.iterations`);
}

const BETS = [{ main: 400, pairs: 100, trilux: 50, super: 25 }, { main: 200, pairs: 0, trilux: 0, super: 0 }];
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

function helpers(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const ready = () => page.waitForFunction(() => typeof state !== 'undefined'
    && !!window.BJFFigures && !!window.BJFAdvisor
    && !document.getElementById('bjfInPlayCover'), null, { timeout: 20000 });
  /** One round. `wrongOnce`: the first decision is made against the chart. */
  const playRound = async (wrongOnce) => {
    await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
    await page.waitForFunction(() => state.phase === 'ready');
    await page.evaluate((bets) => {
      document.getElementById('boxCount').value = String(bets.length);
      window.buildWagerCards();
      bets.forEach((b, i) => applyBet(i, b));
      updateExposure();
      document.getElementById('dealBtn').click();
    }, BETS);
    await page.waitForFunction(() => state.phase !== 'ready', null, { timeout: 5000 });
    let wrong = !!wrongOnce;
    for (let i = 0; i < 60; i++) {
      const phase = await page.evaluate(() => state.phase);
      if (phase === 'complete') break;
      if (phase === 'player') {
        await page.waitForFunction(() => state.phase !== 'player'
          || (!actionLocked && !document.body.classList.contains('revealing')
              && !!document.querySelector('.action-grid button[data-action]:not([disabled])')), null, { timeout: 10000 });
        await page.evaluate((wrong) => {
          if (state.phase !== 'player') return;
          const box = state.boxes[state.activeBox], hand = box.hands[state.activeHand];
          const chart = recommendedAction(hand.cards, state.dealer[0], hand);
          const can = (a) => document.querySelector(`.action-grid button[data-action="${a}"]:not([disabled])`);
          // The chart's play, or (once) a different legal play: Stand for a Hit, Hit otherwise.
          let a = chart;
          if (wrong) a = chart === 'S' ? 'H' : 'S';
          if (!can(a)) a = can('S') ? 'S' : 'H';
          can(a) && can(a).click();
        }, wrong);
        wrong = false;
      }
      await sleep(200);
    }
    await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 10000 });
  };
  const freshSession = () => page.evaluate(() => {
    document.getElementById('startBankroll').value = '1000000';
    window.resetSession();
  });
  return { errors, ready, playRound, freshSession };
}

console.log('\nFIGURES IN THE REAL GAME — signed out');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const page = await context.newPage();
  const h = helpers(page);
  await page.goto('/');
  await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
  await page.click('#cloudOfflineBtn');
  await h.ready();
  await h.freshSession();
  await h.playRound(true);
  for (let i = 0; i < 4; i++) await h.playRound(false);

  const log = await page.evaluate(() => window.BJF_ROUND_LOG().slice(-5));
  ok('5 rounds in the round log', log.length === 5, String(log.length));
  ok('every round records what perfect play expected', log.every((r) => r.expected && typeof r.expected.main === 'number' && r.expected.main < 0),
    JSON.stringify(log.map((r) => r.expected)));
  const decs = log.flatMap((r) => r.boxes.flatMap((b) => b.decisions));
  ok('every decision is priced', decs.length > 0 && decs.every((d) => typeof d.evCost === 'number'), JSON.stringify(decs.filter((d) => typeof d.evCost !== 'number')));
  ok('…the chart\'s plays cost nothing', decs.filter((d) => d.correct).every((d) => d.evCost === 0));
  const wrong = decs.filter((d) => d.correct === false);
  ok('the deliberate mistake is priced at a cost above zero', wrong.length >= 1 && wrong.every((d) => d.evCost > 0), JSON.stringify(wrong));

  const report = await page.evaluate(() => document.getElementById('analysisReport').value);
  const block = report.slice(report.indexOf('Checked by the app'));
  ok('the session report has the app\'s own block', report.includes('Checked by the app'), report.slice(-400));
  ok('books balance: PASS, from the game\'s totals', /Books balance: PASS/.test(block), block.split('\n').slice(0, 3).join(' | '));
  ok('round by round: every one adds up', /Round by round: PASS — 5 rounds checked, every one adds up/.test(block), block);
  ok('three exposure lines, one each', /Largest first main bet: £400\.00/.test(block) && /Largest single hand, doubled or split: £/.test(block)
    && /Most out in one round, all boxes and side bets: £/.test(block), block);
  ok('each side bet played: staked, returned, net, %', /Pairs: 5 bets, staked £500\.00/.test(block) && /Trilux: 5 bets, staked £250\.00/.test(block)
    && /Trilux Super: 5 bets, staked £125\.00/.test(block), block);
  ok('skill and luck: expected, cost of mistakes, luck, actual', /Expected with perfect play: −£/.test(block) && /Cost of mistakes: −£/.test(block)
    && /Luck: /.test(block) && /Actual: /.test(block), block);
  ok('rounds with side bets record what each was worth for the shoe at the deal', log.every((r) => r.sideEvAtDeal
    && typeof r.sideEvAtDeal.pairs === 'number' && r.sideEvAtDeal.super < 0), JSON.stringify(log.map((r) => r.sideEvAtDeal)));
  ok('the report says where the mistakes are', /Where the mistakes are \(most costly first\):/.test(block) && / instead of /.test(block), block);
  ok('…and whether to raise each side bet', /Side bets — should you raise them\?/.test(block)
    && /Pairs: Do not raise it for profit: on average every £100 more on Pairs loses £\d+\.\d\d/.test(block), block);
  const blocks = (report.match(/Checked by the app/g) || []).length;
  ok('the block appears once, however often the report refreshes', blocks === 1, String(blocks));

  // The figures add up: actual = expected − cost + luck.
  const sum = await page.evaluate(() => window.BJFFigures.summary(window.BJFFigures.ledger(JSON.parse(localStorage.bjfCloudMeta).sessionId).agg));
  const m = sum.skill_and_luck.main;
  ok('actual = expected − cost of mistakes + luck', Math.abs(m.actual - (m.expected_with_perfect_play - m.cost_of_mistakes + m.luck)) < 0.011, JSON.stringify(m));
  const st = await page.evaluate(() => ({ mainPL: state.mainPL, side: state.pairsPL + state.triluxPL + state.superPL }));
  ok('the actual main result is the game\'s own main P/L', Math.abs(m.actual - st.mainPL) < 0.01, JSON.stringify({ m, st }));
  ok('…and the side bets\' actual is the game\'s side P/L', Math.abs(sum.skill_and_luck.side_bets.actual - st.side) < 0.01);
  ok('no page errors', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

console.log('\nFIGURES SENT TO GEMINI — signed in');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const r = await context.request.post('/api/login', { data: { username: 'figures', password: PW } });
  ok('signs in', r.ok(), String(r.status()));
  const page = await context.newPage();
  const h = helpers(page);
  let sent = null;
  await page.route('**/api/sessions/*/analyze', async (route) => { sent = JSON.parse(route.request().postData() || '{}'); await route.continue(); });
  await page.goto('/');
  await h.ready();
  await sleep(1500);
  await h.freshSession();
  await h.playRound(true);
  await h.playRound(false);
  await page.evaluate(() => document.getElementById('shareReportBtn').click());
  for (let i = 0; i < 30 && !sent; i++) await sleep(500);
  ok('the analysis request carries the app-checked figures', sent && sent.context && sent.context.figures
    && sent.context.figures.rounds === 2 && sent.context.figures.skill_and_luck.rounds_covered === 2,
    JSON.stringify(sent && sent.context && sent.context.figures));
  ok('…his behaviour, measured', sent && sent.context.behaviour && sent.context.behaviour.rounds === 2, JSON.stringify(sent && sent.context.behaviour));
  ok('…and nothing bulky: no raw event log, compact', sent && !('eventLog' in sent.context) && JSON.stringify(sent.context).length < 8000,
    String(sent && JSON.stringify(sent.context).length));
  ok('…and the same block in the report text it is sent', sent && /Checked by the app/.test(sent.reportText || ''));
  ok('no page errors', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
