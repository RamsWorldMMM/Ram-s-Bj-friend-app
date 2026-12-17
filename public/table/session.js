/* Ram's BJ Friend — LIVE TABLE: WHAT HE DID, AND HOW IT WENT
 *
 * The camera sees cards, not decisions. But the cards give most decisions away:
 *   - another card lands in his box            → he HIT
 *   - the dealer starts drawing (2nd card)     → every hand still live STOOD
 *   - the round is cleared with a hand open    → it STOOD
 * Two the cards cannot give away: a DOUBLE looks exactly like a hit followed by
 * a stand (one more card, then nothing), and a SPLIT turns one hand into two that
 * the zone cannot tell apart. So he says so: a "Doubled" or "Split" tap for the
 * box is a mark in the round, in time order with the cards (round.marks). With a
 * mark the decision is graded, and a doubled box settles at twice the stake. A
 * tap a moment AFTER the card landed still counts: it re-labels the move just
 * read. Without a mark they stay ungraded, as before. After a split the box is
 * still not followed further: its hands cannot be told apart.
 *
 * analyseRound() replays the round's cards in the order they were seen. At each
 * moment it knows the exact shoe (everything seen before, nothing after), so the
 * best play it records for a decision is the one the screen was showing right
 * before he acted. Because the whole round is recomputed from its cards, fixing a
 * misread card by hand fixes the grading too.
 *
 * Pure: no DOM, no storage. Needs BJFAdvisor.
 */
