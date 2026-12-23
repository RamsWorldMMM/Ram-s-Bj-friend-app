// End-to-end (v1.4.104): the Hippodrome card's "New shoe" button. He taps it
// when the dealer shuffles; only the time is kept, and his rounds are grouped
// by shoe in Analysis. Signed out (the phone alone) and signed in (it reaches
// his account and comes back on another phone). Nothing about the cards.
//
// Not part of `npm test`: it needs a browser and a running local Worker.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/hippshoe.e2e.mjs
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

const PW = 'e2e-shoe-12345';
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations) VALUES ('u-e2e-shoe', 'shoetest', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt, iterations = excluded.iterations`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const errors = [];

/** A page on the card with helpers; round pop-ups off, as the other suites do. */
async function card(context) {
  await context.addInitScript(() => { localStorage.setItem('bjfHippo.roundPop', 'off'); localStorage.setItem('bjfHippo.leaveGuard', 'off'); });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/hippodrome/'); await page.waitForSelector('#tab-lookup .pad');
  const K = async (who, r) => {
    if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`);
    await page.click(`#keys [data-${who}="${r}"]`);
    if (await page.$('#pickSkip')) await page.click('#pickSkip');
  };
  const text = async (sel) => ((await page.innerText(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  /** One round: 10,9 against a 7, stand, the dealer draws a 10 (17): won. */
  const round = async () => {
    if (await page.$('.felt .seat-you .card')) await page.click('#clearBtn');
    await K('you', '10'); await K('dealer', '7'); await K('you', '9'); await page.click('[data-did="S"]'); await K('dealer', '10');
    await sleep(150);
  };
  return { page, K, text, round };
}

console.log('\nNEW SHOE ON THE CARD, SIGNED OUT (v1.4.104)');
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await context.addInitScript(() => localStorage.setItem('bjfHippo.leaveGuard', 'off'));   // the leave-round pop-up (v1.4.112) has its own test, in hippdealer
  const { page, text, round } = await card(context);
  await page.click('[data-tab="side"]');
  for (const [k, v] of [['main', '100'], ['pairs', '0'], ['trilux', '0'], ['super3', '0']]) await page.click(`#betCard [data-bset="${k}"][data-v="${v}"]`);
  await page.click('[data-tab="lookup"]');
  ok('under the bets: "Shoe 1 · no rounds yet", New shoe not tappable yet (no empty shoes)', (await text('#shoeRow')) === 'Shoe 1 · no rounds yet New shoe'
    && await page.$eval('#newShoe', (b) => b.disabled), await text('#shoeRow'));
  await round();
  ok('after a round: "Shoe 1 · 1 round", New shoe ready', /^Shoe 1 · 1 round New shoe$/.test(await text('#shoeRow')) && !(await page.$eval('#newShoe', (b) => b.disabled)), await text('#shoeRow'));
  await page.click('#newShoe');
  ok('tapped: "Shoe 2 · from the next round", with Undo', (await text('#shoeRow')) === 'Shoe 2 · from the next round Undo', await text('#shoeRow'));
  await page.click('#undoShoe');
  ok('Undo: back to "Shoe 1 · 1 round"', (await text('#shoeRow')) === 'Shoe 1 · 1 round New shoe', await text('#shoeRow'));
  await page.click('#newShoe');
  await round(); await round();
  ok('two rounds later: "Shoe 2 · 2 rounds"', (await text('#shoeRow')) === 'Shoe 2 · 2 rounds New shoe', await text('#shoeRow'));
  const v = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('bjfReal.v1')).sessions).find((s) => s.casino === 'hippodrome'));
  ok('the visit keeps one time, and nothing else about the shoe', Array.isArray(v.shoe_marks) && v.shoe_marks.length === 1 && !isNaN(Date.parse(v.shoe_marks[0]))
    && Object.keys(v).filter((k) => /shoe/i.test(k)).join() === 'shoe_marks', JSON.stringify(v.shoe_marks));
  await page.click('[data-tab="history"]');
  await page.waitForSelector('.shoe-div');
  ok('Analysis: the night says "3 rounds · 2 shoes"', /3 rounds · 2 shoes/.test(await text('.hnight-head')), await text('.hnight-head'));
  const divs = await page.$$eval('.shoe-div', (d) => d.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  ok('…newest first, a line at the top of each shoe: "Shoe 2 · 2 rounds · +£200", "Shoe 1 · 1 round · +£100"', divs.join(' | ') === 'Shoe 2 · 2 rounds · +£200 | Shoe 1 · 1 round · +£100', JSON.stringify(divs));
  const order = await page.evaluate(() => [...document.querySelectorAll('.hnight .shoe-div, .hnight .hround')].map((x) => x.classList.contains('shoe-div') ? 'S' + x.dataset.shoe : 'r').join(''));
  ok('…each line above its own rounds (S2 r r S1 r)', order === 'S2rrS1r', order);
  ok('nothing about the cards: no count, no cards left, no good or bad shoe', !/\b(card count|counting|running count|true count|cards left|hot shoe|cold shoe|good shoe|bad shoe)\b/i.test((await text('#tab-history')) + (await text('#shoeRow'))),
    ((await text('#tab-history')).match(/.{0,40}\b(card count|counting|running count|true count|cards left|hot shoe|cold shoe|good shoe|bad shoe)\b.{0,40}/i) || [''])[0]);
  await context.close();
}

console.log('\nNEW SHOE, SIGNED IN: it reaches his account and comes back');
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await context.addInitScript(() => localStorage.setItem('bjfHippo.leaveGuard', 'off'));   // the leave-round pop-up (v1.4.112) has its own test, in hippdealer
  const r = await context.request.post('/api/login', { data: { username: 'shoetest', password: PW } });
  ok('signs in', r.ok(), String(r.status()));
  const { page, round } = await card(context);
  await round();
  await page.click('#newShoe');
  await round();
  let got = null;
  for (let i = 0; i < 20 && !got; i++) {
    await sleep(500);
    const j = await (await context.request.get('/api/real-sessions')).json();
    got = (j.sessions || []).find((s) => s.casino === 'hippodrome' && Array.isArray(s.shoe_marks) && s.shoe_marks.length === 1 && (s.lookups || []).length === 2);
  }
  ok('his account has the visit with its one New shoe time and both rounds', !!got, '');
  const other = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await other.addInitScript(() => localStorage.setItem('bjfHippo.leaveGuard', 'off'));   // the leave-round pop-up (v1.4.112) has its own test, in hippdealer
  await other.request.post('/api/login', { data: { username: 'shoetest', password: PW } });
  const p2 = (await card(other)).page;
  await p2.click('[data-tab="history"]');
  await p2.waitForSelector('.shoe-div', { timeout: 8000 }).catch(() => {});
  const divs = await p2.$$eval('.hnight[open] .shoe-div', (d) => d.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  ok('another phone, signed in: the same two shoes in Analysis', divs.length === 2 && /^Shoe 2 · 1 round/.test(divs[0]) && /^Shoe 1 · 1 round/.test(divs[1]), JSON.stringify(divs));
  await other.close();
  await context.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
