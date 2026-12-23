/* Ram's BJ Friend — ROUND HISTORY (capture + visual replay)
 *
 * Presentation and data capture only. No game logic, rules, calculations or
 * flows are touched.
 *
 * WHY CAPTURE IS NEEDED
 * The engine's own eventLog records each `decision` with the hand as it stood
 * BEFORE the action, so the final hand after the last hit is never stored.
 * settleRound() calls saveSession() as its last step, and at that instant
 * state.dealer / state.boxes still hold the finished hands and their results.
 * Wrapping saveSession therefore yields a complete, accurate round snapshot
 * without altering a single line of the engine.
 */
(function () {
  'use strict';

  var LOG_KEY = 'bjfRoundLog';
  // The ceiling on rounds held IN MEMORY. Signed in, the server confirms rounds
  // as it stores them and this phone keeps only what it has not confirmed plus
  // KEEP_CONFIRMED, so it is never approached. Signed out there is no server and
  // this is the history.
  var MAX_ROUNDS = 2000;
  var roundLogTruncated = false;

  /* WHAT THIS PHONE MUST KEEP, AND WHAT IT MERELY MAY
   *
   * Until 27 October the whole log lived in localStorage: 3.72 M characters at
   * R1635, beside the engine's own 1.59 M save, against a 5.00 M quota. At R1609
   * this write was the one that tipped over; it failed, the engine's failed the
   * round after, and from then on nothing was saved — silently, both ways. Ram
   * played on to R1754, refreshed, and came back at R1609 with round 1609 missing
   * from the log. That gap is still in the server's copy.
   *
   * Now the server holds the full log and says how far (ackThrough). A round it
   * has confirmed is safe without this phone, so the phone keeps only the newest
   * KEEP_CONFIRMED of those — the on-screen history needs a handful — and every
   * round it has NOT confirmed, which is the part a reload must never lose. */
  var KEEP_CONFIRMED = 300;
  var ackThrough = 0;
  var localHealth = { ok: true, kept: 0, unconfirmed: 0 };

  /** Index of the first round the server has not confirmed. */
  function firstUnconfirmed() {
    var i = roundLog.length;
    while (i > 0 && roundLog[i - 1].round > ackThrough) i -= 1;
    return i;
  }

  /** Drop confirmed rounds beyond what the on-screen history needs. */
  function trimConfirmed() {
    var start = firstUnconfirmed() - KEEP_CONFIRMED;
    if (start > 0) roundLog = roundLog.slice(start);
  }

  /* ---------------------------- DECISION CONTEXT ----------------------------
   * The engine records what was chosen and what was correct, but not what was
   * POSSIBLE. "Was Double prevented by the bankroll?" cannot be answered after
   * the fact: by settlement the bankroll has moved on and a split hand has been
   * replaced by its children.
   *
   * recordDecision() is the one moment it is all true at once. It runs once per
   * decision, before any card is drawn and before any bet is deducted
   * (index.html: recordDecision is called on the line above the H/S/D/P
   * branches), so state.bankroll is the money actually available at that choice
   * and hand.bet is the stake it would have to match.
   *
   * The legality tests below are the engine's own, not a paraphrase: canSplit()
   * is called directly, and the Double condition is the same expression the
   * engine evaluates before it will double.
   *
   * Reads only. The original is called with the same arguments and its result
   * returned unchanged, so gameplay, card generation, settlement and button
   * positioning are untouched.
   * ------------------------------------------------------------------------ */
  var decisionCtx = {};          // round -> box -> [ctx, ...] in decision order

  function captureDecisionContext(action, correct, box, hand) {
    try {
      var r = state.rounds, b = box.number;
      if (!decisionCtx[r]) decisionCtx[r] = {};
      if (!decisionCtx[r][b]) decisionCtx[r][b] = [];

      var bank = Number(state.bankroll) || 0;
      var bet = Number(hand.bet) || 0;
      var twoCards = hand.cards.length === 2;
      // index.html: canSplit(hand, true) — pair, two cards, and bankroll >= bet
      var splitOk = (typeof canSplit === 'function') ? canSplit(hand, true) : null;
      // index.html: hand.cards.length===2 && !hand.splitAces && state.bankroll>=hand.bet
      var doubleOk = twoCards && !hand.splitAces && bank >= bet;

      decisionCtx[r][b].push({
        hand_index: box.hands.indexOf(hand),
        bankroll_available: bank,
        hand_bet: bet,
        // What the player could legally have done at this point.
        could_hit: !hand.splitAces || !twoCards,
        could_stand: !hand.splitAces || !twoCards,
        could_double: doubleOk,
        could_split: splitOk,
        // Separates "chose not to" from "could not afford to", which is the
        // whole point of recording this.
        double_blocked_by_bankroll: twoCards && !hand.splitAces && bank < bet,
        split_blocked_by_bankroll:
          twoCards && hand.cards.length === 2
          && hand.cards[0].r === hand.cards[1].r && bank < bet,
      });

      /* What the choice was worth against the chart's play, priced now, while
         the hand and the dealer's card are exactly as they were decided on
         (figures.js, with the live table's advisor for this game's rules). Left
         out if those have not loaded yet; the round says so in its totals. */
      try {
        if (window.BJFFigures && window.BJFAdvisor && state.dealer && state.dealer[0]) {
          var v = window.BJFFigures.decisionValue(window.BJFAdvisor, hand.cards, state.dealer[0],
            action, correct, bet, { splitAces: !!hand.splitAces, afterSplit: !!hand.isSplit });
          if (v) {
            var last = decisionCtx[r][b][decisionCtx[r][b].length - 1];
            last.ev_cost = v.cost; last.ev_chosen = v.evChosen; last.ev_chart = v.evChart;
          }
        }
      } catch (e) { /* unpriced; never let this touch the game */ }

      // Two rounds is all that is ever needed to match a snapshot; anything
      // older would just grow without end over a 2000-round session.
      Object.keys(decisionCtx).forEach(function (k) {
        if (Number(k) < r - 1) delete decisionCtx[k];
      });
    } catch (e) { /* never let bookkeeping touch the game */ }
  }

  function installDecisionCapture() {
    if (typeof window.recordDecision !== 'function') return;
    var original = window.recordDecision;
    window.recordDecision = function (action, correct, box, hand, beforeCards) {
      try { captureDecisionContext(action, correct, box, hand); } catch (e) { /* ignore */ }
      return original.apply(this, arguments);
    };
  }

  /* ------------------------------- SHOE INDEX -------------------------------
   * state.shoeNumber is assigned once in createInitialState() and never
   * incremented — makeShoe() does not touch it — so every round in every session
   * was stamped shoe 1. That silently invalidates any shoe-by-shoe analysis.
   *
   * Deriving it here instead of fixing the engine, for two reasons: the standing
   * rule is to wrap the game from outside, and wrapping window.makeShoe would not
   * work anyway — index.html binds the ORIGINAL function reference into the two
   * shuffle click handlers before any deferred script loads, so a later wrapper
   * is never called.
   *
   * shoe.length falls monotonically while a shoe is in play and jumps back up
   * toward 312 when makeShoe() rebuilds it. A rise therefore marks a new shoe.
   * Known limit: a reshuffle with no round dealt on the old shoe is invisible —
   * acceptable, since a shoe with no rounds has no rounds to attribute.
   * ------------------------------------------------------------------------ */
  var shoeIndex = 1;
  var lastCardsRemaining = null;
  var shoeRoundNo = 0;          // this round's position within its shoe, 1-based
  var shoeJustStarted = false;  // this round is the first dealt from a new shoe
  var lastCountedRound = null;  // makes the derivation idempotent per round

  function currentShoeIndex(cardsRemaining, roundNo) {
    // captureRound may snapshot the same round twice; only count it once, or the
    // within-shoe position drifts.
    if (roundNo !== null && roundNo === lastCountedRound) {
      shoeJustStarted = false;
      return shoeIndex;
    }
    lastCountedRound = roundNo;
    shoeJustStarted = false;
    if (typeof cardsRemaining !== 'number') { shoeRoundNo++; return shoeIndex; }
    if (lastCardsRemaining !== null && cardsRemaining > lastCardsRemaining) {
      shoeIndex++;
      shoeRoundNo = 0;
      shoeJustStarted = true;
    }
    lastCardsRemaining = cardsRemaining;
    shoeRoundNo++;
    return shoeIndex;
  }

  /** Continues shoe tracking from the last stored round, for resume. */
  function restoreShoeTracking(last) {
    if (!last) { resetShoeTracking(); return; }
    shoeIndex = typeof last.shoeNumber === 'number' ? last.shoeNumber : 1;
    lastCardsRemaining = typeof last.cardsRemaining === 'number' ? last.cardsRemaining : null;
    shoeRoundNo = typeof last.shoeRound === 'number' ? last.shoeRound : 0;
    lastCountedRound = typeof last.round === 'number' ? last.round : null;
    shoeJustStarted = false;
  }

  function resetShoeTracking() {
    shoeIndex = 1;
    lastCardsRemaining = null;
    shoeRoundNo = 0;
    shoeJustStarted = false;
    lastCountedRound = null;
    roundLogTruncated = false;
  }

  var VISIBLE_DEFAULT = 2;       // newest 2 rounds; the rest behind "View more"
  var expanded = false;

  var roundLog = [];
  var currentSessionId = null;

  function el(id) { return document.getElementById(id); }

  function money(n) {
    var v = Number(n) || 0;
    return (v < 0 ? '-' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 2 });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ------------------------------------------------------------- card chips

  var RED = ['♥', '♦'];

  /** Splits "10♦" into rank + suit. Card names are always rank followed by suit. */
  function parseCard(name) {
    var s = String(name || '');
    var suit = s.slice(-1);
    return { rank: s.slice(0, -1), suit: suit, red: RED.indexOf(suit) !== -1 };
  }

  /**
   * Renders the app's own playing card, so history shows exactly the same card
   * face as the table — corner rank+suit, centre pip, real red/black ink.
   * cardHTML() is the engine's read-only renderer; calling it changes nothing.
   */
  function chip(name) {
    var c = parseCard(name);
    if (!c.rank) return '';
    if (typeof window.cardHTML === 'function') {
      return window.cardHTML({ r: c.rank, s: c.suit });
    }
    // Fallback only if the engine renderer is unavailable.
    return '<div class="playing-card ' + (c.red ? 'red' : '') + '">' +
      '<div class="corner top">' + esc(c.rank) + '<br>' + esc(c.suit) + '</div>' +
      '<div class="center">' + esc(c.suit) + '</div>' +
      '<div class="corner bottom">' + esc(c.rank) + '<br>' + esc(c.suit) + '</div></div>';
  }

  function chips(names, extraClass) {
    return '<span class="hcards' + (extraClass ? ' ' + extraClass : '') + '">' +
      (names || []).map(function (n) { return chip(n); }).join('') +
      '</span>';
  }

  // ------------------------------------------------------------ round capture

  /** Builds a full snapshot of the round that has just settled. */
  function snapshotRound() {
    /* global state */
    if (!state || state.phase !== 'complete' || !state.boxes.length) return null;

    var cardsRemaining = (typeof shoe !== 'undefined' && shoe) ? shoe.length : null;
    var dealerNames = state.dealer.map(function (c) { return c.r + c.s; });
    var dt = handTotal(state.dealer);
    var decisions = (state.eventLog || []).filter(function (e) {
      return e.type === 'decision' && e.round === state.rounds;
    });

    return {
      round: state.rounds,
      // Derived (see SHOE INDEX above). engineShoeNumber is kept so a consumer
      // can see that the engine's own field is a constant.
      shoeNumber: currentShoeIndex(cardsRemaining, state.rounds),
      engineShoeNumber: state.shoeNumber,
      // Position within the shoe, and when this round settled. The timestamp is
      // the only temporal field the app records; without it, questions about
      // pace of play are not answerable at all.
      shoeRound: shoeRoundNo,
      ts: Date.now(),
      mode: window.BJF_MODE || 'practice',
      dealer: dealerNames,
      dealerTotal: dt.total,
      dealerSoft: dt.soft,
      dealerBlackjack: state.dealer.length === 2 && isBlackjack(state.dealer),
      dealerDrew: state.dealer.length > 1,
      boxes: state.boxes.map(function (box, i) {
        return {
          number: box.number,
          wager: box.wager,
          hands: box.hands.map(function (h, hi) {
            var t = handTotal(h.cards);
            var res = box.results && box.results[hi];
            return {
              cards: h.cards.map(function (c) { return c.r + c.s; }),
              total: t.total,
              soft: t.soft,
              bust: t.total > 21,
              bet: h.bet,
              isSplit: !!h.isSplit,
              result: res ? res.label : null,
              net: res ? res.net : 0,
            };
          }),
          /* stake and mult are what make the staking question answerable.
             sideSettlement() returns {stake, name, mult, returned, net}; only
             name and net were kept, and from net alone a stake is recoverable
             for a losing bet (net = -stake) but not a winning one without
             mapping the name back to its multiplier. Storing both ends that
             guesswork, and costs two numbers per bet. */
          side: {
            pairs: { name: box.side.pairs.name, net: box.side.pairs.net,
                     stake: box.side.pairs.stake, mult: box.side.pairs.mult },
            trilux: { name: box.side.trilux.name, net: box.side.trilux.net,
                      stake: box.side.trilux.stake, mult: box.side.trilux.mult },
            super: { name: box.side.super.name, net: box.side.super.net,
                     stake: box.side.super.stake, mult: box.side.super.mult },
          },
          mainNet: box.mainNet,
          sideNet: box.sideNet,
          totalNet: box.totalNet,
          decisions: decisions.filter(function (d) { return d.box === box.number; })
            .map(function (d, di) {
              // Both lists are appended once per recordDecision call, in the
              // same order, so position matches exactly.
              var ctx = (decisionCtx[state.rounds] || {})[box.number] || [];
              var c = ctx[di] || {};
              return {
                hand: d.hand, chosen: d.chosen, recommended: d.recommended,
                correct: d.correct, dealerFirst: d.dealerFirst,
                // The engine already stamps shoe position on every decision;
                // it was simply not being carried through.
                cardsRemaining: d.cardsRemaining,
                handIndex: c.hand_index,
                bankrollAvailable: c.bankroll_available,
                handBet: c.hand_bet,
                couldDouble: c.could_double,
                couldSplit: c.could_split,
                doubleBlockedByBankroll: c.double_blocked_by_bankroll,
                splitBlockedByBankroll: c.split_blocked_by_bankroll,
                // In money: what this choice gave up against the chart's play
                // (0 when it was the chart's play). Absent if it was not priced.
                evCost: typeof c.ev_cost === 'number' ? c.ev_cost : undefined,
                evChosen: typeof c.ev_chosen === 'number' ? c.ev_chosen : undefined,
                evChart: typeof c.ev_chart === 'number' ? c.ev_chart : undefined,
              };
            }),
        };
      }),
      bankrollBefore: state.roundStart,
      bankrollAfter: state.bankroll,
      net: state.bankroll - state.roundStart,
      cardsRemaining: cardsRemaining,
    };
  }

  /* SHOE ORDER (§23b). Every card of a new shoe in the order it will be
   * dealt, recorded just before its first round is dealt, so any round can be
   * replayed later: a different decision would have drawn the next cards from
   * this order. Without it a counterfactual is guesswork.
   *
   * makeShoe and dealRound cannot be wrapped (index.html binds the originals to
   * their buttons), so this listens on the Deal button in the CAPTURE phase,
   * which runs before the engine's own click handler and therefore before a
   * card is drawn. draw() pops from the end, so the order is the array reversed.
   * A shoe that grew since the last deal is a new one. The first deal on a page
   * opened mid-shoe records the rest of that shoe and says it is partial. */
  var SUIT_LETTER = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
  var pendingShoeOrder = null;
  var lastDealLen = null;
  var pendingDealCounts = null;  // the cards left in the shoe at this deal, by code
  function noteDeal() {
    try {
      if (typeof shoe === 'undefined' || !Array.isArray(shoe) || !shoe.length) return;
      var len = shoe.length;
      // What each side bet was worth depends on these: counted now (cheap),
      // valued after the round (figures.js), so the deal never waits.
      var counts = {};
      for (var j = 0; j < len; j += 1) {
        var code = shoe[j].r + (SUIT_LETTER[shoe[j].s] || shoe[j].s);
        counts[code] = (counts[code] || 0) + 1;
      }
      pendingDealCounts = counts;
      if (lastDealLen === null || len > lastDealLen) {
        var order = [];
        for (var i = len - 1; i >= 0; i -= 1) order.push(shoe[i].r + (SUIT_LETTER[shoe[i].s] || shoe[i].s));
        pendingShoeOrder = { cards: order.join(' '), count: len, complete: len === 312 };
      }
      lastDealLen = len;
    } catch (e) { /* the round deals the same without it */ }
  }
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('#dealBtn')) noteDeal();
  }, true);
  window.BJF_NOTE_DEAL = noteDeal;     // for a deal started without a click

  /** The cloud session this round belongs to (cloud.js keeps it), so the
   *  running total starts again with each new session. */
  function figuresSession() {
    try { return JSON.parse(localStorage.getItem('bjfCloudMeta') || '{}').sessionId || 'local'; }
    catch (e) { return 'local'; }
  }

  function captureRound() {
    var snap = snapshotRound();
    if (!snap) return;
    // A round that was dealt, interrupted by a reload and brought back by
    // inplay.js says so, and how many times. Absent on every other round.
    try {
      var resumes = typeof window.BJF_ROUND_RESUMES === 'function' ? window.BJF_ROUND_RESUMES() : 0;
      if (resumes) snap.resumedAfterReload = resumes;
    } catch (e) { /* the round is captured either way */ }
    // The shoe's order, on the first round dealt from it (§23b).
    if (pendingShoeOrder) { snap.shoeOrder = pendingShoeOrder; pendingShoeOrder = null; }
    // What each side bet was worth for the shoe as it was at the deal, when
    // any was staked: "could he raise it?" is only ever yes for rounds like that.
    try {
      var staked = (snap.boxes || []).some(function (bx) {
        return ['pairs', 'trilux', 'super'].some(function (p) { return bx.side && bx.side[p] && Number(bx.side[p].stake) > 0; });
      });
      if (pendingDealCounts && staked && window.BJFFigures && window.BJFAdvisor) {
        snap.sideEvAtDeal = window.BJFFigures.sideValueAtDeal(window.BJFAdvisor, pendingDealCounts);
      }
    } catch (e) { /* the round is captured either way */ }
    pendingDealCounts = null;
    // What perfect play expects from this round's bets (figures.js), and the
    // session's running total of the figures the app checks itself.
    try {
      if (window.BJFFigures && window.BJFAdvisor) {
        snap.expected = window.BJFFigures.roundExpectation(window.BJFAdvisor, snap);
      }
      if (window.BJFFigures) window.BJFFigures.ledgerAdd(figuresSession(), snap);
      // settleRound writes the report BEFORE it saves, so the report's block
      // would be a round behind: redraw it now this round is in the total.
      if (typeof window.BJF_REFRESH_CHECKED === 'function') window.BJF_REFRESH_CHECKED();
    } catch (e) { /* the round is captured either way */ }
    // settleRound fires saveSession exactly once per round, but guard anyway.
    if (roundLog.length && roundLog[roundLog.length - 1].round === snap.round) {
      roundLog[roundLog.length - 1] = snap;
    } else {
      // A shoe's end is only knowable once the NEXT one starts, so stamp it
      // backwards. A round with no shoeEnd is either mid-shoe or the last round
      // played — which is exactly the distinction that was missing before, and
      // the reason session-final fragments were mistaken for complete shoes.
      if (shoeJustStarted && roundLog.length) {
        roundLog[roundLog.length - 1].shoeEnd = 'reshuffle';
      }
      roundLog.push(snap);
    }
    // Render after the original settlement. Never pass the saved shoe order.
    try {
      if (window.BJFPracticeA2) {
        var visible = roundLog.filter(function (r) { return r.shoeNumber === snap.shoeNumber; })
          .map(function (r) {
            return { round: r.round, mode: r.mode, dealer: r.dealer, boxes: r.boxes,
              cardsRemaining: r.cardsRemaining, resumedAfterReload: r.resumedAfterReload,
              shoeNumber: r.shoeNumber, shoeRound: r.shoeRound };
          });
        window.BJFPracticeA2.update(visible, state);
      }
    } catch (e) { console.warn('Practice analysis unavailable', e); }
    trimConfirmed();
    if (roundLog.length > MAX_ROUNDS) {
      // Only reachable with ~1,700 rounds the server never confirmed — signed
      // out, or offline that long. Those rounds exist nowhere else, so this is
      // a real loss, and it is reported rather than swallowed.
      var lost = roundLog.length - MAX_ROUNDS;
      roundLog = roundLog.slice(-MAX_ROUNDS);
      roundLogTruncated = true;
      localHealth.dropped = (localHealth.dropped || 0) + lost;
    }
    showingStored = false;
    expanded = false;              // a fresh round resets the list to the newest 2
    persist();
    render();
  }

  /* Writes what fits. Confirmed rounds are shed first, halving until the write
     succeeds; unconfirmed rounds are never shed to make room, because they are
     the part a reload must not lose. If even those alone will not fit, the write
     fails and localHealth says so — it used to say nothing. */
  function persist() {
    var cut = firstUnconfirmed();
    var unconfirmed = roundLog.slice(cut);
    var confirmed = roundLog.slice(0, cut);
    var keep = Math.min(confirmed.length, KEEP_CONFIRMED);
    for (;;) {
      var kept = confirmed.slice(confirmed.length - keep).concat(unconfirmed);
      try {
        localStorage.setItem(LOG_KEY, JSON.stringify({
          sessionId: currentSessionId, rounds: kept,
          // The flag lived only in memory, so any reload reset it to false over
          // a log that WAS truncated: one session reported truncated:false
          // while 763 rounds were missing from it.
          truncated: roundLogTruncated,
          ackThrough: ackThrough,
        }));
        localHealth = { ok: true, kept: kept.length, unconfirmed: unconfirmed.length,
                        dropped: localHealth.dropped || 0 };
        return true;
      } catch (e) {
        if (keep > 0) { keep = Math.floor(keep / 2); continue; }
        localHealth = { ok: false, kept: 0, unconfirmed: unconfirmed.length,
                        dropped: localHealth.dropped || 0 };
        return false;
      }
    }
  }

  function restore() {
    try {
      var raw = JSON.parse(localStorage.getItem(LOG_KEY) || 'null');
      if (raw && Array.isArray(raw.rounds)) {
        roundLog = raw.rounds;
        currentSessionId = raw.sessionId || null;
        if (raw.truncated) roundLogTruncated = true;
        ackThrough = typeof raw.ackThrough === 'number' ? raw.ackThrough : 0;
        /* Carry the shoe count on across the reload. The engine restores the shoe
           itself (cards remaining and all), but this only ever restored shoe
           tracking when a log was adopted from the server — so after every
           ordinary reload the next round was stamped shoe 1 again, splitting one
           physical shoe into several in shoes.json. */
        if (roundLog.length) restoreShoeTracking(roundLog[roundLog.length - 1]);
      }
    } catch (e) { roundLog = []; }
  }

  // ------------------------------------------------------------------ render

  function verdictBadge(d) {
    var ok = d.correct;
    return '<span class="hverdict ' + (ok ? 'ok' : 'bad') + '">' +
      (ok ? '✓' : '✗') + ' ' + esc(d.chosen) +
      (ok ? '' : ' <em>→ ' + esc(d.recommended) + '</em>') + '</span>';
  }

  function renderRound(r, index) {
    var netClass = r.net > 0 ? 'up' : r.net < 0 ? 'down' : 'flat';
    var open = index === 0 ? ' open' : '';

    var html = '<details class="hround"' + open + '>';
    html += '<summary class="hround-head">' +
      '<span class="hround-no">#' + r.round + '</span>' +
      '<span class="hround-cards">' +
        '<span class="hlabel">Dealer</span>' + chips(r.dealer) +
        '<b class="htotal">' + (r.dealerTotal > 21 ? 'Bust' : r.dealerTotal) + '</b>' +
      '</span>' +
      '<span class="hround-net ' + netClass + '">' + money(r.net) + '</span>' +
      '</summary>';

    html += '<div class="hround-body">';
    if (r.dealerBlackjack) html += '<div class="hflag">Dealer blackjack</div>';
    if (!r.dealerDrew) html += '<div class="hflag muted-flag">Dealer kept first card only — all hands busted</div>';

    r.boxes.forEach(function (box) {
      html += '<div class="hbox">';
      html += '<div class="hbox-head"><b>Box ' + box.number + '</b>' +
        '<span class="hbox-net ' + (box.totalNet >= 0 ? 'up' : 'down') + '">' +
        money(box.totalNet) + '</span></div>';

      box.hands.forEach(function (h) {
        html += '<div class="hhand">' +
          chips(h.cards) +
          '<span class="htotal">' + (h.bust ? 'Bust' : (h.soft ? 'Soft ' : '') + h.total) + '</span>' +
          '<span class="hresult ' + (h.net > 0 ? 'up' : h.net < 0 ? 'down' : 'flat') + '">' +
            esc(h.result || '') + '</span>' +
          '</div>';
      });

      if (box.decisions.length) {
        html += '<div class="hdecisions">' +
          box.decisions.map(function (d) {
            return '<span class="hdec">' + chips(d.hand, 'tiny') + verdictBadge(d) + '</span>';
          }).join('') + '</div>';
      }

      var sides = ['pairs', 'trilux', 'super'].filter(function (k) {
        return box.wager && box.wager[k === 'super' ? 'super' : k] > 0;
      });
      if (sides.length) {
        html += '<div class="hsides">' + sides.map(function (k) {
          var s = box.side[k];
          var label = k === 'super' ? 'Trilux Super' : k === 'trilux' ? 'Trilux' : 'Pairs';
          return '<span class="hside ' + (s.net > 0 ? 'up' : s.net < 0 ? 'down' : 'flat') + '">' +
            label + ': ' + esc(s.name) + ' ' + money(s.net) + '</span>';
        }).join('') + '</div>';
      }
      html += '</div>';
    });

    html += '<div class="hround-foot">' +
      'Bankroll ' + money(r.bankrollBefore) + ' → <b>' + money(r.bankrollAfter) + '</b>' +
      (r.cardsRemaining != null ? ' · ' + r.cardsRemaining + ' cards left' : '') +
      (r.mode === 'live' ? ' · <span class="hmode">live</span>' : '') +
      '</div>';

    html += '</div></details>';
    return html;
  }

  function render(rounds, heading) {
    var host = el('roundHistoryList');
    if (!host) return;
    var list = rounds || roundLog;
    var title = el('roundHistoryTitle');
    if (title) title.textContent = heading || 'This session';

    if (!list.length) {
      host.className = 'muted';
      host.textContent = 'No rounds recorded yet. Play a round to build the history.';
      return;
    }
    host.className = '';

    // Newest first — the most recent round is what gets reviewed most.
    var ordered = list.slice().reverse();
    var shown = expanded ? ordered : ordered.slice(0, VISIBLE_DEFAULT);
    var hidden = ordered.length - shown.length;

    var html = shown.map(renderRound).join('');
    if (hidden > 0) {
      html += '<button type="button" class="secondary small hist-more" id="roundHistoryMore">'
        + 'View more (' + hidden + ' earlier round' + (hidden === 1 ? '' : 's') + ')</button>';
    } else if (expanded && ordered.length > VISIBLE_DEFAULT) {
      html += '<button type="button" class="secondary small hist-more" id="roundHistoryLess">'
        + 'Show less</button>';
    }
    host.innerHTML = html;

    var more = el('roundHistoryMore');
    if (more) more.addEventListener('click', function () { expanded = true; render(list, heading); });
    var less = el('roundHistoryLess');
    if (less) less.addEventListener('click', function () {
      expanded = false;
      render(list, heading);
      var panel = el('roundHistoryPanel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ------------------------------------------- fall back to a stored session

  var showingStored = false;

  /**
   * A mode switch starts a fresh session, which empties the working log. Rather
   * than showing "no rounds", pull the most recent STORED session for the
   * current mode so the panel still has something useful in it. Read-only —
   * the working log stays empty so new rounds start clean.
   */
  function showLastStoredIfEmpty() {
    if (roundLog.length) { showingStored = false; return; }
    var mode = window.BJF_MODE || 'practice';
    fetch('/api/sessions', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.sessions) return;
        var match = data.sessions.filter(function (s) {
          return (s.mode || 'practice') === mode && s.rounds > 0;
        })[0];
        if (!match) return;
        return fetch('/api/sessions/' + match.id, { credentials: 'same-origin' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (detail) {
            if (!detail || !detail.session || !detail.session.round_log_json) return;
            if (roundLog.length) return;          // a round landed meanwhile
            var rounds = JSON.parse(detail.session.round_log_json);
            if (!rounds.length) return;
            showingStored = true;
            render(rounds, 'last ' + mode + ' session · ' + fmtStamp(detail.session.updated_at));
          });
      })
      .catch(function () { /* history is optional */ });
  }

  function fmtStamp(iso) {
    if (!iso) return '';
    var d = new Date(iso.indexOf('T') === -1 ? iso.replace(' ', 'T') + 'Z' : iso);
    return isNaN(d) ? iso : d.toLocaleString('en-GB',
      { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  // -------------------------------------------------------------------- boot

  function injectStyles() {
    var css = ''
      // --- real playing cards, scaled for history density
      + '#roundHistoryPanel .hcards,#prevHandStrip .hcards'
      + '{display:inline-flex;gap:4px;flex-wrap:wrap;align-items:center}'
      // Card DIMENSIONS live in theme.css (single owner — see "6 · ONE CARD
      // SIZE FOR EVERY REVIEW SURFACE"). Only layout is set here.
      + '#roundHistoryPanel .playing-card,#prevHandStrip .playing-card'
      + '{padding:3px}'
      + '#roundHistoryPanel .playing-card .corner.top,#prevHandStrip .playing-card .corner.top'
      + '{top:3px;left:4px}'
      + '#roundHistoryPanel .playing-card .corner.bottom,#prevHandStrip .playing-card .corner.bottom'
      + '{right:4px;bottom:3px}'
      // --- round block
      + '.hround{border:1px solid var(--border);border-radius:13px;background:#fff;'
      + 'margin-top:8px;overflow:hidden}'
      + '.hround[open]{border-color:var(--border-strong);box-shadow:var(--shadow-sm)}'
      + '.hround-head{list-style:none;cursor:pointer;display:grid;'
      + 'grid-template-columns:auto 1fr auto;gap:10px;align-items:center;padding:10px 12px}'
      + '.hround-head::-webkit-details-marker{display:none}'
      + '.hround-head:hover{background:var(--panel-sunk)}'
      + '.hround-no{font-weight:800;font-size:.78rem;color:var(--muted);min-width:34px}'
      + '.hround-cards{display:inline-flex;gap:6px;align-items:center;min-width:0;flex-wrap:wrap}'
      + '.hlabel{font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}'
      + '.htotal{font-size:.76rem;font-weight:700;color:var(--muted)}'
      + '.hround-net{font-weight:800;font-variant-numeric:tabular-nums}'
      + '.up{color:#0E6B44}.down{color:var(--danger)}.flat{color:var(--muted)}'
      + '.hround-body{padding:0 12px 12px;border-top:1px dashed var(--border)}'
      + '.hflag{margin-top:9px;font-size:.75rem;font-weight:700;color:#7A5E06;'
      + 'background:var(--gold-soft);border:1px solid #E7D9A6;border-radius:8px;padding:6px 9px}'
      + '.hflag.muted-flag{color:var(--muted);background:var(--panel-sunk);border-color:var(--border);font-weight:600}'
      // --- per box
      + '.hbox{margin-top:10px;border:1px solid var(--border);border-radius:11px;padding:9px 10px;'
      + 'background:var(--panel-sunk)}'
      + '.hbox-head{display:flex;justify-content:space-between;align-items:center;font-size:.82rem}'
      + '.hbox-net{font-weight:800;font-variant-numeric:tabular-nums}'
      + '.hhand{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:7px}'
      + '.hresult{font-size:.72rem;font-weight:700}'
      + '.hdecisions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;'
      + 'padding-top:8px;border-top:1px dashed var(--border)}'
      + '.hdec{display:inline-flex;gap:5px;align-items:center;background:#fff;'
      + 'border:1px solid var(--border);border-radius:9px;padding:4px 7px}'
      + '.hverdict{font-size:.7rem;font-weight:700}'
      + '.hverdict.ok{color:#0E6B44}.hverdict.bad{color:var(--danger)}'
      + '.hverdict em{font-style:normal;opacity:.85}'
      + '.hsides{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}'
      + '.hside{font-size:.68rem;font-weight:600;background:#fff;border:1px solid var(--border);'
      + 'border-radius:999px;padding:3px 8px}'
      + '.hround-foot{margin-top:10px;font-size:.72rem;color:var(--muted)}'
      + '.hmode{background:var(--green);color:#fff;border-radius:999px;padding:1px 7px;font-weight:700}'
      // --- previous hand while betting (§9)
      + '#prevHandStrip{margin-bottom:12px}'
      + '.prev-hand{border:1px solid var(--border);border-radius:12px;background:var(--panel-sunk);overflow:hidden}'
      + '.prev-hand[open]{background:#fff;border-color:var(--border-strong)}'
      + '.prev-head{list-style:none;cursor:pointer;display:flex;align-items:center;gap:9px;'
      + 'padding:8px 11px;flex-wrap:wrap}'
      + '.prev-head::-webkit-details-marker{display:none}'
      + '.prev-head:hover{background:#fff}'
      + '.prev-mini{display:inline-flex;gap:5px;align-items:center;min-width:0}'
      + '.prev-warn{background:var(--danger-soft);color:var(--danger);border-radius:999px;'
      + 'padding:1px 8px;font-size:.7rem;font-weight:700}'
      + '.prev-body{padding:0 11px 11px;border-top:1px dashed var(--border)}'
      + '.prev-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}'
      + '.prev-mistakes{margin-top:9px;font-size:.75rem;color:var(--danger);'
      + 'background:var(--danger-soft);border-radius:9px;padding:7px 9px;display:grid;gap:3px}'
      // --- legend
      + '.hist-more{width:100%;margin-top:10px}'
      + '.hlegend{display:flex;gap:14px;align-items:center;font-size:.72rem;color:var(--muted);margin-top:4px}'
      + '.hlegend span{display:inline-flex;gap:5px;align-items:center}'
      + '.legend-red{color:#C0202F;font-weight:700}.legend-black{color:#16221C;font-weight:700}'
      + '@media(max-width:850px){.hround-head{grid-template-columns:auto 1fr auto;gap:7px}}';
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  function injectUI() {
    // §9 host: lives inside the betting panel so the finished hand is visible
    // while the next round's wagers are set.
    var betting = el('bettingPanel');
    if (betting) {
      var strip = document.createElement('div');
      strip.id = 'prevHandStrip';
      strip.className = 'hidden';
      betting.insertBefore(strip, betting.firstChild);
    }

    var anchor = el('historyPanel') || el('aiPanel');
    if (!anchor || !anchor.parentNode) return;

    var sec = document.createElement('section');
    sec.className = 'panel';
    sec.id = 'roundHistoryPanel';
    sec.innerHTML =
      '<div class="section-heading">' +
        '<div><h2>Round history</h2>' +
          '<p>Every round, card by card — <span id="roundHistoryTitle">this session</span>.</p>' +
          '<div class="hlegend">' +
            '<span class="legend-red">♥ ♦ red</span>' +
            '<span class="legend-black">♠ ♣ black</span>' +
            '<span class="hverdict ok">✓ correct</span>' +
            '<span class="hverdict bad">✗ mistake</span>' +
          '</div>' +
        '</div>' +
        '<button id="roundHistoryMine" class="secondary small">This session</button>' +
      '</div>' +
      '<div id="roundHistoryList" class="muted" style="margin-top:12px"></div>';

    anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    el('roundHistoryMine').addEventListener('click', function () {
      render();
      showLastStoredIfEmpty();
    });
  }

  function installHooks() {
    // settleRound() ends with saveSession(); at that point the finished hands
    // and their results are still in state. Capture, then defer to the original.
    var originalSave = window.saveSession;
    if (typeof originalSave === 'function') {
      window.saveSession = function () {
        var r = originalSave.apply(this, arguments);
        try { captureRound(); } catch (e) { console.warn('round capture failed', e); }
        return r;
      };
    }
    // A reset or a mode switch starts a new history.
    var originalReset = window.resetSession;
    if (typeof originalReset === 'function') {
      window.resetSession = function () {
        var r = originalReset.apply(this, arguments);
        roundLog = []; resetShoeTracking(); ackThrough = 0; persist(); render(); renderPrevHand();
        showLastStoredIfEmpty();
        return r;
      };
    }

    // Brief §9 — the finished hand stays reviewable while the next round's bets
    // are placed. Rendered purely from the captured snapshot, so reviewing it
    // cannot mutate game state.
    var originalReturn = window.returnToBetting;
    if (typeof originalReturn === 'function') {
      window.returnToBetting = function () {
        var r = originalReturn.apply(this, arguments);
        renderPrevHand();
        return r;
      };
    }
    // It disappears the moment the next round is dealt.
    var originalDeal = window.dealRound;
    if (typeof originalDeal === 'function') {
      window.dealRound = function () {
        var r = originalDeal.apply(this, arguments);
        if (state.phase === 'player') hidePrevHand();
        return r;
      };
    }

    // "Next round" was bound to the ORIGINAL function reference
    // (`addEventListener('click', returnToBetting)`), so reassigning
    // window.returnToBetting never reaches it. Re-bind to resolve at click time.
    var back = el('returnToBettingBtn');
    if (back) {
      var fresh = back.cloneNode(true);
      back.parentNode.replaceChild(fresh, back);
      fresh.addEventListener('click', function () { window.returnToBetting(); });
    }
  }

  // --------------------------------------------- previous hand while betting

  function hidePrevHand() {
    var host = el('prevHandStrip');
    if (host) host.classList.add('hidden');
  }

  /** Compact, collapsed summary of the round just completed. */
  function renderPrevHand() {
    var host = el('prevHandStrip');
    if (!host) return;
    var r = roundLog[roundLog.length - 1];
    if (!r) { host.classList.add('hidden'); return; }

    var netClass = r.net > 0 ? 'up' : r.net < 0 ? 'down' : 'flat';
    var mistakes = [];
    r.boxes.forEach(function (box) {
      box.decisions.forEach(function (d) {
        if (!d.correct) {
          mistakes.push('Box ' + box.number + ': chose ' + d.chosen +
            ', correct play ' + d.recommended);
        }
      });
    });

    var html = '<details class="prev-hand"><summary class="prev-head">' +
      '<span class="hlabel">Previous</span>' +
      '<span class="prev-mini">' + chips(r.dealer, 'tiny') +
        '<b class="htotal">' + (r.dealerTotal > 21 ? 'Bust' : r.dealerTotal) + '</b></span>' +
      '<span class="hround-net ' + netClass + '">' + money(r.net) + '</span>' +
      (mistakes.length ? '<span class="prev-warn">✗ ' + mistakes.length + '</span>' : '') +
      '</summary><div class="prev-body">';

    html += '<div class="prev-line"><span class="hlabel">Dealer</span>' +
      chips(r.dealer) + '<b class="htotal">' +
      (r.dealerTotal > 21 ? 'Bust' : r.dealerTotal) + '</b></div>';

    r.boxes.forEach(function (box) {
      box.hands.forEach(function (h) {
        html += '<div class="prev-line"><span class="hlabel">Box ' + box.number + '</span>' +
          chips(h.cards) +
          '<b class="htotal">' + (h.bust ? 'Bust' : (h.soft ? 'Soft ' : '') + h.total) + '</b>' +
          '<span class="hresult ' + (h.net > 0 ? 'up' : h.net < 0 ? 'down' : 'flat') + '">' +
          esc(h.result || '') + '</span></div>';
      });
    });

    if (mistakes.length) {
      html += '<div class="prev-mistakes">' +
        mistakes.map(function (m) { return '<div>✗ ' + esc(m) + '</div>'; }).join('') +
        '</div>';
    }
    html += '</div></details>';

    host.innerHTML = html;
    host.classList.remove('hidden');
  }

  function boot() {
    restore();
    injectStyles();
    injectUI();
    installHooks();
    installDecisionCapture();
    render();
    renderPrevHand();
    showLastStoredIfEmpty();

    // Consumed by the cloud layer for sync, and by the session viewer.
    window.BJF_ROUND_LOG = function () { return roundLog; };
    window.BJF_ROUND_LOG_META = function () {
      // firstRound/lastRound make a coverage gap visible. They differ from
      // 1..captured whenever rounds were dropped by the cap, or when capture
      // began part-way through a session (e.g. a build shipped mid-session).
      // Derived, not merely remembered: a first round above 1 means earlier
      // rounds were dropped, and that is a fact about the data which no
      // reload can lose. The flag alone could not survive one.
      var firstKept = roundLog.length ? roundLog[0].round : null;
      var dropped = roundLogTruncated
        || (typeof firstKept === 'number' && firstKept > 1);
      return { truncated: dropped, maxRounds: MAX_ROUNDS,
               shoesSeen: shoeIndex, captured: roundLog.length,
               firstRound: roundLog.length ? roundLog[0].round : null,
               lastRound: roundLog.length ? roundLog[roundLog.length - 1].round : null };
    };
    window.BJF_SET_ROUND_LOG = function (rounds, heading) {
      render(Array.isArray(rounds) ? rounds : [], heading);
    };
    // Adopts a log pulled from the server (cross-device restore, or this phone
    // catching up with a newer saved game) as the working history. `through` is
    // how far the server holds: everything up to it is already safe there.
    window.BJF_LOAD_ROUND_LOG = function (rounds, sessionId, through) {
      roundLog = Array.isArray(rounds) ? rounds.slice(-MAX_ROUNDS) : [];
      // Resume has to continue the shoe count, not restart it. Without this a
      // session picked up on another device stamps its next round as shoe 1
      // while the stored log is already on shoe 5, and the within-shoe position
      // restarts mid-shoe.
      restoreShoeTracking(roundLog[roundLog.length - 1]);
      if (sessionId) currentSessionId = sessionId;
      ackThrough = typeof through === 'number' ? through
        : (roundLog.length ? roundLog[roundLog.length - 1].round : 0);
      trimConfirmed();
      persist();
      render();
    };
    window.BJF_RESET_ROUND_LOG = function (sessionId) {
      roundLog = []; resetShoeTracking(); ackThrough = 0;
      currentSessionId = sessionId || null; persist(); render();
    };

    /* For the sync layer. Rounds past `n`, oldest first, at most `limit` — oldest
       first so a capped batch never leaves a hole the server would step over. */
    window.BJF_ROUNDS_SINCE = function (n, limit) {
      var out = [];
      for (var i = 0; i < roundLog.length; i += 1) {
        if (roundLog[i].round > n) {
          out.push(roundLog[i]);
          if (limit && out.length >= limit) break;
        }
      }
      return out;
    };
    // The server now holds everything up to `through`.
    window.BJF_ROUNDS_ACKED = function (through) {
      if (typeof through !== 'number' || through <= ackThrough) return;
      ackThrough = through;
      trimConfirmed();
      persist();
    };
    window.BJF_ACK_THROUGH = function () { return ackThrough; };
    window.BJF_LOCAL_LOG_HEALTH = function () { return localHealth; };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
