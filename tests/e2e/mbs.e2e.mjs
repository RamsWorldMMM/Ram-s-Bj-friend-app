// End-to-end: MBS practice (/mbs/), in Chrome on a phone-sized screen.
//
// Signed out, no account: the drill grades a right and a wrong answer and keeps
// the miss; a table round from a known shoe settles to MBS rules (surrender,
// split, double, a dealer blackjack taking only the original bet, Pair and
// Lucky 8); a reload mid-round carries on; the chart and stats show it; it
// reloads with no network once loaded; the practice game links to it.
//
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   node tests/e2e/mbs.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }

const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const posts = [];
page.on('request', (r) => { if (r.url().includes('/api/')) posts.push(r.method() + ' ' + r.url()); });

console.log('\nMBS PRACTICE — the drill');
await page.goto('/mbs');
await page.waitForFunction(() => !!window.BJF_MBS && !!document.querySelector('#tab-drill .actions'), null, { timeout: 15000 });
ok('/mbs opens the page, signed out, no account needed', page.url().endsWith('/mbs/') && await page.title() === "MBS practice — Ram's BJ Friend", page.url());
ok('the page title is marked BETA', (await page.textContent('.top h1 .beta')) === 'BETA');
ok('four tabs: Drill, Table, Chart, Stats', (await page.$$eval('.tabs button', (b) => b.map((x) => x.textContent).join())) === 'Drill,Table,Chart,Stats');

const recNow = () => page.evaluate(() => {
  const h = window.BJF_MBS.drillHand(), M = window.BJFMbs;
  const two = h.cards.length === 2;
  return M.recommend({ cards: h.cards, up: h.up, canDouble: two, canSplit: two && M.samePoints(h.cards[0], h.cards[1]), canSurrender: two && M.upKey(h.up) !== 'A' });
});
const best = async () => (await recNow()).action;
const handKey = () => page.evaluate(() => { const h = window.BJF_MBS.drillHand(); return h.cards.join() + '|' + h.up; });
let a = await best(), k1 = await handKey();
await page.click(`#drillAct${a}`);
await page.waitForSelector('#tab-drill .feedback.good');
ok('a right answer: "✓ Right"', /Right/.test(await page.textContent('#tab-drill .feedback')));
await page.waitForFunction((k) => { const h = window.BJF_MBS.drillHand(); return h.cards.join() + '|' + h.up !== k; }, k1, { timeout: 4000 }).catch(() => {});
ok('…and the next hand comes by itself', (await handKey()) !== k1);
ok('score: 1 of 1', /Right 1 of 1/.test(await page.textContent('#drillScore')), await page.textContent('#drillScore'));

const recW = await recNow();
a = recW.action;
const wrongA = await page.evaluate((a) => ['H', 'S', 'D', 'P', 'R'].find((x) => x !== a && !document.getElementById('drillAct' + x).disabled), a);
await page.click(`#drillAct${wrongA}`);
await page.waitForSelector('#tab-drill .feedback.bad');
const fb = await page.textContent('#tab-drill .feedback');
const names = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split', R: 'Surrender' };
ok('a wrong answer names the card\'s play and says why', fb.includes(names[a]) && (await page.textContent('#tab-drill .fb-why')).trim().length > 10, fb);   // some reasons are short ("9 cannot bust: hit.")
ok('…the right button is marked, and it waits for "Next hand"', !!(await page.$(`#drillAct${a}.is-best`)) && !!(await page.$('#drillNext')));
ok('the miss is on the Missed list', (await page.textContent('[data-drill="missed"] .badge')) === '1');
await page.click('[data-chart-hl]');
await page.waitForSelector('#tab-chart td.hl');
ok('"Show on chart" opens the chart on that cell', (await page.textContent('#tab-chart td.hl')) === recW.letter, await page.textContent('#tab-chart td.hl') + ' v ' + recW.letter);
await page.click('[data-tab="drill"]');
await page.click('[data-drill="missed"]');
const missedSame = await page.evaluate(() => {
  const st = window.BJF_MBS.state().drill, h = window.BJF_MBS.drillHand(), M = window.BJFMbs;
  return Object.keys(st.missed)[0] === M.situationKey(h.cards, h.up);
});
ok('the Missed drill deals that same situation', missedSame);
await page.click('[data-drill="mbs"]');
ok('"MBS differences" drill deals', !!(await page.evaluate(() => window.BJF_MBS.drillHand())));
const toggled = await page.evaluate(() => { const r = document.getElementById('drillActR'), h = window.BJF_MBS.drillHand(); return { up: h.up, disabled: r.disabled }; });
ok('Surrender is off against an Ace and on otherwise', toggled.up.startsWith('A') ? toggled.disabled : !toggled.disabled, JSON.stringify(toggled));

