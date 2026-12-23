// End-to-end: the Hippodrome card's AI coach and History, signed in (v1.4.50).
// After every round he finishes the coach looks at the night by itself; "Analyse
// with AI" asks it again; what he wants from it is kept and answered; History
// shows every round and a second phone sees the same nights.
//
// With a fake Gemini (answers are canned):
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 --var MOCK_LLM:1 &
//   node tests/e2e/hippocoach.e2e.mjs
// Without MOCK_LLM it asks the real Gemini and prints what it said.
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
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'rams-bj-friend', '--local', '--persist-to', STATE, '--json', '--command', sql],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

const PW = 'e2e-coach-123';
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations) VALUES ('u-e2e-coach', 'coachtest', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt, iterations = excluded.iterations`);
}
const mock = /"model":"mock"|mock/.test(JSON.stringify(await (await fetch(BASE + '/api/health')).json())) || process.env.BJF_E2E_MOCK === '1';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE, permissions: ['clipboard-read', 'clipboard-write'] });
await context.addInitScript(() => { localStorage.setItem('bjfHippo.roundPop', 'off'); localStorage.setItem('bjfHippo.leaveGuard', 'off'); });   // the round pop-up (v1.4.79) has its own test, in hippofigures
const login = await context.request.post('/api/login', { data: { username: 'coachtest', password: PW } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const K = async (who, r) => { if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`); await page.click(`#keys [data-${who}="${r}"]`); if (await page.$('#pickSkip')) await page.click('#pickSkip'); };
const KS = async (who, r, st) => { if (!(await page.$(`#keys [data-${who}="${r}"]`))) await page.click(`.seg-${who}`); await page.click(`#keys [data-${who}="${r}"]`); await page.click(`#pickRow [data-pick-suit="${st}"]`); };
const cardRows = () => d1(`SELECT status, prompt_version, analysis_json FROM ai_lifetime_analyses WHERE user_id = 'u-e2e-coach' ORDER BY rowid`);
const strip = async () => ((await page.$('#coachStrip')) ? (await page.innerText('#coachStrip')).replace(/\s+/g, ' ') : '');
const waitCoach = async (n) => {
  for (let i = 0; i < 80; i++) { if (cardRows().length >= n && !(await page.$('#coachStrip .cs-busy'))) return true; await page.waitForTimeout(500); }
  return false;
};

console.log('\nTHE COACH, BY ITSELF AFTER A ROUND');
ok('signed in', login.ok());
await page.goto('/hippodrome/');
await page.waitForSelector('#tab-lookup .pad');
await page.click('[data-tab="side"]');
await page.click('#betCard [data-bset="main"][data-v="400"]');
await page.click('#betCard [data-bset="pairs"][data-v="100"]');
await page.click('[data-tab="lookup"]');
ok('before any round: the strip shows the Bet advisor for his bets (v1.4.78): main £400 Maintain, Pairs £100 Reduce to £45', /Analysis Keep playing Main £400 Maintain Pairs £100 Reduce to £45/i.test(await strip()), await strip());
await KS('you', '10', 'H');
await KS('you', '10', 'D');
await K('dealer', '6');
ok('mid-round: no coach yet', cardRows().length === 0);
await page.click('[data-did="S"]');
await K('dealer', '10'); await K('dealer', '10');          // the dealer busts: the round is over
ok('the round over: the coach is asked by itself', await waitCoach(1), JSON.stringify(cardRows()).slice(0, 300));
let rows = cardRows();
ok('…once, as the card\'s coach (card-*), complete', rows.length === 1 && /^card-/.test(rows[0].prompt_version) && rows[0].status === 'complete', JSON.stringify(rows).slice(0, 300));
let A = JSON.parse(rows[0].analysis_json);
ok('…about this session: 1 round, 1 hand: a plan of three lines, and advice on Pairs (v1.4.83)', A.rounds === 1 && A.hands === 1 && A.plan && A.plan.headline && A.plan.steps.length === 3
  && (A.bet_plan || []).some((x) => x.bet === 'Pairs'), JSON.stringify(A).slice(0, 400));
