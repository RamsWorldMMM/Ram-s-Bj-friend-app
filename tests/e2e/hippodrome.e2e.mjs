// End-to-end: the Hippodrome card (/hippodrome/) on a phone-sized screen.
// Tap cards, get the play; the chart and side-bet costs; works with no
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
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE, permissions: ['clipboard-read', 'clipboard-write'] });
await context.addInitScript(() => { localStorage.setItem('bjfHippo.roundPop', 'off'); localStorage.setItem('bjfHippo.leaveGuard', 'off'); });   // the round pop-up (v1.4.79) has its own test, in hippofigures
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const api = [];
// A card with its suit (v1.4.62): the card first, then "Which 7?" → its suit.
const KS = async (who, r, st) => {
  if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`);
  await page.click(`#keys [data-${who}="${r}"]`);
  await page.click(`#pickRow [data-pick-suit="${st}"]`);
};
// One keypad (v1.4.41): switch it to his cards or the dealer's when it is not already.
const K = async (who, r) => {
  if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`);
  await page.click(`#keys [data-${who}="${r}"]`);
  if (await page.$('#pickSkip')) await page.click('#pickSkip');      // card first, no suit: the plain card (v1.4.57)
};
page.on('request', (r) => { if (r.url().includes('/api/')) api.push(r.url()); });

console.log('\nHIPPODROME CARD');
await page.goto('/hippodrome');
await page.waitForSelector('#tab-lookup .pad');
ok('/hippodrome opens the card, no sign-in', page.url().endsWith('/hippodrome/') && (await page.title()) === "Hippodrome card — Ram's BJ Friend");
ok('one keypad, on "Your cards" (green), 13 keys drawn as cards', await page.evaluate(() => {
  const t = (sel) => (document.querySelector(sel) || {}).textContent || '';
  return t('.seg-you.on') === 'Your cards' && t('.seg-dealer') === 'Dealer' && !!document.querySelector('#padbox.pb-you')
    && document.querySelectorAll('#keys .cardkey[data-you]').length === 13 && /Georgia/.test(getComputedStyle(document.querySelector('#keys .cardkey')).fontFamily);
}));
await page.click('.seg-dealer');
const padBg = () => page.evaluate(() => getComputedStyle(document.getElementById('padbox')).backgroundColor);
const goldBg = await padBg();
ok('…"Dealer" turns it gold and its keys to the dealer\'s', !!(await page.$('#padbox.pb-dealer')) && (await page.$$('#keys .cardkey[data-dealer]')).length === 13);
await page.click('.seg-you');
ok('…"Your cards" back to green', !!(await page.$('#padbox.pb-you')) && (await padBg()) !== goldBg);
const tap = async (you, dealer) => {
  await page.click('#clearBtn');
  for (const r of you) await K('you', r);
  if (dealer) await K('dealer', dealer);
  return (await page.textContent('#answer')).trim();
};
ok('10, 6 v 10: Hit', /^Hit/.test(await tap(['10', '6'], '10')), await page.textContent('#answer'));
ok('10, 6 v 6: Stand', /^Stand/.test(await tap(['10', '6'], '6')));
ok('A, 7 v 2: Double (the game\'s chart)', /^Double/.test(await tap(['A', '7'], '2')));
ok('Double and Split are simply allowed: no boxes to tick', !(await page.$('#optDouble')) && !(await page.$('#optSplit')));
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
ok('side bets: what each costs, plainly (Pairs £5.79, TriLux £4.41 at the Hippodrome\'s 33 to 1, Super3 £11.07 of every £100)', /about £5\.79 of every £100 you put on Pairs/.test(side)
  && /about £4\.41 of every £100 you put on TriLux/.test(side) && /about £11\.07 of every £100 you put on Super3/.test(side), side.slice(0, 300));
ok('…each bet explained with cards (Perfect pair 7♦ 7♦), and TriLux three of a kind 33 to 1 as the Hippodrome publishes it', /your first two cards are a pair/.test(side) && /same suit: 7♦ 7♦/.test(side)
  && /Three of a kind7♣ 7♥ 7♠33 to 1 \*/.test(side) && /\* As the Hippodrome publishes it \(the practice game pays 30 to 1\)/.test(side) && !/check the felt|30 to 1 \*/.test(side), side.slice(side.indexOf('TriLux'), side.indexOf('TriLux') + 600));
ok('…with the bet panel: Box 1, main wager and three side bets, all £0 at first', !!(await page.$('#betCard'))
  && (await page.$$eval('#betCard .bval', (i) => i.map((x) => x.dataset.bfield + '=' + x.value).join())) === 'main=0,pairs=0,trilux=0,super3=0'
  && (await page.$$eval('#betCard [data-bset="main"]', (b) => b.map((x) => x.textContent).join())) === '£50,£100,£200,£400,£700,£1,500'
  && (await page.$$eval('#betCard [data-bset="pairs"]', (b) => b.map((x) => x.textContent).join())) === '£0,£5,£10,£25,£50,£100,£200,£400');
ok('four tabs, Lookup, Analysis, Chart, Bets: no Rules tab (that was ours, not Ram\'s)', (await page.$$eval('.tabs [data-tab]', (b) => b.map((x) => x.firstChild.textContent).join())) === 'Lookup,Analysis,Chart,Bets'   // the tab's own name (the badge apart, v1.4.112)
  && !(await page.$('#tab-rules')));

