/* Ram's BJ Friend — A DEALT ROUND STAYS DEALT
 *
 * THE HOLE
 * The engine saves only when a round settles (settleRound → saveSession), and
 * loadSession() restores that save with any round in progress thrown away. So a
 * reload after Deal put the shoe back exactly where it was before the deal, and
 * the next Deal dealt THE SAME CARDS again — under whatever stakes were set the
 * second time. Side bets are decided the moment the cards land, so their result
 * was already on screen before the reload. In session 14e5b37c Trilux Super won
 * 0 of 5,631 bets staked at £100 or less (about 41 expected) and 50 of 133 staked
 * at £300–£400. Every payout was correct; the stakes had followed the cards.
 *
 * WHAT THIS DOES
 * A dealt round is written down: the stakes on each box, every action taken, and
 * a fingerprint of the game it was dealt from (rounds, bankroll, the shoe's exact
 * order). If the page reloads before the round settles, the engine comes back at
 * that same pre-deal position, so the round is dealt again with the SAME stakes
 * and the same actions are replayed through the engine's own functions. The shoe
 * is the same, so the same cards follow, and the round is back exactly where it
 * was. Stakes cannot be changed on a round that is already dealt.
 *
 * Nothing here draws a card, settles a bet or edits the engine. It only presses
 * the same buttons again, in the same order. It is all localStorage, so it works
 * the same signed in and signed out.
 *
 * Practice mode only. In Live mode the cards are typed in from a real table and
 * a reload cannot deal anything.
 *
 * LOAD ORDER: the last deferred script, so its wrappers are the outermost and it
 * boots after reveal.js has raised the side-bet caps (a resumed £400 Super has to
 * pass the same validation it passed the first time).
 */