ok('…never "raise" a bet', (A.bet_plan || []).every((x) => !/^Raise|Increase/.test(x.advice || '')));
ok('…with the stop point worked out by the app (£400 main: stop at −£8,000)', A.limits && A.limits.stop_if_down === 8000 && A.limits.break_at_round === 150, JSON.stringify(A.limits));
await page.waitForFunction(() => !!document.querySelector('#coachStrip .cs-ai'), null, { timeout: 10000 }).catch(() => {});
// Since v4 (23 Dec): while the app cuts a side bet, the strip gives the app's own reason, not the analysis line, so the two never disagree.
ok('the strip on Lookup: the same advice as the Bets tab, with the app\'s own reason while it cuts a side bet (no analysis line then)', /Main £400 Maintain Pairs £100 Reduce to £45/.test(await strip())
  && /Pairs: At £100 it costs about £5\.79 a round on average/.test(await strip()) && !(await page.$('#coachStrip .cs-ai')), await strip());
ok('…a chip opens Bets, where the advisor says the same', await (async () => { await page.click('#coachStrip .cs-chip.c-reduce'); const t = await page.textContent('[data-adv="pairs"]'); await page.click('[data-tab="lookup"]'); return /Reduce to £45/.test(t); })());
if (!mock) console.log('        coach: ' + JSON.stringify(A));

console.log('\nHISTORY AND "ANALYSE WITH AI"');
await page.click('#coachStrip [data-tab="history"]');
await page.waitForSelector('#coachPanel');
const panel = async () => (await page.innerText('#coachPanel')).replace(/\s+/g, ' ');
ok('"more": Analysis, as a plan: "Plan for the next rounds", three steps, "Your stop point", "Why"', /Plan for the next rounds/i.test(await panel()) && (await page.$$('#coachPlan .plan-steps li')).length === 3
  && /Your stop point Stop if this session gets to −£8,000/.test(await panel()) && /Why/.test(await panel()), (await panel()).slice(0, 300));
ok('…and the round below it, with the dealer bust and "Won £400"', /Won £400/.test(await page.innerText('#tab-history .hround')) && /Bust 26/.test(await page.innerText('#tab-history .hround')));
ok('his instructions to the AI: folded away to one line ("· none yet ▸")', /Your instructions for the analysis · none yet ▸/.test(await panel()) && !(await page.$('#askAdd')), await panel());
await page.click('#askToggle');
ok('…opened: chips, "+ Add", one-tap suggestions (saved, followed in every analysis)', /Saved · followed in every analysis/.test(await panel())
  && !!(await page.$('#askAdd')) && (await page.$$('#askBox .sugg-chip')).length === 4, await panel());