await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {}); }
await context.setOffline(true);
await page.reload();
await page.waitForSelector('#tab-lookup .pad', { timeout: 15000 }).catch(() => {});
ok('no network: it still opens and answers', /^Hit/.test(await tap(['10', '6'], '10').catch(() => '')));
await page.click('[data-tab="side"]');
ok('…side-bet costs too (the odds file is kept)', /about £5\.79 of every £100/.test(await page.textContent('#tab-side')));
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
await K('you', '3');                       // the same hand grows: 10, 2, 3
v = await visits();
const last = v[0].lookups[v[0].lookups.length - 1];
ok('a hand that grows updates its own entry (10,2,3 v 4), not a new one', v[0].lookups.length === before + 1 && last.cards.join() === '10,2,3' && last.up === '4', JSON.stringify(last));
await tap(['9', '9'], '7');
v = await visits();
ok('Clear and a new hand: a new entry (9,9 v 7: Stand)', v[0].lookups.length === before + 2 && v[0].lookups[v[0].lookups.length - 1].answer === 'S');
await page.waitForFunction(() => /Saved to today's Hippodrome visit/.test((document.getElementById('savedLine') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
ok('the card says where: "Saved to today\'s Hippodrome visit · … · on this phone"', /Saved to today's Hippodrome visit · \d+ hands · on this phone/.test(await page.textContent('#savedLine')), await page.textContent('#savedLine'));
ok('…and Tonight is a live score: nothing to type, no button', !(await page.$('#savedLine a')) && !(await page.$('#tonightBtn')) && !!(await page.$('#tonight.tonight-live')));

console.log('\nSEVERAL BOXES (up to the seven seats of a table)');
const chip = async (i) => (await page.innerText(`[data-box="${i}"]`)).replace(/\s+/g, ' ').trim();
const ans = async () => (await page.innerText("#answer")).replace(/\s+/g, ' ').trim();
const byBox = (L, b) => L.filter((l) => l.box === b).pop();
ok('one box: just a "+ Add a box" button, on top, above the table', /Add a box/.test(await page.textContent('#addBox')) && !(await page.$('[data-box]'))
  && await page.evaluate(() => document.getElementById('addBox').getBoundingClientRect().bottom <= document.querySelector('.felt').getBoundingClientRect().top));
await page.click('#clearBtn');
await page.click('#addBox');
ok('"+ Add a box": Box 1 and Box 2, Box 2 picked', (await page.$$('[data-box]')).length === 2 && !!(await page.$('[data-box="1"].on')));
ok('…with boxes, the keypad says which box: "Box 2"', (await page.textContent('.seg-you')) === 'Box 2');
const n0 = (await visits())[0].lookups.length;
await page.click('[data-box="0"]');
// The deal as the table deals it (v1.4.76): each box's first card, the dealer's, then each box's second.
await K('you', '10');
ok('the deal: Box 1\'s first card, then the keypad moves on to Box 2', !!(await page.$('[data-box="1"].on')) && (await page.textContent('.seg-you')) === 'Box 2');
await K('you', '9');
ok('…Box 2\'s first card, then to the dealer', !!(await page.$('.seg-dealer.on')));
await page.click('#keys [data-dealer="7"]'); if (await page.$('#pickSkip')) await page.click('#pickSkip');
ok('…the dealer\'s face-up card, then back to Box 1 for its second card', !!(await page.$('.seg-you.on')) && !!(await page.$('[data-box="0"].on')));
await page.click('#keys [data-you="6"]'); if (await page.$('#pickSkip')) await page.click('#pickSkip');
ok('…Box 1\'s second card, then Box 2\'s', !!(await page.$('.seg-you.on')) && !!(await page.$('[data-box="1"].on')));
await page.click('#keys [data-you="9"]'); if (await page.$('#pickSkip')) await page.click('#pickSkip');
ok('one dealer card (7) answers both: Box 1 (10, 6) Hit · Box 2 (9, 9) Stand', /Box 1 Hit 10 6/.test(await chip(0)) && /Box 2 Stand 9 9/.test(await chip(1)), (await chip(0)) + ' | ' + (await chip(1)));
ok('…then back to Box 1, the first to play: "Box 1 Hit"', /^Box 1 Hit Hard 16 v 7/.test(await ans()) && !!(await page.$('.seg-you.on')) && !!(await page.$('[data-box="0"].on')), await ans());
v = await visits();
let L = v[0].lookups;
ok('both saved, each with its box number', L.length === n0 + 2
  && byBox(L, 1).cards.join() === '10,6' && byBox(L, 1).up === '7' && byBox(L, 1).answer === 'H'
  && byBox(L, 2).cards.join() === '9,9' && byBox(L, 2).answer === 'S', JSON.stringify(L.slice(-2)));
await K('you', '3');
L = (await visits())[0].lookups;
ok('Box 1 takes a 3: its own entry updates (10, 6, 3: Stand), no new one', L.length === n0 + 2 && byBox(L, 1).cards.join() === '10,6,3' && byBox(L, 1).answer === 'S'
  && /Box 2 Stand 9 9/.test(await chip(1)), JSON.stringify(L.slice(-2)));
await page.click('#undoBtn');                            // the 3
L = (await visits())[0].lookups;
ok('"Undo" takes back the last tap (Box 1\'s 3): its entry is 10, 6 again', L.length === n0 + 2 && byBox(L, 1).cards.join() === '10,6' && !byBox(L, 1).steps, JSON.stringify(byBox(L, 1)));
// Undo back past the dealer's 7 (Box 2's 9, Box 1's 6, then the 7), the 2 instead, then the second cards again.
await page.click('#undoBtn'); await page.click('#undoBtn'); await page.click('#undoBtn');
await K('dealer', '2');
await K('you', '6'); await K('you', '9');
L = (await visits())[0].lookups;
ok('Undo back to the dealer\'s 7, then 2: both boxes answer again (Box 2 now Split), both entries follow', L.length === n0 + 2
  && /Box 2 Split/.test(await chip(1)) && byBox(L, 2).answer === 'P' && byBox(L, 2).up === '2' && byBox(L, 1).up === '2', JSON.stringify(L.slice(-2)));
await page.click('[data-box="0"]');
await page.click('#clearBox');
ok('"Clear Box 1" empties Box 1 only; Box 2 and the dealer card stay', /Box 1 \? no cards/.test(await chip(0)) && /Box 2 Split 9 9/.test(await chip(1))
  && /^Tap Box 1's cards/.test(await ans()), (await chip(0)) + ' | ' + (await ans()));

console.log('\nTHE DEALER\'S CARDS, ONE AFTER ANOTHER');
const dealerCards = async () => (await page.$$eval('#dealerCards .card', (els) => els.map((e) => e.dataset.c))).join();
const label = async () => (await page.innerText('#dealerLabel')).replace(/\s+/g, ' ').trim();
await page.click('[data-box="1"]');
await K('dealer', '10');
ok('the dealer draws a 10: his cards show 2, 10 (12), the first marked', (await dealerCards()) === '2,10' && /^Dealer · 12$/.test(await label())
  && !!(await page.$('#dealerCards .card.up')), (await dealerCards()) + ' | ' + (await label()));
ok('…the plays still go by his first card (Box 2: Split v 2)', /Box 2 Split 9 9/.test(await chip(1)) && /v 2$/.test(await ans()), await ans());
await K('dealer', '9');
L = (await visits())[0].lookups;
ok('then a 9: 21, "round over"; the hand saved with the dealer\'s cards 2, 10, 9', (await dealerCards()) === '2,10,9' && /Dealer · 21 · round over/.test(await label())
  && byBox(L, 2).dealer.join() === '2,10,9' && byBox(L, 2).up === '2' && L.length === n0 + 2, JSON.stringify(byBox(L, 2)));
await K('dealer', '5');
ok('another dealer card after his 21: nothing starts over by itself; it says to tap Next round', (await dealerCards()) === '2,10,9'
  && /The dealer has finished \(21\)\. Tap Clear all to start the next one\./.test(await page.textContent('#roundNote')), await page.textContent('#roundNote').catch(() => ''));
ok('…no Next round or Run analysis button on the page (v1.4.101): the pop-up has Next round, Clear starts again', !(await page.$('#nextRound')) && !(await page.$('#analyseNow')) && !(await page.$('#roundNote #nextRound2')));
await page.click('#clearBtn');
await K('dealer', '5');
L = (await visits())[0].lookups;
ok('…Next round, then the 5: dealer 5, the boxes empty', (await dealerCards()) === '5' && /Box 1 \? no cards/.test(await chip(0)) && /Box 2 \? no cards/.test(await chip(1)) && !(await page.$('#roundNote')));
ok('…and what the last round saved stays as it was', L.length === n0 + 2 && byBox(L, 2).dealer.join() === '2,10,9');
await page.click('[data-box="0"]');
for (const r of ['10', '7']) await K('you', r);
for (const r of ['6', '4', '10']) await K('dealer', r);
ok('a dealer bust shows as one: 5, 6, 4, 10 → "bust (25)"', /Dealer · bust \(25\) · round over/.test(await label()), await label());
L = (await visits())[0].lookups;
ok('…the new round\'s hand is a new entry (10, 7 v 5: Stand, with the dealer\'s 5, 6, 4, 10)', L.length === n0 + 3 && byBox(L, 1).cards.join() === '10,7'
  && byBox(L, 1).answer === 'S' && byBox(L, 1).dealer.join() === '5,6,4,10', JSON.stringify(byBox(L, 1)));
await page.click('#clearBtn');
ok('"Clear all" empties the dealer too', (await dealerCards()) === '');

// A × on each box button.
while ((await page.$$('[data-box]')).length > 1) await page.click('#removeBox');
await page.click('#addBox'); await page.click('#addBox');                    // three boxes
await page.click('[data-box="1"]'); await K('you', '8'); await page.click('[data-box="1"]'); await K('you', '3');  // Box 2: 8, 3
await page.click('[data-box="2"]'); await K('you', '9'); await page.click('[data-box="2"]'); await K('you', '9');  // Box 3: 9, 9
await page.click('[data-tab="side"]'); await page.click('[data-betbox="2"]'); await page.click('#betCard [data-bset="pairs"][data-v="400"]');
await page.click('[data-tab="lookup"]');
ok('each box button has a ×', (await page.$$('.boxbar .chipx')).length === 3);
await page.click('[data-rmbox="1"]');
ok('× on Box 2: two boxes left; the old Box 3 (9, 9) is now Box 2', (await page.$$('[data-box]')).length === 2 && /Box 2 .*9 9/.test(await chip(1)), (await chip(0)) + ' | ' + (await chip(1)));
ok('…and it keeps its own bets (Pairs £400)', JSON.parse(await page.evaluate(() => localStorage.getItem('bjfHippo.bets')))[1].pairs === 400);
await page.click('#undoBtn');
ok('Undo brings Box 2 (8, 3) back, between them', (await page.$$('[data-box]')).length === 3 && /Box 2 .*8 3/.test(await chip(1)) && /Box 3 .*9 9/.test(await chip(2)), (await chip(1)) + ' | ' + (await chip(2)));
await page.click('[data-rmbox="2"]');                                         // back to two boxes
await page.click('#clearBtn');
for (let i = 0; i < 5; i++) await page.click('#addBox');
ok('up to seven boxes, then no more "+ Box"', (await page.$$('[data-box]')).length === 7 && !(await page.$('#addBox')));
if (process.env.BJF_SHOT) await page.screenshot({ path: process.env.BJF_SHOT, fullPage: true });
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
ok('the phone remembers how many boxes he plays (7 after a reload)', (await page.$$('[data-box]')).length === 7);
for (let i = 0; i < 6; i++) await page.click('#removeBox');
ok('"Remove" takes boxes away, back to one: the plain card again', !(await page.$('[data-box]')) && /Add a box/.test(await page.textContent('#addBox')) && (await page.textContent('#clearBtn')) === 'Clear');
ok('…removing a box keeps what it saved', (await visits())[0].lookups.length === n0 + 3);

console.log('\nWHAT YOU DID: HIT, STAND, DOUBLE, SPLIT');
const lastE = async () => { const X = (await visits())[0].lookups; return X[X.length - 1]; };
const taps = async (you, dealer) => {
  await page.click('#clearBtn');
  for (const r of you) await K('you', r);
  if (dealer) await K('dealer', dealer);
};
await taps(['5', '6'], '5');
ok('the play comes with "What you did", the card\'s own play marked (11 v 5: Double; no Split)', /^Double/.test(await ans())
  && (await page.getAttribute('[data-did="D"]', 'class')).includes('advised') && !!(await page.$('[data-did="P"][disabled]')));
await page.click('[data-did="D"]');
ok('Double: "Doubled · Now tap the one card you got"', /^Doubled Now tap the one card you got/.test(await ans()), await ans());
await K('you', '8');
let e = await lastE();
ok('…the 8: the hand is over, "Doubled · 19 · You played it as the card said."', /^Doubled · 19 You played it as the card said\./.test(await ans()) && !(await page.$('#didRow')), await ans());
ok('…saved: doubled, 5, 6, 8, with the decision (card Double, he doubled)', e.doubled === true && e.cards.join() === '5,6,8' && e.answer === 'D'
  && e.situation === 'Hard 11 v 5' && e.steps.length === 1 && e.steps[0].did === 'D', JSON.stringify(e));
await taps(['10', '6'], '10');
await page.click('[data-did="S"]');
e = await lastE();
ok('Stand on 16 v 10 (the card said Hit): "Stood on 16", and it says so plainly', /^Stood on 16 On Hard 16 v 10 the card said Hit; you stood\./.test(await ans())
  && e.steps[0].answer === 'H' && e.steps[0].did === 'S' && e.answer === 'H', (await ans()) + ' ' + JSON.stringify(e));
await page.click('#undoBtn');
e = await lastE();
ok('Undo takes the Stand back: the play and "What you did" again, the saved decision gone', /^Hit/.test(await ans()) && !!(await page.$('#didRow')) && !e.steps, JSON.stringify(e));
await K('you', '5');
e = await lastE();
ok('a card tapped is a hit: 10, 6, 5 makes "21", saved as a hit as the card said', /^21 You played it as the card said/.test(await ans()) && e.steps[0].did === 'H' && e.cards.join() === '10,6,5', (await ans()) + ' ' + JSON.stringify(e));
await taps(['10', '2'], '2');
await page.click('[data-did="H"]');
ok('Hit: "Now tap the card you got"', /^Hit Now tap the card you got/.test(await ans()), await ans());
await K('you', '4');
ok('…the 4: 16 v 2, the next play (Stand), Double no longer offered', /^Stand Hard 16, 3 cards v 2/.test(await ans()) && !!(await page.$('[data-did="D"][disabled]')), await ans());
await page.click('[data-did="S"]');
e = await lastE();
ok('…stood: both decisions saved (Hit, then Stand), as the card said', e.steps.map((x) => x.did).join() === 'H,S' && /^Stood on 16 You played it as the card said/.test(await ans()), await ans());
await taps(['8', '8'], '6');
ok('8, 8 v 6: Split, and Split can be tapped', /^Split/.test(await ans()) && !(await page.$('[data-did="P"][disabled]')));
await page.click('[data-did="P"]');
ok('Split: two hands on the felt, "Tap Hand 1\'s next card"', /split into 2 hands/.test(await page.innerText('#tab-lookup .felt')) && /^Tap Hand 1's next card/.test(await ans()), await ans());
await K('you', '3');
ok('Hand 1 gets a 3: 8, 3 v 6, Double (allowed after a split)', /^Hand 1 Double/.test(await ans()), await ans());
await page.click('[data-did="D"]');
await K('you', '10');
ok('…doubled, a 10: Hand 1 is over, on to Hand 2', /^Tap Hand 2's next card/.test(await ans()), await ans());
await K('you', '9');
ok('Hand 2 gets a 9: 8, 9 v 6, Stand', /^Hand 2 Stand/.test(await ans()), await ans());
await page.click('[data-did="S"]');
ok('…"All 2 hands done · Hand 1: Doubled · 21 · Hand 2: Stood on 17"', /^All 2 hands done Hand 1: Doubled · 21 · Hand 2: Stood on 17 You played it as the card said/.test(await ans()), await ans());
const L5 = (await visits())[0].lookups.slice(-2);
ok('…saved as two hands of the box: hand 1 (split, then doubled), hand 2 (stood)', L5[0].hand === 1 && L5[0].split && L5[0].doubled
  && L5[0].steps.map((x) => x.did).join() === 'P,D' && L5[0].cards.join() === '8,3,10'
  && L5[1].hand === 2 && L5[1].split && L5[1].steps.map((x) => x.did).join() === 'S' && L5[1].cards.join() === '8,9', JSON.stringify(L5));
await taps(['A', 'A'], '6');
await page.click('[data-did="P"]');
await K('you', '9');
ok('split Aces get one card each: Hand 1 (A, 9) is over at once', /^Tap Hand 2's next card/.test(await ans()), await ans());
await K('you', '5');
ok('…and Hand 2 (A, 5): "Split ace · soft 16"', /Hand 1: Split ace · soft 20 · Hand 2: Split ace · soft 16/.test(await ans()), await ans());
await page.click('.seg-you');
await page.click('#keys [data-you="10"]');
ok('a card for him after both hands are finished: nothing cleared; it says why ("Your hand is finished …")', /split/.test(await page.innerText('#tab-lookup .felt'))
  && /Your hand is finished/.test(await page.textContent('#roundNote')), await page.textContent('#roundNote').catch(() => ''));
await page.click('#clearBtn');
ok('…Next round: one hand again', !/split/.test(await page.innerText('#tab-lookup .felt')) && /^Tap your cards/.test(await ans()), await ans());

console.log('\nTHE CARD FIRST, THEN WHAT HE DID (v1.4.55)');
await taps(['10', '7'], '9');
ok('a greyed button says why: "Double: … · Split: only with a pair" (10, 7 is not a pair)', !!(await page.$('[data-did="P"][disabled]'))
  && /Split: only with a pair/.test(await page.textContent('#didWhy')), await page.textContent('#didWhy').catch(() => ''));
await taps(['5', '6'], '5');
await K('you', '9');                                      // the card first (taken as a hit)…
ok('5, 6 and then the 9 tapped first: Double can still be tapped ("Doubled or split for that card?")', !(await page.$('[data-did="D"][disabled]'))
  && /Doubled or split for that card\? Tap Double or Split/.test(await page.textContent('#didWhy')), await page.textContent('#didWhy').catch(() => ''));
await page.click('[data-did="D"]');                       // …then what it was for
e = await lastE();
ok('…Double: the hand is "Doubled · 20", saved as a double, not a hit', /^Doubled · 20/.test(await ans()) && e.doubled === true && e.steps.length === 1 && e.steps[0].did === 'D'
  && e.steps[0].cards.join() === '5,6' && e.cards.join() === '5,6,9', (await ans()) + ' ' + JSON.stringify(e));
await taps(['8', '8'], '6');
await K('you', '3');
await page.click('[data-did="P"]');
ok('8, 8, then the 3 tapped, then Split: Hand 1 is 8, 3 (Double now), Hand 2 waits with its 8', /^Hand 1 Double/.test(await ans()) && /split into 2 hands/.test(await page.innerText('#tab-lookup .felt')), await ans());
e = (await visits())[0].lookups.slice(-1)[0];
ok('…saved: the pair\'s decision is the split', e.split === true && e.steps[0].did === 'P' && e.steps[0].cards.join() === '8,8' && e.cards.join() === '8,3', JSON.stringify(e));

console.log('\nNOTHING VANISHES (v1.4.56)');
await taps(['10', '6'], '9');
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
ok('a reload (the phone dropping the page) brings the round back: 10, 6 v 9', (await page.$$eval('.felt .seat-you .card', (c) => c.map((x) => x.dataset.c).join())) === '10,6'
  && (await page.$$eval('#dealerCards .card', (c) => c.map((x) => x.dataset.c).join())) === '9', await page.innerText('.felt'));
await page.click('[data-did="S"]');
await K('dealer', '10');                                  // 19: the dealer is done, the round is over
await page.click('.seg-you');
await page.click('#keys [data-you="8"]');                // a card after the round is over…
ok('…a card after the round is over changes nothing; it says to tap Next round (v1.4.66)', /This round is finished\. Tap Clear to start the next one\./.test(await page.textContent('#roundNote'))
  && (await page.$$eval('.felt .seat-you .card', (c) => c.map((x) => x.dataset.c).join())) === '10,6' && (await page.$$eval('#dealerCards .card', (c) => c.map((x) => x.dataset.c).join())) === '9,10',
  await page.textContent('#roundNote').catch(() => ''));
await page.click('.seg-dealer');
ok('…a tap elsewhere clears the message', !(await page.$('#roundNote')));
await page.click('#clearBtn');
ok('Next round (asked for) starts the next one', (await page.$$('.felt .seat-you .card')).length === 0 && !(await page.$('#roundNote')));
await taps(['10', '6'], '10');
await page.click('[data-did="S"]');
ok('after Stand, the keypad is on the Dealer (his cards go there next)', !!(await page.$('.seg-dealer.on')));
await page.click('.seg-you');
await page.click('#keys [data-you="5"]');
ok('a card on his finished hand (stood) does not clear it: it says "Your hand is finished (Stood on 16)"', /Your hand is finished \(Stood on 16\)/.test(await page.textContent('#roundNote'))
  && (await page.$$eval('.felt .seat-you .card', (c) => c.map((x) => x.dataset.c).join())) === '10,6', await page.textContent('#roundNote').catch(() => ''));
await page.click('#undoNote');
ok('…its Undo reopens the hand (the Stand taken back)', /^Hit/.test(await ans()) && !!(await page.$('#didRow')), await ans());
await taps(['10', '6'], '10');
await K('you', '9');
ok('a bust: the keypad goes to the Dealer for his cards (not back to his)', !!(await page.$('.seg-dealer.on')));
await K('dealer', '7');
ok('…so the dealer\'s card goes to the dealer, nothing starts over', (await page.$$eval('#dealerCards .card', (c) => c.map((x) => x.dataset.c).join())) === '10,7'
  && (await page.$$eval('.felt .seat-you .card', (c) => c.map((x) => x.dataset.c).join())) === '10,6,9');
await page.click('#clearBtn');
await taps(['10', '9'], '7');
await page.click('[data-did="S"]');
ok('his hand finished: no Next round or Run analysis on the page (v1.4.101): the pop-up has Next round; the analysis runs by itself', !(await page.$('#nextRound')) && !(await page.$('#analyseNow')));
await K('dealer', '10');
await page.click('#clearBtn');
ok('…Clear: the table is empty for the next round, no note', (await page.$$('.felt .seat-you .card')).length === 0 && (await page.$$('#dealerCards .card')).length === 0
  && !(await page.$('#roundNote')) && !(await page.$('#nextRound')));
await page.click('#undoBtn');
ok('…and Undo brings the finished round back', (await page.$$eval('#dealerCards .card', (c) => c.map((x) => x.dataset.c).join())) === '7,10');
await page.click('#clearBtn');

console.log('\nWON OR LOST, PER HAND AND PER BOX');
const J = (x) => JSON.stringify(x);
await taps(['10', '7'], '9');
await page.click('[data-did="S"]');
ok('stood on 17 v 9: "Add the dealer\'s cards to see won or lost"', /^Stood on 17 You played it as the card said\. Add the dealer's cards to see won or lost/.test(await ans()), await ans());
await K('dealer', '9');
e = await lastE();
ok('the dealer makes 18: "Lost · Stood on 17 · dealer 18", saved as lost 1 bet', /^Lost Stood on 17 · dealer 18/.test(await ans()) && e.result === 'lost' && e.units === -1, (await ans()) + ' ' + J(e));
ok('…the felt says it too', /You · 17 · Lost/.test(await page.innerText('#tab-lookup .felt')));
await taps(['5', '6'], '5');
await page.click('[data-did="D"]');
await K('you', '8');
for (const r of ['10', '7']) await K('dealer', r);
e = await lastE();
ok('doubled 19, the dealer busts (5, 10, 7): "Won 2 bets"', /^Won 2 bets Doubled · 19 · dealer bust \(22\)/.test(await ans()) && e.result === 'won' && e.units === 2, (await ans()) + ' ' + J(e));
await taps(['A', '10'], '6');
e = await lastE();
ok('A, 10 v 6: "Blackjack · won 1½ bets" at once (a 6 cannot make blackjack)', /^Blackjack · won 1½ bets/.test(await ans()) && e.result === 'blackjack' && e.units === 1.5, (await ans()) + ' ' + J(e));
await taps(['A', '10'], '10');
ok('A, 10 v 10: waits for the dealer\'s second card (no main bet set yet: "Result pending", v1.4.110)', /^Blackjack Result pending · Enter the dealer’s second card/.test(await ans()), await ans());
await K('dealer', 'A');
e = await lastE();
ok('…an Ace, the dealer has blackjack too: "Push · your bet back"', /^Push · your bet back/.test(await ans()) && e.result === 'push' && e.units === 0, (await ans()) + ' ' + J(e));
await taps(['5', '6'], 'A');
ok('11 v A: the card says Hit (no hole card)', /^Hit/.test(await ans()), await ans());
await page.click('[data-did="D"]');
await K('you', '9');
await K('dealer', '10');
e = await lastE();
ok('he doubled anyway; the dealer has blackjack: "Lost 2 bets" (full loss), and it says the card said Hit', /^Lost 2 bets Doubled · 20 · dealer blackjack On Hard 11 v A the card said Hit; you doubled\./.test(await ans()) && e.units === -2, (await ans()) + ' ' + J(e));
await taps(['10', '6'], '10');
await K('you', '9');
e = await lastE();
ok('a bust loses at once, before the dealer draws: "Lost · Bust (25)"', /^Lost Bust \(25\)/.test(await ans()) && e.result === 'lost' && e.units === -1, (await ans()) + ' ' + J(e));
await taps(['10', '6'], '10');
await K('dealer', '7');
e = await lastE();
ok('Stand not tapped, the dealer draws to 17: he stood on 16 (the card said Hit), "Lost"', /^Lost Stood on 16 · dealer 17 On Hard 16 v 10 the card said Hit; you stood\./.test(await ans())
  && e.steps.slice(-1)[0].implied === true && e.steps.slice(-1)[0].did === 'S' && e.result === 'lost', (await ans()) + ' ' + J(e));
const before4 = J(await lastE());
await K('you', '4');
ok('the round is over: his next card changes nothing and says to tap Next round; the last hand kept', (await dealerCards()) === '10,7'
  && /This round is finished/.test(await page.textContent('#roundNote')) && J((await visits())[0].lookups.slice(-1)[0]) === before4, await page.textContent('#roundNote').catch(() => ''));
await page.click('#clearBtn');
await page.click('#addBox');
await page.click('[data-box="0"]');
await K('you', '10'); await K('you', '10');            // the deal: Box 1's first, Box 2's first,
await K('dealer', '9');                                // the dealer's,
await K('you', '8'); await K('you', '6');              // Box 1's second, Box 2's second
await page.click('[data-box="1"]');
await K('you', '10');
await K('dealer', '9');
ok('two boxes: "Box 1 Push" and "Box 2 Lost" on their buttons', /Box 1 Push 10 8/.test(await chip(0)) && /Box 2 Lost 10 6 10/.test(await chip(1)), (await chip(0)) + ' | ' + (await chip(1)));
ok('…and the round: "This round: Box 1 push · Box 2 lost · Lost 1 bet"', /This round: Box 1 push · Box 2 lost · Lost 1 bet/.test(await page.innerText('#roundLine')), await page.innerText('#roundLine').catch(() => ''));
await page.click('#removeBox');
await taps(['8', '8'], '6');
await page.click('[data-did="P"]');
await K('you', '3');
await page.click('[data-did="D"]');
await K('you', '10');
await K('you', '9');
await page.click('[data-did="S"]');
for (const r of ['10', '10']) await K('dealer', r);
const L6 = (await visits())[0].lookups.slice(-2);
ok('split, the dealer busts: "Won 3 bets · Hand 1: Doubled · 21, won 2 bets · Hand 2: Stood on 17, won"',
  /^Won 3 bets Hand 1: Doubled · 21, won 2 bets · Hand 2: Stood on 17, won · dealer bust \(26\)/.test(await ans()) && L6[0].units === 2 && L6[1].units === 1, (await ans()) + ' ' + J(L6));
ok('…the round line adds them up: "Box 1 won 3 · Won 3 bets"', /This round: Box 1 won 3 · Won 3 bets/.test(await page.innerText('#roundLine')), await page.innerText('#roundLine').catch(() => ''));
console.log('\nSUITS AND SIDE BETS');
const mine = () => page.evaluate(() => [...document.querySelectorAll('.felt > .seat-you .card')].map((c) => (c.classList.contains('red') ? 'red:' : 'black:') + c.dataset.c).join());
const dealerC = () => page.evaluate(() => [...document.querySelectorAll('#dealerCards .card')].map((c) => (c.classList.contains('red') ? 'red:' : 'black:') + c.dataset.c).join());
const sideT = async () => ((await page.$('#sideLine')) ? (await page.innerText('#sideLine')).replace(/\s+/g, ' ') : '');
const suitT = (st) => page.click(`#suits [data-suit="${st}"]`);
await page.click('#clearBtn');
ok('the suit-first row is hidden (v1.4.62): the card is tapped, then its suit; "Your bets: not set · set them"', !(await page.$('#suits'))
  && /Your bets: not set\s*Set bets/.test(await page.textContent('#sidePlay')));
await page.click('#clearBtn');
await KS('you', '5', 'H'); await KS('you', '5', 'H'); await K('dealer', '6');
ok('…the cards come in their colour (5♥ 5♥), and with no side bets chosen there is no side-bet line', (await mine()) === 'red:5♥,red:5♥' && !(await page.$('#sideLine')), await mine());
await page.click('#changeBets');
await page.click('#betCard [data-bset="pairs"][data-v="200"]');
ok('Pairs £200 set on the Bets tab (quick amount), remembered on the phone', (await page.inputValue('#bet-pairs')) === '200'
  && JSON.parse(await page.evaluate(() => localStorage.getItem('bjfHippo.bets')))[0].pairs === 200);
await page.click('[data-tab="lookup"]');
ok('…the Lookup says so: "Your bets: Pairs £200", with "Change bets" (v1.4.102)', /Your bets: Pairs £200\s*Change bets/.test(await page.textContent('#sidePlay')), await page.textContent('#sidePlay'));
await page.click('#clearBtn');
await KS('you', '5', 'H');
await KS('you', '5', 'H');
await K('dealer', '6');
ok('…only Pairs is shown, at once: 5♥ 5♥, "Pairs £200 · Perfect pair · won £6,000"', /^Pairs £200 Perfect pair · won £6,000$/.test(await sideT()), await sideT());
await page.click('[data-tab="side"]');
await page.click('#betCard [data-bset="super3"][data-v="100"]');
ok('Super3 £100 without TriLux: "Super3 needs a TriLux bet"', /Super3 needs a TriLux bet/.test(await page.textContent('#betWarn')));
await page.click('[data-bstep="trilux"][data-d="5"]');
await page.click('[data-bstep="trilux"][data-d="5"]');
ok('…TriLux + £5 twice: £10, and the warning goes', (await page.inputValue('#bet-trilux')) === '10' && !(await page.$('#betWarn')));
await page.click('#betCard [data-bset="trilux"][data-v="100"]');
await page.fill('#bet-main', '450');
await page.press('#bet-main', 'Enter');
await page.click('#betCard [data-bset="main"][data-v="400"]');
ok('main wager typed (450), then the £400 quick amount: £400', (await page.inputValue('#bet-main')) === '400');
await page.click('[data-tab="lookup"]');
ok('the keypad: 13 card keys, and no suit row above them', (await page.$$('#keys .cardkey')).length === 13 && !(await page.$('#suits')));
await page.click('#clearBtn');
await KS('you', '7', 'D');
ok('the card, then its suit: 7♦ in red, the keys plain again', (await mine()) === 'red:7♦' && !(await page.$('#keys .cardkey.red')), await mine());
await KS('you', '7', 'D');
ok('7♦ 7♦: his cards show their suit, in red', (await mine()) === 'red:7♦,red:7♦', await mine());
ok('…drawn like the practice game\'s cards: rank and suit in the corner, the suit large in the middle', await page.evaluate(() => {
  const c = document.querySelector('.felt > .seat-you .card');
  return c.querySelector('.corner.tl').innerText.replace(/\s+/g, '') === '7♦' && c.querySelector('.center').textContent === '♦' && !!c.querySelector('.corner.br')
    && getComputedStyle(c.querySelector('.corner.tl')).backgroundColor === 'rgba(0, 0, 0, 0)'
    && /Georgia/.test(getComputedStyle(c).fontFamily) && c.getAttribute('aria-label') === '7 of diamonds';
}));
ok('…Pairs: Perfect pair, pays 30 to 1; TriLux and Super3 wait for the dealer\'s suit', /Pairs £200 Perfect pair · won £6,000/.test(await sideT()) && /TriLux, Super3 tap the dealer's suit/.test(await sideT()), await sideT());
await KS('dealer', '7', 'D');
ok('the dealer\'s 7♦: TriLux Three of a kind 33 to 1 (the Hippodrome\'s), Super3 Suited trips 270 to 1', /TriLux £100 Three of a kind · won £3,300(?!\*)/.test(await sideT()) && /Super3 £100 Suited trips · won £27,000/.test(await sideT()) && (await dealerC()) === 'red:7♦', await sideT());
ok('…the play does not care about suits: 7, 7 v 7, Split', /^Split/.test(await ans()), await ans());
e = await lastE();
ok('saved with the suits, the dealer\'s suit and the side bets', e.suits.join() === 'D,D' && e.up_suit === 'D' && e.side.pairs === 'Perfect pair'
  && e.side.trilux === 'Three of a kind' && e.side.super3 === 'Suited trips', J(e));
ok('…the TriLux three of a kind marked as settled at 33 to 1, its £ to match (£6,000 + £3,300 + £27,000)', e.triluxTrips === 33 && e.side_money === 36300, J(e));
await page.click('#clearBtn');
await KS('you', 'K', 'H');
await KS('you', 'Q', 'H');
await KS('dealer', 'A', 'H');
ok('K♥ Q♥ v A♥: a pair of 10s for the play (Stand), but No pair for the side bet', /^Stand Pair of 10s v A/.test(await ans()) && /Pairs £200 lost/.test(await sideT()), (await ans()) + ' | ' + (await sideT()));
ok('…TriLux Mini Royal 100 to 1, Super3 Straight flush 180 to 1', /TriLux £100 Mini Royal · won £10,000/.test(await sideT()) && /Super3 £100 Straight flush · won £18,000/.test(await sideT()), await sideT());
await page.click('#undoBtn');
ok('a wrong suit: Undo takes the A♥ back', (await dealerC()) === '');
await KS('dealer', 'A', 'S');
ok('…A♠ instead: TriLux Straight 10 to 1, Super3 no win', (await dealerC()) === 'black:A♠' && /TriLux £100 Straight · won £1,000/.test(await sideT()) && /Super3 £100 lost/.test(await sideT()), await sideT());
await page.click('#clearBtn');
await KS('you', '8', 'H');
await KS('you', '8', 'S');
ok('8♥ 8♠: Mixed pair, pays 5 to 1', /Pairs £200 Mixed pair · won £1,000/.test(await sideT()) && (await mine()) === 'red:8♥,black:8♠', (await sideT()) + ' ' + (await mine()));
await page.click('#clearBtn');
await KS('you', 'K', 'S');
await KS('you', 'Q', 'S');
await KS('dealer', 'J', 'S');
await page.click('[data-did="S"]');
await K('dealer', '8');
e = await lastE();
ok('with his bets set, a whole hand in pounds: K♠ Q♠ v J♠, stood, dealer 18: "Won £400"', /^Won £400 Stood on 20 · dealer 18/.test(await ans()), await ans());
ok('…and the side bets: Pairs £200 lost, TriLux £100 straight flush won £3,500, Super3 £100 straight flush won £18,000',
  /Pairs £200 lost/.test(await sideT()) && /TriLux £100 Straight flush · won £3,500/.test(await sideT()) && /Super3 £100 Straight flush · won £18,000/.test(await sideT()), await sideT());
ok('…saved with his bets', J(e.bet) === '{"main":400,"pairs":200,"trilux":100,"super3":100}' && e.result === 'won' && e.side.trilux === 'Straight flush', J(e));
await taps(['9', '9'], '5');
ok('no suits tapped: no side-bet line, nothing asked (he may play no side bets)', !(await page.$('#sideLine')) && (await mine()) === 'black:9,black:9');
await taps(['A', 'K'], 'K');
ok('A, K v a K: a 10 card showing, so his blackjack waits for the dealer\'s second card', /^Blackjack Main bet pending · Enter the dealer’s second card/.test(await ans()), await ans());

console.log('\nA CARD TAPPED BEFORE ITS SUIT (v1.4.57: it asks which, before the table)');
const suitsLabel = async () => (await page.innerText('#suits .suits-label')).replace(/\s+/g, ' ');
await page.click('#clearBtn');
await page.click('#keys [data-you="9"]');
ok('the card first: nothing goes on the table yet; the keypad asks "Which 9? Tap its suit"', !(await page.$('.felt .seat-you .card'))
  && /Which 9\? Tap its suit/.test(await page.innerText('#pickRow')) && !(await page.$('#keys')), await page.innerText('#pickRow').catch(() => ''));
ok('…with the four 9s to tap, in their colours (9♠ 9♥ 9♦ 9♣)', (await page.$$eval('#pickRow .pickcard', (b) => b.map((x) => (x.classList.contains('red') ? 'r' : 'b') + x.textContent).join())) === 'b9♠,r9♥,r9♦,b9♣');
await page.click('#pickRow [data-pick-suit="C"]');
ok('…9♣ tapped: 9♣ goes on the table in black, the keys come back', (await mine()) === 'black:9♣' && !!(await page.$('#keys')) && !(await page.$('#pickRow')), await mine());
ok('…and as the table deals, the keypad moves to the Dealer for his face-up card (v1.4.76)', !!(await page.$('.seg-dealer.on')));
await page.click('.seg-you');
await page.click('#keys [data-you="9"]');
await page.click('#pickBack');
ok('"Back" if the wrong number was tapped: the keys again, nothing added', !!(await page.$('#keys')) && (await mine()) === 'black:9♣');
await KS('you', '9', 'H');
ok('the next card the same way: 9, then ♥, is 9♥', (await mine()) === 'black:9♣,red:9♥', await mine());
await page.click('.felt .seat-you .card[data-edit$=":0"]');
ok('a card on the table tapped: "Suit of the 9?" for that card', (await suitsLabel()) === 'Suit of the 9?' && !!(await page.$('.felt .seat-you .card[data-edit$=":0"].editing')));
await suitT('S');
ok('…♠: it is fixed to 9♠', (await mine()) === 'black:9♠,red:9♥', await mine());
await page.click('#undoBtn');
ok('…Undo puts back 9♣', (await mine()) === 'black:9♣,red:9♥', await mine());
await page.click('.seg-dealer'); await page.click('#keys [data-dealer="6"]');
ok('the dealer\'s card first: "Which 6?" too', /Which 6\? Tap its suit/.test(await page.innerText('#pickRow')));
await page.click('#pickRow [data-pick-suit="D"]');
ok('…♦: 6♦ in red', (await dealerC()) === 'red:6♦', await dealerC());
await page.click('.felt .seat-you .card[data-edit$=":1"]');
await page.click('.felt .seat-you .card[data-edit$=":1"]');
ok('a card tapped twice is let go again (and the suit row goes away again)', !(await page.$('.card.editing')) && !(await page.$('#suits')));
e = await lastE();
ok('saved with the suits as fixed (C, H) and the dealer\'s (D)', e.suits.join() === 'C,H' && e.up_suit === 'D', J(e));

console.log('\nALL ON ONE SCREEN (a phone, 390 x 740)');
await page.setViewportSize({ width: 390, height: 740 });
await page.evaluate(() => window.scrollTo(0, 0));
await taps(['10', '6'], '9');
await page.evaluate(() => window.scrollTo(0, 0));
const inView = (sel) => page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }, sel);
ok('the felt, the answer, "What you did" and the whole keypad fit without scrolling', (await inView('.felt')) && (await inView('#answer')) && (await inView('#didRow')) && (await inView('#padbox')),
  J(await page.evaluate(() => ['.felt', '#answer', '#didRow', '#padbox'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().bottom)))));
await page.click('#clearBtn');
await page.click('#addBox');
await page.click('[data-box="0"]');
await KS('you', '7', 'H');                 // the deal as dealt: Box 1, Box 2, the dealer, Box 1, Box 2
await KS('you', '9', 'C');
await KS('dealer', '7', 'H');
await KS('you', '7', 'D');
await KS('you', '9', 'S');
await page.click('[data-box="0"]');
await page.evaluate(() => window.scrollTo(0, 0));
ok('…with two boxes and all three side bets showing too', (await inView('#boxBar')) && (await inView('#answer')) && (await inView('#didRow')) && (await inView('#sideLine')) && (await inView('#padbox')),
  J(await page.evaluate(() => ['#boxBar', '#answer', '#didRow', '#sideLine', '#padbox'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().bottom)))));
await page.click('#removeBox');
await page.setViewportSize({ width: 390, height: 844 });

console.log('\nTONIGHT, ADDED UP BY THE CARD');
const tonightSum = async () => (await page.textContent('#tonightSum')).trim();
const pounds = (t) => (t.startsWith('−') ? -1 : 1) * Number(t.replace(/[^0-9.]/g, ''));
await page.click('[data-tab="side"]');
await page.click('[data-betbox="0"]').catch(() => {});
for (const [k, v2] of [['main', '400'], ['pairs', '0'], ['trilux', '0'], ['super3', '0']]) await page.click(`#betCard [data-bset="${k}"][data-v="${v2}"]`);
await page.click('[data-tab="lookup"]');
await page.click('#clearBtn');
const tBefore = pounds(await tonightSum());
ok('nothing to type: Tonight shows the sum so far, "updates after every hand"', !(await page.$('#tonightAmount')) && /updates after every hand/.test(await page.textContent('#tonight')), await page.textContent('#tonight'));
await taps(['10', '9'], '6');
await page.click('[data-did="S"]');
await K('dealer', '10'); await K('dealer', '7');
ok('a hand won with £400 on it (19, dealer bust): Tonight goes up £400 at once', pounds(await tonightSum()) === tBefore + 400 && /from \d+ hands?/.test(await page.textContent('#tonight')),
  tBefore + ' → ' + (await tonightSum()));
await taps(['10', '6'], '10');
await K('you', '9');
ok('…then one lost (bust): down £400 again', pounds(await tonightSum()) === tBefore, tBefore + ' → ' + (await tonightSum()));
v = await visits();
ok('the visit\'s result is the card\'s tally, marked as the card\'s (for Real sessions and Analyse)', v.length === 1 && v[0].net === pounds(await tonightSum()) && v[0].net_source === 'card',
  J(v.map((x) => [x.net, x.net_source])));
ok('…the hands carry what they made (+£400, −£400)', v[0].lookups.slice(-2).map((x) => x.money).join() === '400,-400', J(v[0].lookups.slice(-2).map((x) => x.money)));
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
ok('after a reload it still shows it', pounds(await tonightSum()) === tBefore, await tonightSum());
console.log('\nHISTORY: EVERY ROUND, CARD BY CARD; COPY FOR CHATGPT');
await page.click('[data-tab="side"]');
for (const [k, v2] of [['main', '400'], ['pairs', '100'], ['trilux', '0'], ['super3', '0']]) await page.click(`#betCard [data-bset="${k}"][data-v="${v2}"]`);
await page.click('[data-tab="lookup"]');
await page.click('#clearBtn');
await KS('you', '10', 'H');
await KS('you', 'K', 'D');
await KS('dealer', '6', 'S');
await page.click('[data-did="H"]');                       // against the card (it says Stand)
await KS('you', '2', 'C');                    // 22: bust
e = await lastE();
ok('each decision is saved priced by the engine (hit 20 v 6: about £1.56 per £1 given away) with his £400 stake', e.steps[0].ev_cost > 1.5 && e.steps[0].ev_cost < 1.6 && e.stake === 400,
  J(e.steps) + ' ' + e.stake);
await page.click('[data-tab="history"]');
await page.waitForSelector('#tab-history .hround');
const hist = async () => (await page.innerText('#tab-history')).replace(/\s+/g, ' ');
const newest = async () => (await page.innerText('#tab-history .hnight[open] .hround[open]')).replace(/\s+/g, ' ');
ok('History: tonight open, the newest round open, with the dealer\'s 6♠', !!(await page.$('#tab-history .hnight[open] .hround[open]')) && /Dealer\s*6\s*♠/i.test(await newest()), await newest());
ok('…his cards with their suits (10♥ K♦ 2♣), bust, "Lost £400", his bets on the box', /10\s*♥\s*K\s*♦\s*2\s*♣/.test(await newest()) && /Bust/.test(await newest()) && /Lost £400/.test(await newest())
  && /£400 · Pairs £100/.test(await newest()), await newest());
ok('…the decision: "✗ Hit → Stand" (he hit where the card said Stand)', /✗ Hit → Stand/.test(await newest()), await newest());
ok('…the side bet: "Pairs £100: No pair −£100"', /Pairs £100: No pair −£100/.test(await newest()), await newest());
ok('…the round\'s money in its heading (−£500)', /−£500/.test(await page.innerText('#tab-history .hnight[open] .hround[open] summary')));
ok('a legend: red and black suits, ✓ and ✗', /♥ ♦ red/.test(await hist()) && /✓ as the card said/.test(await hist()));
await page.click('#copyAll');
await page.waitForFunction(() => /Copied \d+ rounds?/.test(document.getElementById('copyMsg').textContent), null, { timeout: 5000 }).catch(() => {});
let clip = await page.evaluate(() => navigator.clipboard.readText());
const nRounds = (await page.$$('#tab-history .hround')).length;
ok('Copy all: every round, as text for ChatGPT, with the rules first', clip.startsWith("RAM'S BJ FRIEND — HIPPODROME CARD HISTORY") && /Rules: 6 decks/.test(clip)
  && (clip.match(/^Round \d+/gm) || []).length === nRounds && new RegExp('Copied ' + nRounds + ' rounds').test(await page.textContent('#copyMsg')), clip.slice(0, 400));
ok('…each decision with what the card said ("card said Stand, he hit ✗")', /Pair of 10s v 6: card said Stand, he hit ✗/.test(clip), (clip.match(/.*he hit ✗.*/) || [''])[0]);
await page.click('#copyPicked');
ok('Copy ticked with none ticked: it says to tick them first', /Tick the rounds to copy first/.test(await page.textContent('#copyMsg')));
await page.check('#tab-history .hnight[open] .hrow:first-of-type .hpick');
ok('…one ticked: "Copy ticked (1)"', /Copy ticked \(1\)/.test(await page.textContent('#copyPicked')));
await page.click('#copyPicked');
await page.waitForFunction(() => /Copied 1 round/.test(document.getElementById('copyMsg').textContent), null, { timeout: 5000 }).catch(() => {});
clip = await page.evaluate(() => navigator.clipboard.readText());
ok('…copies that round only', (clip.match(/^Round \d+/gm) || []).length === 1 && /10♥ K♦ 2♣/.test(clip), clip.slice(0, 300));
await page.waitForFunction(() => /The analysis engine needs your account/.test((document.getElementById('coachPanel') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
ok('the AI coach, signed out: it needs his account, with "Sign in" right there', /The analysis engine needs your account\. Sign in/.test(await page.textContent('#coachPanel')), await page.textContent('#coachPanel'));
ok('…no sign-in screen popped up by itself after the round', !(await page.$('#signinSheet')));
await page.click('#coachRun');
ok('"Analyse with AI" signed out: the sign-in screen opens on the card (name, password)', !!(await page.$('#signinSheet #siUser')) && !!(await page.$('#signinSheet #siPass')));
await page.fill('#siUser', 'nobody'); await page.fill('#siPass', 'wrong-password');
await page.click('#siGo');
await page.waitForFunction(() => !document.getElementById('siMsg').hidden, null, { timeout: 10000 }).catch(() => {});
ok('…a wrong password says so, and the screen stays', /Invalid username or password/.test(await page.textContent('#siMsg')) && !!(await page.$('#signinSheet')), await page.textContent('#siMsg').catch(() => ''));
await page.click('#siCancel');
ok('…Cancel closes it', !(await page.$('#signinSheet')));
await page.click('[data-tab="lookup"]');

ok('signed out: only his account was tried (saves, his nights, the coach, the sign-in tried), all refused', api.every((u) => /\/api\/(real-sessions|card\/analyses\/latest|card\/practice|login)/.test(u)), api.join(' '));
ok('no page errors', errors.length === 0, errors.join(' | '));

const p2 = await context.newPage();
await p2.goto('/');
await p2.waitForSelector('#hippoLink', { timeout: 15000 });
ok('the practice game links to it, marked BETA', (await p2.getAttribute('#hippoLink', 'href')) === '/hippodrome/' && (await p2.textContent('#hippoLink .live-beta')) === 'BETA');

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