console.log('\nMBS PRACTICE — the table');
await page.click('[data-tab="table"]');
ok('default bets: 2 boxes, Main S$500, Pair S$100, Lucky 8 S$50', (await page.textContent('#bet-boxes')) === '2' && (await page.textContent('#bet-main')) === 'S$500'
  && (await page.textContent('#bet-pair')) === 'S$100' && (await page.textContent('#bet-lucky8')) === 'S$50');
// Box 1: 10,6 v K (surrender). Box 2: 8,8 v K (surrender, but split it: a mistake),
// then 8+3 doubled to 20 and 8+10 stood. The dealer turns an Ace: blackjack.
await page.evaluate(() => window.BJF_MBS.stack(['10S', '8S', 'KD', '6H', '8H', '3C', '9C', '10D', 'AC']));
await page.click('#dealBtn');
await page.waitForSelector('#tblActR');
ok('the dealer shows one card until the boxes have played', (await page.$$('#tab-table .seat.dealer .card')).length === 1);
ok('Pair and Lucky 8 settle on the deal: box 2 Pair +S$1,100, Lucky 8 two 8s +S$250',
  /Pair \+S\$1,100/.test(await page.textContent('#tab-table .box:nth-child(2) .box-side')) && /Two 8s \+S\$250/.test(await page.textContent('#tab-table .box:nth-child(2) .box-side')),
  await page.textContent('#tab-table .box:nth-child(2) .box-side'));
await page.click('#tblActR');
ok('box 1 surrenders: right', /✓ Surrender/.test(await page.textContent('#tab-table .feedback')));
ok('box 2: the split is open, surrender too', !(await page.$eval('#tblActP', (b) => b.disabled)) && !(await page.$eval('#tblActR', (b) => b.disabled)));
await page.click('#tblActP');
ok('splitting 8s v 10 is graded wrong: the card says Surrender', /Card says Surrender/.test(await page.textContent('#tab-table .feedback')), await page.textContent('#tab-table .feedback'));
ok('after the split: no surrender, double open', (await page.$eval('#tblActR', (b) => b.disabled)) && !(await page.$eval('#tblActD', (b) => b.disabled)));
await page.click('#tblActD');
ok('8,3 v 10 doubled after the split: right', /✓ Double/.test(await page.textContent('#tab-table .feedback')));

// Reload in the middle of the round: it carries on where it was.
await page.reload();
await page.waitForSelector('#tblActS');
ok('a reload mid-round comes back to the same hand', (await page.evaluate(() => window.BJF_MBS.state().table.round.boxes[1].hands[1].cards.join())) === '8H,10D');
await page.evaluate(() => window.BJF_MBS.stack(['AC']));
await page.click('#tblActS');
await page.waitForSelector('#dealBtn');
const net = await page.evaluate(() => window.BJF_MBS.state().table.round.net);
ok('dealer blackjack: box 2 loses only its original S$500 (split and doubled), box 1 −S$250', net.main === -750, JSON.stringify(net));
ok('round: main −S$750, Pair +S$1,000, Lucky 8 +S$200, total +S$450', net.pair === 1000 && net.lucky8 === 200 && net.total === 450, JSON.stringify(net));
ok('the page says "This round +S$450"', /This round \+S\$450/.test(await page.textContent('#tab-table .round-result')), await page.textContent('#tab-table .round-result'));
ok('the session line counts it: 3 of 4 right', /right 3 of 4/.test(await page.textContent('#tableScore')), await page.textContent('#tableScore'));