await page.click('#askAdd');
await page.fill('#askName', 'Stop side bets?');
await page.fill('#askText', 'Tell me if I should stop the side bets tonight.');
await page.click('#askSave');
ok('…"+ Add", a short name and what to do, Save: a chip "Stop side bets?"', (await page.$$eval('#askBox .ac-name', (b) => b.map((x) => x.textContent).join())) === 'Stop side bets?');
await page.click('#askBox [data-sugg="Top mistakes"]');
ok('…a suggestion with one tap: "Top mistakes" is a chip too', (await page.$$eval('#askBox .ac-name', (b) => b.map((x) => x.textContent).join())) === 'Stop side bets?,Top mistakes');
ok('the answers say which analysis they are: "Latest analysis · 21:04 · 1 round"', /^Latest analysis · \d\d:\d\d · 1 round/.test(await page.textContent('#coachWhen')), await page.textContent('#coachWhen').catch(() => ''));
// Slow the next answer down, to see what shows while it comes.
await page.route('**/api/card/analyse', async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
await page.click('#coachRun');
await page.waitForSelector('#coachBusy', { timeout: 5000 }).catch(() => {});
ok('while a new analysis comes: "Analysing your session…", the old answers greyed and said to be the previous ones', /Analysing your session, with the last round…/.test(await page.textContent('#coachBusy'))
  && /The answers below are the previous ones \(\d\d:\d\d · 1 round\)/.test(await page.textContent('#coachBusy')) && !!(await page.$('#coachAnswers.stale')),
  await page.textContent('#coachBusy').catch(() => ''));
await page.waitForSelector('#coachWhen', { timeout: 20000 }).catch(() => {});
await page.unroute('**/api/card/analyse');
ok('…then the new one, in full colour: "Latest analysis · … · updated just now"', /updated just now/.test(await page.textContent('#coachWhen')) && !(await page.$('#coachAnswers.stale')) && !(await page.$('#coachBusy')));
ok('"Analyse with AI": asked again, with his request', await waitCoach(2) && cardRows().length === 2);
await page.waitForFunction(() => /Your instructions\n/.test(document.getElementById('coachPanel').innerText), null, { timeout: 30000 }).catch(() => {});
rows = cardRows(); A = JSON.parse(rows[1].analysis_json);
ok('…and the AI gets both, numbered, and answers them first: "Your instructions"', A.asked === '1. Stop side bets?: Tell me if I should stop the side bets tonight.\n2. Top mistakes: List my three costliest mistakes and the rule to remember for each.'
  && A.asked_list.length === 2 && A.your_request && A.your_request.length > 10 && /Your instructions [^t]/.test(await panel()), JSON.stringify(A).slice(0, 500));
if (!(await page.$('#askBox [data-ask-rm="1"]'))) await page.click('#askToggle');
await page.click('#askBox [data-ask-rm="1"]');
ok('× removes a chip', (await page.$$eval('#askBox .ac-name', (b) => b.map((x) => x.textContent).join())) === 'Stop side bets?');
await page.click('#askToggle');
ok('…and tapping the line folds it away again: "Your instructions to the AI · 1 ▸"', /Your instructions for the analysis · 1 ▸/.test(await panel()) && !(await page.$('#askAdd')), await panel());
if (!mock) console.log('        your_request: ' + A.your_request);
ok('the practice game\'s lifetime review does not pick these up', (await (await context.request.get('/api/analyses/lifetime/latest')).json()).analysis === null);

console.log('\nANOTHER ROUND, ANOTHER LOOK; ANOTHER PHONE');
await page.click('[data-tab="lookup"]');
await page.click('#clearBtn');
for (const r of ['10', '6']) await K('you', r);
await K('dealer', '10');
await K('you', '9');                                         // bust: over at once
ok('the next round (a bust): the coach looks again by itself', await waitCoach(3) && cardRows().length === 3);
await page.reload();
await page.waitForSelector('#tab-lookup .pad');
await page.waitForFunction(() => !!document.querySelector('#coachStrip .cs-ai'), null, { timeout: 10000 }).catch(() => {});
// No "AI" on the card at the casino (v1.4.82): its words are analysis, analysis engine, feedback.
for (const tab of ['lookup', 'history', 'side', 'chart']) {
  await page.click(`[data-tab="${tab}"]`);
  const words = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('details:not([open])')].map((d) => d.textContent).join(' '));
  ok(`no "AI" (or "ChatGPT") anywhere on ${tab === 'side' ? 'Bets' : tab === 'history' ? 'Analysis' : tab[0].toUpperCase() + tab.slice(1)}, signed in, with the analysis in`, !/\bAI\b|ChatGPT/.test(words), (words.match(/.{0,40}(\bAI\b|ChatGPT).{0,40}/) || [''])[0]);
}
await page.click('[data-tab="lookup"]');
ok('after a reload the strip shows the same advice and reason', /Pairs £100 Reduce to £45/.test(await strip()) && /Pairs: At £100 it costs about £5\.79/.test(await strip()), await strip());
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
await ctx2.addInitScript(() => { localStorage.setItem('bjfHippo.roundPop', 'off'); localStorage.setItem('bjfHippo.leaveGuard', 'off'); });   // the round pop-up (v1.4.79) has its own test, in hippofigures
await ctx2.request.post('/api/login', { data: { username: 'coachtest', password: PW } });
const p2 = await ctx2.newPage();
await p2.goto('/hippodrome/');
await p2.waitForSelector('#tab-lookup .pad');
await p2.click('[data-tab="history"]');
await p2.waitForFunction(() => document.querySelectorAll('#tab-history .hround').length >= 2, null, { timeout: 10000 }).catch(() => {});
ok('another phone, signed in: History brings in the same night, both rounds', (await p2.$$('#tab-history .hround')).length === 2, String((await p2.$$('#tab-history .hround')).length));
ok('…and the latest analysis, the plan', /Plan for the next rounds/i.test(await p2.innerText('#coachPanel')));
await ctx2.close();
console.log('\nA VISIT DELETED ON HIS ACCOUNT STAYS DELETED (v1.4.60)');
const oldId = d1(`SELECT id FROM real_sessions WHERE user_id = 'u-e2e-coach' AND deleted = 0`)[0].id;
await context.request.delete('/api/real-sessions/' + oldId);
await page.click('[data-tab="lookup"]');
await page.click('#clearBtn');
for (const r of ['10', '7']) await K('you', r);
await K('dealer', '9');
await page.waitForTimeout(2500);                            // the card sends the old visit: refused (410), dropped
await page.click('[data-did="S"]');
await page.waitForTimeout(2500);                            // the hand saved again, into a new visit
const live = d1(`SELECT id, deleted, json_array_length(json_extract(data_json, '$.lookups')) AS n FROM real_sessions WHERE user_id = 'u-e2e-coach'`);
ok('the phone still held it, but the deleted visit stays deleted', live.find((x) => x.id === oldId).deleted === 1, JSON.stringify(live));
ok('…the phone dropped it, and the new hand went into a new visit (1 hand)', live.filter((x) => !x.deleted).length === 1 && live.find((x) => !x.deleted).n === 1
  && !(await page.evaluate((id) => !!JSON.parse(localStorage.getItem('bjfReal.v1')).sessions[id], oldId)), JSON.stringify(live));
