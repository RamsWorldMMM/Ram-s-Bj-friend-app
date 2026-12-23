// End-to-end (v1.4.69): the Hippodrome card's card check, the figures History
// shows (what a profit rests on, the dealer's up-cards) and table mode.
// Signed out: everything here works on the phone alone.
//
//   npx wrangler dev --local --persist-to "$(mktemp -d)" --port 8787 &
//   node tests/e2e/hippofigures.e2e.mjs
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.error('playwright-core is not installed: npm i --no-save playwright-core@1.48.2'); process.exit(2); }
const BASE = process.env.BJF_E2E_BASE || 'http://127.0.0.1:8787';
const CHROME = process.env.BJF_E2E_CHROME || '/usr/bin/google-chrome';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };
const J = (x) => JSON.stringify(x);

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE, permissions: ['clipboard-read', 'clipboard-write'] });
await context.addInitScript(() => localStorage.setItem('bjfHippo.roundPop', 'off'));   // the round pop-up (v1.4.79) has its own test, in hippofigures
// The screen wake lock, watched: how often it is asked for and let go.
await context.addInitScript(() => {
  window.__wake = { asked: 0, released: 0, held: null };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
    request(type) {
      window.__wake.asked += 1;
      const ls = [];
      const lock = { type, released: false, addEventListener: (n, f) => { if (n === 'release') ls.push(f); },
        release() { if (!lock.released) { lock.released = true; window.__wake.released += 1; ls.forEach((f) => f()); } return Promise.resolve(); } };
      window.__wake.held = lock;
      return Promise.resolve(lock);
    },
  } });
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

const KS = async (who, r, st) => {
  if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`);
  await page.click(`#keys [data-${who}="${r}"]`);
  await page.click(`#pickRow [data-pick-suit="${st}"]`);
};
const K = async (who, r) => {
  if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`);
  await page.click(`#keys [data-${who}="${r}"]`);
  if (await page.$('#pickSkip')) await page.click('#pickSkip');
};
const text = async (sel) => ((await page.textContent(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();

await page.goto('/hippodrome/');
await page.waitForSelector('#tab-lookup .pad');

console.log('\nTABLE MODE');
const visibleControls = () => page.evaluate(() => [...document.querySelectorAll('button, a, input')]
  .filter((x) => x.offsetParent !== null).map((x) => x.id || x.dataset.you || x.dataset.dealer || x.dataset.tab || x.textContent.trim().slice(0, 12)).sort().join('|'));
await KS('you', '10', 'S'); await KS('you', '6', 'H'); await KS('dealer', '10', 'D');
const normalControls = await visibleControls();
const bigNormal = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#answer .answer-big')).fontSize));
ok('a "Table mode" button in the top bar, off at first', (await text('#tableMode')) === 'Table mode' && (await page.getAttribute('#tableMode', 'aria-pressed')) === 'false'
  && !(await page.evaluate(() => document.body.classList.contains('table'))));
await page.click('#tableMode');
await page.waitForFunction(() => /awake/.test(document.getElementById('tableMode').textContent), null, { timeout: 3000 }).catch(() => {});
ok('tapped: the screen goes dark, the button says "Table mode ON · awake"', await page.evaluate(() => {
  const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
  return document.body.classList.contains('table') && bg.every((c) => c < 30);
}) && /Table mode ON · awake/.test(await text('#tableMode')) && (await page.getAttribute('#tableMode', 'aria-pressed')) === 'true', await text('#tableMode'));
ok('…the phone is asked to keep the screen on (once)', (await page.evaluate(() => window.__wake.asked)) === 1);
const bigTable = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#answer .answer-big')).fontSize));
ok('…the answer is bigger (' + bigNormal + 'px → ' + bigTable + 'px)', bigTable >= 44 && bigTable > bigNormal, bigNormal + ' → ' + bigTable);
ok('…and nothing is hidden: the same controls as before', (await visibleControls()) === normalControls);
ok('…the browser bar goes dark too (theme colour)', (await page.getAttribute('meta[name="theme-color"]', 'content')) === '#03120B');
ok('…the answer still reads "Hit" on a dark colour, light text', await page.evaluate(() => {
  const a = document.getElementById('answer'), c = getComputedStyle(a).color.match(/\d+/g).map(Number), bg = getComputedStyle(a).backgroundColor.match(/\d+/g).map(Number);
  return /^Hit/.test(a.textContent) && c[0] > 200 && bg.every((x) => x < 100);
}));
await page.setViewportSize({ width: 390, height: 740 });
await page.evaluate(() => window.scrollTo(0, 0));
const inView = (sel) => page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }, sel);
ok('…still one screen on a phone (390 × 740): felt, answer, what you did, keypad', (await inView('.felt')) && (await inView('#answer')) && (await inView('#didRow')) && (await inView('#padbox')),
  J(await page.evaluate(() => ['.felt', '#answer', '#didRow', '#padbox'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().bottom)))));
