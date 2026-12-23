// End-to-end (v1.4.110): a blackjack against a 10 or an Ace showing waits for
// the dealer's second card. The card says the main bet is pending (side bets
// already settled), Analysis shows the round as Pending rather than a total
// that leaves the main bet out, and the round can be completed later: from
// Lookup while it is the round on the table, or in Analysis with the card for
// an older one. Signed out (the phone alone) and signed in (the completed
// round reaches his account and comes back on another phone).
//
// The four replays are ChatGPT's dealer_history.py (Ram-Dealer-History
// review, 23 Dec), here in the repo's own Playwright-for-Node form.
//
// Not part of `npm test`: it needs a browser and a running local Worker.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/hippdealer.e2e.mjs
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

const PW = 'e2e-dealer-12345';
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations) VALUES ('u-e2e-dealer', 'dealertest', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt, iterations = excluded.iterations`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const errors = [];
const BETS = JSON.stringify([{ main: 1000, pairs: 50, trilux: 50, super3: 50 }]);

/** A phone-sized card. Signed out: every /api call fails, as with no signal. */
async function card({ signedIn = false, bets = BETS, pop = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 359, height: 742 }, baseURL: BASE, serviceWorkers: 'block', isMobile: true, hasTouch: true });
  if (signedIn) {
    const r = await context.request.post('/api/login', { data: { username: 'dealertest', password: PW } });
    ok('signs in', r.ok(), String(r.status()));
  }
  await context.addInitScript(([b, p]) => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bjfHippo.bets', b); if (!p) localStorage.setItem('bjfHippo.roundPop', 'off'); sessionStorage.setItem('seeded', '1'); }
  }, [bets, pop]);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(String(e)));
  if (!signedIn) await page.route('**/api/**', (r) => r.abort());
  await page.goto('/hippodrome/');
  await page.waitForSelector('#keys');
  const key = async (who, rank, suit) => {
    await page.tap(`#keys [data-${who}="${rank}"]`);
    await page.tap(`#pickRow [data-pick-suit="${suit}"]`);
  };
  const entries = () => page.evaluate(() => Object.values(JSON.parse(localStorage['bjfReal.v1']).sessions).flatMap((v) => v.lookups || []));
  const text = async (sel) => ((await page.innerText(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  /** The Analysis tab's badge (v1.4.111): '' when hidden. */
  const badge = () => page.evaluate(() => { const b = document.getElementById('pendingCount'); return b && !b.hidden ? b.textContent : ''; });
  return { context, page, key, entries, text, badge };
}

/** ChatGPT's replay: A♥ K♥ against Q♥ with £1,000 + £50 on each side bet, the
 *  dealer's second card left out, then completed with `second`. */
async function replay(playerFirst, second, archived) {
  const label = (archived ? 'from Analysis' : 'from Lookup') + ', ' + (playerFirst ? 'A K then Q' : 'table order A Q K') + ', second card ' + second;
  console.log('\n' + label.toUpperCase());
  const { context, page, key, entries, text, badge } = await card();
  ok('a fresh card: no badge on Analysis', (await badge()) === '' && (await page.innerText('[data-tab="history"]')).trim() === 'Analysis');
  await key('you', 'A', 'H');
  if (playerFirst) { await page.tap('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H'); }
  else { await key('dealer', 'Q', 'H'); await key('you', 'K', 'H'); }
  ok('his blackjack in, nothing left to play: the keypad is on the dealer\'s cards', (await page.locator('#keys [data-dealer]').count()) === 13);
  ok('"Main bet pending · Enter the dealer\'s second card"', /Blackjack Main bet pending · Enter the dealer’s second card/.test(await text('#answer')), await text('#answer'));
  ok('no round pop-up yet: the round is not finished', !(await page.$('#roundPop')));
  ok('the Analysis tab shows 1 (a blackjack waiting for the dealer\'s second card), and says so to a screen reader', (await badge()) === '1'
    && /Analysis, 1 blackjack waiting for the dealer’s second card/.test(await page.getAttribute('[data-tab="history"]', 'aria-label') || ''), await badge());
  let rows = await entries();
  const original = rows[0];
  ok('saved: one hand, no result yet, side bets +£13,950 (TriLux Mini Royal £5,000, Super3 straight flush £9,000, Pairs −£50)',
    rows.length === 1 && !('result' in original) && original.side_money === 13950, JSON.stringify(rows));
  let active = null;
  if (archived) {
    await page.tap('#clearBtn');
    await key('you', '5', 'C');
    active = await page.evaluate(() => localStorage['bjfHippo.round']);
    ok('…cleared and a new hand begun (5♣): the badge still 1, for the saved blackjack', (await badge()) === '1', await badge());
  } else {
    await page.reload();
    await page.waitForSelector('#keys [data-dealer]');
    ok('…reloaded: still waiting on the dealer\'s cards, the badge still 1', (await page.locator('#keys [data-dealer]').count()) === 13 && (await badge()) === '1', await badge());
  }
  await page.tap('[data-tab="history"]');
  const row = page.locator('.hround').first();
  ok('Analysis: "Round incomplete", "Side bets only · +£13,950"', /Round incomplete/.test(await row.innerText()) && /Side bets only · \+£13,950/.test(await row.innerText()), await row.innerText());
  ok('…the round reads Pending, not +£13,950', /Pending/.test(await row.locator('.hround-net').innerText()), await row.locator('.hround-net').innerText());
  ok('…the night says "1 pending" and "So far"', /1 pending/.test(await text('.hnight-head')) && /So far/.test(await text('.hnight-head')), await text('.hnight-head'));
  ok('…nothing wider than the phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (archived) {
    ok('an older round: no Complete-round button, the card to pick instead', !(await row.locator('[data-resume-round]').count()) && (await row.locator('.hwaiting summary').count()) === 1);
    await row.locator('.hwaiting summary').tap();
    await row.locator('[data-finish-saved]').tap();
    ok('…Save with no rank: "Choose the dealer card rank."', /Choose/.test(await row.locator('[role=status]').innerText()));
    await row.locator('.h-rank').selectOption(second);
    await row.locator('.h-suit').selectOption('S');
    await row.locator('[data-finish-saved]').tap();
    ok('…the hand on Lookup now is left alone (5♣)', (await page.evaluate(() => localStorage['bjfHippo.round'])) === active);
  } else {
    ok('the round on the table: "Complete round"', (await row.locator('[data-resume-round]').count()) === 1);
    await page.tap('[data-resume-round]');
    await key('dealer', second, 'S');
    await page.waitForSelector('#popBig');
    ok('…the dealer\'s card in: the round pop-up', /Round finished/.test(await text('#roundPop')) || !!(await page.$('#popBig')), await text('#roundPop'));
    await page.tap('#popNext');
    await page.tap('[data-tab="history"]');
  }
  rows = await entries();
  const saved = rows[0];
  ok('the same hand, completed (its id, time, cards, bets and side bets kept)', rows.length === 1 && ['round', 'id', 'at', 'side_money', 'bet', 'cards'].every((k) => JSON.stringify(original[k]) === JSON.stringify(saved[k])), JSON.stringify([original, saved]));
  ok(second === 'A' ? 'Q then A: the dealer has blackjack too, a push (£0 on the main)' : 'Q then 9: blackjack paid 3 to 2 (+£1,500)',
    JSON.stringify(saved.dealer) === JSON.stringify(['Q', second]) && saved.money === (second === 'A' ? 0 : 1500) && saved.result === (second === 'A' ? 'push' : 'blackjack'), JSON.stringify(saved));
  ok(`Analysis: the round ${second === 'A' ? '+£13,950' : '+£15,450'}, no longer pending`, (await row.locator('.hround-net').innerText()).trim() === (second === 'A' ? '+£13,950' : '+£15,450')
    && !(await row.locator('.hwaiting').count()) && !/pending/.test(await text('.hnight-head')), await row.locator('.hround-net').innerText());
  ok('…and the badge is gone', (await badge()) === '' && !(await page.getAttribute('[data-tab="history"]', 'aria-label')), await badge());
  await context.close();
}

await replay(true, 'A', false);
await replay(false, '9', false);
await replay(true, '9', true);
await replay(false, 'A', true);

console.log('\n"RESULT PENDING" WHERE NO MAIN BET WAS SET; "MAIN BET PENDING" WHERE ONE WAS');
for (const [bets, word] of [[JSON.stringify([{ main: 0, pairs: 0, trilux: 0, super3: 0 }]), 'Result pending'], [BETS, 'Main bet pending']]) {
  const { context, page, key, text, badge } = await card({ bets, pop: false });
  await key('you', '10', 'S'); await key('dealer', '7', 'C'); await key('you', '9', 'D');
  await page.tap('[data-did="S"]');
  await page.tap('#clearBtn');
  await page.tap('[data-tab="history"]');
  const body = await text('.hround');
  ok(`10, 9 v 7 stood, the dealer's cards never entered: "${word}"`, body.includes(word) && !body.includes(word === 'Result pending' ? 'Main bet pending' : 'Result pending'), body);
  ok('…pending in Analysis, but no badge: only a blackjack waiting for the dealer\'s second card is counted', (await badge()) === '', await badge());
  await context.close();
}

console.log('\nSIGNED IN: completed in Analysis, it reaches his account and comes back on another phone');
{
  const { context, page, key } = await card({ signedIn: true, pop: false });
  await key('you', 'A', 'H'); await page.tap('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H');
  await page.tap('#clearBtn');
  await page.tap('[data-tab="history"]');
  const row = page.locator('.hround').first();
  await row.locator('.hwaiting summary').tap();
  await row.locator('.h-rank').selectOption('9');
  await row.locator('.h-suit').selectOption('S');
  await row.locator('[data-finish-saved]').tap();
  let got = null;
  for (let i = 0; i < 20 && !got; i++) {
    await sleep(500);
    const j = await (await context.request.get('/api/real-sessions')).json();
    const v = (j.sessions || []).find((s) => s.casino === 'hippodrome' && (s.lookups || []).length === 1);
    if (v && v.lookups[0].result === 'blackjack') got = v.lookups[0];
  }
  ok('his account: the hand settled, blackjack +£1,500, dealer Q 9, side bets +£13,950', !!got && got.money === 1500 && JSON.stringify(got.dealer) === '["Q","9"]' && got.side_money === 13950, JSON.stringify(got));
  const other = await card({ signedIn: true, pop: false });
  await other.page.tap('[data-tab="history"]');
  await other.page.waitForSelector('.hround', { timeout: 8000 }).catch(() => {});
  ok('another phone, signed in: +£15,450, nothing pending, no badge', (await other.text('.hround .hround-net')) === '+£15,450' && !/pending/i.test(await other.text('.hnight-head')) && (await other.badge()) === '', await other.text('.hnight'));
  await other.context.close();
  await context.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
