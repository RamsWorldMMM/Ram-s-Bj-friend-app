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
await page.click('[data-bset="main"][data-v="400"]');
await page.click('[data-bset="pairs"][data-v="100"]');
await page.click('[data-tab="lookup"]');
ok('before any round: the strip says the coach looks after every round', /AI coach The AI coach looks at the session after every round you finish/i.test(await strip()), await strip());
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
ok('…about tonight: 1 round, 1 hand, with Pairs advice', A.rounds === 1 && A.hands === 1 && (A.side_bets_advice || []).some((x) => x.product === 'Pairs'), JSON.stringify(A).slice(0, 400));
ok('…never "raise" for a side bet', (A.side_bets_advice || []).every((x) => !/raise/i.test(x.advice) || /Do not raise/.test(x.advice)));
ok('the strip on Lookup: the side-bet advice and what to do next', /AI coach Pairs (Lower it|Stop playing it|Do not raise|Keep as is)/i.test(await strip()) && (await strip()).length > 40, await strip());
if (!mock) console.log('        coach: ' + JSON.stringify(A));

console.log('\nHISTORY AND "ANALYSE WITH AI"');
await page.click('#coachStrip [data-tab="history"]');
await page.waitForSelector('#coachPanel');
const panel = async () => (await page.innerText('#coachPanel')).replace(/\s+/g, ' ');
ok('"more": History, the coach\'s answers in full, "Where the money goes" among them', /This session/.test(await panel()) && /Where the money goes/.test(await panel()) && /Side bets/.test(await panel())
  && /Where the mistakes are/.test(await panel()) && /Next/.test(await panel()), (await panel()).slice(0, 300));
ok('…and the round below it, with the dealer bust and "Won £400"', /Won £400/.test(await page.innerText('#tab-history .hround')) && /Bust 26/.test(await page.innerText('#tab-history .hround')));
ok('his instructions to the AI: folded away to one line ("· none yet ▸")', /Your instructions to the AI · none yet ▸/.test(await panel()) && !(await page.$('#askAdd')), await panel());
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
ok('…and tapping the line folds it away again: "Your instructions to the AI · 1 ▸"', /Your instructions to the AI · 1 ▸/.test(await panel()) && !(await page.$('#askAdd')), await panel());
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
await page.waitForFunction(() => /Pairs/.test((document.getElementById('coachStrip') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
ok('after a reload the strip shows the latest advice', /AI coach Pairs/i.test(await strip()), await strip());
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
await ctx2.request.post('/api/login', { data: { username: 'coachtest', password: PW } });
const p2 = await ctx2.newPage();
await p2.goto('/hippodrome/');
await p2.waitForSelector('#tab-lookup .pad');
await p2.click('[data-tab="history"]');
await p2.waitForFunction(() => document.querySelectorAll('#tab-history .hround').length >= 2, null, { timeout: 10000 }).catch(() => {});
ok('another phone, signed in: History brings in the same night, both rounds', (await p2.$$('#tab-history .hround')).length === 2, String((await p2.$$('#tab-history .hround')).length));
ok('…and the coach\'s latest answers', /Side bets/.test(await p2.innerText('#coachPanel')));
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
console.log('\nSIGNING IN ON THE CARD (v1.4.61)');
{
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE });
  const p3 = await ctx3.newPage();
  await p3.goto('/hippodrome/');
  await p3.waitForSelector('#tab-lookup .pad');
  const K3 = async (who, r) => { if (!(await p3.$(`#keys [data-${who}="${r}"]`))) await p3.click(`.seg-${who}`); await p3.click(`#keys [data-${who}="${r}"]`); if (await p3.$('#pickSkip')) await p3.click('#pickSkip'); };
  for (const r of ['10', '8']) await K3('you', r);
  await K3('dealer', '7');
  await p3.click('[data-did="S"]');
  await K3('dealer', '10');
  await p3.waitForTimeout(2500);
  ok('signed out, the round done: "Next round" and "Analyse with AI"; nothing popped up', !!(await p3.$('#nextRound')) && !!(await p3.$('#analyseNow')) && !(await p3.$('#signinSheet')));
  const before = cardRows().length;
  await p3.click('#analyseNow');
  await p3.waitForSelector('#signinSheet', { timeout: 5000 }).catch(() => {});
  ok('"Analyse with AI": the sign-in screen', !!(await p3.$('#signinSheet')));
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