await page.setViewportSize({ width: 390, height: 844 });
// The phone lets go of the screen (he switched apps); coming back asks again.
await page.evaluate(() => { window.__wake.held.release(); document.dispatchEvent(new Event('visibilitychange')); });
await page.waitForFunction(() => window.__wake.asked === 2, null, { timeout: 3000 }).catch(() => {});
ok('back on the card after the phone let go: it asks again', (await page.evaluate(() => window.__wake.asked)) === 2);
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
await page.waitForFunction(() => window.__wake && window.__wake.asked === 1, null, { timeout: 3000 }).catch(() => {});
ok('a reload mid-round saves the hand once, not twice (the round kept with its saved id)', await page.evaluate(() => {
  const D = JSON.parse(localStorage.getItem('bjfReal.v1'));
  return Object.values(D.sessions).reduce((n, v) => n + (v.lookups || []).length, 0) === 1;
}));
ok('remembered after a reload: still on, screen kept on again', await page.evaluate(() => document.body.classList.contains('table') && window.__wake.asked === 1));
// A round kept on his phone before v1.4.69 may have lost the hand's saved id: still saved once.
await page.evaluate(() => {
  const r = JSON.parse(localStorage.getItem('bjfHippo.round'));
  r.boxes.forEach((b) => b.hands.forEach((h) => { h.lookId = null; h.saved = ''; }));
  localStorage.setItem('bjfHippo.round', JSON.stringify(r));
});
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
ok('…and a round kept without the saved id (before this version): matched, not saved again', await page.evaluate(() => {
  const D = JSON.parse(localStorage.getItem('bjfReal.v1'));
  return Object.values(D.sessions).reduce((n, v) => n + (v.lookups || []).length, 0) === 1;
}));
await page.click('#tableMode');
ok('tapped again: the normal screen, and the screen may sleep again', !(await page.evaluate(() => document.body.classList.contains('table')))
  && (await page.evaluate(() => window.__wake.released)) === 1 && (await text('#tableMode')) === 'Table mode');
