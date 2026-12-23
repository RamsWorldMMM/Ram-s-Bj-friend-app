// End-to-end (v1.4.110–v1.4.112): unfinished rounds on the Hippodrome card.
// A blackjack against a 10 or an Ace showing waits for the dealer's second
// card: the card says the main bet is pending (side bets already settled),
// Analysis shows the round as Pending rather than a total that leaves the main
// bet out, and the round can be completed later. Leaving an unfinished round
// (Analysis, Chart, Bets, Clear) asks "Round incomplete": Complete Now goes
// back to the missing card, I'll Do It Later parks the round on this phone,
// under Analysis, with the badge on the Analysis tab counting what is pending.
// Signed out (the phone alone) and signed in (the completed round reaches his
// account and comes back on another phone).
//
// The replays are ChatGPT's dealer_history.py (Ram-Dealer-History and
// Ram-Pending-Rounds reviews, 23 Dec), here in the repo's own
// Playwright-for-Node form.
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
async function card({ signedIn = false, bets = BETS, pop = true, guard = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 359, height: 742 }, baseURL: BASE, serviceWorkers: 'block', isMobile: true, hasTouch: true });
  if (signedIn) {
    const r = await context.request.post('/api/login', { data: { username: 'dealertest', password: PW } });
    ok('signs in', r.ok(), String(r.status()));
  }
  await context.addInitScript(([b, p, g]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('bjfHippo.bets', b);
      if (!p) localStorage.setItem('bjfHippo.roundPop', 'off');
      if (!g) localStorage.setItem('bjfHippo.leaveGuard', 'off');
      sessionStorage.setItem('seeded', '1');
    }
  }, [bets, pop, guard]);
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
  /** The Analysis tab's badge: '' when hidden. */
  const badge = () => page.evaluate(() => { const b = document.getElementById('pendingCount'); return b && !b.hidden ? b.textContent : ''; });
  const tab = (t) => page.tap(`.tabs [data-tab="${t}"]`);
  return { context, page, key, entries, text, badge, tab };
}

/** ChatGPT's replay: A♥ K♥ against Q♥ with £1,000 + £50 on each side bet, the
 *  dealer's second card left out, then completed with `second`. */
