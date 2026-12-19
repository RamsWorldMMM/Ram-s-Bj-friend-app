// End-to-end: the Hippodrome card (/hippodrome/) on a phone-sized screen.
// Tap cards, get the play; the chart, side-bet costs and rules; works with no
// network once opened; linked from the practice game. Signed out, sends nothing.
//
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   node tests/e2e/hippodrome.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }
const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const api = [];
page.on('request', (r) => { if (r.url().includes('/api/')) api.push(r.url()); });

console.log('\nHIPPODROME CARD');
await page.goto('/hippodrome');
await page.waitForSelector('#tab-lookup .pad');
ok('/hippodrome opens the card, no sign-in', page.url().endsWith('/hippodrome/') && (await page.title()) === "Hippodrome card — Ram's BJ Friend");
const tap = async (you, dealer) => {
  await page.click('#clearBtn');
  for (const r of you) await page.click(`[data-you="${r}"]`);
  if (dealer) await page.click(`[data-dealer="${dealer}"]`);
  return (await page.textContent('#answer')).trim();
};
ok('10, 6 v 10: Hit', /^Hit/.test(await tap(['10', '6'], '10')), await page.textContent('#answer'));
ok('10, 6 v 6: Stand', /^Stand/.test(await tap(['10', '6'], '6')));
ok('A, 7 v 2: Double (the game\'s chart)', /^Double/.test(await tap(['A', '7'], '2')));
await page.click('#optDouble');
ok('…double not allowed: Stand', /^Stand.*Double is not open: stand/.test((await page.textContent('#answer')).replace(/\s+/g, ' ')));
await page.click('#optDouble');
ok('8, 8 v 9: Split; v A: Hit (no hole card)', /^Split/.test(await tap(['8', '8'], '9')) && /^Hit/.test(await tap(['8', '8'], 'A')));
ok('5, 6 v 10: Hit, not Double (no hole card)', /^Hit/.test(await tap(['5', '6'], '10')));
ok('three cards: A, 2, 5 v 4 is Stand (soft 18, no double)', /^Stand/.test(await tap(['A', '2', '5'], '4')));
ok('the hand is named: "Soft 18, 3 cards v 4"', /Soft 18, 3 cards v 4/.test(await page.textContent('#answer')));

await page.click('[data-tab="chart"]');
ok('chart: four tables, A,7 v 2 = D, 11 v 10 = H', await page.evaluate(() => {
  const t = document.querySelectorAll('#tab-chart table.chart');
  const cell = (ti, row, col) => [...t[ti].rows].find((r) => r.cells[0].textContent === row).cells[col].textContent;
  return t.length === 4 && cell(1, 'A,7', 1) === 'D' && cell(0, '11', 9) === 'H' && cell(3, '8,8', 10) === 'H';
}));
await page.click('[data-tab="side"]');
const side = await page.textContent('#tab-side');
ok('side bets: what each costs per £100 (Pairs £5.79, TriLux £5.99, Super3 £11.07)', /Pairs loses £5\.79/.test(side) && /TriLux loses £5\.99/.test(side) && /Super3 loses £11\.07/.test(side), side.slice(0, 300));
ok('…and the 33 vs 30 to 1 TriLux question is flagged', /33 to 1.*30 to 1.*Check the felt/.test(side));
await page.click('[data-tab="rules"]');
ok('rules: what to check at the table, phone included', /Your phone/.test(await page.textContent('#tab-rules')));

await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {}); }
await context.setOffline(true);
await page.reload();
await page.waitForSelector('#tab-lookup .pad', { timeout: 15000 }).catch(() => {});
ok('no network: it still opens and answers', /^Hit/.test(await tap(['10', '6'], '10').catch(() => '')));
await page.click('[data-tab="side"]');
ok('…side-bet costs too (the odds file is kept)', /Pairs loses £5\.79/.test(await page.textContent('#tab-side')));
await context.setOffline(false);