await page.click('#tableMode');      // on for the rest: everything below also works in table mode
await page.click('[data-tab="chart"]');
ok('table mode, the chart: its letters readable on their coloured cells (v1.4.95)', await page.evaluate(() => {
  const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  return [...document.querySelectorAll('#tab-chart td[class^="c-"]')].every((td) => {
    const a = lum(getComputedStyle(td).color), b = lum(getComputedStyle(td).backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5;
  });
}));
await page.click('[data-tab="lookup"]');
await page.click('#clearBtn');

console.log('\nSIDE BETS: TYPED, IN £5s (v1.4.71)');
await page.click('[data-tab="side"]');
const bv = () => page.inputValue('#bet-pairs');
await page.fill('#bet-pairs', '35'); await page.press('#bet-pairs', 'Enter'); await page.click('.brow .bl');
ok('Pairs typed: £35 kept', (await bv()) === '35', await bv());
await page.click('[data-bstep="pairs"][data-d="5"]');
ok('…+ makes it £40 (steps of £5)', (await bv()) === '40', await bv());
await page.click('[data-bstep="pairs"][data-d="-5"]'); await page.click('[data-bstep="pairs"][data-d="-5"]');
ok('…− twice: £30', (await bv()) === '30', await bv());
await page.fill('#bet-pairs', '37'); await page.press('#bet-pairs', 'Enter'); await page.click('.brow .bl');
ok('…£37 typed becomes £35 (side bets go in £5s)', (await bv()) === '35', await bv());
await page.fill('#bet-pairs', '2'); await page.press('#bet-pairs', 'Enter'); await page.click('.brow .bl');
ok('…£2 typed becomes £5 (side bets start at £5)', (await bv()) === '5', await bv());
ok('side chips £0 to £400: £0, £5, £10, £25, £50, £100, £200, £400', (await page.$$eval('#betCard [data-bset="trilux"]', (b) => b.map((x) => x.textContent).join())) === '£0,£5,£10,£25,£50,£100,£200,£400');
ok('main chips from £50: £50, £100, £200, £400, £700, £1,500', (await page.$$eval('#betCard [data-bset="main"]', (b) => b.map((x) => x.textContent).join())) === '£50,£100,£200,£400,£700,£1,500');
await page.fill('#bet-main', '30'); await page.press('#bet-main', 'Enter'); await page.click('.brow .bl');
ok('…main £30 typed becomes £50 (the least)', (await page.inputValue('#bet-main')) === '50', await page.inputValue('#bet-main'));
await page.click('[data-bstep="main"][data-d="50"]');
ok('…+ on the main: £100 (steps of £50)', (await page.inputValue('#bet-main')) === '100', await page.inputValue('#bet-main'));
await page.click('#betCard [data-bset="main"][data-v="400"]');
await page.click('[data-tab="lookup"]');
console.log('\nTHE CARD CHECK: NO MORE OF A CARD THAN SIX DECKS HOLD');
await page.click('[data-tab="side"]');
for (const [k, v] of [['main', '400'], ['pairs', '0'], ['trilux', '0'], ['super3', '0']]) await page.click(`#betCard [data-bset="${k}"][data-v="${v}"]`);
await page.click('[data-tab="lookup"]');
await KS('you', '5', 'D'); await KS('you', '5', 'D'); await KS('dealer', '5', 'D');
await KS('you', '5', 'D'); await KS('you', '5', 'D'); await KS('you', '5', 'D');
ok('six 5♦ in a round: nothing said', !(await page.$('#cardCheck')), await text('#cardCheck'));
await KS('dealer', '5', 'D');
ok('a seventh: "5♦ ×7 in this round? Six decks have only 6 of each card"', /5♦ ×7 in this round\? Six decks have only 6 of each card/.test(await text('#cardCheck')), await text('#cardCheck'));
ok('…how to put it right, and that the round is left out until then', /Tap the wrong card to fix its suit, or Undo\. Until then this round is left out of the figures/.test(await text('#cardCheck')));
ok('…the seven are marked on the felt', (await page.$$('.felt .card.bad')).length === 7, String((await page.$$('.felt .card.bad')).length));
await page.click('[data-edit="dealer:1"]');
await page.click('#suits [data-suit="S"]');
ok('the dealer\'s 5 made a 5♠: the warning goes', !(await page.$('#cardCheck')) && (await page.$$('.felt .card.bad')).length === 0);
await page.click('[data-edit="dealer:1"]');
await page.click('#suits [data-suit="D"]');
ok('…back to 5♦: it is back', !!(await page.$('#cardCheck')));
ok('This session: the round is left out ("1 round left out: impossible cards"), £0', /1 round left out: impossible cards/.test(await text('#tonight')) && (await text('#tonightSum')) === '£0',
  await text('#tonight'));
await page.click('#clearBtn');

console.log('\nROUNDS THAT CAN BE');
// 16 v 10 stood (the card says Hit), lost £400.
await K('you', '10'); await K('you', '6'); await K('dealer', '10');
await page.click('[data-did="S"]');
await K('dealer', '7');
await page.click('#clearBtn');
// 20 v 5, the dealer busts: won £400.
await K('you', '10'); await K('you', '10'); await K('dealer', '5');
await K('dealer', '10'); await K('dealer', '10');
await page.click('#clearBtn');
// A blackjack v 9: +£600.
await K('you', 'A'); await K('you', 'K'); await K('dealer', '9');
await K('dealer', '8');
ok('This session: +£600 from 3 hands, the impossible round left out', (await text('#tonightSum')) === '+£600' && /1 round left out: impossible cards · from 3 hands/.test(await text('#tonight')),
  await text('#tonight'));

console.log('\nHISTORY: CHECKED BY THE APP');
await page.click('[data-tab="history"]');
await page.waitForSelector('#figs');
const rows = async (sel) => page.$$eval(sel + ' tr', (t) => t.map((r) => [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' | ')));
const money = await rows('#figMoney');
ok('"Checked by the app": result +£600', money.some((r) => /^Result \| \+£600$/.test(r)), J(money));
ok('…main bets only +£600, side bets only £0', money.some((r) => /^Main bets only.* \| \+£600$/.test(r)) && money.some((r) => /^Side bets only \| £0$/.test(r)), J(money));
ok('…without the biggest win (the blackjack, +£600): £0', money.some((r) => /^Without the biggest win.* \| £0$/.test(r)) && /biggest win: \+£600 at \d\d:\d\d:\d\d/.test(await text('#figs')), J(money));
const ups = await rows('#figUp');
// v 10: the 16 he stood on, and the 10, 6 of the table-mode check (no result): 2 hands, the reload did not save it twice.
ok('by the dealer\'s up-card: 5, 9, 10 (the left-out round not counted)', ups.length === 4 && /^5 \| 1 \| 1–0 \| \+£400/.test(ups[1]) && /^9 \| 1 \| 1–0 \| \+£600/.test(ups[2])
  && /^10 \| 2 \| 0–1 \| −£400/.test(ups[3]), J(ups));
ok('…v 10: the 16 he stood on, off the card, with what it gave up', /−£\d+(\.\d\d)? ?1 off the card$/.test(ups[3]), ups[3]);
ok('…and v 5, v 9 no mistakes', /none$/.test(ups[1]) && /none$/.test(ups[2]));
ok('the left-out round is said below: "5♦ ×7"', /1 round left out of these figures: the cards entered can't be in a six-deck shoe \(5♦ ×7\)/.test(await text('#figs')), await text('#figs'));
ok('in the list: the round marked ⚠, open, what is wrong, its £ struck through', await page.evaluate(() => {
  const v = document.querySelector('.hrow.void');
  return !!v && v.querySelector('details').open && /5♦ ×7: a six-deck shoe has only 6 of each card\. A mis-tap/.test(v.textContent)
    && getComputedStyle(v.querySelector('.hround-net')).textDecorationLine === 'line-through';
}));
ok('…the session says "⚠ 1 left out"', /5 rounds · ⚠ 1 left out/.test(await text('.hnight-head')), await text('.hnight-head'));
await page.click('#copyAll');
await page.waitForFunction(() => /Copied \d+ rounds?/.test(document.getElementById('copyMsg').textContent), null, { timeout: 5000 }).catch(() => {});
const clip = await page.evaluate(() => navigator.clipboard.readText());
ok('Copy for ChatGPT: the round says it is left out, and why', /LEFT OUT OF THE FIGURES: 5♦ ×7 cannot be in 6 decks \(a mis-tap\)/.test(clip)
  && /on the card: \+£600 from 3 hands — 1 round left out \(impossible cards\)/.test(clip), clip.slice(0, 600));
ok('the History tab reads in table mode too (dark)', await page.evaluate(() => {
  const bg = getComputedStyle(document.getElementById('figs')).backgroundColor.match(/\d+/g).map(Number);
  return document.body.classList.contains('table') && bg.every((x) => x < 40);
}));
console.log('\nTHE BET ADVISOR ON BETS (v1.4.74)');
await page.click('[data-tab="side"]');
for (const [k, v] of [['main', '400'], ['pairs', '100'], ['trilux', '0'], ['super3', '0']]) await page.click(`#betCard [data-bset="${k}"][data-v="${v}"]`);
const adv = async () => (await text('#betAdvisor'));
const sumLine = async () => (await page.innerText('#advSum')).replace(/\s+/g, ' ').trim();
ok('folded to one line at first (v1.4.81): the call and each bet\'s advice, "why ▾"', !(await page.$eval('#betAdvisor', (d) => d.open))
  && /Keep playing Main £400 Maintain Pairs £100 Reduce to £45 why ▾$/.test(await sumLine()) && !(await page.isVisible('#advSim')), await sumLine());
await page.evaluate(() => window.scrollTo(0, 0));
await page.click('#advSum .adv-more');
await page.waitForFunction(() => /less/.test((document.querySelector('#advSum .adv-more') || {}).textContent || ''), null, { timeout: 3000 }).catch(() => {});   // the toggle event comes a moment later
ok('…tapped: open, with the reasons, the simulation and your cards ("less ▴")', (await page.$eval('#betAdvisor', (d) => d.open)) && (await page.isVisible('#advSim')) && /less ▴$/.test(await sumLine()), J([await page.$eval('#betAdvisor', (d) => d.open), await page.isVisible('#advSim'), await sumLine(), !!(await page.$('#advSim'))]));
await page.click('[data-tab="lookup"]'); await page.click('[data-tab="side"]');
ok('…and it stays open as he left it, after the tab is drawn again', await page.$eval('#betAdvisor', (d) => d.open));
ok('always at the top of Bets: a verdict, after round 4 (the impossible round not counted)', /^Bet advisor/.test(await adv()) && /after round 4/.test(await adv()) && /Keep playing|Take a break|Stop for today/.test(await text('#advVerdict')), (await adv()).slice(0, 200));
ok('…main £400: Maintain; Pairs £100: Reduce to £45, where it costs no more than the main bet (v1.4.102)', /Maintain/.test(await text('[data-adv="main"]')) && /Reduce to £45/.test(await text('[data-adv="pairs"]'))
  && /more than your main bet \(£2\.72\)\. At £45 it costs no more than your main bet/.test(await text('[data-adv="pairs"]')), await text('[data-adv="pairs"]'));
ok('…TriLux, Super3 off; and it says the table costs about £8.57 a round (mistakes included)', /Off/.test(await text('[data-adv="trilux"]')) && /about £8\.57 a round/.test(await adv()), await adv());
ok('the next 50 rounds played out: at these bets and at the advised ones (v1.4.77)', /Your next 50 rounds/.test(await text('#advSim')) && /At these bets: on average −£\d/.test(await text('#advSim'))
  && /At the advised bets: on average/.test(await text('#advSim')) && /Past wins or losses do not change these/.test(await text('#advSim')), await text('#advSim'));
ok('…signed out, every bet still gets its reason from the maths (v4: no waiting for the analysis)', /At £100 it costs about £5\.79 a round/.test(await text('[data-adv="pairs"]')) && !/Sign in for feedback on each bet/.test(await adv()));
for (const tab of ['lookup', 'history', 'side', 'chart']) {
  await page.click(`[data-tab="${tab}"]`);
  const words = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('details:not([open])')].map((d) => d.textContent).join(' '));
  ok(`no "AI" (or "ChatGPT") anywhere on the ${tab} tab, signed out (v1.4.82)`, !/\bAI\b|ChatGPT/.test(words), (words.match(/.{0,40}(\bAI\b|ChatGPT).{0,40}/) || [''])[0]);
}
await page.click('[data-tab="side"]');
await page.click('[data-adv="pairs"] .adv-do');
ok('"Set £45": Pairs £45, and the advice redrawn ("Maintain")', (await page.inputValue('#bet-pairs')) === '45' && /Maintain/.test(await text('[data-adv="pairs"]')));
await page.click('[data-tab="lookup"]');
await page.click('#clearBtn');
await K('you', '10'); await K('you', '9'); await K('dealer', '7'); await K('dealer', '10');
await page.click('[data-tab="side"]');
ok('two parts, apart: "Your bets · from the maths and your money" and "From your cards · what happened, not a prediction" (v1.4.80)',
  /Your bets from the maths and your money/.test(await adv()) && /From your cards what happened, not a prediction/.test(await text('#advCards')), (await adv()).slice(0, 200));
