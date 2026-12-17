// End-to-end: the feedback switch (§12) and the recorded shoe order (§23b).
//
//  - "Show accuracy: After each round" (the default) holds the header's Accuracy,
//    and the Correct / Mistakes counts, at the round's start until it settles;
//    "After each move" shows them the instant a decision is made, as before.
//  - The first round dealt from a new shoe carries every card of that shoe in
//    dealing order, and the cards actually dealt are the first ones in it.
//
//   export BJF_E2E_STATE=$(mktemp -d)   (any local Worker will do; nothing is stored)
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 &
//   node tests/e2e/stage3.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 412, height: 900 }, baseURL: BASE });
const page = await context.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('/');
await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 15000 });
await page.click('#cloudOfflineBtn');
await page.waitForFunction(() => typeof state !== 'undefined' && !!document.getElementById('bjfFeedbackBar'), null, { timeout: 20000 });
await page.evaluate(() => { document.getElementById('startBankroll').value = '1000000'; window.resetSession(); });

const deal = (boxes) => page.evaluate((n) => {
  if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click();
  document.getElementById('boxCount').value = String(n);
  window.buildWagerCards();
  for (let i = 0; i < n; i++) applyBet(i, { main: 400, pairs: 0, trilux: 0, super: 0 });
  updateExposure();
  document.getElementById('dealBtn').click();
}, boxes);
const waitPlayable = () => page.waitForFunction(() => state.phase !== 'player'
  || (!actionLocked && !document.body.classList.contains('revealing')
      && !!document.querySelector('.action-grid button[data-action]:not([disabled])')), null, { timeout: 10000 });
/** One decision: the chart's play, or a deliberate mistake. */
const decide = (wrong) => page.evaluate((wrong) => {
  const box = state.boxes[state.activeBox], hand = box.hands[state.activeHand];
  const chart = recommendedAction(hand.cards, state.dealer[0], hand);
  const can = (a) => document.querySelector(`.action-grid button[data-action="${a}"]:not([disabled])`);
  let a = wrong ? (chart === 'S' ? 'H' : 'S') : chart;
  if (!can(a)) a = can('S') ? 'S' : 'H';
  can(a).click();
}, wrong);
const finish = async () => {
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => state.phase) === 'complete') return;
    if (await page.evaluate(() => state.phase) === 'player') { await waitPlayable(); if (await page.evaluate(() => state.phase === 'player')) await decide(false); }
    await sleep(200);
  }
};
const shown = () => page.evaluate(() => ({ acc: document.getElementById('accuracyStat').textContent,
  correct: document.getElementById('correctStat').textContent, mistakes: document.getElementById('mistakesStat').textContent,
  decisions: state.decisions, wrong: state.mistakes.length }));

/** Deals until a round is in play on the FIRST box with a second box still to
 *  play, so a mistake can be made while the round goes on. */
async function roundWithRoomForAMistake() {
  for (let i = 0; i < 20; i++) {
    await deal(2);
    await page.waitForFunction(() => state.phase !== 'ready', null, { timeout: 5000 });
    await waitPlayable();
    const ok = await page.evaluate(() => state.phase === 'player' && state.activeBox === 0);
    if (ok) return true;
    await finish();
  }
  return false;
}

console.log('\nFEEDBACK SWITCH — Accuracy after each round (default) or after each move');
ok('the switch is in Round setup, "After each round" chosen', await page.evaluate(() =>
  [...document.querySelectorAll('#bjfFeedbackBar button')].map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join()) === 'After each round:true,After each move:false');
await deal(1); await finish();           // one settled round, so there is an accuracy to show
ok('a round in play, with another box to come', await roundWithRoomForAMistake());
const before = await shown();
await decide(true);
await sleep(600);
const mid = await shown();
ok('a mistake mid-round is graded (the game counts it)', mid.wrong === before.wrong + 1, JSON.stringify({ before, mid }));
ok('…but the header Accuracy and the counts hold until the round settles',
  mid.acc === before.acc && mid.correct === before.correct && mid.mistakes === before.mistakes, JSON.stringify({ before, mid }));
await finish();
await sleep(500);
const after = await shown();
ok('once it settles they show the mistake', after.mistakes === String(after.wrong) && after.acc !== before.acc, JSON.stringify({ before, after }));

await page.$eval('#bjfFeedbackBar button[data-feedback="move"]', (b) => b.click());
ok('"After each move" can be chosen, and is remembered', await page.evaluate(() => localStorage.getItem('bjfFeedbackMode')) === 'move');
ok('a round in play, with another box to come', await roundWithRoomForAMistake());
const b2 = await shown();
await decide(true);
await sleep(600);
const m2 = await shown();
ok('"After each move": the mistake shows at once', m2.mistakes === String(m2.wrong) && m2.mistakes !== b2.mistakes, JSON.stringify({ b2, m2 }));
await finish();

console.log('\nSHOE ORDER — recorded on the first round of each shoe');
await page.$eval('#bjfFeedbackBar button[data-feedback="round"]', (b) => b.click());
await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
await page.evaluate(() => document.getElementById('shuffleBtn').click());
await sleep(300);
await deal(2); await finish();
await deal(1); await finish();
const log = await page.evaluate(() => window.BJF_ROUND_LOG().slice(-2));
const first = log[0], second = log[1];
ok('the first round of the new shoe carries its order: 312 cards, complete',
  first.shoeOrder && first.shoeOrder.count === 312 && first.shoeOrder.complete === true
  && first.shoeOrder.cards.split(' ').length === 312, JSON.stringify(first.shoeOrder && { count: first.shoeOrder.count, complete: first.shoeOrder.complete }));
const SUIT = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
const code = (c) => c.slice(0, -1) + (SUIT[c.slice(-1)] || c.slice(-1));
const dealt = [...first.dealer, ...first.boxes.flatMap((b) => b.hands.flatMap((h) => h.cards))].map(code).sort();
const k = 312 - first.cardsRemaining;
const head = first.shoeOrder.cards.split(' ').slice(0, k).sort();
ok(`the ${k} cards that round dealt are the first ${k} of the order`, JSON.stringify(dealt) === JSON.stringify(head), JSON.stringify({ dealt, head }));
ok('the next round of the same shoe carries none', second && !second.shoeOrder);
ok('the order is in the round record that is synced', await page.evaluate(() => JSON.stringify(window.BJF_ROUND_LOG()).includes('"shoeOrder"')));
ok('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
