// End-to-end: rounds played signed out, or with no signal, reach the server
// once signed in — without waiting for another round (public/cloud.js).
//
// THE GAP (measured 11 Sep). A round settled signed out marked nothing as
// waiting, so signing in afterwards sent nothing: played 5 rounds signed out,
// signed in, the server still had 0. And a page opened with no signal said
// "Local only" and never asked again until a reload.
//
// Not part of `npm test`: it needs a browser and a running local Worker.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/offlinesync.e2e.mjs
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

const BETS = [{ main: 400, pairs: 0, trilux: 0, super: 0 }];
const PW = 'e2e-offline-123';

// An account to sign in to (the database may hold earlier runs).
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations)
      VALUES ('u-e2e-off', 'offline', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash,
        password_salt = excluded.password_salt, iterations = excluded.iterations`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

function helpers(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const ready = () => page.waitForFunction(() => typeof state !== 'undefined'
    && typeof window.BJF_ROUNDS_SINCE === 'function'
    && !document.getElementById('bjfInPlayCover'), null, { timeout: 20000 });
  /** One whole round: deal, stand every hand, settle. */
  const playRound = async () => {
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
    for (let i = 0; i < 40; i++) {
      const phase = await page.evaluate(() => state.phase);
      if (phase === 'complete') break;
      if (phase === 'player') {
        await page.waitForFunction(() => state.phase !== 'player'
          || (!actionLocked && !document.body.classList.contains('revealing')
              && !!document.querySelector('.action-grid button[data-action="S"]:not([disabled])')), null, { timeout: 10000 });
        await page.evaluate(() => {
          const b = document.querySelector('.action-grid button[data-action="S"]:not([disabled])');
          if (state.phase === 'player' && b) b.click();
        });
      }
      await sleep(150);
    }
    await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 8000 });
  };
  const freshSession = () => page.evaluate(() => {
    document.getElementById('startBankroll').value = '1000000';
    window.resetSession();
  });
  const sessionId = () => page.evaluate(() => JSON.parse(localStorage.getItem('bjfCloudMeta') || '{}').sessionId);
  const rounds = () => page.evaluate(() => state.rounds);
  return { errors, ready, playRound, freshSession, sessionId, rounds };
}

// A signed-in view of the account, to ask the server what it holds (quick;
// the database command takes ~10 s a call on this machine).
const watcher = await browser.newContext({ baseURL: BASE });
{
  const r = await watcher.request.post('/api/login', { data: { username: 'offline', password: PW } });
  if (!r.ok()) { console.error('test account cannot sign in', r.status()); process.exit(2); }
}
/** The saved game's round count on the server, polled for up to `secs`. */
async function serverRounds(sid, want, secs = 20) {
  let n = 0;
  for (let i = 0; i < secs; i++) {
    const res = await watcher.request.get('/api/sessions');
    const row = res.ok() ? ((await res.json()).sessions || []).find((x) => x.id === sid) : null;
    n = row ? row.rounds : 0;
    if (n >= want) break;
    await sleep(1000);
  }
  return n;
}
/** Rounds in the server's round-by-round log for a session (one database call). */
const loggedRounds = (sid) => d1(`SELECT COUNT(*) AS n FROM round_detail WHERE session_id = '${sid}'`)[0].n;

/* ====================================================== CONTINUE OFFLINE */
console.log('\nPLAYED SIGNED OUT, THEN SIGNED IN — the rounds go up without another round');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const page = await context.newPage();
  const h = helpers(page);
  await page.goto('/');
  await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
  await page.click('#cloudOfflineBtn');
  await h.ready();
  await h.freshSession();
  for (let i = 0; i < 3; i++) await h.playRound();
  const sid = await h.sessionId();
  ok('3 rounds played signed out', (await h.rounds()) === 3, String(await h.rounds()));
  ok('…and none of them is on the server yet', (await serverRounds(sid, 1, 1)) === 0);
  ok('the pill says they are kept and sent on sign-in',
    /sent when you sign in/.test(await page.textContent('#cloudText')), await page.textContent('#cloudText'));
  ok('…signed out, a phone\'s pill shows no name, just its dot (v1.4.114)', await page.evaluate(() => {
    const n = document.getElementById('cloudName');
    return n.textContent === '' && getComputedStyle(n).display === 'none';
  }), await page.textContent('#cloudName'));

  // Sign in from the pill, between hands. Then play nothing more.
  await page.click('#cloudPill');
  await page.waitForSelector('#cloudUsername', { state: 'visible' });
  await page.fill('#cloudUsername', 'offline');
  await page.fill('#cloudPassword', PW);
  await page.click('#cloudLoginBtn');
  await page.waitForSelector('#cloudOverlay.hidden', { state: 'attached', timeout: 15000 });
  const n = await serverRounds(sid, 3);
  ok('after sign-in the saved game is at round 3, with no further round played', n === 3, `server has ${n}`);
  const logged = loggedRounds(sid);
  ok('…and the server\'s round log holds all 3 rounds', logged === 3, `logged ${logged}`);

  // A round played now goes up as before.
  await h.playRound();
  ok('a round played after sign-in reaches the server as before', (await serverRounds(sid, 4)) === 4);
  ok('…logged too', loggedRounds(sid) === 4);
  ok('no page errors', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

/* =========================================================== NO SIGNAL */
console.log('\nOPENED WITH NO SIGNAL — keeps asking; the rounds go up when it is back');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const r = await context.request.post('/api/login', { data: { username: 'offline', password: PW } });
  ok('signed in on this phone before (a valid cookie)', r.ok(), String(r.status()));
  const page = await context.newPage();
  const h = helpers(page);
  // No signal: every call to the account server fails; the page itself loads.
  await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await h.ready();
  await page.waitForFunction(() => /Offline/.test(document.getElementById('cloudText').textContent), null, { timeout: 15000 });
  ok('with no signal the pill says it is offline and will send later',
    /sent when back online/.test(await page.textContent('#cloudText')), await page.textContent('#cloudText'));
  await h.freshSession();
  await h.playRound();
  await h.playRound();
  const sid = await h.sessionId();
  ok('2 rounds played with no signal', (await h.rounds()) === 2, String(await h.rounds()));

  // The signal comes back: the phone says so.
  await page.unroute('**/api/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const n = await serverRounds(sid, 2);
  ok('back online: the server holds both rounds, with no reload and no further round', n === 2, `server has ${n}`);
  ok('…both in its round log', loggedRounds(sid) === 2);
  ok('…and the pill shows the account again', /offline/.test(await page.textContent('#cloudText')),
    await page.textContent('#cloudText'));
  ok('…on a phone the pill shows who is signed in: "offline" beside its dot (v1.4.114)', await page.evaluate(() => {
    const n = document.getElementById('cloudName');
    return n.textContent === 'offline' && getComputedStyle(n).display !== 'none' && getComputedStyle(document.getElementById('cloudText')).display === 'none';
  }), await page.textContent('#cloudName'));
  ok('no page errors', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

/* ============================================ NO SIGNAL, NO 'online' EVENT */
console.log('\nNO SIGNAL, AND THE PHONE NEVER SAYS IT IS BACK — the retry finds it');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  await context.request.post('/api/login', { data: { username: 'offline', password: PW } });
  const page = await context.newPage();
  const h = helpers(page);
  await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await h.ready();
  await page.waitForFunction(() => /Offline/.test(document.getElementById('cloudText').textContent), null, { timeout: 15000 });
  await h.freshSession();
  await h.playRound();
  const sid = await h.sessionId();
  await page.unroute('**/api/**');
  // First retries come after 5 s, then 10 s.
  const n = await serverRounds(sid, 1, 30);
  ok('the page retries by itself and the round reaches the server', n === 1, `server has ${n}`);
  ok('no page errors', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

await watcher.close();
await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