(function () {
  'use strict';
  /* global state, shoe, actionLocked, applyBet, updateExposure, createInitialState */

  var KEY = 'bjfRoundInPlay';
  var STEP_WAIT_MS = 60;        // how often the replay checks whether it may act
  var STEP_TIMEOUT_MS = 8000;   // a step that cannot run by then is abandoned

  var inPlay = null;    // the record of the round on the table, if any
  var resuming = false; // a reload is being replayed: taps are ignored
  var driving = false;  // the call in progress is the replay's own

  function practice() { return (window.BJF_MODE || 'practice') !== 'live'; }

  /* FNV-1a over the shoe in draw order. Two shoes with the same cards in a
     different order must not match: the order is what decides the deal. */
  function hashShoe(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      var t = s[i].r + s[i].s + '|';
      for (var j = 0; j < t.length; j++) {
        h ^= t.charCodeAt(j);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
    }
    return h.toString(16);
  }

  function fingerprint() {
    return { rounds: state.rounds, bankroll: state.bankroll,
             shoeLen: shoe.length, shoe: hashShoe(shoe) };
  }
  function samePosition(a, b) {
    return !!(a && b && a.rounds === b.rounds && a.shoeLen === b.shoeLen
      && a.shoe === b.shoe && Math.abs(a.bankroll - b.bankroll) < 0.005);
  }

  // ~1 KB: the shoe in draw order, as the engine holds it.
  function encodeShoe(s) { return s.map(function (c) { return c.r + c.s; }).join(','); }
  function decodeShoe(t) {
    return t ? t.split(',').map(function (x) { return { r: x.slice(0, -1), s: x.slice(-1) }; }) : [];
  }

  /* Where a saved round can be brought back from, if anywhere.
   *   'here'  the table is exactly where the round was dealt from.
   *   'shoe'  the same rounds and bankroll, but not the shoe it was dealt from.
   *           That is the first round after a shuffle, or of a session: the
   *           engine had not saved since, so the reload built a fresh random shoe
   *           and the dealt round vanished, stakes and all — a losing deal could
   *           simply be wiped. The shoe it was dealt from is in the record, so it
   *           goes back on the table first.
   *   null    a different game now; nothing to bring back. */
  function placeFor(saved) {
    var now = fingerprint();
    if (samePosition(saved.pre, now)) return 'here';
    var s = decodeShoe(saved.preShoe);
    if (s.length !== saved.pre.shoeLen || hashShoe(s) !== saved.pre.shoe) return null;
    if (saved.pre.rounds === now.rounds && Math.abs(saved.pre.bankroll - now.bankroll) < 0.005) {
      return 'shoe';
    }
    // The first round after a session reset. Nothing is saved until a round
    // settles, so the reload came back as the default new game, not the one he
    // reset to. With no round played on either, the game it was dealt from is
    // exactly a new session at the recorded bankroll.
    if (saved.pre.rounds === 0 && now.rounds === 0) return 'fresh';
    return null;
  }

  /* makeShoe() is what clears an ended shoe (banner, Deal button, shoeEnded);
     its random order is then replaced by the recorded one. */
  function putShoeBack(saved) {
    driving = true;
    try {
      window.makeShoe();
      shoe = decodeShoe(saved.preShoe);
      if (typeof window.updateUI === 'function') window.updateUI();
    } finally { driving = false; }
  }

  /* The cards the deal put on the table, to confirm a replayed deal matched. */
  function dealtCards() {
    var names = [state.dealer[0] ? state.dealer[0].r + state.dealer[0].s : ''];
    state.boxes.forEach(function (b) {
      b.hands[0].cards.slice(0, 2).forEach(function (c) { names.push(c.r + c.s); });
    });
    return names.join(' ');
  }

  // A full phone must never take the table down; the save bar reports storage.
  function write() {
    try { localStorage.setItem(KEY, JSON.stringify(inPlay)); } catch (e) { /* see above */ }
  }
  function read() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || 'null');
      return v && v.v === 1 && v.pre && Array.isArray(v.boxes) && Array.isArray(v.actions) ? v : null;
    } catch (e) { return null; }
  }
  function clear() {
    inPlay = null;
    try { localStorage.removeItem(KEY); } catch (e) { /* nothing to free */ }
  }

  /* history.js stamps this on the round it captures, so the stored record says
     when a round came back after a reload. Read during settlement, before the
     record is cleared. */
  window.BJF_ROUND_RESUMES = function () { return inPlay ? (inPlay.resumes || 0) : 0; };

  // --------------------------------------------------------------- the hooks

  function installHooks() {
    var originalDeal = window.dealRound;
    window.dealRound = function () {
      if (!practice()) return originalDeal.apply(this, arguments);
      // The round written down is this table's: bring it back, do not deal afresh.
      if (!driving && state.phase === 'ready') {
        var saved = read();
        var place = saved && placeFor(saved);
        if (place) { resume(saved, place); return; }
      }
      var pre = state.phase === 'ready' ? fingerprint() : null;
      var preShoe = pre ? encodeShoe(shoe) : null;
      var r = originalDeal.apply(this, arguments);
      if (!pre || state.rounds !== pre.rounds + 1) return r;     // refused
      if (state.phase !== 'player') { clear(); return r; }       // settled at the deal
      inPlay = {
        v: 1, at: Date.now(), pre: pre, preShoe: preShoe,
        boxes: state.boxes.map(function (b) {
          return { main: b.wager.main, pairs: b.wager.pairs,
                   trilux: b.wager.trilux, super: b.wager.super };
        }),
        dealt: dealtCards(),
        actions: [],
        resumes: 0,
      };
      write();
      return r;
    };

    var originalTake = window.takeAction;
    window.takeAction = function (action) {
      if (resuming && !driving) return;            // the replay has the table
      if (!inPlay || driving || !practice()) return originalTake.apply(this, arguments);
      var before = state.decisions;
      var r = originalTake.apply(this, arguments);
      // Only an action the engine accepted; a tap during the reveal pause is not.
      if (inPlay && state.decisions === before + 1) {
        inPlay.actions.push(action);
        write();
      }
      return r;
    };

    // Called by dealerPlay by bare name, so the wrapper is reached.
    var originalSettle = window.settleRound;
    window.settleRound = function () {
      var r = originalSettle.apply(this, arguments);
      if (state.phase === 'complete') clear();
      return r;
    };

    ['resetSession', 'makeShoe'].forEach(function (fn) {
      var original = window[fn];
      if (typeof original !== 'function') return;
      window[fn] = function () {
        var r = original.apply(this, arguments);
        if (!driving) clear();         // putShoeBack's own shuffle keeps the record
        return r;
      };
    });
  }

  // ------------------------------------------------------------------ resume

  function resume(saved, place) {
    resuming = true;
    cover(true);
    try {
      if (place === 'fresh') state = createInitialState(saved.pre.bankroll);
      if (place === 'shoe' || place === 'fresh') putShoeBack(saved);
    } catch (e) { console.warn('Round resume: table', e); }

    driving = true;
    try {
      // Same boxes, same stakes, exactly as they were dealt.
      var sel = document.getElementById('boxCount');
      if (sel) sel.value = String(saved.boxes.length);
      if (typeof window.buildWagerCards === 'function') window.buildWagerCards();
      saved.boxes.forEach(function (b, i) { applyBet(i, b); });
      if (typeof updateExposure === 'function') updateExposure();
      window.dealRound();             // through every layer, so each sees the deal
    } catch (e) {
      console.warn('Round resume: deal failed', e);
    }
    driving = false;

    if (state.rounds !== saved.pre.rounds + 1 || state.phase !== 'player') {
      // Refused or already settled. A refusal here is not expected: the
      // position, bankroll and stakes are the ones that passed before.
      if (state.phase !== 'player') clear();
      finish(false);
      return;
    }
    // The record keeps the FULL action list while it is replayed, so a second
    // reload part-way through still brings everything back.
    inPlay = saved;
    inPlay.resumes = (saved.resumes || 0) + 1;
    write();

    if (saved.dealt && dealtCards() !== saved.dealt) {
      console.warn('Round resume: the cards differ from the first deal', saved.dealt, dealtCards());
      inPlay.actions = [];
      write();
      finish(true);
      return;
    }
    replay(saved.actions.slice(), 0, 0);
  }

  function canAct() {
    return state.phase === 'player'
      && !(typeof actionLocked !== 'undefined' && actionLocked)
      && !document.body.classList.contains('revealing');
  }

  function replay(actions, i, waited) {
    if (i >= actions.length || state.phase !== 'player') { finish(true); return; }
    if (!canAct()) {
      if (waited >= STEP_TIMEOUT_MS) {
        console.warn('Round resume: could not replay action', i, actions[i]);
        // Keep the record to what is actually on the table, so play continues
        // from here and a later reload replays exactly this.
        if (inPlay) { inPlay.actions = actions.slice(0, i); write(); }
        finish(true);
        return;
      }
      setTimeout(function () { replay(actions, i, waited + STEP_WAIT_MS); }, STEP_WAIT_MS);
      return;
    }
    var before = state.decisions;
    driving = true;
    try { window.takeAction(actions[i]); } catch (e) { console.warn('Round resume', e); }
    driving = false;
    if (state.decisions === before + 1) {
      setTimeout(function () { replay(actions, i + 1, 0); }, 0);
    } else {
      setTimeout(function () { replay(actions, i, waited + STEP_WAIT_MS); }, STEP_WAIT_MS);
    }
  }

  function finish(resumed) {
    resuming = false;
    cover(false);
    if (resumed) note();
  }

  // -------------------------------------------------------------- what he sees

  function styles() {
    if (document.getElementById('bjfInPlayCss')) return;
    var css = document.createElement('style');
    css.id = 'bjfInPlayCss';
    css.textContent =
      '.bjf-ip-cover{position:fixed;inset:0;z-index:9500;background:rgba(11,34,24,.28);'
      + 'display:flex;align-items:center;justify-content:center;padding:20px}'
      + '.bjf-ip-msg,.bjf-ip-note{background:var(--panel,#fff);color:var(--text,#16221c);'
      + 'border:1px solid var(--border,#d7dfda);border-radius:12px;'
      + 'box-shadow:0 14px 34px -8px rgba(11,34,24,.45);padding:12px 15px;'
      + 'font:500 14px/1.45 Inter,system-ui,-apple-system,sans-serif;max-width:360px}'
      + '.bjf-ip-note{position:fixed;left:12px;right:12px;top:12px;z-index:9400;margin:0 auto;'
      + 'transition:opacity .3s ease}'
      + '.bjf-ip-note.is-out{opacity:0}';
    document.head.appendChild(css);
  }

  function cover(on) {
    var node = document.getElementById('bjfInPlayCover');
    if (!on) { if (node) node.remove(); return; }
    if (node) return;
    styles();
    node = document.createElement('div');
    node.id = 'bjfInPlayCover';
    node.className = 'bjf-ip-cover';
    node.innerHTML = '<div class="bjf-ip-msg">Bringing back the round you were playing…</div>';
    document.body.appendChild(node);
  }

  function note() {
    styles();
    var n = document.createElement('div');
    n.className = 'bjf-ip-note';
    n.setAttribute('role', 'status');
    n.textContent = 'This round was already dealt, so it is back exactly as you left it — '
      + 'same cards, same stakes.';
    document.body.appendChild(n);
    setTimeout(function () { n.classList.add('is-out'); }, 4500);
    setTimeout(function () { n.remove(); }, 5000);
  }

  // -------------------------------------------------------------------- boot

  function boot() {
    if (typeof window.dealRound !== 'function' || typeof window.takeAction !== 'function'
        || typeof window.settleRound !== 'function') return;
    installHooks();
    var saved = read();
    if (!saved) return;
    var place = practice() && state.phase === 'ready' ? placeFor(saved) : null;
    if (!place) { clear(); return; }  // a different game now: nothing to bring back
    resume(saved, place);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
