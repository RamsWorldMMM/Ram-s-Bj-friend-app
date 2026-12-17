// End-to-end: "Submit to ChatGPT" (v1.4.27), the real button against a FAKE
// GitHub on this machine — nothing reaches Ram's repository.
//
// The reply now comes as soon as the files are built; GitHub is written behind
// it and the page then says "On GitHub at …", or plainly why not. The fake
// GitHub answers as slowly as the real one (about 3 s for a send), so this
// checks that he is not kept waiting for it, that every changed file goes up in
// one commit, and that a GitHub failure is reported rather than swallowed.
//
// Not part of `npm test`: it needs a browser and a running local Worker started
// with the fake GitHub's address:
//
//   export BJF_E2E_STATE=$(mktemp -d)
//   npx wrangler d1 execute rams-bj-friend --local --persist-to "$BJF_E2E_STATE" --file=schema.sql
//   npx wrangler dev --local --persist-to "$BJF_E2E_STATE" --port 8787 \
//     --var GITHUB_TOKEN:fake --var GITHUB_API:http://127.0.0.1:8799 &
//   node tests/e2e/publish.e2e.mjs
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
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
if (/^https:\/\/rams-bj-friend/.test(BASE)) { console.error('This test runs against a local Worker only.'); process.exit(2); }

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'rams-bj-friend',
  '--local', '--persist-to', STATE, '--json', '--command', sql],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

// ------------------------------------------------------------ the fake GitHub
const gh = { files: new Map(), head: 'c0', tree: 't0', n: 0, commits: [], trees: new Map(), byId: new Map(), fail: false, calls: [] };
const DELAY = { 'GET contents': 450, 'GET branches': 350, 'POST trees': 1300, 'POST commits': 600, 'PATCH refs': 450, 'PUT contents': 900 };
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    const url = new URL(req.url, 'http://x');
    const rest = url.pathname.replace(/^\/repos\/[^/]+\/[^/]+\//, '');
    const kind = req.method + ' ' + rest.split('/')[rest.startsWith('git/') ? 1 : 0];
    gh.calls.push(req.method + ' ' + rest);
    await sleep(DELAY[kind] || 300);
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (gh.fail && req.method !== 'GET') return send(500, { message: 'GitHub is having a bad day' });
    if (req.method === 'GET' && rest.startsWith('contents/')) {
      const path = decodeURIComponent(rest.slice(9));
      if (!gh.files.has(path)) return send(404, { message: 'Not Found' });
      return send(200, { sha: 's-' + gh.n, encoding: 'base64', content: Buffer.from(gh.files.get(path)).toString('base64') });
    }
    if (req.method === 'GET' && rest.startsWith('branches/')) return send(200, { commit: { sha: gh.head, commit: { tree: { sha: gh.tree } } } });
    if (req.method === 'POST' && rest === 'git/trees') { const id = 't' + (++gh.n); gh.trees.set(id, JSON.parse(body)); return send(201, { sha: id }); }
    if (req.method === 'POST' && rest === 'git/commits') { const id = 'c' + (++gh.n) + 'abcdef'; gh.byId.set(id, JSON.parse(body)); return send(201, { sha: id }); }
    if (req.method === 'PATCH' && rest.startsWith('git/refs/heads/')) {
      const b = JSON.parse(body), c = gh.byId.get(b.sha);
      if (!c || c.parents[0] !== gh.head) return send(422, { message: 'Update is not a fast forward' });
      const t = gh.trees.get(c.tree).tree;
      t.forEach((e) => gh.files.set(e.path, e.content));
      gh.head = b.sha; gh.tree = c.tree;
      gh.commits.push({ message: c.message, paths: t.map((e) => e.path) });
      return send(200, { object: { sha: b.sha } });
    }
    if (req.method === 'PUT' && rest.startsWith('contents/')) {
      const path = decodeURIComponent(rest.slice(9)), b = JSON.parse(body);
      gh.files.set(path, Buffer.from(b.content, 'base64').toString('utf8'));
      gh.commits.push({ message: b.message, paths: [path] });
      return send(201, { content: { sha: 'x' }, commit: { sha: 'p' + (++gh.n) + 'abcdef' } });
    }
    return send(404, { message: 'Not Found' });
  });
});
await new Promise((r) => server.listen(8799, '127.0.0.1', r));

// ------------------------------------------------------- Ram's account, here
const PW = 'e2e-publish-123';
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  const b64 = (x) => Buffer.from(x).toString('base64');
  d1(`INSERT INTO users (id, username, password_hash, password_salt, iterations)
      VALUES ('u-e2e-ram', 'ram', '${b64(bits)}', '${b64(salt)}', 100000)
      ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash,
        password_salt = excluded.password_salt, iterations = excluded.iterations`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 412, height: 860 }, baseURL: BASE });