// Bets: steppers keep to the MBS limits; side bets can be turned off.
for (let i = 0; i < 12; i++) await page.click('[data-step="main"][data-dir="1"]');
ok('Main stops at S$1,000', (await page.textContent('#bet-main')) === 'S$1,000');
for (let i = 0; i < 6; i++) await page.click('[data-step="lucky8"][data-dir="-1"]');
ok('Lucky 8 steps down to Off', (await page.textContent('#bet-lucky8')) === 'Off');
await page.click('[data-step="boxes"][data-dir="1"]');
await page.click('#dealBtn');
await page.waitForFunction(() => window.BJF_MBS.state().table.round.boxes.length === 3);
ok('three boxes dealt, no Lucky 8 on them', await page.evaluate(() => window.BJF_MBS.state().table.round.boxes.every((b) => !b.side.lucky8 && b.bet.main === 1000)));
for (let i = 0; i < 30; i++) {
  const done = await page.evaluate(() => window.BJF_MBS.state().table.round.phase !== 'play');
  if (done) break;
  await page.evaluate(() => { const M = window.BJFMbs, r = window.BJF_MBS.state().table.round; window.BJF_MBS.act(M.recommend(M.contextOf(r)).action); });
}
ok('the round plays out', await page.evaluate(() => window.BJF_MBS.state().table.round.phase === 'done'));

console.log('\nMBS PRACTICE — chart, stats, offline');
await page.click('[data-tab="chart"]');
ok('the chart: four tables, A,7 v 2 Stand, 11 v 10 Double, 16 v 9 Surrender', await page.evaluate(() => {
  const t = document.querySelectorAll('#tab-chart table.chart');
  const cell = (ti, row, col) => [...t[ti].rows].find((r) => r.cells[0].textContent === row).cells[col].textContent;
  return t.length === 4 && cell(1, 'A,7', 1) === 'S' && cell(0, '11', 9) === 'D' && cell(0, '16', 8) === 'R' && cell(3, 'A,A', 10) === 'P';
}));
await page.click('[data-tab="stats"]');
const stats = await page.textContent('#tab-stats');
ok('stats: where the mistakes are (Pair of 8s v 10)', /Where you are making mistakes[\s\S]*Pair of 8s v 10: Surrender, you chose split/.test(stats), stats.slice(0, 400));
ok('stats: "Can you raise your side bets?" — do not raise, with the S$ per S$100', /Pair: do not raise it for profit\. Every S\$100 more loses S\$10\.36/.test(stats) && /Lucky 8: do not raise it for profit\. Every S\$100 more loses S\$3\.96/.test(stats));
ok('stats: the table\'s miss is on the drill\'s Missed list too', /Practise missed hands \(\d+\)/.test(stats) && await page.evaluate(() => Object.keys(window.BJF_MBS.state().drill.missed).includes('pair:8:10')));

// Offline: once loaded, it opens with no network.
await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
if (!(await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller)))) { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {}); }
ok('the offline helper is installed for /mbs/ only', await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/mbs/'); return !!r && r.scope.endsWith('/mbs/'); }));
await context.setOffline(true);
await page.reload();
await page.waitForFunction(() => !!window.BJF_MBS, null, { timeout: 15000 }).catch(() => {});
ok('no network: the page still opens, with everything saved', await page.evaluate(() => !!window.BJF_MBS && window.BJF_MBS.state().table.session.rounds === 2));
await page.click('[data-tab="drill"]');
await page.click('[data-drill="mixed"]');
a = await best();
await page.click(`#drillAct${a}`);
ok('…and the drill works offline', !!(await page.$('#tab-drill .feedback.good')));
await context.setOffline(false);
ok('nothing was sent to the server', posts.length === 0, posts.join(' '));
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log('\nTHE PRACTICE GAME LINKS TO IT');
const p2 = await context.newPage();
const errs2 = [];
p2.on('pageerror', (e) => errs2.push(String(e)));
await p2.goto('/');
await p2.waitForSelector('#mbsLink', { state: 'attached', timeout: 15000 });
ok('"MBS practice" in the header goes to /mbs/, hidden for now (v1.4.84)', (await p2.getAttribute('#mbsLink', 'href')) === '/mbs/' && !(await p2.isVisible('#mbsLink')));
ok('…marked BETA, like "Use app live"', (await p2.textContent('#mbsLink .live-beta')) === 'BETA');
const sw2 = await p2.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/')) && (await navigator.serviceWorker.getRegistration('/')).scope.endsWith('/mbs/'));
ok('the practice game is not under the offline helper', !(await p2.evaluate(() => !!navigator.serviceWorker.controller)) && !sw2);
ok('no page errors on the practice game', errs2.length === 0, errs2.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