async function replay(playerFirst, second, archived) {
  const label = (archived ? 'after an upgrade, completed in Analysis' : 'parked, completed from Analysis') + ', ' + (playerFirst ? 'A K then Q' : 'table order A Q K') + ', second card ' + second;
  console.log('\n' + label.toUpperCase());
  const { context, page, key, entries, text, badge, tab } = await card();
  ok('a fresh card: no badge on Analysis', (await badge()) === '' && (await page.innerText('[data-tab="history"]')).trim() === 'Analysis');
  await key('you', 'A', 'H');
  if (playerFirst) { await page.tap('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H'); }
  else { await key('dealer', 'Q', 'H'); await key('you', 'K', 'H'); }
  ok('his blackjack in, nothing left to play: the keypad is on the dealer\'s cards', (await page.locator('#keys [data-dealer]').count()) === 13);
  ok('"Main bet pending · Enter the dealer\'s second card"', /Blackjack Main bet pending · Enter the dealer’s second card/.test(await text('#answer')), await text('#answer'));
  ok('no round pop-up yet: the round is not finished', !(await page.$('#roundPop')));
  let rows = await entries();
  const original = rows[0];
  ok('saved: one hand, no result yet, side bets +£13,950 (TriLux Mini Royal £5,000, Super3 straight flush £9,000, Pairs −£50)',
    rows.length === 1 && !('result' in original) && original.side_money === 13950, JSON.stringify(rows));
  ok('the Analysis tab shows 1 (the round on the table), and says so to a screen reader', (await badge()) === '1'
    && (await page.getAttribute('[data-tab="history"]', 'aria-label')) === 'Analysis, 1 pending round', await badge());
  for (const dest of ['chart', 'side']) {
    await tab(dest);
    const pop = await text('#leaveRound');
    ok(`tap ${dest === 'side' ? 'Bets' : 'Chart'} mid-round: "Round incomplete", the dealer's second card missing, main £1,000 pending, side bets +£13,950`,
      /^Round incomplete The dealer’s second card is missing\. Main bet £1,000 · Pending Settled side bets · \+£13,950/.test(pop) && /Complete Now ?I’ll Do It Later/.test(pop), pop);
    await page.tap('#finishNow');
    await page.waitForSelector('#leaveRound', { state: 'detached' }).catch(() => {});
    const back = [!(await page.$('#leaveRound')), !(await page.isHidden('#tab-lookup')), (await page.locator('#keys [data-dealer]').count()) === 13, JSON.stringify((await entries())[0]) === JSON.stringify(original)];
    ok('…Complete Now: back on Lookup, on the dealer\'s keys, nothing changed', back.every(Boolean), JSON.stringify(back) + ' ' + JSON.stringify((await entries())[0]));
  }
  let active = null;
  if (archived) {
    // An upgrade: the saved blackjack is there, but not the round on the table.
    await page.evaluate(() => localStorage.removeItem('bjfHippo.round'));
    await page.reload(); await page.waitForSelector('#keys');
    await key('you', '5', 'C');
    await tab('history');
    ok('a new hand begun (5♣), then Analysis: the pop-up again ("Enter the dealer\'s first card")', /The dealer’s first card|Enter the dealer’s first card/.test(await text('#leaveRound')), await text('#leaveRound'));
    await page.tap('#finishLater');
    ok('…I\'ll Do It Later: Analysis open, the badge 2 (the 5♣ parked, the saved blackjack)', (await badge()) === '2' && !(await page.isHidden('#tab-history')), await badge());
    active = await page.evaluate(() => localStorage['bjfHippo.round']);
  } else {
    if (playerFirst) await page.tap('#clearBtn'); else await tab('history');
    ok(playerFirst ? 'Clear mid-round: the pop-up' : 'Analysis mid-round: the pop-up', !!(await page.$('#leaveRound')));
    await page.tap('#finishLater');
    if (playerFirst) ok('…I\'ll Do It Later: Lookup starts afresh', (await page.locator('.felt .card').count()) === 0 && !(await page.isHidden('#tab-lookup')), String(await page.locator('.felt .card').count()));
    await page.reload(); await page.waitForSelector('#keys');
    await tab('history');
    ok('…reloaded, Analysis: no pop-up (nothing on the table), the badge 1', !(await page.$('#leaveRound')) && (await badge()) === '1', await badge());
  }
  const parked = await text('.draft-item');
  ok('Analysis, at the top: the parked round with its time, cards and what is missing, "Saved on this device"',
    archived ? /^\d+ Dec \d\d:\d\d:\d\d · 5♣ · Dealer — Enter the dealer’s first card\. Complete round Discard round$/.test(parked)
      : /^\d+ Dec \d\d:\d\d:\d\d · A♥ K♥ · Dealer Q♥ The dealer’s second card is missing\. Complete round Discard round$/.test(parked) && /Saved on this device/.test(await text('section.hwaiting')), parked);
  const row = page.locator('.hround').first();
  ok('the blackjack\'s round: "Round incomplete", "Side bets only · +£13,950", Pending', /Round incomplete/.test(await row.innerText()) && /Side bets only · \+£13,950/.test(await row.innerText())
    && /Pending/.test(await row.locator('.hround-net').innerText()), await row.innerText());
  ok('…the night says "1 pending" and "So far"', /1 pending/.test(await text('.hnight-head')) && /So far/.test(await text('.hnight-head')), await text('.hnight-head'));
  ok('…nothing wider than the phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (archived) {
    ok('the saved blackjack, not parked here: the card to pick in Analysis', (await row.locator('.hwaiting summary').count()) === 1 && !(await row.locator('[data-draft]').count()));
    await row.locator('.hwaiting summary').tap();
    await row.locator('[data-finish-saved]').tap();
    ok('…Save with no rank: "Choose the dealer card rank."', /Choose/.test(await row.locator('[role=status]').innerText()));
    await row.locator('.h-rank').selectOption(second);
    await row.locator('.h-suit').selectOption('S');
    await row.locator('[data-finish-saved]').tap();
    ok('…saved: the badge 1 (the 5♣ still parked), the hand on Lookup left alone', (await badge()) === '1' && /5♣/.test(await text('.draft-item'))
      && (await page.evaluate(() => localStorage['bjfHippo.round'])) === active, await badge());
  } else {
    ok('the round itself in the list: "Complete round" brings the parked round back', (await row.locator('[data-draft]').count()) === 1);
    await page.locator('[data-draft]').first().tap();
    ok('…back on Lookup: his A♥ K♥, the dealer\'s Q♥, on the dealer\'s keys, his £1,000 bets back', !(await page.isHidden('#tab-lookup'))
      && (await page.locator('#keys [data-dealer]').count()) === 13 && /Main bet pending/.test(await text('#answer')));
    await key('dealer', second, 'S');
    await page.waitForSelector('#popBig');
    ok('…the dealer\'s card in: the round pop-up', !!(await page.$('#popBig')));
    await page.tap('#popNext');
    await tab('history');
    ok('…completed: no badge, no parked rounds, no pop-up on the way', (await badge()) === '' && !(await page.$('.draft-item')) && !(await page.$('#leaveRound')), await badge());
  }
  rows = await entries();
  const saved = rows.find((e) => e.id === original.id);
  ok('the same hand, completed (its id, time, cards, bets and side bets kept)', !!saved && ['round', 'id', 'at', 'side_money', 'bet', 'cards'].every((k) => JSON.stringify(original[k]) === JSON.stringify(saved[k])), JSON.stringify([original, saved]));
  ok(second === 'A' ? 'Q then A: the dealer has blackjack too, a push (£0 on the main)' : 'Q then 9: blackjack paid 3 to 2 (+£1,500)',
    !!saved && JSON.stringify(saved.dealer) === JSON.stringify(['Q', second]) && saved.money === (second === 'A' ? 0 : 1500) && saved.result === (second === 'A' ? 'push' : 'blackjack'), JSON.stringify(saved));
  ok(`Analysis: the round ${second === 'A' ? '+£13,950' : '+£15,450'}, no longer pending`, (await row.locator('.hround-net').innerText()).trim() === (second === 'A' ? '+£13,950' : '+£15,450')
    && !(await row.locator('.hwaiting').count()), await row.locator('.hround-net').innerText());
  await context.close();
}

