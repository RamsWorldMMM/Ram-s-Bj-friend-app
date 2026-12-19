/* Real sessions (v1.4.30): casino visits Ram logs afterwards.
 * src/real.js checks what the page sends and summarises it for the coach;
 * src/repo.js keeps it (newer copy wins, deletes are soft); the lifetime facts
 * and the ChatGPT files carry it beside practice. Real SQLite, GitHub faked. */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { d1 } from './helpers/d1.mjs';
import { ensureSchema } from '../src/migrate.js';
import * as repo from '../src/repo.js';
import { cleanSession, summariseReal } from '../src/real.js';
import { publishDigests } from '../src/publish.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(70)} ${cond ? '' : extra}`); cond ? pass++ : fail++; };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

console.log('\nREAL SESSIONS — what the page sends');
const visit = (over = {}) => ({
  id: 'visit-0001-abcd', casino: 'hippodrome', played_on: '2026-12-24', hours: 3, cash_in: 2000, cash_out: 1450,
  boxes: 2, main_bet: 100, side_bets: { pairs: 25, trilux: 25, super: 0 }, notes: 'tired by the end',
  hands: [
    { cards: ['10', '6'], up: '10', did: 'S', best: 'H', correct: false, situation: 'Hard 16 v 10', result: 'lost', amount: -100 },
    { cards: ['6', '5'], up: '6', did: 'D', best: 'D', correct: true, situation: 'Hard 11 v 6', result: 'won', amount: 200 },
    { cards: ['A', '7'], up: '9', did: 'S', best: 'H', correct: false, situation: 'Soft 18 v 9', result: 'lost' },
    { cards: ['A', '7'], up: '9', did: 'S', best: 'H', correct: false, situation: 'Soft 18 v 9', result: 'push' },
  ],
  updated_at: '2026-12-25T01:00:00.000Z', ...over,
});
const c = cleanSession(visit());
ok('a visit is kept with its hands, the Hippodrome in £', c.hands.length === 4 && c.currency === '£' && c.casino_name === 'Hippodrome, London');
ok('no date or no valid id: refused', throws(() => cleanSession(visit({ played_on: 'Christmas' }))) && throws(() => cleanSession(visit({ id: 'x' }))));
ok('a hand without two cards, a dealer card or a move is dropped', cleanSession(visit({ hands: [{ cards: ['10'], up: '6', did: 'S' }, { cards: ['10', '6'], did: 'S' }, { cards: ['10', '6'], up: '6' }] })).hands.length === 0);
ok('a figure not given stays unknown, not 0', (() => { const x = cleanSession(visit({ hours: null, net: '', cash_in: undefined })); return x.hours === null && x.net === null && x.cash_in === null; })());
ok('an unknown casino is "other"; MBS is in S$', cleanSession(visit({ casino: 'vegas' })).casino === 'other' && cleanSession(visit({ casino: 'mbs' })).currency === 'S$');

console.log('\nTHE FACTS THE COACH READS');
const mbs = cleanSession(visit({ id: 'visit-0002-abcd', casino: 'mbs', played_on: '2026-11-02', hours: 2, cash_in: 5000, cash_out: 6100,
  hands: [{ cards: ['10', '6'], up: '10', did: 'H', best: 'R', correct: false, situation: 'Hard 16 v 10', result: 'bust' }] }));
const R = summariseReal([c, mbs], ['Soft 18 v 9', 'Hard 12 v 3']);
ok('two visits, by casino, in their own money', R.visits === 2 && R.by_casino.hippodrome.net === -550 && R.by_casino.mbs.net === 1100 && R.by_casino.mbs.currency === 'S$');
ok('…with result per hour', R.by_casino.hippodrome.net_per_hour === -183.33 && R.by_casino.mbs.net_per_hour === 550);
ok('remembered hands: 5, of which 1 followed the chart', R.remembered_hands === 5 && R.remembered_hands_that_followed_the_chart === 1);
ok('mistakes grouped, most often first (Soft 18 v 9 twice, then Hard 16 v 10 twice)',
  R.remembered_mistakes.map((m) => m.situation + ':' + m.times).join() === 'Hard 16 v 10:2,Soft 18 v 9:2' || R.remembered_mistakes.map((m) => m.situation + ':' + m.times).join() === 'Soft 18 v 9:2,Hard 16 v 10:2',
  JSON.stringify(R.remembered_mistakes));
ok('the same mistake as in practice is named (Soft 18 v 9)', JSON.stringify(R.same_mistakes_as_in_practice) === '["Soft 18 v 9"]');
ok('no accuracy figure, and the memory caveat is there', !('accuracy' in R) && /not a fair sample/.test(R.note));
ok('visits listed oldest first, with what was remembered', R.visits_list[0].played_on === '2026-11-02' && R.visits_list[1].hands_remembered === 4);
ok('nothing logged: no facts', summariseReal([]) === null);
const quick = cleanSession({ id: 'visit-0003-abcd', casino: 'hippodrome', played_on: '2026-12-26', net: -300, updated_at: '2026-12-26T23:00:00.000Z' });
const R2 = summariseReal([c, quick], []);
ok('the simple form: just "lost £300" counts, beside a visit with cash in and out', quick.net === -300 && R2.by_casino.hippodrome.net === -850 && R2.visits_list[1].net === -300, JSON.stringify(R2.by_casino));

