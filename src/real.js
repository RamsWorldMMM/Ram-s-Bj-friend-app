/* REAL SESSIONS (v1.4.30): what Ram played at a casino, entered afterwards.
 *
 * He logs a visit (casino, date, hours, cash in and out, boxes, usual bets) and
 * the hands he remembers; the page grades each remembered hand against that
 * casino's chart (/hippodrome/card.js, /mbs/rules.js) before it is saved. This
 * file checks what arrives and turns every visit into the compact facts the AI
 * coach and ChatGPT read beside his practice figures.
 *
 * Remembered hands are not a fair sample: big and painful hands are remembered,
 * ordinary ones are not. The facts say so, and carry no "accuracy at the casino"
 * figure that would pretend otherwise — only how many remembered hands followed
 * the chart.
 */

export const CASINOS = {
  hippodrome: { name: 'Hippodrome, London', currency: '£' },
  mbs: { name: 'Marina Bay Sands, Singapore', currency: 'S$' },
  other: { name: 'Other casino', currency: '' },
};
const ACTIONS = ['H', 'S', 'D', 'P', 'R'];
const RESULTS = ['won', 'lost', 'push', 'blackjack', 'bust', 'surrendered'];
const SUITS = ['S', 'H', 'D', 'C'];
const SIDE_NAMES = ['No pair', 'Perfect pair', 'Colour pair', 'Mixed pair', 'Mini Royal', 'Straight flush', 'Three of a kind',
  'Straight', 'Flush', 'Suited trips', 'No qualifying hand'];
// Empty is unknown, not zero: Number(null) and Number('') are both 0, which
// turned "hours not given" into "0 hours" and "result not given yet" into £0.
const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const str = (x, n) => String(x == null ? '' : x).slice(0, n);