console.log('\nEVERY LOOK-UP SAVED TO TODAY\'S VISIT (signed out here)');
const visits = () => page.evaluate(() => {
  const D = JSON.parse(localStorage.getItem('bjfReal.v1') || 'null');
  return D ? Object.values(D.sessions).filter((s) => s.casino === 'hippodrome') : [];
});
await page.click('[data-tab="lookup"]');
let v = await visits();
const before = v.length ? v[0].lookups.length : 0;
ok('one Hippodrome visit for today, holding the look-ups so far', v.length === 1 && before >= 8, JSON.stringify(v.map((x) => [x.played_on, (x.lookups || []).length])));
await tap(['10', '2'], '4');
await page.click('[data-you="3"]');                       // the same hand grows: 10, 2, 3
v = await visits();
const last = v[0].lookups[v[0].lookups.length - 1];
ok('a hand that grows updates its own entry (10,2,3 v 4), not a new one', v[0].lookups.length === before + 1 && last.cards.join() === '10,2,3' && last.up === '4', JSON.stringify(last));
await tap(['9', '9'], '7');
v = await visits();
ok('Clear and a new hand: a new entry (9,9 v 7: Stand)', v[0].lookups.length === before + 2 && v[0].lookups[v[0].lookups.length - 1].answer === 'S');
await page.waitForFunction(() => /Saved to today's Hippodrome visit/.test((document.getElementById('savedLine') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
ok('the card says where: "Saved to today\'s Hippodrome visit · … · on this phone"', /Saved to today's Hippodrome visit · \d+ hands · on this phone/.test(await page.textContent('#savedLine')), await page.textContent('#savedLine'));
ok('…with a link to add the result', (await page.getAttribute('#savedLine a', 'href')) === '/real/');

console.log('\nSEVERAL BOXES (up to the seven seats of a table)');
const chip = async (i) => (await page.innerText(`[data-box="${i}"]`)).replace(/\s+/g, ' ').trim();
const ans = async () => (await page.innerText("#answer")).replace(/\s+/g, ' ').trim();
const byBox = (L, b) => L.filter((l) => l.box === b).pop();
ok('one box: just a "+ Add a box" button, no box buttons', /Add a box/.test(await page.textContent('#addBox')) && !(await page.$('[data-box]')));
await page.click('#clearBtn');
await page.click('#addBox');
ok('"+ Add a box": Box 1 and Box 2, Box 2 picked', (await page.$$('[data-box]')).length === 2 && !!(await page.$('[data-box="1"].on')));
const n0 = (await visits())[0].lookups.length;
await page.click('[data-box="0"]');
for (const r of ['10', '6']) await page.click(`[data-you="${r}"]`);
ok('Box 1 stays picked after its two cards (never moves on by itself)', !!(await page.$('[data-box="0"].on')));
await page.click('[data-box="1"]');
for (const r of ['9', '9']) await page.click(`[data-you="${r}"]`);
await page.click('[data-dealer="7"]');
ok('one dealer card (7) answers both: Box 1 (10, 6) Hit · Box 2 (9, 9) Stand', /Box 1 Hit 10 6/.test(await chip(0)) && /Box 2 Stand 9 9/.test(await chip(1)), (await chip(0)) + ' | ' + (await chip(1)));
ok('…the big answer is the box picked: "Box 2 Stand"', /^Box 2 Stand Pair of 9s v 7/.test(await ans()), await ans());
v = await visits();
let L = v[0].lookups;
ok('both saved, each with its box number', L.length === n0 + 2
  && byBox(L, 1).cards.join() === '10,6' && byBox(L, 1).up === '7' && byBox(L, 1).answer === 'H'
  && byBox(L, 2).cards.join() === '9,9' && byBox(L, 2).answer === 'S', JSON.stringify(L.slice(-2)));
await page.click('[data-box="0"]');
await page.click('[data-you="3"]');
L = (await visits())[0].lookups;
ok('Box 1 takes a 3: its own entry updates (10, 6, 3: Stand), no new one', L.length === n0 + 2 && byBox(L, 1).cards.join() === '10,6,3' && byBox(L, 1).answer === 'S'
  && /Box 2 Stand 9 9/.test(await chip(1)), JSON.stringify(L.slice(-2)));
await page.click('#undoDealer');
await page.click('[data-dealer="2"]');
L = (await visits())[0].lookups;
ok('"Undo dealer card", then 2: both boxes answer again (Box 2 now Split), both entries follow', L.length === n0 + 2
  && /Box 2 Split/.test(await chip(1)) && byBox(L, 2).answer === 'P' && byBox(L, 2).up === '2' && byBox(L, 1).up === '2', JSON.stringify(L.slice(-2)));
await page.click('#clearBox');
ok('"Clear Box 1" empties Box 1 only; Box 2 and the dealer card stay', /Box 1 \? no cards/.test(await chip(0)) && /Box 2 Split 9 9/.test(await chip(1))
  && /^Tap Box 1's cards/.test(await ans()), (await chip(0)) + ' | ' + (await ans()));

console.log('\nTHE DEALER\'S CARDS, ONE AFTER ANOTHER');
const dealerCards = async () => (await page.$$eval('#dealerCards .card', (els) => els.map((e) => e.textContent))).join();
const label = async () => (await page.innerText('#dealerLabel')).replace(/\s+/g, ' ').trim();
await page.click('[data-box="1"]');
await page.click('[data-dealer="10"]');
ok('the dealer draws a 10: his cards show 2, 10 (12), the first marked', (await dealerCards()) === '2,10' && /Dealer · 12 · the plays go by his first card/.test(await label())
  && !!(await page.$('#dealerCards .card.up')), (await dealerCards()) + ' | ' + (await label()));
ok('…the plays still go by his first card (Box 2: Split v 2)', /Box 2 Split 9 9/.test(await chip(1)) && /v 2$/.test(await ans()), await ans());
await page.click('[data-dealer="9"]');
L = (await visits())[0].lookups;
ok('then a 9: 21, "round over"; the hand saved with the dealer\'s cards 2, 10, 9', (await dealerCards()) === '2,10,9' && /Dealer · 21 · round over/.test(await label())
  && byBox(L, 2).dealer.join() === '2,10,9' && byBox(L, 2).up === '2' && L.length === n0 + 2, JSON.stringify(byBox(L, 2)));
await page.click('[data-dealer="5"]');
L = (await visits())[0].lookups;
ok('his next card after that starts the next round: dealer 5, the boxes empty', (await dealerCards()) === '5' && /Box 1 \? no cards/.test(await chip(0)) && /Box 2 \? no cards/.test(await chip(1)));
ok('…and what the last round saved stays as it was', L.length === n0 + 2 && byBox(L, 2).dealer.join() === '2,10,9');
await page.click('[data-box="0"]');
for (const r of ['10', '7']) await page.click(`[data-you="${r}"]`);
for (const r of ['6', '4', '10']) await page.click(`[data-dealer="${r}"]`);
ok('a dealer bust shows as one: 5, 6, 4, 10 → "bust (25)"', /Dealer · bust \(25\) · round over/.test(await label()), await label());
L = (await visits())[0].lookups;
ok('…the new round\'s hand is a new entry (10, 7 v 5: Stand, with the dealer\'s 5, 6, 4, 10)', L.length === n0 + 3 && byBox(L, 1).cards.join() === '10,7'
  && byBox(L, 1).answer === 'S' && byBox(L, 1).dealer.join() === '5,6,4,10', JSON.stringify(byBox(L, 1)));
await page.click('#clearBtn');
ok('"Clear all" empties the dealer too', (await dealerCards()) === '' && !(await page.$('#undoDealer')));

for (let i = 0; i < 5; i++) await page.click('#addBox');
ok('up to seven boxes, then no more "+ Box"', (await page.$$('[data-box]')).length === 7 && !(await page.$('#addBox')));
if (process.env.BJF_SHOT) await page.screenshot({ path: process.env.BJF_SHOT, fullPage: true });
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
ok('the phone remembers how many boxes he plays (7 after a reload)', (await page.$$('[data-box]')).length === 7);
for (let i = 0; i < 6; i++) await page.click('#removeBox');
ok('"Remove" takes boxes away, back to one: the plain card again', !(await page.$('[data-box]')) && /Add a box/.test(await page.textContent('#addBox')) && (await page.textContent('#clearBtn')) === 'Clear');
ok('…removing a box keeps what it saved', (await visits())[0].lookups.length === n0 + 3);
ok('signed out: only the save to his account was tried (refused), nothing else', api.every((u) => /\/api\/real-sessions\//.test(u)), api.join(' '));
ok('no page errors', errors.length === 0, errors.join(' | '));

const p2 = await context.newPage();
await p2.goto('/');
await p2.waitForSelector('#hippoLink', { timeout: 15000 });
ok('the practice game links to it, marked BETA', (await p2.getAttribute('#hippoLink', 'href')) === '/hippodrome/' && (await p2.textContent('#hippoLink .live-beta')) === 'BETA');

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
