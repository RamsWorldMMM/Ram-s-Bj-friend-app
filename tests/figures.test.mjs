/* public/figures.js: the figures the app checks itself — books, exposure, side
 * bets per product, skill and luck. Pricing uses the live table's advisor, so
 * the decisions are valued under this game's rules (6D, S17, ENHC full loss).
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const store = new Map();
const ctx = {
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
};
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['../public/table/advisor.js', '../public/figures.js']) {
  vm.runInContext(readFileSync(new URL(f, import.meta.url), 'utf8'), ctx);
}
const A = ctx.BJFAdvisor, F = ctx.BJFFigures;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};
const card = (s) => ({ r: s.slice(0, -1), s: s.slice(-1) });

console.log('\nFIGURES — pricing decisions under this game\'s rules');
{
  const b = F.baseline(A);
  ok('main game: perfect play loses about half a percent (6D S17 ENHC)', b.mainEdge < -0.003 && b.mainEdge > -0.009, String(b.mainEdge));
  ok('every side bet has a negative expectation', b.side.pairs < 0 && b.side.trilux < 0 && b.side.super < 0, JSON.stringify(b.side));
  ok('card names translate to advisor codes', F.codeOf(card('K♣')) === 'KC' && F.codeOf('10♥') === '10H' && F.codeOf('A♠') === 'AS');

  const v = (hand, up, chosen, chart, bet = 100, opts) => F.decisionValue(A, hand.map(card), card(up), chosen, chart, bet, opts);
  const d11 = v(['6♣', '5♦'], '6♠', 'H', 'D');
  ok('11 v 6, hit instead of double: a real cost', d11 && d11.cost > 5, JSON.stringify(d11));
  ok('…the chart play itself costs nothing', v(['6♣', '5♦'], '6♠', 'D', 'D').cost === 0);
  ok('…twice the stake, twice the cost', Math.abs(v(['6♣', '5♦'], '6♠', 'H', 'D', 200).cost - 2 * d11.cost) < 0.02);
  const s16 = v(['10♠', '6♥'], 'K♦', 'S', 'H');
  ok('16 v 10, stood instead of hit: a small cost', s16 && s16.cost > 0 && s16.cost < 5, JSON.stringify(s16));
  // ENHC full loss: doubling 11 into a ten loses both units to a dealer blackjack.
  const d1110 = v(['7♣', '4♦'], 'Q♠', 'D', 'H');
  ok('11 v 10 under ENHC: Hit is the chart play, doubling costs', d1110 && d1110.cost > 0, JSON.stringify(d1110));
  const aa = v(['A♣', 'A♦'], 'A♠', 'P', 'H');
  ok('A,A v A under ENHC: Hit is the chart play, splitting costs', aa && aa.cost > 0, JSON.stringify(aa));
  ok('an action the hand cannot take is not priced', v(['10♠', '6♥', '2♣'], 'K♦', 'D', 'H') === null);
}

console.log('\nFIGURES — adding up rounds');
const R = (n, o) => ({
  round: n, bankrollBefore: o.before, bankrollAfter: o.after,
  boxes: o.boxes.map((b, i) => ({
    number: i + 1,
    wager: { main: b.main, pairs: b.pairs || 0, trilux: b.trilux || 0, super: b.super || 0 },
    hands: (b.hands || [b.main]).map((bet) => ({ bet })),
    side: {
      pairs: { stake: b.pairs || 0, net: b.pairsNet || 0 },
      trilux: { stake: b.trilux || 0, net: b.triluxNet || 0 },
      super: { stake: b.super || 0, net: b.superNet || 0 },
    },
    mainNet: b.mainNet || 0, sideNet: (b.pairsNet || 0) + (b.triluxNet || 0) + (b.superNet || 0),
    totalNet: (b.mainNet || 0) + (b.pairsNet || 0) + (b.triluxNet || 0) + (b.superNet || 0),
    decisions: b.decisions || [],
  })),
  ...(o.expected ? { expected: o.expected } : {}),
});
{
  const rounds = [
    R(1, { before: 10000, after: 10300, boxes: [{ main: 400, pairs: 100, pairsNet: -100, mainNet: 400 }] }),
    // A double and a split: one hand of £800 and a box out £1,200 plus sides.
    R(2, { before: 10300, after: 8800, boxes: [{ main: 400, hands: [800], mainNet: -800, trilux: 50, triluxNet: -50 },
                                             { main: 400, hands: [400, 400], mainNet: -800, super: 25, superNet: 150 }] }),
    R(3, { before: 8800, after: 9200, boxes: [{ main: 500, mainNet: 400 }] }),
  ];
  const s = F.summary(F.aggregate(rounds));
  ok('largest first main bet: £500 in round 3', s.exposure.largest_first_main_bet.amount === 500 && s.exposure.largest_first_main_bet.round === 3);
  ok('largest single hand once doubled: £800 in round 2', s.exposure.largest_single_hand.amount === 800 && s.exposure.largest_single_hand.round === 2);
  ok('most out in one round: £1,675 (800 + 400 + 400 + 50 + 25)', s.exposure.largest_round_total.amount === 1675, JSON.stringify(s.exposure.largest_round_total));
  ok('Pairs: 1 bet, £100 staked, £0 returned, −£100', s.side_bets.pairs.bets === 1 && s.side_bets.pairs.staked === 100
    && s.side_bets.pairs.returned === 0 && s.side_bets.pairs.net === -100 && s.side_bets.pairs.return_pct === 0);
  ok('Trilux Super: a hit at 6:1 returns £175 on £25 (700%)', s.side_bets.super.hits === 1 && s.side_bets.super.returned === 175
    && s.side_bets.super.return_pct === 700, JSON.stringify(s.side_bets.super));
  ok('books: every round adds up -> PASS', s.books.verdict === 'PASS' && s.books.rounds_checked === 3);
  const bad = F.summary(F.aggregate([...rounds, R(4, { before: 9200, after: 9300, boxes: [{ main: 400, mainNet: 400 }] })]));
  ok('a round whose bankroll moved £100 but whose boxes made £400 -> FAIL, round 4', bad.books.verdict === 'FAIL'
    && bad.books.rounds_not_adding_up === 1 && bad.books.first_round_not_adding_up === 4);
  ok('skill and luck: no expected values recorded -> not covered', s.skill_and_luck.rounds_covered === 0 && s.skill_and_luck.rounds_not_covered === 3);
}
{
  // Two rounds with their expectations and one priced mistake.
  const rounds = [
    R(10, { before: 1000, after: 1400, expected: { main: -2.4, pairs: -0.5, trilux: 0, super: 0 },
      boxes: [{ main: 400, pairs: 100, pairsNet: -100, mainNet: 500,
        decisions: [{ correct: true, evCost: 0 }, { correct: false, evCost: 18.5 }] }] }),
    R(11, { before: 1400, after: 1000, expected: { main: -2.4, pairs: 0, trilux: 0, super: 0 },
      boxes: [{ main: 400, mainNet: -400, decisions: [{ correct: false }] }] }),
  ];
  const k = F.summary(F.aggregate(rounds)).skill_and_luck;
  ok('2 rounds covered, 3 decisions, 2 mistakes, 1 priced', k.rounds_covered === 2 && k.decisions === 3 && k.mistakes === 2 && k.mistakes_priced === 1, JSON.stringify(k));
  ok('cost of mistakes £18.50, expected −£4.80', k.main.cost_of_mistakes === 18.5 && k.main.expected_with_perfect_play === -4.8);
  ok('actual = expected − cost of mistakes + luck, to the penny',
    Math.abs(k.main.actual - (k.main.expected_with_perfect_play - k.main.cost_of_mistakes + k.main.luck)) < 0.006, JSON.stringify(k.main));
  ok('side bets: expected −£0.50, actual −£100, luck −£99.50', k.side_bets.expected === -0.5 && k.side_bets.actual === -100 && k.side_bets.luck === -99.5);
  const both = F.summary(F.merge(F.aggregate(rounds.slice(0, 1)), F.aggregate(rounds.slice(1))));
  ok('two sessions merged = one total', JSON.stringify(both.skill_and_luck) === JSON.stringify(k), JSON.stringify(both.skill_and_luck));
}
{
  // The running total on the phone: once per round, fresh for a new session.
  F.ledgerAdd('s1', R(1, { before: 100, after: 110, boxes: [{ main: 10, mainNet: 10 }] }));
  F.ledgerAdd('s1', R(1, { before: 100, after: 110, boxes: [{ main: 10, mainNet: 10 }] }));
  F.ledgerAdd('s1', R(2, { before: 110, after: 100, boxes: [{ main: 20, mainNet: -10 }] }));
  ok('running total: 2 rounds (the repeat is not counted twice)', F.ledger('s1').agg.rounds === 2);
  ok('a new session starts its own total', F.ledger('s2').agg.rounds === 0);
  const lines = F.reportLines(F.summary(F.ledger('s1').agg), { verdict: 'PASS', mainPL: 0, sidePLTotal: 0, mainPlusSide: 0, sessionPL: 0 }, 5);
  ok('the report says what the running total covers', lines.some((l) => /the 2 played on this phone/.test(l)), lines.join(' | '));
  ok('…and that skill and luck start from the next round', lines.some((l) => /counted from the next round/.test(l)));
}
{
  const exp = F.roundExpectation(A, R(1, { before: 0, after: 0, boxes: [{ main: 400, pairs: 100 }] }));
  const b = F.baseline(A);
  ok('a round\'s expectation: stake × the edge, per product', Math.abs(exp.main - 400 * b.mainEdge) < 1e-5 && Math.abs(exp.pairs - 100 * b.side.pairs) < 1e-5);
}

console.log('\nFIGURES — where the mistakes are, and whether to raise a side bet');
{
  ok('situations are named the way he would say them', F.handLabel(['A♠', '7♥']) === 'Soft 18' && F.handLabel(['8♠', '8♥']) === 'Pair 8s'
    && F.handLabel(['10♠', '6♥']) === 'Hard 16' && F.handLabel(['A♠', '7♥', '9♦']) === 'Hard 17');
  const D = (hand, up, chose, correct, evCost) => ({ hand, dealerFirst: up, chosen: chose, recommended: correct, correct: chose === correct, evCost });
  const rounds = [
    R(1, { before: 0, after: 0, expected: { main: -2.7, pairs: -5.84, trilux: 0, super: 0 }, boxes: [{ main: 400, pairs: 100, pairsNet: -100,
      decisions: [D(['A♠', '7♥'], '9♣', 'Stand', 'Hit', 18), D(['10♠', '6♥'], 'K♦', 'Hit', 'Hit', 0)] }] }),
    R(2, { before: 0, after: 0, expected: { main: -2.7, pairs: -5.84, trilux: 0, super: 0 }, boxes: [{ main: 400, pairs: 100, pairsNet: 1100,
      decisions: [D(['A♦', '7♣'], '9♥', 'Stand', 'Hit', 18), D(['8♠', '8♥'], 'Q♦', 'Hit', 'Hit', 0)] }] }),
    R(3, { before: 0, after: 0, expected: { main: -2.7, pairs: -5.84, trilux: 0, super: 0 }, boxes: [{ main: 400, pairs: 100, pairsNet: -100,
      decisions: [D(['A♥', '7♦'], '9♠', 'Hit', 'Hit', 0), D(['10♣', '6♦'], 'K♣', 'Stand', 'Hit', 2)] }] }),
  ];
  rounds[1].sideEvAtDeal = { pairs: 0.012, trilux: -0.06, super: -0.11 };
  rounds[2].sideEvAtDeal = { pairs: -0.06, trilux: -0.06, super: -0.11 };
  const s = F.summary(F.aggregate(rounds));
  const top = s.leaks[0];
  ok('the costliest leak: Soft 18 v 9, stood instead of hitting, 2 of 3 wrong, £36', top.situation === 'Soft 18 v 9'
    && top.usually_chose === 'Stand' && top.correct_play === 'Hit' && top.wrong === 2 && top.decisions === 3 && top.expected_cost === 36, JSON.stringify(top));
  ok('…the next: Hard 16 v 10', s.leaks[1].situation === 'Hard 16 v 10' && s.leaks[1].wrong === 1, JSON.stringify(s.leaks));
  ok('a pair against a ten-card: "Pair 8s v 10", never wrong, not a leak', !s.leaks.some((x) => x.situation === 'Pair 8s v 10'));
  ok('most often wrong (seen at least 3 times): Soft 18 v 9 at 66.7%', s.most_often_wrong[0].situation === 'Soft 18 v 9' && s.most_often_wrong[0].wrong_pct === 66.7, JSON.stringify(s.most_often_wrong));
  const p = s.side_bets.pairs;
  ok('Pairs from the engine: loses £5.84 per extra £100', p.edge_pct === -5.84 && p.loss_per_extra_100 === 5.84, JSON.stringify(p));
  ok('…his £900 up is luck against −£17.52 expected', p.net === 900 && p.expected === -17.52 && p.luck === 917.52, JSON.stringify(p));
  ok('…the shoe made it worth betting in 1 of the 2 rounds it was checked', p.worth_it_rounds === 1 && p.rounds_checked_at_deal === 2);
  ok('…verdict: do not raise it for profit, with the figures', /^Do not raise it for profit: on average every £100 more on Pairs loses £5\.84\./.test(p.verdict)
    && /luck/.test(p.verdict) && /1 of 2 rounds/.test(p.verdict), p.verdict);
  const lines = F.reportLines(s, null, 0);
  ok('the report says where the mistakes are and whether to raise side bets', lines.some((l) => /Where the mistakes are/.test(l))
    && lines.some((l) => /Soft 18 v 9: Stand instead of Hit — 2 of 3 wrong/.test(l)) && lines.some((l) => /Side bets — should you raise them\?/.test(l)), lines.join(' | '));
  const merged = F.summary(F.merge(F.aggregate(rounds.slice(0, 1)), F.aggregate(rounds.slice(1))));
  ok('sessions merged keep the situations and the side-bet figures', merged.leaks[0].situation === 'Soft 18 v 9' && merged.leaks[0].wrong === 2
    && merged.side_bets.pairs.luck === 917.52 && merged.side_bets.pairs.worth_it_rounds === 1, JSON.stringify(merged.leaks[0]));
  // A running total from before this release still counts on.
  store.set('bjfFiguresLedger', JSON.stringify({ sessionId: 'old', agg: { v: 1, rounds: 1, firstRound: 1, lastRound: 1,
    exposure: { initialMain: { amount: 400, round: 1 }, hand: { amount: 400, round: 1 }, round: { amount: 400, round: 1 } },
    side: { pairs: { bets: 1, staked: 100, net: -100, hits: 0 }, trilux: { bets: 0, staked: 0, net: 0, hits: 0 }, super: { bets: 0, staked: 0, net: 0, hits: 0 } },
    books: { checked: 1, mismatched: 0, firstMismatch: null },
    skill: { rounds: 0, decisions: 0, priced: 0, mistakes: 0, pricedMistakes: 0, mistakesCost: 0, expectedMain: 0, expectedSide: 0, actualMain: 0, actualSide: 0 } } }));
  F.ledgerAdd('old', rounds[1]);
  const up = F.ledger('old').agg;
  ok('an older running total is upgraded, not lost: 2 rounds, £200 on Pairs', up.v === 2 && up.rounds === 2 && up.side.pairs.staked === 200, JSON.stringify(up.side.pairs));
}
{
  const v = F.sideValueAtDeal(A, Object.fromEntries(A.CODES.map((c) => [c, 6])));
  const b = F.baseline(A);
  ok('side bets valued for a full shoe at the deal = the full-shoe values', Math.abs(v.pairs - b.side.pairs) < 1e-6 && Math.abs(v.super - b.side.super) < 1e-6, JSON.stringify(v));
}

console.log('\nFIGURES — behaviour, for the quick coach');
{
  const D = (chose, correct) => ({ hand: ['10♠', '6♥'], dealerFirst: 'K♦', chosen: chose, recommended: correct, correct: chose === correct });
  const mk = (n, net, main, ts, decs, pairsNet = 0, pairs = 0) => ({ round: n, ts, net, boxes: [{ wager: { main, pairs }, side: { pairs: { stake: pairs, net: pairsNet } }, decisions: decs }] });
  const t = 1797400000000;
  const rs = [
    mk(1, -400, 400, t, [D('Hit', 'Hit')]),                       // lost -> raised next
    mk(2, -800, 800, t + 60e3, [D('Stand', 'Hit')], 1100, 100),   // lost -> raised; Pairs hit -> raised next
    mk(3, 400, 1200, t + 120e3, [D('Hit', 'Hit')], -200, 200),    // won -> lowered
    mk(4, -400, 400, t + 180e3, [D('Double', 'Hit'), D('Stand', 'Double')]),
    mk(5, 0, 400, t + 240e3, [D('Stand', 'Stand')]),
    mk(6, 400, 400, t + 300e3, [D('Stand', 'Hit')]),
  ];
  const b = F.behaviour(rs);
  ok('pace: 6 rounds in 5 minutes', b.rounds === 6 && b.minutes === 5 && b.rounds_per_hour === 72, JSON.stringify(b));
  ok('chasing: after a loss the bet went up twice, down none', b.main_bet_after_a_loss.raised === 2 && b.main_bet_after_a_loss.lowered === 1 - 1
    && b.main_bet_after_a_win.lowered === 1, JSON.stringify(b.main_bet_after_a_loss) + JSON.stringify(b.main_bet_after_a_win));
  ok('a Pairs hit followed by a bigger Pairs bet is counted', b.side_bet_hits_followed === 1 && b.side_bets_raised_straight_after_a_hit === 1);
  ok('mistakes: 3 too cautious (stand for hit, stand for double), 1 too aggressive (double for hit)', b.mistakes_too_cautious === 3 && b.mistakes_too_aggressive === 1, JSON.stringify(b));
  ok('accuracy early, middle, late', JSON.stringify(b.accuracy_early_middle_late) === JSON.stringify([50, 33.3, 50]), JSON.stringify(b.accuracy_early_middle_late));
  ok('nothing played: no behaviour', F.behaviour([]) === null);
}

console.log('\nFIGURES — in the ChatGPT summary (src/digest.js)');
{
  const { buildSessionFragment, buildAllFromFragments, buildDeviationDigest } = await import('../src/digest.js');
  const round = (n, o) => ({ ...R(n, o), shoeNumber: 1, shoeRound: n, dealerTotal: 20 });
  const mk = (id, started, rounds, st) => ({
    id, started_at: started, updated_at: started, round_log_rounds: rounds,
    state_json: JSON.stringify(st), rounds: rounds.length,
  });
  const st = { start: 1000, bankroll: 1300, mainPL: 400, pairsPL: -100, triluxPL: 0, superPL: 0,
    boxStats: { 1: { mainPL: 400, decisions: 2, correct: 1 } }, rounds: 1, decisions: 2, correct: 1, mistakes: [] };
  const dec = (correct, evCost) => ({ correct, evCost, hand: ['10♠', '6♥'], dealerFirst: 'K♦',
    chosen: correct ? 'Hit' : 'Stand', recommended: 'Hit', handIndex: 0 });
  const s1 = mk('s1', '2026-12-16 10:00:00', [round(1, { before: 1000, after: 1300,
    expected: { main: -2.7, pairs: -5.8, trilux: 0, super: 0 },
    boxes: [{ main: 400, pairs: 100, pairsNet: -100, mainNet: 400, decisions: [dec(true, 0), dec(false, 0.66)] }] })], st);
  const s2 = mk('s2', '2026-12-16 11:00:00', [round(1, { before: 1300, after: 900,
    boxes: [{ main: 400, hands: [800], mainNet: -400 }] })],
    { ...st, start: 1300, bankroll: 900, mainPL: -400, pairsPL: 0, boxStats: { 1: { mainPL: -400 } } });
  const f1 = buildSessionFragment(s1), f2 = buildSessionFragment(s2);
  ok('a session\'s cached fragment carries its figures', f1.figures && f1.figures.rounds === 1 && f1.figures.skill.mistakesCost === 0.66);
  const out = buildAllFromFragments([s1, s2], [f1, f2], { generatedAt: 'x' });
  const r1 = out.reports.sessions.find((r) => r.session_id === 's1');
  ok('each session report says the books balance (from the game\'s totals)', r1.books_balance.verdict === 'PASS', JSON.stringify(r1.books_balance));
  ok('…and carries the app-checked figures', r1.checked_by_app && r1.checked_by_app.side_bets.pairs.staked === 100
    && r1.checked_by_app.skill_and_luck.main.cost_of_mistakes === 0.66);
  const life = out.summary.checked_by_app_lifetime;
  ok('the lifetime total spans both sessions', life && life.rounds === 2 && life.exposure.largest_single_hand.amount === 800, JSON.stringify(life && life.exposure));
  ok('…with skill and luck only where it was recorded (1 of 2 rounds)', life.skill_and_luck.rounds_covered === 1 && life.skill_and_luck.rounds_not_covered === 1);
  const { buildSessionRaw } = await import('../src/digest.js');
  const withOrder = mk('s3', '2026-12-17 09:00:00', [{ ...round(1, { before: 1000, after: 1000, boxes: [{ main: 400,
    decisions: [dec(false, 0.66)] }] }), shoeOrder: { cards: 'AS 10H KD', count: 312, complete: true } },
    round(2, { before: 1000, after: 1000, boxes: [{ main: 400 }] })], st);
  const raw = buildSessionRaw(withOrder, {});
  ok('the ChatGPT archive carries the shoe order on a shoe\'s first round only', raw.rounds[0].shoe_order
    && raw.rounds[0].shoe_order.cards === 'AS 10H KD' && !('shoe_order' in raw.rounds[1]), JSON.stringify(raw.rounds[0].shoe_order));
  ok('…and each action\'s expected cost', raw.rounds[0].boxes[0].actions[0].expected_cost === 0.66);
  const dv = buildDeviationDigest([s1], {}).deviations;
  ok('each mistake carries its expected cost, labelled apart from shoe_effect', dv.length === 1 && dv[0].expected_cost === 0.66, JSON.stringify(dv));
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