/** Checks and trims a session sent by the page. Throws with a plain reason. */
export function cleanSession(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('No session sent.');
  const id = str(raw.id, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new Error('The session has no valid id.');
  const casino = CASINOS[raw.casino] ? raw.casino : 'other';
  const playedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.played_on || '')) ? raw.played_on : null;
  if (!playedOn) throw new Error('The session needs a date.');
  const hands = (Array.isArray(raw.hands) ? raw.hands : []).slice(0, 300).map((h) => ({
    cards: (Array.isArray(h.cards) ? h.cards : []).slice(0, 8).map((c) => str(c, 3)),
    up: str(h.up, 3),
    did: ACTIONS.includes(h.did) ? h.did : null,
    best: ACTIONS.includes(h.best) ? h.best : null,
    correct: h.correct === true,
    situation: str(h.situation, 60),
    result: RESULTS.includes(h.result) ? h.result : null,
    amount: num(h.amount),
    note: str(h.note, 200),
  })).filter((h) => h.cards.length >= 2 && h.up && h.did);
  // When he tapped "New shoe" on the Hippodrome card (v1.4.104): the times only,
  // so his rounds can be grouped by shoe. Nothing about the cards.
  const shoeMarks = (Array.isArray(raw.shoe_marks) ? raw.shoe_marks : []).slice(-200).map((t) => str(t, 40))
    .filter((t) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t) && !Number.isNaN(Date.parse(t)));
  return {
    ...(shoeMarks.length ? { shoe_marks: shoeMarks } : {}),
    id, casino, played_on: playedOn,
    currency: CASINOS[casino].currency || str(raw.currency, 4),
    casino_name: casino === 'other' ? str(raw.casino_name, 60) || 'Other casino' : CASINOS[casino].name,
    hours: num(raw.hours), cash_in: num(raw.cash_in), cash_out: num(raw.cash_out),
    // Won (+) or lost (−) on the visit: the one figure the simple form asks for.
    net: num(raw.net),
    // 'card': the result is the Hippodrome card's own tally (v1.4.49); absent: he typed it.
    ...(raw.net_source === 'card' ? { net_source: 'card' } : {}),
    boxes: num(raw.boxes), main_bet: num(raw.main_bet),
    side_bets: Object.fromEntries(Object.entries(raw.side_bets && typeof raw.side_bets === 'object' ? raw.side_bets : {})
      .slice(0, 6).map(([k, v]) => [str(k, 20), num(v)])),
    side_hits: str(raw.side_hits, 300),
    notes: str(raw.notes, 1000),
    hands,
    // Hands he looked up on the Hippodrome card at the table (v1.4.32): what he
    // was unsure of, not what he did. Saved by the card itself.
    lookups: (Array.isArray(raw.lookups) ? raw.lookups : []).slice(0, 600).map((l) => ({
      id: str(l.id, 12),
      cards: (Array.isArray(l.cards) ? l.cards : []).slice(0, 8).map((c) => str(c, 3)),
      up: str(l.up, 3),
      answer: ACTIONS.includes(l.answer) ? l.answer : null,
      situation: str(l.situation, 60),
      at: str(l.at, 40),
      // Which box, when he played several (v1.4.33); older entries have none.
      ...(Number.isInteger(l.box) && l.box >= 1 && l.box <= 7 ? { box: l.box } : {}),
      // The dealer's cards, face-up card first, when he added his draws (v1.4.34).
      ...(Array.isArray(l.dealer) && l.dealer.length > 1 ? { dealer: l.dealer.slice(0, 12).map((c) => str(c, 3)) } : {}),
      // What he did (v1.4.35): each decision with what the card said then; a
      // split box's hands are numbered; a doubled hand is marked.
      ...(Number.isInteger(l.hand) && l.hand >= 1 && l.hand <= 4 ? { hand: l.hand } : {}),
      ...(l.split === true ? { split: true } : {}),
      ...(l.doubled === true ? { doubled: true } : {}),
      ...(Array.isArray(l.steps) && l.steps.length ? { steps: l.steps.slice(0, 12).map((x) => ({
        cards: (Array.isArray(x && x.cards) ? x.cards : []).slice(0, 8).map((c) => str(c, 3)),
        answer: ACTIONS.includes(x && x.answer) ? x.answer : null,
        did: ACTIONS.includes(x && x.did) ? x.did : null,
        situation: str(x && x.situation, 60),
        // Stood because the dealer drew (he had finished), not tapped.
        ...(x && x.implied === true ? { implied: true } : {}),
        // What it cost against the card's play, per £1 bet (the engine's figure, v1.4.51).
        ...(x && num(x.ev_cost) != null && num(x.ev_cost) >= 0 && num(x.ev_cost) <= 10 ? { ev_cost: num(x.ev_cost) } : {}),
      })).filter((x) => x.cards.length >= 2 && x.answer && x.did) } : {}),
      // A TriLux three of a kind settled at the Hippodrome's 33 to 1 (v1.4.109); without it, 30.
      ...(l.triluxTrips === 33 ? { triluxTrips: 33 } : {}),
      // Suits where he tapped them, and what the side bets paid (v1.4.39).
      ...(Array.isArray(l.suits) && l.suits.some((x) => SUITS.includes(x)) ? { suits: l.suits.slice(0, 8).map((x) => (SUITS.includes(x) ? x : '')) } : {}),
      ...(SUITS.includes(l.up_suit) ? { up_suit: l.up_suit } : {}),
      // Only the side bets he plays are there (v1.4.43): any of the three.
      ...(l.side && typeof l.side === 'object' && ['pairs', 'trilux', 'super3'].some((k) => SIDE_NAMES.includes(l.side[k])) ? { side: {
        ...(SIDE_NAMES.includes(l.side.pairs) ? { pairs: l.side.pairs } : {}),
        ...(SIDE_NAMES.includes(l.side.trilux) ? { trilux: l.side.trilux } : {}),
        ...(SIDE_NAMES.includes(l.side.super3) ? { super3: l.side.super3 } : {}),
      } } : {}),
      // The round it was in, and the dealer's suits (v1.4.50): what History shows.
      ...(typeof l.round === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(l.round) ? { round: l.round } : {}),
      ...(Array.isArray(l.dealer_suits) && l.dealer_suits.some((x) => SUITS.includes(x)) ? { dealer_suits: l.dealer_suits.slice(0, 12).map((x) => (SUITS.includes(x) ? x : '')) } : {}),
      // His bets on the box, in £, from the card's Bets tab (v1.4.45).
      ...cleanBet(l.bet),
      // His main bet on this hand (v1.4.51).
      ...(num(l.stake) != null && num(l.stake) > 0 && num(l.stake) <= 100000 ? { stake: num(l.stake) } : {}),
      // What the hand made in £ (main), and the side bets on the box's first hand (v1.4.49).
      ...(num(l.money) != null && Math.abs(num(l.money)) <= 1e6 ? { money: num(l.money) } : {}),
      ...(num(l.side_money) != null && Math.abs(num(l.side_money)) <= 1e7 ? { side_money: num(l.side_money) } : {}),
      // Won, lost or push, in bets (v1.4.36): a double counts two, a blackjack 1½.
      ...(RESULTS.includes(l.result) && Number.isFinite(l.units) && Math.abs(l.units) <= 8 ? { result: l.result, units: l.units } : {}),
    })).filter((l) => l.cards.length >= 2 && l.up && l.answer),
    updated_at: str(raw.updated_at, 40) || new Date().toISOString(),
  };
}

function cleanBet(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const bet = {};
  for (const k of ['main', 'pairs', 'trilux', 'super3']) {
    const v = num(raw[k]);
    if (v != null && v > 0 && v <= 100000) bet[k] = v;
  }
  return Object.keys(bet).length ? { bet } : {};
}

/** What the visit won or lost: the figure he gave, or cash out less cash in. */
export function netOf(s) {
  if (s.net != null) return s.net;
  return s.cash_in != null && s.cash_out != null ? s.cash_out - s.cash_in : null;
}

const lc = (s) => String(s || '').toLowerCase().replace(/, \d+ cards/, '').replace(/\s+\(a,\d+\)/, '').trim();

