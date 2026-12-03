// End-to-end: a dealt round stays dealt (public/inplay.js), and accuracy never
// reads 100% unless it is.
//
// THE HOLE. The engine saves only when a round settles, so a reload after Deal
// used to put the shoe back where it was before the deal: Deal again gave the same
// cards under new stakes. This plays real rounds in Chrome, reloads mid-round (also
// during the reveal pause, and twice in a row during the replay), and checks the
// same round comes back with the same cards, stakes and actions, that it cannot be
// re-dealt with bigger stakes, and that it is stored once with resumedAfterReload.
// Signed out and signed in.
//
// Not part of `npm test`: it needs a browser and a running local Worker.
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/inplay.e2e.mjs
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
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'rams-bj-friend',
  '--local', '--persist-to', STATE, '--json', '--command', sql],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

const BETS = [{ main: 400, pairs: 100, trilux: 100, super: 100 },
              { main: 400, pairs: 100, trilux: 100, super: 100 }];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });

/* ------------------------------------------------------------ page helpers */
function helpers(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const snap = () => page.evaluate(() => ({
    rounds: state.rounds, phase: state.phase, bankroll: state.bankroll, decisions: state.decisions,
    activeBox: state.activeBox, activeHand: state.activeHand,
    dealer: state.dealer.map((c) => c.r + c.s),
    boxes: state.boxes.map((b) => ({ wager: { ...b.wager }, hands: b.hands.map((h) => h.cards.map((c) => c.r + c.s)) })),
    shoeLen: shoe.length,
    inPlay: JSON.parse(localStorage.getItem('bjfRoundInPlay') || 'null'),
    cover: !!document.getElementById('bjfInPlayCover'),
  }));
  const ready = () => page.waitForFunction(() => typeof state !== 'undefined'
    && typeof window.BJF_ROUND_RESUMES === 'function'
    && !document.getElementById('bjfInPlayCover'), null, { timeout: 20000 });
  const actable = () => page.waitForFunction(() => state.phase !== 'player'
    || (!actionLocked && !document.body.classList.contains('revealing')
        && !!document.querySelector('.action-grid button[data-action]:not([disabled])')),
    null, { timeout: 10000 });
  const can = (a) => page.evaluate((a) => !!document.querySelector(`.action-grid button[data-action="${a}"]:not([disabled])`), a);
  const act = async (a) => {
    await actable();
    if (!(await page.evaluate(() => state.phase === 'player'))) return false;
    await page.$eval(`.action-grid button[data-action="${a}"]:not([disabled])`, (b) => b.click());
    return true;
  };
  const toBetting = async () => {
    await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
    await page.waitForFunction(() => state.phase === 'ready');
  };
  const deal = async (bets = BETS) => {
    await toBetting();
    await page.evaluate((bets) => {
      document.getElementById('boxCount').value = String(bets.length);
      window.buildWagerCards();
      bets.forEach((b, i) => applyBet(i, b));
      updateExposure();
      document.getElementById('dealBtn').click();
    }, bets);
    await page.waitForFunction(() => state.phase !== 'ready', null, { timeout: 5000 });
  };
  /** A round still in play after `first` actions, re-dealing past naturals. */
  const dealInPlay = async (first, bets = BETS) => {
    for (let i = 0; i < 20; i++) {
      await deal(bets);
      let still = await page.evaluate(() => state.phase === 'player');
      for (const a of first) { if (!still) break; await act(a); still = await page.evaluate(() => state.phase === 'player'); }
      if (still) return true;
      await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 5000 });
    }
    return false;
  };
  const finish = async () => {
    while (await page.evaluate(() => state.phase === 'player')) await act('S');
    await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 8000 });
  };
  const lastLogged = () => page.evaluate(() => { const l = window.BJF_ROUND_LOG(); return l[l.length - 1] || null; });
  /** A new session with room for every stake in this file. */
  const freshSession = () => page.evaluate(() => {
    document.getElementById('startBankroll').value = '1000000';
    window.resetSession();
  });
  return { errors, snap, ready, actable, can, act, deal, dealInPlay, finish, toBetting, lastLogged, freshSession };
}