const card = cleanSession({ id: 'visit-0004-abcd', casino: 'hippodrome', played_on: '2026-12-24', updated_at: '2026-12-24T23:00:00.000Z',
  lookups: [
    { id: 'a1', cards: ['A', '7'], up: '9', answer: 'H', situation: 'Soft 18 v 9', at: '2026-12-24T21:00:00Z' },
    { id: 'a2', cards: ['A', '7'], up: '10', answer: 'H', situation: 'Soft 18 v 10', at: '2026-12-24T21:05:00Z' },
    { id: 'a3', cards: ['A', '7'], up: '9', answer: 'H', situation: 'Soft 18 v 9', at: '2026-12-24T21:30:00Z', box: 2, dealer: ['9', '7', '4'] },
    { cards: ['10'], up: '9', answer: 'H' },
  ] });
ok('hands looked up on the card are kept (a broken one dropped)', card.lookups.length === 3 && card.lookups[0].id === 'a1');
ok('…with the box it was, when he played several (none on older entries)', card.lookups[2].box === 2 && !('box' in card.lookups[0])
  && !('box' in cleanSession({ id: 'visit-0005-abcd', casino: 'hippodrome', played_on: '2026-12-24', lookups: [{ cards: ['9', '9'], up: '7', answer: 'S', box: 9 }] }).lookups[0]));
ok('…and the dealer\'s cards, face-up card first, when he added them', card.lookups[2].dealer.join() === '9,7,4' && !('dealer' in card.lookups[0]));
const R3 = summariseReal([card], ['Soft 18 v 9']);
ok('…summarised: 3 look-ups, Soft 18 v 9 twice — also a practice leak', R3.looked_up_on_the_card.hands === 3
  && R3.looked_up_on_the_card.most_looked_up[0].situation === 'Soft 18 v 9' && R3.looked_up_on_the_card.most_looked_up[0].times === 2
  && R3.looked_up_on_the_card.most_looked_up[0].also_a_practice_leak === true && R3.visits_list[0].hands_looked_up === 3, JSON.stringify(R3.looked_up_on_the_card));
ok('…and called what they are: unsure, not mistakes', /unsure of, not mistakes/.test(R3.looked_up_on_the_card.note));

console.log('\nKEPT IN THE ACCOUNT');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const db = d1(sqlite);
await ensureSchema(db);
sqlite.prepare(`INSERT INTO users (id, username, password_hash, password_salt, iterations) VALUES ('u-ram', 'ram', 'x', 'x', 1), ('u-other', 'other', 'x', 'x', 1)`).run();
ok('saved and listed', await repo.saveRealSession(db, 'u-ram', c) && (await repo.listRealSessions(db, 'u-ram')).length === 1);
const older = { ...c, notes: 'an older copy', updated_at: '2026-12-24T23:00:00.000Z' };
ok('an older copy from a phone that was offline does not overwrite the newer', (await repo.saveRealSession(db, 'u-ram', older)) === false
  && (await repo.listRealSessions(db, 'u-ram'))[0].notes === 'tired by the end');
ok('another account cannot write over it', await repo.saveRealSession(db, 'u-other', c).then(() => false, () => true));
ok('other accounts do not see it', (await repo.listRealSessions(db, 'u-other')).length === 0);
await repo.saveRealSession(db, 'u-ram', mbs);
await repo.deleteRealSession(db, 'u-ram', mbs.id);
ok('deleted: gone from the list', (await repo.listRealSessions(db, 'u-ram')).map((s) => s.id).join() === c.id);

console.log('\nSENT TO CHATGPT');
const files = new Map();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.startsWith('https://api.github.com/')) return realFetch(url, init);
  const rest = u.replace(/^https:\/\/api\.github\.com\/repos\/o\/n\//, '').split('?')[0];
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  if ((init.method || 'GET') === 'GET' && rest === 'branches/main') return json({ commit: { sha: 'c0', commit: { tree: { sha: 't0' } } } });
  if (init.method === 'POST' && rest === 'git/trees') { JSON.parse(init.body).tree.forEach((e) => files.set(e.path, e.content)); return json({ sha: 't1' }, 201); }
  if (init.method === 'POST' && rest === 'git/commits') return json({ sha: 'c1abcdef' }, 201);
  if (init.method === 'PATCH') return json({ object: { sha: 'c1abcdef' } });
  return json({ message: 'Not Found' }, 404);
};
await publishDigests({ DB: db, GITHUB_TOKEN: 't', GITHUB_OWNER: 'o', GITHUB_REPO: 'n' }, 'u-ram', { backlog: false, appVersion: 'test' });
globalThis.fetch = realFetch;
const sent = files.has('data/real_sessions.json') ? JSON.parse(files.get('data/real_sessions.json')) : null;
ok('data/real_sessions.json goes up with the practice files', !!sent && sent.sessions.length === 1 && sent.real_play.visits === 1, [...files.keys()].join());
ok('…saying what it is, and that remembered hands are not a fair sample', sent && /not a fair sample/.test(sent.what_this_is));

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