await replay(true, 'A', false);
await replay(false, '9', false);
await replay(true, '9', true);
await replay(false, 'A', true);

console.log('\nAN EMPTY CARD, ONE CARD, CHART, BETS, AND A PHONE THAT CANNOT SAVE (ChatGPT\'s extra)');
{
  const { context, page, key, badge, tab } = await card({ bets: JSON.stringify([{ main: 100, pairs: 0, trilux: 0, super3: 0 }]) });
  await tab('chart');
  ok('nothing on Lookup: Chart opens, no pop-up', !(await page.$('#leaveRound')) && !(await page.isHidden('#tab-chart')));
  await tab('lookup');
  await key('you', '4', 'C');
  await tab('chart');
  ok('one card (4♣), Chart: the pop-up ("Enter the dealer\'s first card")', /Enter the dealer’s first card/.test(await page.innerText('#leaveRound')));
  await page.tap('#finishLater');
  ok('…I\'ll Do It Later: the chart opens, the badge 1', !(await page.isHidden('#tab-chart')) && (await badge()) === '1', await badge());
  await page.reload(); await page.waitForSelector('#keys');
  await tab('history');
  await page.tap('[data-draft]');
  ok('reloaded, Analysis, Complete round: the 4♣ back on Lookup', !(await page.isHidden('#tab-lookup')) && (await page.locator('.felt .card').count()) === 1);
  await key('dealer', '6', 'C');
  await key('you', '5', 'C');
  await tab('side');
  await page.tap('#finishLater');
  ok('…4♣ 5♣ v 6♣, Bets: parked again, the Bets tab opens, one parked round (not two)', !(await page.isHidden('#tab-side')) && (await badge()) === '1', await badge());
  await tab('history');
  await page.locator('[data-draft]').first().tap();
  ok('…brought back: on his cards\' keys (his hand to finish)', (await page.locator('#keys [data-you]').count()) === 13);
  await page.tap('#clearBtn');
  await page.evaluate(() => { window.restoreSet = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw Error('quota'); }; });
  await page.tap('#finishLater');
  ok('a phone that cannot save: "Cannot save on this device. Your cards are still here."', /Cannot save on this device\. Your cards are still here\./.test(await page.innerText('#leaveRound')));
  await page.evaluate(() => { Storage.prototype.setItem = window.restoreSet; });
  await page.tap('#finishNow');
  ok('…Complete Now: the cards are still on Lookup, the badge 1', (await page.locator('.felt .card').count()) === 3 && (await badge()) === '1', await badge());
  await context.close();
}