/** The facts about every real visit, for the coach. practiceLeaks: the practice
 *  leaks (situation labels) so the two can be compared. */
export function summariseReal(sessions, practiceLeaks = []) {
  const list = (sessions || []).slice().sort((a, b) => String(a.played_on).localeCompare(String(b.played_on)));
  if (!list.length) return null;
  const byCasino = {};
  const hands = [];
  for (const s of list) {
    const c = byCasino[s.casino] || (byCasino[s.casino] = { name: s.casino_name, currency: s.currency, visits: 0, hours: 0, net: 0, visits_with_cash: 0 });
    c.visits += 1;
    if (s.hours != null) { c.hours += s.hours; c.visits_with_hours = (c.visits_with_hours || 0) + 1; }
    const n = netOf(s);
    if (n != null) { c.net += n; c.visits_with_cash += 1; }
    for (const h of s.hands || []) hands.push({ ...h, casino: s.casino, played_on: s.played_on });
  }
  Object.values(byCasino).forEach((c) => {
    // Hours are optional: unknown, not zero, when he did not give them.
    c.hours = c.visits_with_hours ? Math.round(c.hours * 10) / 10 : null;
    c.net_per_hour = c.hours && c.visits_with_hours === c.visits_with_cash ? Math.round((c.net / c.hours) * 100) / 100 : null;
  });
  const wrong = hands.filter((h) => !h.correct);
  const bySit = {};
  for (const h of wrong) {
    const k = h.situation || '?';
    const e = bySit[k] || (bySit[k] = { situation: k, times: 0, chart_says: h.best, he_did: {} });
    e.times += 1;
    e.he_did[h.did] = (e.he_did[h.did] || 0) + 1;
  }
  const practice = new Set((practiceLeaks || []).map((l) => lc(l.situation || l)));
  // What he looked up on the card at the table: where he was unsure.
  const looks = [];
  for (const s of list) for (const l of s.lookups || []) looks.push(l);
  const bySpot = {};
  for (const l of looks) {
    const k = l.situation || '?';
    const e = bySpot[k] || (bySpot[k] = { situation: k, times: 0, card_said: l.answer });
    e.times += 1;
  }
  // Where he also told the card what he did (v1.4.35): the spots where he did
  // not do what it said. Named, never scored: these are hands he chose to enter.
  let decisions = 0;
  const off = {};
  for (const l of looks) for (const x of l.steps || []) {
    decisions += 1;
    if (x.did === x.answer) continue;
    const k = x.situation || '?';
    const e = off[k] || (off[k] = { situation: k, times: 0, card_said: x.answer, he_did: {} });
    e.times += 1;
    e.he_did[x.did] = (e.he_did[x.did] || 0) + 1;
  }
  const lookedUp = looks.length ? {
    hands: looks.length,
    most_looked_up: Object.values(bySpot).sort((a, b) => b.times - a.times).slice(0, 12)
      .map((e) => ({ ...e, also_a_practice_leak: practice.has(lc(e.situation)) })),
    ...(decisions ? {
      decisions_entered: decisions,
      doubled_hands: looks.filter((l) => l.doubled).length,
      played_differently_from_the_card: Object.values(off).sort((a, b) => b.times - a.times).slice(0, 12)
        .map((e) => ({ ...e, also_a_practice_leak: practice.has(lc(e.situation)) })),
    } : {}),
    note: 'Hands he checked on the Hippodrome card at the table: the spots he was unsure of, not mistakes. '
      + 'Where they are also practice leaks, that is the habit to fix. '
      + 'played_differently_from_the_card (when present): spots where he told the card what he did and it was not what the card said, '
      + 'so real mistakes at the table; name them. They are hands he chose to enter, so give no accuracy figure.',
  } : null;
  const mistakes = Object.values(bySit).sort((a, b) => b.times - a.times).slice(0, 12)
    .map((e) => ({ ...e, also_a_practice_leak: practice.has(lc(e.situation)) }));
  return {
    visits: list.length,
    by_casino: byCasino,
    visits_list: list.slice(-20).map((s) => ({
      played_on: s.played_on, casino: s.casino, hours: s.hours, cash_in: s.cash_in, cash_out: s.cash_out,
      net: netOf(s), currency: s.currency,
      boxes: s.boxes, main_bet: s.main_bet, side_bets: s.side_bets, side_hits: s.side_hits || undefined,
      notes: s.notes || undefined, hands_remembered: (s.hands || []).length,
      hands_looked_up: (s.lookups || []).length || undefined,
    })),
    remembered_hands: hands.length,
    remembered_hands_that_followed_the_chart: hands.length - wrong.length,
    remembered_mistakes: mistakes,
    same_mistakes_as_in_practice: mistakes.filter((m) => m.also_a_practice_leak).map((m) => m.situation),
    looked_up_on_the_card: lookedUp,
    note: 'Remembered hands are not a fair sample: big and painful hands are remembered, ordinary ones are not. '
      + 'Do not turn them into an accuracy figure; use them to see which mistakes carry over from practice.',
  };
}
