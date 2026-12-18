// End-to-end: Real sessions (/real/), signed in, on a phone-sized screen.
// Log a Hippodrome visit with remembered hands (graded as entered), an MBS one
// offline (sent when the signal is back), see both in the account, then
// "Analyse me" (a real Gemini call locally) answers practice against the casino.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/real.e2e.mjs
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
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'rams-bj-friend', '--local', '--persist-to', STATE, '--json', '--command', sql],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

const PW = 'e2e-real-123';
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations) VALUES ('u-e2e-real', 'realtest', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt, iterations = excluded.iterations`);
}
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
const login = await context.request.post('/api/login', { data: { username: 'realtest', password: PW } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

console.log('\nREAL SESSIONS — log a visit');
ok('signed in', login.ok());
await page.goto('/real');
await page.waitForFunction(() => /Signed in as realtest/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
ok('the page says it is saving to his account', true);
await page.click('#newVisit');
await page.click('[data-casino="hippodrome"]');
await page.fill('#playedOn', '2026-12-24');
await page.fill('#hours', '3');
await page.fill('#cashIn', '2000');
await page.fill('#cashOut', '1450');
await page.fill('#mainBet', '100');
await page.fill('#side-pairs', '25');
await page.fill('#notes', 'tired by the end');
await page.locator('#notes').blur();
const addHand = async (cards, up, did, res) => {
  for (const r of cards) await page.click(`[data-card="${r}"]`);
  await page.click(`[data-up="${up}"]`);
  await page.click(`[data-did="${did}"]`);
  if (res) await page.click(`[data-res="${res}"]`);
  await page.click('#addHand');
  return (await page.textContent('#handFeedback')).replace(/\s+/g, ' ');
};
let fb = await addHand(['10', '6'], '10', 'S', 'lost');
ok('16 v 10, stood: graded at once — the chart says Hit', /✗ Hard 16 v 10: the chart says Hit/.test(fb), fb);
fb = await addHand(['6', '5'], '6', 'D', 'won');
ok('11 v 6, doubled: right', /✓ Hard 11 v 6: Double/.test(fb), fb);
fb = await addHand(['5', '6'], '10', 'D', 'lost');
ok('11 v 10, doubled: wrong at the Hippodrome (no hole card, full loss) — Hit', /chart says Hit/.test(fb), fb);
ok('three hands listed', (await page.$$('.hands li')).length === 3);
ok('no Surrender button at the Hippodrome', !(await page.$('[data-did="R"]')));
await page.click('#doneVisit');
await page.waitForFunction(() => /everything saved/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
const row = d1(`SELECT casino, played_on, data_json FROM real_sessions WHERE user_id = 'u-e2e-real' AND deleted = 0`);
const saved = row[0] && JSON.parse(row[0].data_json);
ok('saved in his account: the Hippodrome, 24 Dec, −£550, 3 hands', row.length === 1 && saved.cash_out - saved.cash_in === -550 && saved.hands.length === 3 && saved.notes === 'tired by the end', JSON.stringify(row).slice(0, 200));
ok('the list shows it: −£550, 1 of 3 as the chart says', /−£550/.test(await page.textContent('.visit')) && /3 hands remembered · 1 as the chart says/.test(await page.textContent('.visit')));

console.log('\nOFFLINE, THEN BACK');
await context.setOffline(true);
await page.click('#newVisit');
await page.click('[data-casino="mbs"]');
await page.fill('#playedOn', '2026-11-02');
await page.fill('#cashIn', '5000');
await page.fill('#cashOut', '6100');
await page.locator('#cashOut').blur();
ok('MBS: Surrender is offered', !!(await page.$('[data-did="R"]')));
fb = await addHand(['10', '6'], '10', 'H', 'bust');
ok('MBS 16 v 10, hit: the MBS chart says Surrender', /the chart says Surrender/.test(fb), fb);
await page.click('#doneVisit');
await sleep(1500);
ok('no signal: kept on the phone, "not sent yet"', /not sent yet/.test(await page.textContent('#tab-visits')) && d1(`SELECT COUNT(*) n FROM real_sessions WHERE user_id = 'u-e2e-real'`)[0].n === 1);
await context.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event('online')));
await page.waitForFunction(() => /everything saved/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
ok('signal back: sent to his account', d1(`SELECT COUNT(*) n FROM real_sessions WHERE user_id = 'u-e2e-real' AND deleted = 0`)[0].n === 2);

console.log('\nANALYSE ME');
await page.click('[data-tab="analyse"]');
await page.click('#analyseBtn');
await page.waitForSelector('#analysis', { timeout: 90000 }).catch(() => {});
const an = await page.textContent('#tab-analyse');
ok('the analysis answers, with "Practice against the casino"', /Practice against the casino/.test(an) && /Where you are making mistakes/.test(an), an.slice(0, 300));
const life = d1(`SELECT status, analysis_json FROM ai_lifetime_analyses ORDER BY created_at DESC LIMIT 1`)[0];
const lj = life && JSON.parse(life.analysis_json || '{}');
ok('…stored, complete, with the new answer', life && life.status === 'complete' && typeof lj.practice_vs_real === 'string' && lj.practice_vs_real.length > 10, JSON.stringify(life).slice(0, 200));
console.log('        practice_vs_real: ' + (lj.practice_vs_real || '').slice(0, 300));
ok('no page errors', errors.length === 0, errors.join(' | '));

const p2 = await context.newPage();
await p2.goto('/');
await p2.waitForSelector('#realLink', { timeout: 15000 });
ok('the practice game links to it, marked BETA', (await p2.getAttribute('#realLink', 'href')) === '/real/' && (await p2.textContent('#realLink .live-beta')) === 'BETA');
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