console.log('\n"RESULT PENDING" WHERE NO MAIN BET WAS SET; "MAIN BET PENDING" WHERE ONE WAS');
for (const [bets, word] of [[JSON.stringify([{ main: 0, pairs: 0, trilux: 0, super3: 0 }]), 'Result pending'], [BETS, 'Main bet pending']]) {
  const { context, page, key, text, badge } = await card({ bets, pop: false, guard: false });
  await key('you', '10', 'S'); await key('dealer', '7', 'C'); await key('you', '9', 'D');
  await page.tap('[data-did="S"]');
  await page.tap('#clearBtn');
  await page.tap('[data-tab="history"]');
  const body = await text('.hround');
  ok(`10, 9 v 7 stood, the dealer's cards never entered: "${word}"`, body.includes(word) && !body.includes(word === 'Result pending' ? 'Main bet pending' : 'Result pending'), body);
  ok('…pending in Analysis, but no badge: not parked, not a blackjack waiting', (await badge()) === '', await badge());
  await context.close();
}

console.log('\nSIGNED IN: parked, completed, it reaches his account and comes back on another phone');
{
  const { context, page, key, badge } = await card({ signedIn: true, pop: false });
  await key('you', 'A', 'H'); await page.tap('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H');
  await page.tap('#clearBtn');
  await page.tap('#finishLater');
  await page.tap('[data-tab="history"]');
  await page.locator('[data-draft]').first().tap();
  await key('dealer', '9', 'S');
  let got = null;
  for (let i = 0; i < 20 && !got; i++) {
    await sleep(500);
    const j = await (await context.request.get('/api/real-sessions')).json();
    const v = (j.sessions || []).find((s) => s.casino === 'hippodrome' && (s.lookups || []).length === 1);
    if (v && v.lookups[0].result === 'blackjack') got = v.lookups[0];
  }
  ok('his account: the hand settled, blackjack +£1,500, dealer Q 9, side bets +£13,950', !!got && got.money === 1500 && JSON.stringify(got.dealer) === '["Q","9"]' && got.side_money === 13950, JSON.stringify(got));
  ok('…and this phone: no badge', (await badge()) === '', await badge());
  const other = await card({ signedIn: true, pop: false });
  await other.page.tap('[data-tab="history"]');
  await other.page.waitForSelector('.hround', { timeout: 8000 }).catch(() => {});
  ok('another phone, signed in: +£15,450, nothing pending, no badge', (await other.text('.hround .hround-net')) === '+£15,450' && !/pending/i.test(await other.text('.hnight-head')) && (await other.badge()) === '', await other.text('.hnight'));
  await other.context.close();
  await context.close();
}
console.log('\nDISCARD ROUND (v1.4.113): from the pop-up and from Pending rounds, asked twice');
{
  const { context, page, key, entries, text, badge, tab } = await card({ pop: false });
  const bj = async () => { await key('you', 'A', 'H'); await page.tap('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H'); };
  await bj();
  const roundId = (await entries())[0].round;
  await page.tap('#clearBtn');
  ok('Clear mid-round: Complete Now, I\'ll Do It Later, Discard round', /Complete Now ?I’ll Do It Later ?Discard round/.test(await text('#leaveRound')), await text('#leaveRound'));
  await page.tap('#discardRound');
  ok('…Discard round asks first: the side-bet results (+£13,950) go too, it cannot be undone', (await text('#leaveRound [role=alert]')) === 'Discard this round? Its cards and its side-bet results (+£13,950) are removed from Analysis. This cannot be undone.'
    && (await text('#discardRound')) === 'Yes, discard round' && !!(await page.$('#leaveRound[open]')), await text('#leaveRound [role=alert]'));
  await page.tap('#discardRound');
  await page.waitForSelector('#leaveRound', { state: 'detached' }).catch(() => {});
  ok('…Yes: Lookup empty, the round\'s hand gone from the visit, no badge', !(await page.$('#leaveRound')) && (await page.locator('.felt .card').count()) === 0
    && !(await entries()).some((e) => e.round === roundId) && (await badge()) === '', JSON.stringify(await entries()));
  await tab('history');
  ok('…Analysis: no pop-up, no round, nothing pending', !(await page.$('#leaveRound')) && !(await page.$('.hround')) && !/pending/i.test(await text('#tab-history')), (await text('#tab-history')).slice(0, 200));
  await tab('lookup');
  await key('you', '10', 'S');
  await tab('chart');
  await page.tap('#discardRound');
  ok('one card, Chart, Discard round: it asks (no side bets settled, so none named)', (await text('#leaveRound [role=alert]')) === 'Discard this round? Its cards are removed from Analysis. This cannot be undone.', await text('#leaveRound [role=alert]'));
  await page.tap('#discardRound');
  await page.waitForSelector('#leaveRound', { state: 'detached' }).catch(() => {});
  ok('…Yes: he stays on Lookup (not the chart, v1.4.115), empty, no badge', !(await page.isHidden('#tab-lookup')) && (await page.isHidden('#tab-chart'))
    && (await badge()) === '' && (await page.locator('.felt .card').count()) === 0);
  await bj();
  await tab('history');
  await page.tap('#discardRound');
  await page.tap('#discardRound');
  await page.waitForSelector('#leaveRound', { state: 'detached' }).catch(() => {});
  ok('the blackjack round, Analysis tapped, Discard round: he stays on Lookup (not Analysis), empty, no badge', !(await page.isHidden('#tab-lookup')) && (await page.isHidden('#tab-history'))
    && (await page.locator('.felt .card').count()) === 0 && (await badge()) === '' && (await entries()).length === 0, JSON.stringify(await entries()));
  await tab('lookup');
  await bj();
  const parkedId = (await entries()).slice(-1)[0].round;
  await tab('history');
  await page.tap('#finishLater');
  ok('parked with I\'ll Do It Later: Pending rounds has Complete round and Discard round', (await page.locator('.draft-item [data-discard]').count()) === 1 && /Complete round ?Discard round/.test(await text('.draft-item')), await text('.draft-item'));
  await page.tap('.draft-item [data-discard]');
  ok('…Discard round asks first, with the side bets\' +£13,950', /^Discard this round\? Its cards and its side-bet results \(\+£13,950\) are removed from Analysis\. This cannot be undone\.$/.test(await text('.draft-item .discard-warn'))
    && (await text('.draft-item [data-discard]')) === 'Yes, discard round', await text('.draft-item .discard-warn'));
  await page.tap('.draft-item [data-discard]');
  ok('…Yes: no Pending rounds, the round gone from the visit and from Analysis, no badge', !(await page.$('.draft-item')) && !(await entries()).some((e) => e.round === parkedId)
    && !(await page.$('.hround')) && (await badge()) === '', await text('#tab-history'));
  await context.close();
}