console.log('\nA DELETED VISIT\'S ANALYSIS IS NOT THE LATEST; A ROUND LEFT OUT IS SAID (v1.4.69)');
ok('each analysis names the visit it looked at', cardRows().every((r) => JSON.parse(r.analysis_json).visit_id === oldId), JSON.stringify(cardRows().map((r) => JSON.parse(r.analysis_json).visit_id)));
ok('…so once that visit is deleted, its analyses are not his latest any more', (await (await context.request.get('/api/card/analyses/latest')).json()).analysis === null);
{
  const vid = 'e2e-check-visit-1', day = new Date().toISOString().slice(0, 10);
  const at = (sec) => new Date(Date.now() + sec * 1000).toISOString();
  const d = { dealer: ['5', '5'], dealer_suits: ['D', 'D'], up: '5', up_suit: 'D' };
  // Round 2 has seven 5♦ (two the dealer's): a mis-tap, with an impossible £30,000 of side bets on it.
  const visit = { casino: 'hippodrome', played_on: day, updated_at: at(5), lookups: [
    { id: 'ck1', round: 'rc1', at: at(1), box: 1, cards: ['10', '7'], up: '9', answer: 'S', situation: 'Hard 17 v 9', result: 'lost', units: -1, money: -400, stake: 400, bet: { main: 400 } },
    { id: 'ck2', round: 'rc2', at: at(2), ...d, box: 1, cards: ['5', '5', '5', '5', '5'], suits: ['D', 'D', 'D', 'D', 'D'], answer: 'S', situation: 'Hard 25 v 5', result: 'lost',
      units: -1, money: -400, stake: 400, bet: { main: 400, trilux: 100, super3: 100 }, side: { trilux: 'Three of a kind', super3: 'Suited trips' }, side_money: 30000 },
  ] };
  const put = await context.request.put('/api/real-sessions/' + vid, { data: visit });
  const res = await context.request.post('/api/card/analyse', { data: { visit_id: vid } });
  const j = await res.json().catch(() => ({}));
  const aj = (j.analysis || {}).analysis_json || {};
  ok('a visit with an impossible round: analysed from the round that can be (1 round, 1 hand)', put.ok() && res.ok() && aj.rounds === 1 && aj.hands === 1 && aj.left_out === 1, JSON.stringify(aj).slice(0, 300));
  if (mock) ok('…and the coach is told which round was left out ("5♦ ×7")', /Left out: 5♦ ×7/.test(aj.why), aj.why);
  else console.log('        summary: ' + aj.summary);
  ok('the bet plan (v1.4.77): the maths decides each bet, the AI says why', Array.isArray(aj.bet_plan) && aj.bet_plan.length === 4
    && aj.bet_plan.find((x) => x.bet === 'Main wager').advice === 'Maintain' && aj.bet_plan.every((x) => x.why && x.why.length > 5)
    && aj.session_call && /Keep playing|Take a break|Stop for today/.test(aj.session_call.verdict), JSON.stringify(aj.bet_plan));
  const latest = (await (await context.request.get('/api/card/analyses/latest')).json()).analysis;
  ok('…that one is his latest analysis now', !!latest && latest.analysis_json.visit_id === vid);
  await context.request.delete('/api/real-sessions/' + vid);
}
console.log('\nHIS PRACTICE FOR THE CARD (v1.4.99)');
{
  const r = await context.request.get('/api/card/practice');
  const j = await r.json().catch(() => ({}));
  ok('signed in: /api/card/practice answers with his practice decisions (none yet: 0 rounds, an empty list)', r.ok() && j.rounds === 0 && j.decisions === 0 && j.situations && !Object.keys(j.situations).length, JSON.stringify(j).slice(0, 200));
  const out = await (await browser.newContext({ baseURL: BASE })).request.get('/api/card/practice');
  ok('…signed out: refused (401)', out.status() === 401, String(out.status()));
  // His habits (v1.4.108): the cost, and ?after=1 worked out by the database without an error.
  const ra = await context.request.get('/api/card/practice?after=1');
  const ja = await ra.json().catch(() => ({}));
  ok('…?after=1: answers, the database query runs (no after_error), nothing after a win or a loss yet (null); the cost is there',
    ra.ok() && 'after' in ja && ja.after === null && !ja.after_error && ja.cost && ja.cost.staked_main === 0, JSON.stringify(ja).slice(0, 300));
}
console.log('\nSIGNING IN ON THE CARD (v1.4.61)');
{
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  await ctx3.addInitScript(() => { localStorage.setItem('bjfHippo.roundPop', 'off'); localStorage.setItem('bjfHippo.leaveGuard', 'off'); });   // the round pop-up (v1.4.79) has its own test, in hippofigures
  const p3 = await ctx3.newPage();
  await p3.goto('/hippodrome/');
  await p3.waitForSelector('#tab-lookup .pad');
  const K3 = async (who, r) => { if (!(await p3.$(`#keys [data-${who}="${r}"]`))) await p3.click(`.seg-${who}`); await p3.click(`#keys [data-${who}="${r}"]`); if (await p3.$('#pickSkip')) await p3.click('#pickSkip'); };
  for (const r of ['10', '8']) await K3('you', r);
  await K3('dealer', '7');
  await p3.click('[data-did="S"]');
  await K3('dealer', '10');
  await p3.waitForTimeout(2500);
  ok('signed out, the round done: no Run analysis button (v1.4.101); nothing popped up', !(await p3.$('#analyseNow')) && !(await p3.$('#signinSheet')));
  const before = cardRows().length;
  await p3.click('#stripSignIn');
  await p3.waitForSelector('#signinSheet', { timeout: 5000 }).catch(() => {});
  ok('"sign in for feedback": the sign-in screen', !!(await p3.$('#signinSheet')));
  await p3.fill('#siUser', 'coachtest'); await p3.fill('#siPass', PW);
  await p3.click('#siGo');
  await p3.waitForFunction(() => !document.getElementById('signinSheet'), null, { timeout: 15000 }).catch(() => {});
  let got = false;
  for (let i = 0; i < 60 && !got; i++) { got = cardRows().length > before; if (!got) await p3.waitForTimeout(500); }
  ok('…signed in on the card: the screen closes and the coach answers', !(await p3.$('#signinSheet')) && got);
  ok('…and the hand on this phone is in his account now', d1(`SELECT COUNT(*) n FROM real_sessions WHERE user_id = 'u-e2e-coach' AND deleted = 0 AND data_json LIKE '%"10","8"%'`)[0].n === 1);
  await ctx3.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