ok('…your decisions by kind of hand: Hard 12 to 16, 1 of 1 off the card (the 16 v 10 stood)', /Hard 12 to 16\s*1 of 1 off the card/.test(await text('#acKinds')), await text('#acKinds'));
ok('…the hands the side bets pay on, against what 6 decks give', /A pair \(first two cards\)/.test(await text('#acHands')) && /about \d/.test(await text('#acHands')), await text('#acHands'));
ok('…and that it is no prediction', /A shoe has no memory: nothing here makes any card or hand likelier next round/.test(await text('#advCards')));
ok('after another round it has moved on: "after round 5"', /after round 5/.test(await adv()), (await adv()).slice(0, 120));
console.log('\nTHE ROUND IN A POP-UP (v1.4.79)');
{
  // Beta analytics is local only (v1.4.100): on the live site it is hidden; turned on here to keep it tested anywhere.
  {
    const ctxL = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
    const pl = await ctxL.newPage();
    await pl.goto('/hippodrome/'); await pl.waitForSelector('#tab-lookup .pad');
    const local = /^(localhost|127\.0\.0\.1)$/.test(new URL(BASE).hostname);
    await pl.click('#keys [data-you="10"]'); if (await pl.$('#pickSkip')) await pl.click('#pickSkip');
    if (!(await pl.$('#keys [data-dealer="6"]'))) await pl.click('.seg-dealer');
    await pl.click('#keys [data-dealer="6"]'); if (await pl.$('#pickSkip')) await pl.click('#pickSkip');
    if (!(await pl.$('#keys [data-you="6"]'))) await pl.click('.seg-you');
    await pl.click('#keys [data-you="6"]'); if (await pl.$('#pickSkip')) await pl.click('#pickSkip');
    await pl.click('#keys [data-you="10"]'); if (await pl.$('#pickSkip')) await pl.click('#pickSkip');     // 26: bust, the pop-up
    await pl.waitForSelector('#roundPop', { timeout: 5000 }).catch(() => {});
    ok('Beta analytics is on everywhere now, the live site too (v1.4.107; it was local only from v1.4.100)' + (local ? ' (here: localhost)' : ''),
      !!(await pl.$('#roundPop')) && !!(await pl.$('#popBeta')));
    await ctxL.close();
  }
  const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await ctxP.addInitScript(() => localStorage.setItem('bjfHippo.beta', 'on'));
  const pp = await ctxP.newPage();
  pp.on('pageerror', (e) => errors.push(String(e)));
  // His practice decisions, as his account would give them signed in (v1.4.99).
  await pp.route('**/api/card/practice', (route) => route.fulfill({ json: { sessions: 3, rounds: 1200, decisions: 2600, mistakes: 9,
    situations: { 'Hard 19 v 7': { n: 50, wrong: 0, correct: 'Stand' }, 'Soft 18 v 9': { n: 30, wrong: 6, correct: 'Hit' }, 'Hard 16 v 6': { n: 20, wrong: 0, correct: 'Stand' } } } }));
  const KP = async (who, r) => { if (!(await pp.$(`#keys [data-${who}="${r}"]`))) await pp.click(`.seg-${who}`); await pp.click(`#keys [data-${who}="${r}"]`); if (await pp.$('#pickSkip')) await pp.click('#pickSkip'); };
  const tp = async (sel) => ((await pp.innerText(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const KSP = async (who, r, st) => { if (!(await pp.$(`#keys [data-${who}="${r}"]`))) await pp.click(`.seg-${who}`); await pp.click(`#keys [data-${who}="${r}"]`); await pp.click(`#pickRow [data-pick-suit="${st}"]`); };
  await pp.goto('/hippodrome/'); await pp.waitForSelector('#tab-lookup .pad');
  await pp.click('[data-tab="side"]');
  for (const [k, v] of [['main', '400'], ['pairs', '100'], ['trilux', '0'], ['super3', '0']]) await pp.click(`#betCard [data-bset="${k}"][data-v="${v}"]`);
  await pp.click('[data-tab="lookup"]');
  await KSP('you', '10', 'S'); await KSP('dealer', '7', 'H'); await KSP('you', '9', 'D');
  ok('mid-round (19 v 7, dealer to draw): no pop-up', !(await pp.$('#roundPop')));
  await KSP('dealer', '10', 'C');
  ok('the round done (19 v 17): a pop-up, "You won £300" (£400 won, Pairs £100 lost)', /^Round finished · dealer 17 You won £300 won £400 · side bets −£100$/i.test(await tp('#roundPop .pop-result')), await tp('#roundPop .pop-result'));
  ok('…each box\'s advice in its own panel (v1.4.91): Box 1 "Next round: Main £400 Maintain, Pairs £100 Reduce to £45"', /Next round Main £400 Maintain Pairs £100 Reduce to £45/.test(await tp('[data-popbox="1"] .pbr-advice')), await tp('[data-popbox="1"]'));
  ok('…and below only the session\'s call ("This session · Keep playing"), no box, no repeated chips', /^This session Keep playing/i.test(await tp('#popAdvice')) && !(await pp.$('#popAdvice .cs-chip')) && !/Box/.test(await tp('#popAdvice')), await tp('#popAdvice'));
  ok('…box by box (v1.4.86): the dealer\'s cards and total, then Box 1: its bets, its cards with suits, 19, "Won £400", +£300',
    /^Dealer 7 ♥ 10 ♣ 17/.test(await tp('#popBoxes .pb-dealer-row')) && /^Box 1 £400 · Pairs £100 \+£300/.test(await tp('[data-popbox="1"] .pbr-head'))
    && /10 ♠ 9 ♦ 19 Won £400/.test(await tp('[data-popbox="1"] .pbr-hand')), (await tp('#popBoxes')).slice(0, 200));
  ok('…each decision against the card ("✓ Hard 19 v 7: stood") and each side bet ("Pairs £100: lost")', /✓ Hard 19 v 7: stood/.test(await tp('[data-popbox="1"] .pbr-steps'))
    && /Pairs £100: lost/.test(await tp('[data-popbox="1"] .pbr-sides')), await tp('[data-popbox="1"]'));
  // Two tabs (23 Dec): "Quick advisor" (what to do) and "Behind the Advice" (why, this round's details, Beta analytics).
  ok('two tabs: "Quick advisor" first, then "Behind the Advice"', (await pp.$$eval('#roundPop .a2-tabs button', (b) => b.map((x) => x.textContent).join(' | '))) === 'Quick advisor | Behind the Advice'
    && (await pp.getAttribute('#hippoA20', 'aria-selected')) === 'true');
  ok('Quick advisor: Ram\'s note says "Keep 1 box" and that he followed the chart; no round details or Beta analytics on it', /Keep 1 box/.test(await tp('#roundPop .ram-note'))
    && /You followed the chart on every decision this round\./.test(await tp('#roundPop .ram-note')) && !(await pp.$('#hippoA2view0 #popReview')) && !(await pp.$('#hippoA2view0 #popBeta')), await tp('#roundPop .ram-note'));
  await pp.click('#hippoA21');
  ok('Behind the Advice: why each bet (Pairs: Reduce to £45, with its reason), then this round\'s details', /^Why each bet/.test(await tp('#hippoA2view1'))
    && /Pairs £100 Reduce to £45 At £100 it costs about £5\.79/.test(await tp('#hippoA2view1')) && !!(await pp.$('#hippoA2view1 #popReview')), (await tp('#hippoA2view1')).slice(0, 300));
  ok('the round review (v1.4.88): out this round, main and side apart: "£400 main · £100 side · £500 in all"', /£400 main · £100 side · £500 in all/.test(await tp('#rvOut')), await tp('#rvOut'));
  ok('…no Decisions or Boxes rows (Ram\'s note and the box panels say those); no "since last round" on the first round', !(await pp.$('#rvDec')) && !(await pp.$('#rvBoxes'))
    && !(await pp.$('#rvChange')), await tp('#popReview'));
  ok('…his pattern: "All as the card this round."', /All as the card this round\./.test(await tp('#rvPattern')), await tp('#rvPattern'));
  ok('…his limits: "Stop at −£8,000 (now +£300) · a break after round 150 (1 played)"', /Stop at −£8,000 \(now \+£300\) · a break after round 150 \(1 played\)/.test(await tp('#rvLimits')), await tp('#rvLimits'));
  ok('"Beta analytics" (v1.4.98): folded at first, named once', !(await pp.$eval('#popBeta', (d) => d.open)) && (await tp('#popBeta summary')) === 'Beta analytics');
  await pp.click('#popBeta summary');
  ok('…opens with what it is: "Still being tested… Tell us which ones help you", and ends with "nothing here is a reason to bet more"',
    /^Still being tested\. These figures come from our analysis engine and are here for you to try\. Tell us which ones help you: we'll keep those and remove the rest\.$/.test(await tp('#pmIntro'))
    && /Past hands don't change the chances, and nothing here is a reason to bet more\./.test(await tp('#pmOutro')));
  ok('…its five parts, numbered', (await pp.$$eval('#popBeta h4', (h) => h.map((x) => x.textContent.replace(/ \(.*\)$/, '')).join(' | ')))
    === '1. How sure the analysis is | 2. Side-bet chances | 3. Your hands against the odds | 4. Your bets against the advised bets | 5. Feedback on each bet',
    await pp.$$eval('#popBeta h4', (h) => h.map((x) => x.textContent).join(' | ')));
  ok('Signed-out feedback explains the same Pairs reduction', /Pairs.*Reduce to £45/.test(await tp('#pmFeedback')));
  ok('his practice counts for his play (v1.4.99): "1,200 practice rounds (2,600 decisions)… shown apart from the casino"',
    /Your play also counts 1,200 practice rounds \(2,600 decisions\) from your account, shown apart from the casino\./.test(await tp('#pmPractice')), await tp('#pmPractice'));
  ok('…a practice habit shows with its confidence: Soft 18 v 9, "casino: not met yet · practice: off 6 of 30", High',
    /Soft 18 v 9 your play, with practice casino: not met yet · practice: off 6 of 30 High/.test(await tp('#pmConfTab')), await tp('#pmConfTab'));
  ok('…Analysis confidence first (v1.4.90): the verified hands, a 1,000-hand milestone, each pattern\'s confidence', /1 verified hand analysed, of a 1,000-hand milestone/.test(await tp('#pmConf'))
    && /A pair \(first two cards\)/.test(await tp('#pmConfTab')) && /Insufficient/.test(await tp('#pmConfTab')), await tp('#pmConf'));
  ok('…"about your past hands, not the next round", and no percentage in it', /This is about your past hands, not the next round\./.test(await tp('#pmConf'))
    && !/\d%/.test(await tp('#pmConf')), await tp('#pmConf'));
  const odds = await pp.$$eval('#pmOdds tr', (t) => t.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  ok('…the chances of each Pairs hand (the bet he plays): Perfect pair 30 to 1, 1.61%, about 1 in 62 hands, 56% over the next 50 rounds',
    odds.length === 4 && /^Pairs · Perfect pair 30 to 1 1\.61% 62 hands 56%$/.test(odds[1]) && /^Pairs · Mixed pair 5 to 1 3\.86% 26 hands 86%$/.test(odds[3]), JSON.stringify(odds));
  ok('…his hands against the chances', /A pair \(first two cards\) 0 in 1/.test(await tp('#pmGot')), await tp('#pmGot'));
  const expo = await pp.$$eval('#pmExposure tr', (t) => t.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  ok('…at his bets and the advised ones: out £500 → £445 a round; costs £8.51 → £5.33; the next 50 rounds, both', /^Out a round £500 £445$/.test(expo[1]) && /^Costs a round, on average £8\.51 £5\.33$/.test(expo[2])
    && /^Next 50 rounds/.test(expo[3] || ''), JSON.stringify(expo));
  ok('…and "Next round" and "Change bets" (v1.4.102)', (await tp('#popNext')) === 'Next round' && (await tp('#popBets')) === 'Change bets');
  ok('the pop-up fits the screen (v1.4.96): its top and bottom on screen, Next round visible at its foot, with Beta analytics open', await pp.evaluate(() => {
    const bx = document.querySelector('.pop-box').getBoundingClientRect(), nx = document.getElementById('popNext').getBoundingClientRect();
    return bx.top >= 0 && bx.bottom <= innerHeight && nx.bottom <= innerHeight && nx.top >= bx.top;
  }));
  ok('no × on the pop-up (v1.4.94)', !(await pp.$('#roundPop .pop-x')) && !/×/.test(await tp('#roundPop .pop-box > :first-child')));
  await pp.mouse.click(5, 5);                                  // a tap outside it closes it, to look at the table
  ok('a tap outside closes it: the table as it was (19 v 17), and it does not come back by itself', !(await pp.$('#roundPop')) && /Won £400/.test(await tp('#answer')));
  await pp.click('.seg-you');
  ok('…tapping on does not bring it back either', !(await pp.$('#roundPop')));
  await pp.reload(); await pp.waitForSelector('#tab-lookup .pad');
  ok('…nor a reload', !(await pp.$('#roundPop')));
  await pp.click('#clearBtn');
  await KP('you', '10'); await KP('dealer', '6'); await KP('you', '6'); await KP('you', '10');    // 26: bust, over at once
  ok('Beta analytics in every round\'s pop-up, folded, on Behind the Advice', !!(await pp.$('#hippoA2view1 #popBeta')) && !(await pp.$eval('#popBeta', (d) => d.open)));
  ok('the next round: Ram\'s note names the mistake ("Hard 16 against 6 · You hit. Stand.")', /Hard 16 against 6 · You hit\. Stand\./.test(await tp('#roundPop .ram-note')), await tp('#roundPop .ram-note'));
  await pp.click('#hippoA21');
  ok('…and on Behind the Advice his pattern says what the card says', /Hard 16 v 6: off the card 1 of 1 time so far\. The card says stand\. In practice: off 0 of 20: you know it; it slipped at the table\./.test(await tp('#rvPattern')), await tp('#popReview'));
  ok('…and what changed since the last round (here: nothing)', /No change: the same advice as the last round\./.test(await tp('#rvChange')), await tp('#rvChange'));
  ok('a bust: the pop-up at once, "You lost £400" (no suits tapped: Pairs not settled)', /You lost £400/.test(await tp('#roundPop .pop-result')), await tp('#roundPop .pop-result'));
  await pp.click('#popNext');
  ok('"Next round" in it: closed, a new round, the table empty', !(await pp.$('#roundPop')) && !(await pp.$('.felt .seat-you .card')) && /Tap your cards/.test(await tp('#answer')));
  await KP('you', '10'); await KP('dealer', '6'); await KP('you', '7'); await pp.click('[data-did="S"]'); await KP('dealer', '10'); await KP('dealer', '10');
  await pp.click('#popBets');
  ok('"Bets" in it: closed, on the Bets tab with the Bet advisor', !(await pp.$('#roundPop')) && !(await pp.isHidden('#tab-side')) && !!(await pp.$('#betAdvisor')));
  await pp.click('[data-tab="lookup"]');
  ok('…and back on Lookup the next round is ready: the table empty, no pop-up (v1.4.93)', !(await pp.$('#roundPop')) && !(await pp.$('.felt .seat-you .card'))
    && /Tap your cards/.test(await tp('#answer')), await tp('#answer'));
  await pp.click('#undoBtn');
  ok('…and Undo still brings that round back', !!(await pp.$('.felt .seat-you .card')));
  await ctxP.close();
}
console.log('\nA ZOOMED TABLET (v1.4.103): its browser ignores the 800px layout, so the page is zoomed');
{
  const ctxZ = await browser.newContext({ viewport: { width: 1200, height: 1800 }, hasTouch: true, isMobile: false, baseURL: BASE });
  await ctxZ.addInitScript(() => localStorage.setItem('bjfHippo.beta', 'on'));
  const pz = await ctxZ.newPage();
  pz.on('pageerror', (e) => errors.push(String(e)));
  const KZ = async (who, r) => { if (!(await pz.$(`#keys [data-${who}="${r}"]`))) await pz.click(`.seg-${who}`); await pz.click(`#keys [data-${who}="${r}"]`); if (await pz.$('#pickSkip')) await pz.click('#pickSkip'); };
  await pz.goto('/hippodrome/'); await pz.waitForSelector('#tab-lookup .pad'); await pz.waitForTimeout(400);
  const zoomed = await pz.evaluate(() => document.documentElement.style.zoom);
  await KZ('you', '10'); await KZ('dealer', '6'); await KZ('you', '6'); await KZ('you', '10');     // bust: the pop-up
  await pz.waitForSelector('#roundPop', { timeout: 5000 }).catch(() => {});
  await pz.click('#hippoA21').catch(() => {});                                                       // Behind the Advice (23 Dec)
  await pz.click('#popBeta summary').catch(() => {});                                              // long: Beta analytics open
  await pz.waitForTimeout(200);
  ok('zoomed (' + zoomed + '), the long pop-up still fits the screen, Next round on it', !!zoomed && await pz.evaluate(() => {
    const bx = document.querySelector('.pop-box').getBoundingClientRect(), nx = document.getElementById('popNext').getBoundingClientRect();
    return bx.top >= 0 && bx.bottom <= innerHeight && nx.bottom <= innerHeight;
  }), JSON.stringify(await pz.evaluate(() => { const r = document.querySelector('.pop-box').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight]; })));
  await ctxZ.close();
}
console.log('\nTHE EV OF EACH PLAY (v1.4.105): on the "What you did" buttons, and in the pop-up');
{
  const ctxE = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await ctxE.addInitScript(() => { if (!sessionStorage.getItem('e')) { localStorage.setItem('bjfHippo.beforeDone', new Date().toISOString().slice(0, 10)); sessionStorage.setItem('e', '1'); } });
  const pe = await ctxE.newPage();
  pe.on('pageerror', (e) => errors.push(String(e)));
  const tpe = async (sel) => ((await pe.innerText(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const KE = async (who, r) => { if (!(await pe.$(`#keys [data-${who}="${r}"]`))) await pe.click(`.seg-${who}`); await pe.click(`#keys [data-${who}="${r}"]`); if (await pe.$('#pickSkip')) await pe.click('#pickSkip'); };
  const evs = () => pe.$$eval('#didRow .didbtn', (b) => b.map((x) => x.dataset.did + ' ' + ((x.querySelector('.did-ev') || {}).textContent || '—')).join(' | '));
  await pe.goto('/hippodrome/'); await pe.waitForSelector('#tab-lookup .pad');
  await KE('you', '10'); await KE('dealer', '10'); await KE('you', '6');
  ok('no main bet: "EV per £100"; 16 v 10: hit −£57.52, stand −£57.58 (pennies: they round to the same pound), double −£115.04, no split',
    (await tpe('#evLab')) === 'EV per £100' && (await evs()) === 'H −£57.52 | S −£57.58 | D −£115.04 | P —', (await tpe('#evLab')) + ' / ' + (await evs()));
  await pe.click('#clearBtn');
  await pe.click('[data-tab="side"]');
  for (const [k, v] of [['main', '400'], ['pairs', '0'], ['trilux', '0'], ['super3', '0']]) await pe.click(`#betCard [data-bset="${k}"][data-v="${v}"]`);
  await pe.click('[data-tab="lookup"]');
  await KE('you', '6'); await KE('dealer', '10'); await KE('you', '5');
  ok('£400 main: "EV at £400"; 11 v 10 (no hole card): hit +£13.35 (the card\'s play, best), double +£4.81, stand −£230.31',
    (await tpe('#evLab')) === 'EV at £400' && (await evs()) === 'H +£13.35 | S −£230.31 | D +£4.81 | P —' && !(await pe.$('#evNote')), (await tpe('#evLab')) + ' / ' + (await evs()));
  await pe.click('#evLab');
  ok('the "EV at £400" label is an info button: what EV means, with this hand (hit +£13.35, the next best double +£4.81, £8.54 worse), and that it is an average, not a forecast',
    (await pe.getAttribute('#evLab', 'aria-expanded')) === 'true' && /^What EV means EV \(expected value\) is what each play wins or loses on average, if you played this same hand thousands of times, at your £400 bet\./.test(await tpe('#evHelp'))
    && /Here the card's play, hit, wins about £13\.35 a hand on average\. The next best, double \(\+£4\.81\), is £8\.54 worse\./.test(await tpe('#evHelp'))
    && /It is an average, not a forecast/.test(await tpe('#evHelp')) && /never uses the cards already dealt/.test(await tpe('#evHelp')), await tpe('#evHelp'));
  await pe.click('#evHelpClose');
  ok('…Close puts it away', !(await pe.$('#evHelp')) && (await pe.getAttribute('#evLab', 'aria-expanded')) === 'false');
  await pe.click('#clearBtn');
  await KE('you', 'K'); await KE('dealer', '10'); await KE('you', 'Q');
  ok('K,Q v 10 (two ten-value cards): split has its EV too, the same as 10,10 (−£43 at £400)', (await evs()) === 'H −£344 | S +£174 | D −£689 | P −£43', await evs());
  await pe.click('#clearBtn');
  await KE('you', '10'); await KE('dealer', '7'); await KE('you', '9');
  ok('19 v 7: stand +£246 in whole pounds (nothing close), hit −£286, double −£572', (await evs()) === 'H −£286 | S +£246 | D −£572 | P —', await evs());
  await pe.click('#clearBtn');
  await KE('you', 'A'); await KE('dealer', '5'); await KE('you', '2');
  ok('A,2 v 5 (one of the 3 hands where the exact cards differ): the card says double, and a note says hit is £2.96 better on these cards, by a hair',
    /^Double/.test(await tpe('#answer .answer-big')) && /^On these exact cards hit is £2\.96 better on average: the card keeps one rule for every hand like this, and the difference is small\.$/.test(await tpe('#evNote')),
    (await tpe('#answer .answer-big')) + ' / ' + (await tpe('#evNote')) + ' / ' + (await evs()));
  await pe.click('#clearBtn');
  await KE('you', '10'); await KE('dealer', '10'); await KE('you', '6');
  await pe.click('[data-did="S"]'); await KE('dealer', '10');                                   // stood on 16 (off the card), dealer 20
  await pe.waitForSelector('#roundPop', { timeout: 5000 }).catch(() => {});
  ok('in the pop-up, off the card: "✗ Hard 16 v 10: stood · the card says hit EV −£230.31, the card\'s −£230.09"',
    /✗ Hard 16 v 10: stood · the card says hit EV −£230\.31, the card's −£230\.09/.test(await tpe('[data-popbox="1"] .pbr-steps')), await tpe('[data-popbox="1"] .pbr-steps'));
  await pe.click('#popNext');
  await KE('you', '10'); await KE('dealer', '7'); await KE('you', '9'); await pe.click('[data-did="S"]'); await KE('dealer', '10');
  await pe.waitForSelector('#roundPop', { timeout: 5000 }).catch(() => {});
  ok('…as the card: "✓ Hard 19 v 7: stood EV +£246"', /✓ Hard 19 v 7: stood EV \+£246/.test(await tpe('[data-popbox="1"] .pbr-steps')), await tpe('[data-popbox="1"] .pbr-steps'));
  ok('…no "AI" on the buttons or in the pop-up', !/\bAI\b/.test((await tpe('#roundPop')) + (await tpe('#tab-lookup'))));
  await ctxE.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
