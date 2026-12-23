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
await context.addInitScript(() => localStorage.setItem('bjfHippo.leaveGuard', 'off'));   // the leave-round pop-up (v1.4.112) has its own test, in hippdealer
const login = await context.request.post('/api/login', { data: { username: 'realtest', password: PW } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

console.log('\nREAL SESSIONS — log a visit');
ok('signed in', login.ok());
await page.goto('/real');
await page.waitForFunction(() => /Signed in as realtest/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
ok('the page says it is saving to his account', true);
// THE SIMPLE WAY: one tap on Lost, one amount, Save.
await page.click('#newVisit');
ok('a new visit: the date is today, nothing else to fill in first', /Today/.test(await page.textContent('.where')) && !(await page.$('#cashIn')) && !(await page.$('#hours')));
await page.click('[data-casino="hippodrome"]');
await page.click('[data-sign="-1"]');
await page.fill('#netAmount', '550');
await page.click('#doneVisit');
await page.waitForFunction(() => /everything saved/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
let rows = d1(`SELECT data_json FROM real_sessions WHERE user_id = 'u-e2e-real' AND deleted = 0`);
ok('"Lost 550" and Save: in his account as −£550 at the Hippodrome', rows.length === 1 && JSON.parse(rows[0].data_json).net === -550 && JSON.parse(rows[0].data_json).casino === 'hippodrome', JSON.stringify(rows).slice(0, 200));
ok('the list shows it: Today · Hippodrome · −£550', /Today/.test(await page.textContent('.visit')) && /Hippodrome/.test(await page.textContent('.visit')) && /−£550/.test(await page.textContent('.visit')));

// DETAILS ARE OPTIONAL: open it again, add hours, a note and remembered hands.
await page.click('.visit');
await page.click('#moreBtn');
await page.fill('#hours', '3');
await page.fill('#notes', 'tired by the end');
await page.click('#handBtn');
const addHand = async (cards, up, did) => {
  for (const r of cards) await page.click(`[data-card="${r}"]`);
  await page.click(`[data-up="${up}"]`);
  await page.click(`[data-did="${did}"]`);
  await page.click('#addHand');
  return (await page.textContent('#handFeedback')).replace(/\s+/g, ' ');
};
let fb = await addHand(['10', '6'], '10', 'S');
ok('16 v 10, stood: graded at once — the chart says Hit', /✗ Hard 16 v 10: the chart says Hit/.test(fb), fb);
fb = await addHand(['6', '5'], '6', 'D');
ok('11 v 6, doubled: right', /✓ Hard 11 v 6: Double/.test(fb), fb);
fb = await addHand(['5', '6'], '10', 'D');
ok('11 v 10, doubled: wrong at the Hippodrome (no hole card, full loss) — Hit', /chart says Hit/.test(fb), fb);
ok('no Surrender button at the Hippodrome', !(await page.$('[data-did="R"]')));
await page.click('#doneVisit');
await page.waitForFunction(() => /everything saved/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
const saved = JSON.parse(d1(`SELECT data_json FROM real_sessions WHERE user_id = 'u-e2e-real' AND deleted = 0`)[0].data_json);
ok('saved with the details: 3 h, the note, 3 hands, still −£550', saved.hours === 3 && saved.notes === 'tired by the end' && saved.hands.length === 3 && saved.net === -550, JSON.stringify(saved).slice(0, 200));
ok('the list: 3 hands remembered · 1 as the chart says', /3 hands remembered · 1 as the chart says/.test(await page.textContent('.visit')));

console.log('\nOFFLINE, THEN BACK');
await context.setOffline(true);
await page.click('#newVisit');
await page.click('[data-casino="mbs"]');
await page.click('#dateBtn');
await page.fill('#playedOn', '2026-11-02');
await page.click('[data-sign="1"]');
await page.fill('#netAmount', '1100');
await page.click('#moreBtn');
await page.click('#handBtn');
ok('MBS: Surrender is offered', !!(await page.$('[data-did="R"]')));
fb = await addHand(['10', '6'], '10', 'H');
ok('MBS 16 v 10, hit: the MBS chart says Surrender', /the chart says Surrender/.test(fb), fb);
await page.click('#doneVisit');
await sleep(1500);
ok('no signal: kept on the phone, "not sent yet"', /not sent yet/.test(await page.textContent('#tab-visits')) && d1(`SELECT COUNT(*) n FROM real_sessions WHERE user_id = 'u-e2e-real'`)[0].n === 1);
await context.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event('online')));
await page.waitForFunction(() => /everything saved/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
rows = d1(`SELECT data_json FROM real_sessions WHERE user_id = 'u-e2e-real' AND deleted = 0 AND casino = 'mbs'`);
ok('signal back: sent to his account, won S$1,100 on 2 Nov', rows.length === 1 && JSON.parse(rows[0].data_json).net === 1100 && JSON.parse(rows[0].data_json).played_on === '2026-11-02');
await page.click('#newVisit');
ok('the next visit starts at the casino he used last (MBS)', !!(await page.$('[data-casino="mbs"].on')));
await page.click('#cancelVisit');

console.log('\nTHE HIPPODROME CARD SAVES TO TODAY\'S VISIT (signed in)');
{
  // A second phone signed in as him, so its storage starts empty.
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await ctx2.addInitScript(() => { localStorage.setItem('bjfHippo.roundPop', 'off'); localStorage.setItem('bjfHippo.leaveGuard', 'off'); });
  await ctx2.request.post('/api/login', { data: { username: 'realtest', password: PW } });
  const pc = await ctx2.newPage();
  await pc.goto('/hippodrome/');
  await pc.waitForSelector('#tab-lookup .pad');
  const skipC = async () => { if (await pc.$('#pickSkip')) await pc.click('#pickSkip'); };
  // The keypad moves between his cards and the dealer's by itself (v1.4.76): switch it when the key is not there.
  const key = async (who, r) => { if (!(await pc.$(`[data-${who}="${r}"]`))) await pc.click(`.seg-${who}`); await pc.click(`[data-${who}="${r}"]`); await skipC(); };
  const tapC = async (you, dealer) => { await pc.click('#clearBtn'); for (const r of you) await key('you', r); await key('dealer', dealer); };
  await tapC(['A', '7'], '9');
  await tapC(['10', '6'], '10');
  await pc.click('[data-did="S"]');                       // he stood on 16 v 10: the card said Hit
  await pc.waitForFunction(() => /in your account/.test((document.getElementById('savedLine') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  ok('the card: "Saved to today\'s Hippodrome visit · 2 hands · in your account"', /2 hands · in your account/.test(await pc.textContent('#savedLine')), await pc.textContent('#savedLine'));
  const today = new Date(); const t = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const cardVisit = () => d1(`SELECT data_json FROM real_sessions WHERE user_id = 'u-e2e-real' AND deleted = 0 AND played_on = '${t}'`)
    .map((r) => JSON.parse(r.data_json)).filter((x) => (x.lookups || []).length);
  let cv = cardVisit();
  ok('in his account: today\'s Hippodrome visit with both look-ups', cv.length === 1 && cv[0].lookups.length === 2
    && cv[0].lookups[0].situation === 'Soft 18 v 9' && cv[0].net == null, JSON.stringify(cv).slice(0, 300));
  ok('…with what he did on the second: stood on Hard 16 v 10, where the card said Hit', cv.length === 1 && cv[0].lookups[1].steps
    && cv[0].lookups[1].steps[0].did === 'S' && cv[0].lookups[1].steps[0].answer === 'H', JSON.stringify(cv.length && cv[0].lookups[1]));
  await ctx2.close();
  await page.evaluate(() => window.BJF_REAL.sync());
  await page.click('[data-tab="visits"]');
  await page.waitForSelector('.visit');
  const listText = await page.textContent('#tab-visits');
  ok('Real sessions shows it: "2 looked up on the card · tap to add your result"', /2 looked up on the card · tap to add your result/.test(listText), listText.slice(0, 300));
  await page.locator('.visit', { hasText: 'looked up on the card' }).click();
  ok('…opening it says the look-ups are there', /2 hands looked up on the Hippodrome card/.test(await page.textContent('#lookupsLine')));
  await page.click('[data-sign="-1"]');
  await page.fill('#netAmount', '200');
  await page.click('#doneVisit');
  await page.waitForFunction(() => /everything saved/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
  cv = cardVisit();
  ok('…"Lost 200" added to the same visit, the look-ups kept', cv.length === 1 && cv[0].net === -200 && cv[0].lookups.length === 2, JSON.stringify(cv).slice(0, 200));
  // The card on the same phone: Tonight is worked out from the hands; the result he typed on Real sessions stays his.
  const pcard = await context.newPage();
  await pcard.goto('/hippodrome/');
  await pcard.waitForSelector('#tab-lookup .pad');
  ok('the card: Tonight is a live score from the hands, nothing to type', !(await pcard.$('#tonightBtn')) && !!(await pcard.$('#tonight.tonight-live')));
  await pcard.click('[data-tab="side"]');
  await pcard.click('[data-bset="main"][data-v="400"]');
  await pcard.click('[data-tab="lookup"]');
  const KC = async (who, r2) => { if (!(await pcard.$(`#keys [data-${who}="${r2}"]`))) await pcard.click(`.seg-${who}`); await pcard.click(`#keys [data-${who}="${r2}"]`); if (await pcard.$('#pickSkip')) await pcard.click('#pickSkip'); };
  await pcard.click('#clearBtn');
  for (const r2 of ['10', '9']) await KC('you', r2);
  await KC('dealer', '6');
  await pcard.click('[data-did="S"]');
  await KC('dealer', '10'); await KC('dealer', '7');
  await pcard.waitForFunction(() => /in your account/.test((document.getElementById('savedLine') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await pcard.waitForTimeout(1500);
  cv = cardVisit();
  ok('…a £400 hand won on the card: saved with +£400; the result he typed (−£200) stays his', cv.length === 1 && cv[0].net === -200 && !cv[0].net_source
    && cv[0].lookups.some((l) => l.money === 400), JSON.stringify(cv.length && [cv[0].net, cv[0].net_source, cv[0].lookups.map((l) => l.money)]));
  await pcard.close();
}

console.log('\nANALYSE ME');
await page.click('[data-tab="analyse"]');
await page.click('#analyseBtn');
await page.waitForSelector('#analysis', { timeout: 90000 }).catch(() => {});
const an = await page.textContent('#tab-analyse');
ok('the analysis answers, with "Practice against the casino"', /Practice against the casino/.test(an) && /Where you are making mistakes/.test(an), an.slice(0, 300));
const life = d1(`SELECT status, analysis_json FROM ai_lifetime_analyses WHERE prompt_version IS NULL OR prompt_version NOT LIKE 'card-%' ORDER BY created_at DESC LIMIT 1`)[0];
const lj = life && JSON.parse(life.analysis_json || '{}');
ok('…stored, complete, with the new answer', life && life.status === 'complete' && typeof lj.practice_vs_real === 'string' && lj.practice_vs_real.length > 10, JSON.stringify(life).slice(0, 200));
console.log('        practice_vs_real: ' + (lj.practice_vs_real || '').slice(0, 300));
console.log('        mistakes: ' + JSON.stringify(lj.mistakes || lj.where_mistakes || '').slice(0, 400));
ok('…it names the 16 v 10 he stood on at the table (the card said Hit)', /16 v(s\.?|ersus)? 10|16 against (a )?10/i.test(JSON.stringify(lj)), JSON.stringify(lj).slice(0, 600));
ok('no page errors', errors.length === 0, errors.join(' | '));

const p2 = await context.newPage();
await p2.goto('/');
await p2.waitForSelector('#realLink', { state: 'attached', timeout: 15000 });
ok('the practice game links to it, marked BETA, hidden for now (v1.4.84)', (await p2.getAttribute('#realLink', 'href')) === '/real/' && (await p2.textContent('#realLink .live-beta')) === 'BETA'
  && !(await p2.isVisible('#realLink')));
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