const login = await context.request.post('/api/login', { data: { username: 'ram', password: PW } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

const ready = () => page.waitForFunction(() => typeof state !== 'undefined' && !document.getElementById('bjfInPlayCover'), null, { timeout: 20000 });
const playRound = async () => {
  await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
  await page.waitForFunction(() => state.phase === 'ready');
  await page.evaluate(() => {
    document.getElementById('boxCount').value = '1';
    window.buildWagerCards();
    applyBet(0, { main: 200, pairs: 0, trilux: 0, super: 0 });
    updateExposure();
    document.getElementById('dealBtn').click();
  });
  for (let i = 0; i < 60; i++) {
    const phase = await page.evaluate(() => state.phase);
    if (phase === 'complete') break;
    if (phase === 'player') {
      await page.waitForFunction(() => state.phase !== 'player' || (!actionLocked && !document.body.classList.contains('revealing')
        && !!document.querySelector('.action-grid button[data-action]:not([disabled])')), null, { timeout: 10000 });
      await page.evaluate(() => {
        if (state.phase !== 'player') return;
        const b = document.querySelector('.action-grid button[data-action="S"]:not([disabled])') || document.querySelector('.action-grid button[data-action]:not([disabled])');
        b && b.click();
      });
    }
    await sleep(200);
  }
  await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 10000 });
};
const note = () => page.evaluate(() => (document.getElementById('publishNote') || {}).textContent || '');
/** Presses the button; returns ms until it said "Sent", and ms until GitHub was confirmed (or failed). */
const press = async (doneRe) => {
  const t0 = Date.now();
  await page.click('#publishDataBtn');
  await page.waitForFunction(() => /^Sent/.test(document.getElementById('publishNote').textContent), null, { timeout: 15000 });
  const sent = Date.now() - t0;
  await page.waitForFunction((re) => new RegExp(re).test(document.getElementById('publishNote').textContent), doneRe, { timeout: 30000 });
  return { sent, done: Date.now() - t0 };
};

console.log('\nSUBMIT TO CHATGPT — against a fake GitHub as slow as the real one');
ok('signs in as ram (the publishing account)', login.ok(), String(login.status()));
await page.goto('/');
await ready();
await sleep(1500);
await playRound();
await playRound();
await sleep(1500);                                   // the rounds sync
await page.waitForSelector('#publishDataBtn:not(.hidden)', { timeout: 15000 });
ok('the button is there for ram', true);

let t = await press('^On GitHub at');
ok(`"Sent" at once — in ${t.sent} ms, not after GitHub`, t.sent < 2000, String(t.sent));
ok(`…then "On GitHub at …" when it has landed (${t.done} ms)`, /On GitHub at .* ChatGPT can now read \d+ rounds from \d+ session/.test(await note()), await note());
ok('…all six files in ONE commit on the fake GitHub', gh.commits.length === 1 && gh.commits[0].paths.length === 6, JSON.stringify(gh.commits));
ok('…and what landed is his play', (() => { try { return JSON.parse(gh.files.get('data/summary.json')).lifetime.rounds >= 2; } catch { return false; } })());
const logRow = d1(`SELECT status, files_written, commit_sha FROM publish_log ORDER BY started_at DESC LIMIT 1`)[0];
ok('the send is logged as done, with its commit', logRow && logRow.status === 'done' && logRow.files_written === 6 && /^c\d+abc/.test(logRow.commit_sha), JSON.stringify(logRow));

// The six summaries, not the raw-shoe archive that Submit also fills in
// behind it, a few shoe files at a time (data/rounds/).
const digestCommits = () => gh.commits.filter((c) => c.paths.some((p) => !p.startsWith('data/rounds/')));
const before = digestCommits().length;
t = await press('^On GitHub at');
ok(`pressed again with nothing new: "Sent" in ${t.sent} ms, the summaries not rewritten`, t.sent < 2000 && digestCommits().length === before, `${t.sent} ms, ${JSON.stringify(digestCommits().map((c) => c.paths))}`);

gh.fail = true;
await playRound();
await sleep(1500);
t = await press('^Could not save to GitHub');
ok(`GitHub refuses: still "Sent" at once (${t.sent} ms)…`, t.sent < 2000, String(t.sent));
ok('…then it says plainly that GitHub did not take it, and to press again', /Could not save to GitHub: .*500.* Your play is still saved here — press Submit again\./.test(await note()), await note());
ok('…and the log says error', d1(`SELECT status FROM publish_log ORDER BY started_at DESC LIMIT 1`)[0].status === 'error');
gh.fail = false;
t = await press('^On GitHub at');
ok('GitHub back: the next press lands it, in one commit', digestCommits().length === before + 1, JSON.stringify(digestCommits().map((c) => c.paths.length)));

ok('no page errors', errors.length === 0, errors.join(' | '));
console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