console.log('\nDISCARD ROUND, SIGNED IN: gone from his account and from another phone');
{
  const { context, page, key, entries, badge } = await card({ signedIn: true, pop: false });
  await key('you', 'A', 'H'); await page.tap('.seg-you'); await key('you', 'K', 'H'); await key('dealer', 'Q', 'H');
  const roundId = (await entries()).slice(-1)[0].round;
  const has = async () => {
    const j = await (await context.request.get('/api/real-sessions')).json();
    return (j.sessions || []).some((s) => (s.lookups || []).some((e) => e.round === roundId));
  };
  let there = false;
  for (let i = 0; i < 20 && !there; i++) { await sleep(500); there = await has(); }
  ok('the blackjack reached his account', there);
  await page.tap('#clearBtn');
  await page.tap('#discardRound');
  ok('…"removed from Analysis and your account"', /removed from Analysis and your account\. This cannot be undone\./.test(await page.innerText('#leaveRound [role=alert]')), await page.innerText('#leaveRound [role=alert]'));
  await page.tap('#discardRound');
  let gone = false;
  for (let i = 0; i < 20 && !gone; i++) { await sleep(500); gone = !(await has()); }
  ok('discarded: gone from his account', gone);
  const other = await card({ signedIn: true, pop: false });
  await other.page.tap('[data-tab="history"]');
  await sleep(1500);
  ok('another phone, signed in: the round is not there, no badge', !(await other.page.evaluate((id) => Object.values(JSON.parse(localStorage['bjfReal.v1'] || '{"sessions":{}}').sessions).some((v) => (v.lookups || []).some((e) => e.round === id)), roundId))
    && (await other.badge()) === '', await other.text('#tab-history'));
  await other.context.close();
  ok('…and this phone: no badge', (await badge()) === '');
  await context.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
