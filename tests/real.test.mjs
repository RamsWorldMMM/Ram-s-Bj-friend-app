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
ok('"New shoe" taps (v1.4.104): the times are kept; anything not a time is dropped; none: no field', (() => {
  const x = cleanSession(visit({ shoe_marks: ['2026-12-24T21:14:05.120Z', 'soon', 42, '2026-12-24T22:01:00.000Z', { t: 1 }] }));
  return JSON.stringify(x.shoe_marks) === '["2026-12-24T21:14:05.120Z","2026-12-24T22:01:00.000Z"]' && !('shoe_marks' in cleanSession(visit()))
    && !('shoe_marks' in cleanSession(visit({ shoe_marks: ['never'] })));
})());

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
ok('…no "what he did" entered: no such figures', !('played_differently_from_the_card' in R3.looked_up_on_the_card) && !('decisions_entered' in R3.looked_up_on_the_card));

// What he did (v1.4.35): a doubled 11, a split pair of 8s, and a 16 v 10 he stood on.
const did = cleanSession({ id: 'visit-0006-abcd', casino: 'hippodrome', played_on: '2026-12-26', updated_at: '2026-12-26T23:00:00.000Z',
  lookups: [
    { id: 'd1', cards: ['5', '6', '8'], up: '5', answer: 'D', situation: 'Hard 11 v 5', box: 1, doubled: true, result: 'won', units: 2,
      suits: ['H', 'X', ''], up_suit: 'D', side: { pairs: 'No pair', trilux: 'Straight', super3: 'paid me a fortune' },
      steps: [{ cards: ['5', '6'], answer: 'D', did: 'D', situation: 'Hard 11 v 5' }] },
    { id: 'd2', cards: ['8', '3', '10'], up: '6', answer: 'D', situation: 'Hard 11 v 6', box: 1, hand: 1, split: true, doubled: true,
      steps: [{ cards: ['8', '8'], answer: 'P', did: 'P', situation: 'Pair of 8s v 6' }, { cards: ['8', '3'], answer: 'D', did: 'D', situation: 'Hard 11 v 6' }] },
    { id: 'd3', cards: ['10', '6'], up: '10', answer: 'H', situation: 'Hard 16 v 10', box: 2,
      result: 'lost', units: -1,
      steps: [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10', implied: true }, { cards: ['10'], answer: 'H', did: 'S' }, { cards: ['9', '9'], answer: 'X', did: 'S' }] },
    { id: 'd4', cards: ['10', '6'], up: '10', answer: 'H', situation: 'Hard 16 v 10', box: 1, hand: 7, split: 'yes',
      result: 'won big', units: 50,
      steps: [{ cards: ['10', '6'], answer: 'H', did: 'S', situation: 'Hard 16 v 10' }] },
  ] });
const [d1e, d2e, d3e, d4e] = did.lookups;
ok('what he did is kept: doubled, split hand 1, each decision with what the card said', d1e.doubled === true && d1e.steps[0].did === 'D'
  && d2e.hand === 1 && d2e.split === true && d2e.steps.map((x) => x.did).join() === 'P,D', JSON.stringify(d2e));
ok('…broken decisions dropped, odd fields ignored (hand 7, split "yes")', d3e.steps.length === 1 && !('hand' in d4e) && !('split' in d4e) && !('doubled' in d3e));
ok('…won or lost kept in bets (doubled win +2, loss −1); a broken one dropped', d1e.result === 'won' && d1e.units === 2 && d3e.result === 'lost' && d3e.units === -1
  && !('result' in d4e) && !('units' in d4e) && !('result' in d2e));
ok('…suits, the dealer\'s suit and the side bets kept; unknown suits and names dropped', d1e.suits.join() === 'H,,' && d1e.up_suit === 'D'
  && d1e.side.pairs === 'No pair' && d1e.side.trilux === 'Straight' && !('super3' in d1e.side) && !('suits' in d2e) && !('side' in d2e), JSON.stringify(d1e));
ok('…his bets in £ kept (main, Pairs); nonsense and zeros dropped', JSON.stringify(cleanSession({ id: 'visit-0008-abcd', casino: 'hippodrome', played_on: '2026-12-24',
  lookups: [{ cards: ['9', '9'], up: '7', answer: 'S', bet: { main: 400, pairs: 200, trilux: 0, super3: 'lots' } }] }).lookups[0].bet) === '{"main":400,"pairs":200}');
ok('a TriLux three of a kind settled at the Hippodrome\'s 33 to 1 keeps its mark through sync; anything else is dropped (v1.4.109)', (() => {
  const L = (x) => cleanSession({ id: 'visit-0006-abcd', casino: 'hippodrome', played_on: '2026-12-24',
    lookups: [{ cards: ['9', '9'], up: '9', answer: 'S', bet: { main: 50, trilux: 10 }, side: { trilux: 'Three of a kind' }, side_money: 330, ...x }] }).lookups[0];
  return L({ triluxTrips: 33 }).triluxTrips === 33 && L({ triluxTrips: 33 }).side.trilux === 'Three of a kind' && !('triluxTrips' in L({}))
    && !('triluxTrips' in L({ triluxTrips: 300 })) && !('triluxTrips' in L({ triluxTrips: '33' }));
})());
{
  const k = cleanSession({ id: 'visit-0009-abcd', casino: 'hippodrome', played_on: '2026-12-24', net: 350, net_source: 'card',
    lookups: [{ cards: ['10', '9'], up: '6', answer: 'S', money: 400, side_money: -50 }, { cards: ['10', '6'], up: '10', answer: 'H', money: 'x' }] });
  ok('…the card\'s tally kept: net with net_source "card", each hand\'s £', k.net === 350 && k.net_source === 'card' && k.lookups[0].money === 400 && k.lookups[0].side_money === -50 && !('money' in k.lookups[1]));
  ok('…and a result he typed has no net_source', !('net_source' in cleanSession({ id: 'visit-0010-abcd', casino: 'hippodrome', played_on: '2026-12-24', net: -200, net_source: 'me' })));
}
ok('…the round a hand was in and the dealer\'s suits kept (bad ones dropped)', (() => {
  const k = cleanSession({ id: 'visit-0011-abcd', casino: 'hippodrome', played_on: '2026-12-24',
    lookups: [{ cards: ['9', '9'], up: '7', answer: 'S', round: 'r1abc', dealer_suits: ['H', 'X', 'S'] }, { cards: ['9', '9'], up: '7', answer: 'S', round: 'bad round!' }] }).lookups;
  return k[0].round === 'r1abc' && k[0].dealer_suits.join() === 'H,,S' && !('round' in k[1]);
})());
ok('…a side bet played without Pairs (TriLux only) is kept too', cleanSession({ id: 'visit-0007-abcd', casino: 'hippodrome', played_on: '2026-12-24',
  lookups: [{ cards: ['9', '9'], up: '7', answer: 'S', side: { trilux: 'Flush' } }] }).lookups[0].side.trilux === 'Flush');
ok('…a stand the card worked out (the dealer drew) is marked as such', d3e.steps[0].implied === true && !('implied' in d1e.steps[0]));
const R4 = summariseReal([did], ['Hard 16 v 10']);
const L4 = R4.looked_up_on_the_card;
ok('summarised: 5 decisions entered, 2 hands doubled', L4.decisions_entered === 5 && L4.doubled_hands === 2, JSON.stringify(L4));
ok('…played differently from the card: Hard 16 v 10 twice (card Hit, he stood), also a practice leak', L4.played_differently_from_the_card.length === 1
  && L4.played_differently_from_the_card[0].situation === 'Hard 16 v 10' && L4.played_differently_from_the_card[0].times === 2
  && L4.played_differently_from_the_card[0].card_said === 'H' && L4.played_differently_from_the_card[0].he_did.S === 2
  && L4.played_differently_from_the_card[0].also_a_practice_leak === true, JSON.stringify(L4.played_differently_from_the_card));
ok('…called real mistakes, with no accuracy figure', /real mistakes at the table/.test(L4.note) && /no accuracy figure/.test(L4.note) && !('accuracy' in L4));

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

console.log('\nDELETED STAYS DELETED (v1.4.60)');
{
  const v = cleanSession({ id: 'visit-del-0001', casino: 'hippodrome', played_on: '2026-12-19', updated_at: '2026-12-19T10:00:00.000Z',
    lookups: [{ cards: ['A', 'A'], up: 'A', answer: 'H' }] });
  await repo.saveRealSession(db, 'u-ram', v);
  await repo.deleteRealSession(db, 'u-ram', v.id);
  const back = await repo.saveRealSession(db, 'u-ram', { ...v, updated_at: '2026-12-19T23:00:00.000Z' });
  ok('a phone still holding a deleted visit cannot bring it back (even a newer copy)', back === 'deleted'
    && !(await repo.listRealSessions(db, 'u-ram')).some((x) => x.id === v.id), String(back));
  ok('…and phones are told which visits were deleted', (await repo.deletedRealSessionIds(db, 'u-ram')).includes(v.id));
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
