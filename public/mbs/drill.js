/* Ram's BJ Friend — MBS PRACTICE: the quick drill.
 *
 * One hand and the dealer's card; he picks Hit, Stand, Double, Split or
 * Surrender; it is graded at once against his MBS card (rules.js). Drills:
 *   mixed      — a bit of everything, the way hands come at the table
 *   hard, soft, pairs
 *   surrender  — the surrender hands, and the ones that look like them but are not
 *   mbs        — the nine plays where MBS differs from the practice game's chart
 *   many       — hands of three or more cards (no double, no surrender)
 *   missed     — hands he got wrong, until he gets each right twice in a row
 *
 * The state is plain JSON (the page keeps it in localStorage):
 *   { answered, correct, streak, best, cells: { key: { n, wrong } },
 *     byDrill: { drill: { n, correct } }, missed: { key: { cards, up, right } } }
 */
(function (root) {
  'use strict';
  var M = root.BJFMbs;

  var DRILLS = [
    { id: 'mixed', label: 'Mixed' },
    { id: 'hard', label: 'Hard' },
    { id: 'soft', label: 'Soft' },
    { id: 'pairs', label: 'Pairs' },
    { id: 'surrender', label: 'Surrender' },
    { id: 'mbs', label: 'MBS differences' },
    { id: 'many', label: '3+ cards' },
    { id: 'missed', label: 'Missed' },
  ];
  var UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
  var TENS = ['10', 'J', 'Q', 'K'];

  function pick(a) { return a[Math.floor(rand() * a.length)]; }
  function rand() {
    var c = root.crypto;
    if (c && c.getRandomValues) { var x = new Uint32Array(1); c.getRandomValues(x); return x[0] / 4294967296; }
    return Math.random();
  }
  function suit() { return pick(M.SUITS); }
  /** A card of this value: '10' becomes 10, J, Q or K. */
  function card(v) { return (v === '10' ? pick(TENS) : v) + suit(); }

  function empty() {
    return { answered: 0, correct: 0, streak: 0, best: 0, cells: {}, byDrill: {}, missed: {} };
  }

  /* --- hand makers ------------------------------------------------------ */
  function hardTwo(total) {
    var ways = [];
    for (var a = 2; a <= 10; a++) for (var b = a + 1; b <= 10; b++) if (a + b === total) ways.push([a, b]);
    var w = pick(ways);
    return [card(String(w[0])), card(String(w[1]))];
  }
  function hard() {
    // The totals with something to decide come up more often than 5-7 and 17+.
    var t = pick([5, 6, 7, 8, 9, 9, 10, 10, 11, 11, 12, 12, 12, 13, 13, 14, 14, 15, 15, 16, 16, 16, 17, 18]);
    return { cards: hardTwo(t), up: card(pick(UPS)) };
  }
  function soft() {
    return { cards: shuffle2(['A' + suit(), card(pick(['2', '3', '4', '5', '6', '7', '7', '8', '9']))]), up: card(pick(UPS)) };
  }
  function pairs() {
    var v = pick(['A', '2', '3', '4', '5', '6', '7', '8', '8', '9', '9', '10']);
    // Two ten-value cards are a pair for splitting (K-Q too); most are the same rank.
    var a = card(v), b = v === '10' && rand() < 0.7 ? M.rankOf(a) + suit() : card(v);
    return { cards: [a, b], up: card(pick(UPS)) };
  }
  function shuffle2(a) { return rand() < 0.5 ? a : [a[1], a[0]]; }

  // Surrender hands, and the ones that look like them but are played.
  var SURRENDER = [
    ['h16', '10'], ['h15', '10'], ['h14', '10'], ['h16', '9'], ['p7', '10'], ['p8', '10'],
    ['h13', '10'], ['h15', '9'], ['h14', '9'], ['h16', '8'], ['h16', 'A'], ['h15', 'A'], ['p8', '9'], ['p8', 'A'],
    ['h17', '10'], ['h12', '10'], ['p7', '9'], ['h16', '7'],
  ];
  // Where MBS differs from the practice game's chart (OBO, surrender, A,7 v 2).
  var MBS = [
    ['h11', '10'], ['pA', 'A'], ['p8', 'A'], ['s18', '2'],
    ['h14', '10'], ['h15', '10'], ['h16', '10'], ['h16', '9'], ['p7', '10'], ['p8', '10'],
  ];
  function fromSpec(spec) {
    var s = spec[0], up = card(spec[1]);
    if (s[0] === 'h') return { cards: hardTwo(Number(s.slice(1))), up: up };
    if (s[0] === 'p') { var v = s.slice(1); return { cards: [card(v), card(v)], up: up }; }
    return { cards: shuffle2(['A' + suit(), card(String(Number(s.slice(1)) - 11))]), up: up };
  }

  /** Three or more cards: the plays change because double and surrender are gone. */
  function many() {
    for (var tries = 0; tries < 200; tries++) {
      var n = rand() < 0.8 ? 3 : 4, cards = [];
      for (var i = 0; i < n; i++) cards.push(card(pick(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'])));
      var v = M.handValue(cards);
      if (v.total < 9 || v.total > 19) continue;
      // Every first two cards must have been worth playing on: no blackjack, no 21.
      if (M.handValue(cards.slice(0, 2)).total >= 21) continue;
      // …and he would have drawn on every hand before this one.
      var before = M.handValue(cards.slice(0, n - 1));
      if (before.total >= 21 || (!before.soft && before.total >= 17) || (before.soft && before.total >= 19)) continue;
      // More of the hands where the answer differs from the two-card chart.
      var interesting = (v.soft && v.total === 18) || (!v.soft && (v.total === 11 || v.total === 10 || v.total >= 14 && v.total <= 16));
      if (!interesting && rand() < 0.5) continue;
      return { cards: cards, up: card(pick(UPS)) };
    }
    return { cards: ['5S', '4H', '2D'], up: 'KC' };
  }

  function missedList(state) {
    return Object.keys(state.missed || {}).map(function (k) { return state.missed[k]; });
  }

  /** The next hand for this drill. */
  function next(drill, state) {
    var h;
    if (drill === 'missed') {
      var list = missedList(state);
      if (!list.length) return null;
      var m = pick(list);
      // The same situation, fresh suits.
      h = { cards: m.cards.map(function (c) { return card(M.isTen(c) ? '10' : M.rankOf(c)); }), up: card(M.upKey(m.up)) };
      if (M.situationKey(h.cards, h.up) !== M.situationKey(m.cards, m.up)) h = { cards: m.cards.slice(), up: m.up };
    } else if (drill === 'hard') h = hard();
    else if (drill === 'soft') h = soft();
    else if (drill === 'pairs') h = pairs();
    else if (drill === 'surrender') h = fromSpec(pick(SURRENDER));
    else if (drill === 'mbs') h = fromSpec(pick(MBS));
    else if (drill === 'many') h = many();
    else {
      var r = rand();
      h = r < 0.42 ? hard() : r < 0.62 ? soft() : r < 0.8 ? pairs() : r < 0.9 ? many() : fromSpec(pick(SURRENDER));
    }
    h.drill = drill;
    return h;
  }

  /** What is open to this hand in the drill (always a first decision). */
  function options(hand) {
    var two = hand.cards.length === 2;
    return {
      H: true, S: true,
      D: two,
      P: two && M.samePoints(hand.cards[0], hand.cards[1]),
      R: two && M.upKey(hand.up) !== 'A',
    };
  }
  function context(hand) {
    var o = options(hand);
    return { cards: hand.cards, up: hand.up, canDouble: o.D, canSplit: o.P, canSurrender: o.R };
  }

  /** Grades his answer and updates the state. Returns what the card says and why. */
  function grade(hand, action, state) {
    var rec = M.recommend(context(hand));
    var right = action === rec.action;
    var key = M.situationKey(hand.cards, hand.up);
    state.answered += 1;
    if (right) { state.correct += 1; state.streak += 1; state.best = Math.max(state.best, state.streak); }
    else state.streak = 0;
    var c = state.cells[key] || (state.cells[key] = { n: 0, wrong: 0, label: M.situation(hand.cards, hand.up) });
    c.n += 1; if (!right) c.wrong += 1;
    var d = state.byDrill[hand.drill || 'mixed'] || (state.byDrill[hand.drill || 'mixed'] = { n: 0, correct: 0 });
    d.n += 1; if (right) d.correct += 1;
    noteMissed(state, hand.cards, hand.up, right);
    return { right: right, best: rec.action, rec: rec, situation: M.situation(hand.cards, hand.up), why: M.explain(rec, hand.cards, hand.up) };
  }

  /** A wrong answer (in the drill or at the table) puts the hand on the missed
   *  list; two right answers in a row take it off. */
  function noteMissed(state, cards, up, right) {
    var key = M.situationKey(cards, up);
    state.missed = state.missed || {};
    if (!right) state.missed[key] = { cards: cards.slice(), up: up, right: 0, label: M.situation(cards, up) };
    else if (state.missed[key]) {
      state.missed[key].right += 1;
      if (state.missed[key].right >= 2) delete state.missed[key];
    }
  }

  /** The situations he gets wrong most, for the stats page. */
  function mostMissed(state, n) {
    return Object.keys(state.cells).map(function (k) { var c = state.cells[k]; return { key: k, label: c.label, n: c.n, wrong: c.wrong }; })
      .filter(function (c) { return c.wrong > 0; })
      .sort(function (a, b) { return b.wrong - a.wrong || b.wrong / b.n - a.wrong / a.n; })
      .slice(0, n || 8);
  }

  root.BJFMbsDrill = {
    DRILLS: DRILLS, empty: empty, next: next, options: options, grade: grade, noteMissed: noteMissed,
    mostMissed: mostMissed, missedList: missedList, SURRENDER: SURRENDER, MBS: MBS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
