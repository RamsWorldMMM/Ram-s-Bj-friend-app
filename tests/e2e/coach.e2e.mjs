// End-to-end: report scopes (§18) and the AI coach — follow-up questions on a
// Gemini analysis, and a review of every session at once (v1.4.21).
//
// Locally the Worker runs with MOCK_LLM, so this checks the wiring (what is sent,
// stored and shown), not what Gemini says.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/coach.e2e.mjs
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

const PW = 'e2e-coach-123', USER = 'coach' + Math.floor(Math.random() * 1e6);
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations)
      VALUES ('u-${USER}', '${USER}', '${b64(bits)}', '${b64(salt)}', 100000)`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

async function playRound(page) {
  await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
  await page.waitForFunction(() => state.phase === 'ready');
  await page.evaluate(() => {
    document.getElementById('boxCount').value = '1';
    window.buildWagerCards();
    applyBet(0, { main: 400, pairs: 100, trilux: 0, super: 0 });
    updateExposure();
    document.getElementById('dealBtn').click();
  });
  await page.waitForFunction(() => state.phase !== 'ready', null, { timeout: 5000 });
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => state.phase) === 'complete') break;
    await page.evaluate(() => {
      if (state.phase !== 'player' || actionLocked) return;
      const b = document.querySelector('.action-grid button[data-action="S"]:not([disabled])');
      b && b.click();
    });
    await sleep(250);
  }
  await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 10000 });
}
/** Press a button that may sit in a folded section (Ram opens it first). */
const press = (page, sel) => page.$eval(sel, (b) => b.click());
const reportBlock = (page) => page.evaluate(() => {
  const t = document.getElementById('analysisReport').value;
  return t.slice(t.indexOf('Checked by the app'));
});

console.log('\nREPORT SCOPES AND THE AI COACH — signed in');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 900 }, baseURL: BASE });
  const r = await context.request.post('/api/login', { data: { username: USER, password: PW } });
  ok('signs in', r.ok(), String(r.status()));
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  let sent = null;
  await page.route('**/api/sessions/*/analyze', async (route) => { sent = JSON.parse(route.request().postData() || '{}'); await route.continue(); });
  await page.goto('/');
  await page.waitForFunction(() => typeof state !== 'undefined' && !!window.BJFFigures && !!document.getElementById('bjfScopeBar'), null, { timeout: 20000 });
  await sleep(1500);
  await page.evaluate(() => { document.getElementById('startBankroll').value = '1000000'; window.resetSession(); });
  for (let i = 0; i < 3; i++) await playRound(page);

  ok('four scope buttons above the report, "This session" chosen',
    await page.evaluate(() => [...document.querySelectorAll('#bjfScopeBar button')].map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join()) === 'This round:false,This shoe:false,This session:true,Every session:false');
  ok('session scope: the block says so, 3 rounds', /^Checked by the app — this session/.test(await reportBlock(page))
    && /Round by round: PASS — 3 rounds checked/.test(await reportBlock(page)), await reportBlock(page));

  await press(page, '#bjfScopeBar button[data-scope="round"]');
  let b = await reportBlock(page);
  ok('"This round": the last round only', /this round \(round 3\)/.test(b) && /Round by round: PASS — 1 rounds checked/.test(b), b);
  await press(page, '#bjfScopeBar button[data-scope="shoe"]');
  b = await reportBlock(page);
  ok('"This shoe": the rounds of the current shoe', /this shoe \(shoe \d+, 3 rounds\)/.test(b), b);

  // Gemini still gets the session's block while the shoe is on screen.
  const askedAt = Date.now();
  await page.evaluate(() => document.getElementById('shareReportBtn').click());
  for (let i = 0; i < 30 && !sent; i++) await sleep(500);
  ok('the analysis sent to Gemini carries the SESSION block, whatever is shown', sent && /Checked by the app — this session/.test(sent.reportText)
    && !/this shoe/.test(sent.reportText), sent && sent.reportText.slice(-300));
  ok('…and the screen goes back to the shoe', /this shoe/.test(await reportBlock(page)));
  ok('the remembered choice survives', await page.evaluate(() => localStorage.getItem('bjfFiguresScope')) === 'shoe');

  // Follow-up questions.
  // A real Gemini analysis takes 10-30 s (locally .dev.vars may not mock it).
  const offered = await page.waitForSelector('#aiAskInput', { state: 'attached', timeout: 90000 }).then(() => true, () => false);
  ok('the analysis offers follow-up questions', offered, await page.textContent('#aiContent'));
  const took = (Date.now() - askedAt) / 1000;
  console.log(`        (the analysis took ${took.toFixed(1)} s)`);
  ok('the analysis is quick: under 20 s, start to finish', took < 20, took.toFixed(1) + ' s');
  const ai = await page.textContent('#aiContent');
  ok('…a summary, "Your behaviour" and "Next time"', /Your behaviour/.test(ai) && /Next time/.test(ai), ai.slice(0, 400));
  ok('the analysis answers "where am I making mistakes"', /Where you are making mistakes/.test(ai), ai.slice(0, 300));
  ok('…and "can I raise my side bets" (Pairs was played)', /Can you raise your side bets\?/.test(ai) && /Pairs:/.test(ai), ai.slice(0, 600));
  if (!offered) { await browser.close(); console.log(`\n✗ FAILURES — ${pass} passed, ${fail} failed`); process.exit(1); }
  await page.$eval('#aiAskInput', (i) => { i.value = 'Which mistake cost me the most?'; });
  await page.$eval('#aiAskForm', (f) => f.requestSubmit());
  // Locally this may be the real Gemini (.dev.vars MOCK_LLM="0") or the mock.
  await page.waitForFunction(() => {
    const a = document.querySelector('#aiFollowList .ai-qa .a');
    return a && a.textContent.trim().length > 10 && !/Thinking…|Could not answer/.test(a.textContent);
  }, null, { timeout: 90000 });
  ok('a question gets an answer under the analysis', true);
  const stored = d1(`SELECT question, answer, status FROM ai_followups WHERE user_id = 'u-${USER}'`);
  ok('…stored with the analysis', stored.length === 1 && stored[0].status === 'complete' && stored[0].answer.length > 10, JSON.stringify(stored));
  await press(page, '#aiRefreshBtn');
  await page.waitForFunction(() => /Which mistake cost me the most\?/.test((document.getElementById('aiFollowList') || {}).textContent || ''), null, { timeout: 60000 });
  ok('reloading the analysis shows its earlier questions and answers', true);

  // Every session.
  await press(page, '#bjfScopeBar button[data-scope="lifetime"]');
  await page.waitForFunction(() => /every session \(\d+ sessions/.test(document.getElementById('analysisReport').value), null, { timeout: 30000 });
  b = await reportBlock(page);
  ok('"Every session": the server\'s figures for every session', /every session \(1 sessions/.test(b) && /Round by round: PASS — 3 rounds checked/.test(b), b);
  await press(page, '#aiLifetimeBtn');
  await page.waitForFunction(() => /Every session: \d+ sessions, \d+ rounds|lifetime analysis failed/.test(document.getElementById('aiContent').textContent), null, { timeout: 150000 });
  ok('"Analyse every session" shows a review of every session', /Every session: 1 sessions, 3 rounds/.test(await page.textContent('#aiContent')));
  ok('…with no follow-up box (follow-ups are for a session analysis)', !(await page.$('#aiAskForm')));
  const life = d1(`SELECT status, sessions, rounds FROM ai_lifetime_analyses WHERE user_id = 'u-${USER}'`);
  ok('…stored', life.length === 1 && life[0].status === 'complete' && life[0].rounds === 3, JSON.stringify(life));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

console.log('\nSIGNED OUT');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 900 }, baseURL: BASE });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
  await page.click('#cloudOfflineBtn');
  await page.waitForFunction(() => typeof state !== 'undefined' && !!window.BJFFigures && !!document.getElementById('bjfScopeBar'), null, { timeout: 20000 });
  await page.evaluate(() => { document.getElementById('startBankroll').value = '1000000'; window.resetSession(); });
  await playRound(page);
  await press(page, '#bjfScopeBar button[data-scope="lifetime"]');
  ok('"Every session" signed out says to sign in', /Sign in to see the figures for every session/.test(await reportBlock(page)), await reportBlock(page));
  await press(page, '#bjfScopeBar button[data-scope="round"]');
  ok('"This round" works signed out', /this round \(round 1\)/.test(await reportBlock(page)));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