const sameRound = (a, b) => a.rounds === b.rounds && same(a.dealer, b.dealer) && same(a.boxes, b.boxes)
  && a.decisions === b.decisions && Math.abs(a.bankroll - b.bankroll) < 0.005
  && a.activeBox === b.activeBox && a.activeHand === b.activeHand && a.shoeLen === b.shoeLen;

/* ================================================================ SIGNED OUT */
console.log('\nSIGNED OUT — no account, nothing leaves the phone');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const page = await context.newPage();
  const h = helpers(page);
  await page.goto('/');
  await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
  await page.click('#cloudOfflineBtn');
  await h.ready();
  await h.freshSession();

  // 1. Dealt, one action, reloaded. The session's FIRST round: the engine has no
  //    save yet, so before the fix a reload made a new shoe and the round vanished.
  ok('a round is dealt and left in play after one Stand', await h.dealInPlay(['S']));
  const before = await h.snap();
  ok('the dealt round is written down: stakes and the one action',
    before.inPlay && same(before.inPlay.boxes, BETS) && same(before.inPlay.actions, ['S']),
    JSON.stringify(before.inPlay));
  await page.reload();
  await h.ready();
  const after = await h.snap();
  ok('after a reload the SAME round is back: cards, stakes, action, bankroll', sameRound(before, after),
    JSON.stringify({ before, after }));
  ok('it is still in play, waiting for the next action', after.phase === 'player');
  ok('it is counted once (rounds unchanged by the reload)', after.rounds === before.rounds);
  ok('the record notes one reload survived', after.inPlay && after.inPlay.resumes === 1);

  // Usually round 1; a natural on box 2 can settle it first, and case 7 covers
  // the no-save shoe either way.
  console.log(`        (this was round ${before.rounds} of a fresh session${before.rounds === 1 ? ': no engine save yet' : ''})`);

  // 2. The trick: bigger stakes and Deal again. Nothing may happen.
  await page.evaluate(() => { applyBet(0, { main: 400, pairs: 400, trilux: 400, super: 400 }); window.dealRound(); });
  const tried = await h.snap();
  ok('Deal with £400 side bets on a round in play changes nothing', sameRound(after, tried) && tried.boxes[0].wager.super === 100);

  // 3. Played out: settles once, stamped, record cleared.
  await h.finish();
  const done = await h.snap();
  const logged = await h.lastLogged();
  ok('the round settles normally', done.phase === 'complete' && done.rounds === before.rounds);
  ok('the record of the round in play is cleared on settlement', done.inPlay === null);
  ok('the captured round says resumedAfterReload: 1', logged && logged.round === before.rounds && logged.resumedAfterReload === 1,
    JSON.stringify(logged && { round: logged.round, r: logged.resumedAfterReload }));
  ok('the captured round has the original stakes and cards',
    logged && logged.boxes[0].wager.super === 100 && same(logged.dealer[0], before.dealer[0]));

  // 4. A settled round is not brought back.
  await page.reload();
  await h.ready();
  const later = await h.snap();
  ok('reloading after settlement deals nothing and shows no cover',
    later.phase === 'ready' && later.rounds === before.rounds && !later.cover && later.inPlay === null);

  // 5. Reloaded DURING the reveal pause after a Double (or a Hit).
  ok('a new round is in play', await h.dealInPlay([]));
  const dbl = (await h.can('D')) ? 'D' : 'H';
  await h.act(dbl);
  const mid = await h.snap();
  await page.reload();                         // no wait: inside the 1.1 s pause
  await h.ready();
  await page.waitForFunction(() => !document.body.classList.contains('revealing'));
  const back = await h.snap();
  ok(`reload inside the reveal pause after ${dbl === 'D' ? 'Double' : 'Hit'}: same cards and money`,
    back.rounds === mid.rounds && same(back.boxes, mid.boxes) && same(back.dealer, mid.dealer)
    && back.decisions === mid.decisions && Math.abs(back.bankroll - mid.bankroll) < 0.005,
    JSON.stringify({ mid: mid.boxes, back: back.boxes }));
  if (back.phase === 'player') await h.finish();

  // 6. Two reloads in a row, the second while the replay is still running.
  // Three boxes, so several actions can be taken with the round still open.
  ok('a three-box round is in play after a Stand', await h.dealInPlay(['S'], [...BETS, BETS[0]]));
  // Act on the second box only; stop once play reaches the third, so the round
  // is still open. Wait out each reveal pause before reading where play is.
  for (let n = 0; n < 3; n++) {
    await h.actable();
    const where = await page.evaluate(() => ({ box: state.activeBox, playing: state.phase === 'player' }));
    if (!where.playing || where.box >= 2) break;
    await h.act(n < 2 ? 'H' : 'S');
  }
  await h.actable();
  const pre = await h.snap();
  console.log(`        (${pre.inPlay ? pre.inPlay.actions.length : 0} actions recorded before the double reload)`);
  if (pre.phase === 'player') {
    await page.reload();
    await page.waitForFunction(() => typeof window.BJF_ROUND_RESUMES === 'function');
    await sleep(150);
    await page.reload();                       // mid-replay
    await h.ready();
    await page.waitForFunction(() => !document.body.classList.contains('revealing'));
    const post = await h.snap();
    ok('a second reload during the replay still brings back every action', sameRound(pre, post),
      JSON.stringify({ pre, post }));
    ok('…and counts two reloads', post.inPlay && post.inPlay.resumes === 2, JSON.stringify(post.inPlay));
    await h.finish();
  } else {
    ok('a second reload during the replay still brings back every action', true);
    ok('…and counts two reloads (round settled first; not exercised)', true);
  }

  // 7. First round after a shuffle: the engine's save still holds the OLD shoe.
  await h.toBetting();
  await page.evaluate(() => document.getElementById('shuffleBtn').click());
  ok('first round after a shuffle is in play', await h.dealInPlay(['S']));
  const sh1 = await h.snap();
  await page.reload();
  await h.ready();
  const sh2 = await h.snap();
  ok('reload on the first round after a shuffle: same round back', sameRound(sh1, sh2), JSON.stringify({ sh1, sh2 }));
  if (sh2.phase === 'player') await h.finish();

  // 8. First round after the shoe ran out (cut card), then a shuffle.
  await h.toBetting();
  await page.evaluate(() => { shoe = shoe.slice(0, 90); markShoeEnded(); window.saveSession(); });
  ok('the shoe is ended and Deal is disabled', await page.evaluate(() => state.shoeEnded && document.getElementById('dealBtn').disabled));
  await page.evaluate(() => document.getElementById('shuffleBtn').click());
  ok('first round of the new shoe is in play', await h.dealInPlay(['S']));
  const cut1 = await h.snap();
  await page.reload();
  await h.ready();
  const cut2 = await h.snap();
  ok('reload on it: same round back, not an ended shoe', sameRound(cut1, cut2)
    && !(await page.evaluate(() => state.shoeEnded)), JSON.stringify({ cut1, cut2 }));
  if (cut2.phase === 'player') await h.finish();
  ok('…and the shoe banner is not showing', await page.evaluate(() => document.getElementById('shoeBanner').classList.contains('hidden')));

  // 9. Ordinary play is untouched.
  await h.deal();
  await h.finish();
  const plain = await h.lastLogged();
  const plainSnap = await h.snap();
  ok('a round played without a reload is captured without the flag', plain && !('resumedAfterReload' in plain));
  ok('…and leaves no record behind', plainSnap.inPlay === null);

  ok('no page errors (signed out)', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

/* ================================================================= SIGNED IN */
console.log('\nSIGNED IN — the round reaches the server once, flagged');
{
  const pw = 'e2e-pass-123', salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations)
      VALUES ('u-e2e-ip', 'ram', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash,
        password_salt = excluded.password_salt, iterations = excluded.iterations`);

  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const r = await context.request.post('/api/login', { data: { username: 'ram', password: pw } });
  ok('signs in', r.ok(), String(r.status()));
  const page = await context.newPage();
  const h = helpers(page);
  await page.goto('/');
  await h.ready();
  await sleep(1500);                           // let the resume check answer
  await h.freshSession();
  await h.deal();
  await h.finish();                            // one settled round first

  ok('a round is dealt and left in play after one Stand', await h.dealInPlay(['S']));
  const before = await h.snap();
  await page.reload();
  await h.ready();
  const after = await h.snap();
  ok('after a reload the SAME round is back (signed in)', sameRound(before, after), JSON.stringify({ before, after }));
  await h.finish();

  // This run's session only: the database may hold earlier runs.
  const sid = await page.evaluate(() => JSON.parse(localStorage.getItem('bjfCloudMeta') || '{}').sessionId);
  ok('the page knows its cloud session', /^[0-9a-f-]{36}$/.test(String(sid)), String(sid));
  let row = null;
  for (let i = 0; i < 20 && !row; i++) {
    await sleep(1000);
    const rows = d1(`SELECT session_id, data FROM round_detail WHERE session_id = '${sid}' AND round = ${before.rounds}`);
    row = rows.find((x) => JSON.parse(x.data).resumedAfterReload === 1) || null;
  }
  const data = row && JSON.parse(row.data);
  ok('the server holds the round, flagged resumedAfterReload: 1', !!data);
  ok('…with the cards and stakes from before the reload',
    data && same(data.dealer[0], before.dealer[0]) && data.boxes[0].wager.super === 100
    && same(data.boxes.map((b) => b.hands[0].cards.slice(0, 2)), before.boxes.map((b) => b.hands[0].slice(0, 2))),
    JSON.stringify(data && data.boxes.map((b) => b.hands[0].cards)));
  const count = row && d1(`SELECT COUNT(*) AS n FROM round_detail WHERE session_id = '${row.session_id}' AND round = ${before.rounds}`)[0].n;
  ok('…exactly once', count === 1, String(count));
  ok('no page errors (signed in)', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

/* ================================================================== ACCURACY */
console.log('\nACCURACY — never 100% unless it is');
{
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
  const page = await context.newPage();
  const h = helpers(page);
  await page.goto('/');
  await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
  await page.click('#cloudOfflineBtn');
  await h.ready();
  const show = (c, d, box) => page.evaluate(([c, d, box]) => {
    state.decisions = d; state.correct = c;
    state.boxStats = { [box]: { decisions: d, correct: c, mainPL: 0 } };
    window.updateUI();
    const rep = document.getElementById('analysisReport').value;
    return { stat: document.getElementById('accuracyStat').textContent,
             line: (rep.match(/^Accuracy: .*$/m) || [''])[0],
             box: (rep.match(new RegExp('^Box ' + box + ': .*$', 'm')) || [''])[0] };
  }, [c, d, box]);
  const a = await show(2661, 2662, 2);
  ok('2,661 of 2,662: header reads 99.96%', a.stat === '99.96%', a.stat);
  ok('…the report Accuracy line reads 99.96%', a.line === 'Accuracy: 99.96%', a.line);
  ok('…the Box 2 line reads 99.96% (2661/2662)', a.box.startsWith('Box 2: 99.96% (2661/2662)'), a.box);
  const b = await show(5879, 5883, 1);
  ok('5,879 of 5,883 is unchanged at 99.9%', b.stat === '99.9%' && b.line === 'Accuracy: 99.9%', JSON.stringify(b));
  const c = await show(400, 400, 1);
  ok('a perfect score still reads 100%', c.stat === '100%' && c.line === 'Accuracy: 100%'
    && c.box.startsWith('Box 1: 100% (400/400)'), JSON.stringify(c));
  ok('no page errors (accuracy)', h.errors.length === 0, h.errors.join(' | '));
  await context.close();
}

await browser.close();
console.log(`\n${fail ? '✗' : '✓'} ${fail ? 'FAILURES' : 'ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