(function (root) {
  'use strict';
  var BOXES = ['B1', 'B2'];

  function cloneShoe(A, s) { return { decks: s.decks, counts: Object.assign({}, s.counts), seen: s.seen }; }

  /* Ordered card events of a round: [{zone, code, seq}], oldest first. */
  function events(round) {
    var ev = [];
    ['D', 'B1', 'B2'].forEach(function (z) {
      (round[z] || []).forEach(function (c, i) { ev.push({ zone: z, code: c.code, seq: c.seq != null ? c.seq : c.t || i }); });
    });
    // His "Doubled" / "Split" taps, in the same sequence as the cards.
    (round.marks || []).forEach(function (m) {
      if ((m.box === 'B1' || m.box === 'B2') && (m.action === 'D' || m.action === 'P')) {
        ev.push({ zone: m.box, mark: m.action, seq: m.seq });
      }
    });
    return ev.sort(function (a, b) { return a.seq - b.seq; });
  }

  /* round: {D:[{code,seq}], B1:[…], B2:[…]}; shoeNow: the shoe with every card of
     this round already removed; closed: the round is over. */
  function analyseRound(A, round, shoeNow, closed) {
    var ev = events(round);
    var shoe = cloneShoe(A, shoeNow);
    ev.forEach(function (e) { A.returnCard(shoe, e.code); });   // back to before the deal

    var hands = { D: [], B1: [], B2: [] };
    var pending = {};            // box -> decision waiting for his action
    var untracked = {};          // box -> true once a split may have happened
    var doubled = {};            // box -> true once he said he doubled
    var decisions = [];
    var dealerDrew = false;

    function lastOf(box) {
      for (var i = decisions.length - 1; i >= 0; i--) if (decisions[i].box === box) return decisions[i];
      return null;
    }
    function resolve(box, action) {
      var p = pending[box];
      if (!p) return;
      delete pending[box];
      var prev = lastOf(box);
      // After "H?" (a double or a hit): another card means it was a hit; no
      // card means either a double (no choice left) or a hit then a stand.
      if (prev && prev.action === 'H?') {
        if (action === 'H') prev.action = 'H';
        else if (action === 'S') action = 'S?';
      }
      if (action === 'H' && p.best === 'D') action = 'H?';      // or a double: cannot tell yet
      if (action === 'H' && p.best === 'P') { action = 'P?'; untracked[box] = true; }   // or a split
      p.action = action;
      decisions.push(p);
    }
    /* His tap. Before the card: it is his decision. After it (one card since
       the move was read): it re-labels that move. */
    function mark(box, action) {
      var prev = lastOf(box), p = pending[box];
      // Doubles and splits are only ever made on two cards.
      var afterCard = prev && prev.cards.length === 2 && hands[box].length === 3
        && (action === 'D' ? (prev.action === 'H?' || prev.action === 'H')
                           : (prev.action === 'P?' || prev.action === 'H'));
      if (afterCard) prev.action = action;               // the card that just came was his double / split card
      else if (p && p.cards.length === 2) resolve(box, action);
      else return;                                       // matches no move: ignored
      delete pending[box];
      if (action === 'D') doubled[box] = true;
      else untracked[box] = true;
    }
    function refresh() {
      var up = hands.D[0];
      BOXES.forEach(function (b) {
        if (untracked[b] || doubled[b] || dealerDrew || !up) return;
        var cards = hands[b];
        if (cards.length < 2) return;
        var hs = A.handState(cards);
        if (hs.hard > 21 || hs.total === 21) { delete pending[b]; return; }
        var r = A.decide(shoe, cards, up);
        // Always the advice from everything visible now: the moment before he acts.
        pending[b] = { box: b, cards: cards.slice(), up: up, total: hs.total, soft: hs.soft,
                       best: r.best, basic: r.basic, evs: r.evs, action: null };
      });
    }

    ev.forEach(function (e) {
      if (e.mark) { mark(e.zone, e.mark); refresh(); return; }
      A.removeCard(shoe, e.code);
      if (e.zone === 'D') {
        hands.D.push(e.code);
        if (hands.D.length >= 2 && !dealerDrew) {
          dealerDrew = true;
          BOXES.forEach(function (b) { resolve(b, 'S'); });
        }
      } else {
        resolve(e.zone, 'H');
        hands[e.zone].push(e.code);
      }
      refresh();
    });
    if (closed) BOXES.forEach(function (b) { resolve(b, 'S'); });

    // Grade what can be graded.
    decisions.forEach(function (d) {
      d.graded = d.action === 'H' || d.action === 'S' || d.action === 'D' || d.action === 'P';
      if (!d.graded) return;
      d.correct = d.action === d.best;
      var got = d.evs[d.action];
      d.cost = d.correct || got === undefined ? 0 : d.evs[d.best] - got;   // per unit staked
    });

    var results = closed ? settle(A, hands, untracked, decisions, doubled) : null;
    return { hands: hands, pending: pending, decisions: decisions, untracked: untracked,
             doubled: doubled, dealerDrew: dealerDrew, results: results };
  }

  /* The engine's own settlement (index.html settleHand), per box, per unit. */
  function settle(A, hands, untracked, decisions, doubled) {
    var out = {};
    var d = hands.D, dt = A.handState(d), dealerBJ = d.length === 2 && dt.total === 21;
    BOXES.forEach(function (b) {
      var cards = hands[b];
      if (!cards.length) return;
      if (untracked[b]) { out[b] = { result: 'untracked', units: null }; return; }
      var hs = A.handState(cards), natural = cards.length === 2 && hs.total === 21;
      var maybeDouble = decisions.some(function (x) { return x.box === b && x.action === 'H?'; });
      var r;
      if (hs.hard > 21) r = { result: 'lost', units: -1 };
      else if (dealerBJ && natural) r = { result: 'push', units: 0 };
      else if (dealerBJ) r = { result: 'lost', units: -1 };
      else if (natural) r = { result: 'blackjack', units: 1.5 };
      else if (d.length < 2) r = { result: 'unknown', units: null };     // dealer's cards not seen
      else if (dt.hard > 21) r = { result: 'won', units: 1 };
      else if (hs.total > dt.total) r = { result: 'won', units: 1 };
      else if (hs.total < dt.total) r = { result: 'lost', units: -1 };
      else r = { result: 'push', units: 0 };
      if (doubled && doubled[b] && r.units !== null) { r.units *= 2; r.doubled = true; }   // he said so
      else if (maybeDouble && r.units !== null) r.maybeDouble = true;   // stake may have been doubled
      out[b] = r;
    });
    return out;
  }

  /* Across stored rounds: what a session report needs. stake: £ per box. */
  function summary(rounds, stake) {
    var s = { rounds: 0, hands: 0, won: 0, lost: 0, push: 0, blackjack: 0, unknown: 0,
              pl: 0, approx: false, decisions: 0, correct: 0, ungraded: 0, cost: 0, mistakes: [] };
    rounds.forEach(function (r, ri) {
      if (!r.analysis) return;
      s.rounds += 1;
      var st = r.stake || stake;
      Object.keys(r.analysis.results || {}).forEach(function (b) {
        var x = r.analysis.results[b];
        s.hands += 1;
        if (x.units === null) { s.unknown += 1; s.approx = true; return; }
        if (x.result === 'won') s.won += 1; else if (x.result === 'lost') s.lost += 1;
        else if (x.result === 'push') s.push += 1; else if (x.result === 'blackjack') s.blackjack += 1;
        s.pl += x.units * st;
        if (x.maybeDouble) s.approx = true;
      });
      (r.analysis.decisions || []).forEach(function (d) {
        if (!d.graded) { s.ungraded += 1; return; }
        s.decisions += 1;
        if (d.correct) s.correct += 1;
        else {
          s.cost += d.cost * st;
          s.mistakes.push({ round: r.n || ri + 1, box: d.box, cards: d.cards, up: d.up, total: d.total, soft: d.soft,
                            did: d.action, best: d.best, cost: d.cost * st });
        }
      });
    });
    s.accuracy = s.decisions ? s.correct / s.decisions : null;
    return s;
  }

  root.BJFSession = { analyseRound: analyseRound, summary: summary, events: events };
})(typeof window !== 'undefined' ? window : globalThis);
