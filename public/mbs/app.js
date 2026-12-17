/* Ram's BJ Friend — MBS PRACTICE: the page.
 *
 * Four tabs: Drill (one hand at a time, graded at once), Table (full rounds on
 * one to three boxes with Pair and Lucky 8), Chart (his MBS card) and Stats.
 * Everything is kept on this phone (localStorage 'bjfMbs.v1'), so it works signed
 * out and offline; it has no account and sends nothing anywhere. The practice
 * game at / and its history are not touched.
 */
(function () {
  'use strict';
  var M = window.BJFMbs, Dr = window.BJFMbsDrill;
  var KEY = 'bjfMbs.v1';
  var SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var NAMES = M.ACTION_NAMES;
  var ORDER = ['H', 'S', 'D', 'P', 'R'];
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n, signed) {
    var a = Math.abs(Math.round(n * 100) / 100);
    var s = 'S$' + a.toLocaleString('en-GB', { maximumFractionDigits: 2 });
    if (n < 0) return '−' + s;
    return signed && n > 0 ? '+' + s : s;
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function pct(a, b) { return b ? Math.round((a / b) * 1000) / 10 + '%' : '—'; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ------------------------------------------------------------ saved state
  function emptySession() {
    return {
      started: new Date().toISOString(), rounds: 0, decisions: 0, correct: 0,
      pl: { main: 0, pair: 0, lucky8: 0, total: 0 }, boxes: [], cells: {},
      side: { pair: { bets: 0, hits: 0, staked: 0, net: 0 }, lucky8: { bets: 0, wins: 0, staked: 0, net: 0, kinds: {} } },
    };
  }
  function fresh() {
    return { v: 1, drill: Dr.empty(), table: { bets: clone(M.DEFAULT_BETS), round: null, session: emptySession() }, ui: { tab: 'drill', drill: 'mixed' } };
  }
  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
    if (!s || s.v !== 1) return fresh();
    var f = fresh();
    s.drill = Object.assign(f.drill, s.drill || {});
    s.table = Object.assign(f.table, s.table || {});
    s.table.session = Object.assign(emptySession(), s.table.session || {});
    s.ui = Object.assign(f.ui, s.ui || {});
    return s;
  }
  var S = load();
  var saveFailed = false;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; }
    catch (e) { saveFailed = true; }
  }

  // --------------------------------------------------------------- pieces
  function cardHTML(code, extra) {
    var r = M.rankOf(code), s = M.suitOf(code);
    var red = s === 'H' || s === 'D';
    return '<span class="card ' + (red ? 'red' : 'black') + (extra ? ' ' + extra : '') + '" aria-label="' + esc(r + ' of ' + { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' }[s]) + '">'
      + '<b>' + esc(r) + '</b><i>' + SUIT[s] + '</i></span>';
  }
  function cardsHTML(cards) { return cards.map(function (c) { return cardHTML(c); }).join(''); }
  function totalLabel(cards) {
    var v = M.handValue(cards);
    if (cards.length === 2 && v.total === 21) return '21';
    return (v.soft ? 'soft ' : '') + v.total;
  }
  function actionButtons(prefix, open, marks) {
    return ORDER.map(function (a) {
      var cls = 'act act-' + a + (marks && marks[a] ? ' ' + marks[a] : '');
      return '<button type="button" class="' + cls + '" data-act="' + a + '" id="' + prefix + a + '"' + (open[a] ? '' : ' disabled') + '>'
        + '<span class="act-name">' + NAMES[a] + '</span><span class="act-key">' + a + '</span></button>';
    }).join('');
  }

  // ------------------------------------------------------------------ tabs
  var TABS = ['drill', 'table', 'chart', 'stats'];
  function showTab(t, opts) {
    if (TABS.indexOf(t) === -1) t = 'drill';
    TABS.forEach(function (x) {
      $('tab-' + x).hidden = x !== t;
      var b = document.querySelector('[data-tab="' + x + '"]');
      if (b) { b.classList.toggle('on', x === t); b.setAttribute('aria-selected', String(x === t)); }
    });
    S.ui.tab = t;
    save();
    if (t === 'drill') renderDrill();
    if (t === 'table') renderTable();
    if (t === 'chart') renderChart(opts && opts.highlight);
    if (t === 'stats') renderStats();
  }

  // ----------------------------------------------------------------- drill
  var drillHand = null, drillDone = null, drillTimer = null;

  function newDrillHand() {
    clearTimeout(drillTimer);
    drillHand = Dr.next(S.ui.drill, S.drill);
    drillDone = null;
    renderDrill();
  }
  function setDrill(id) {
    S.ui.drill = id;
    save();
    newDrillHand();
  }
  function answerDrill(a) {
    if (!drillHand || drillDone) return;
    if (!Dr.options(drillHand)[a]) return;
    var g = Dr.grade(drillHand, a, S.drill);
    drillDone = { action: a, g: g };
    save();
    renderDrill();
    if (g.right) drillTimer = setTimeout(newDrillHand, 1100);
  }

  function renderDrill() {
    var el = $('tab-drill');
    if (!drillHand && S.ui.drill !== 'missed') drillHand = Dr.next(S.ui.drill, S.drill);
    var missedN = Dr.missedList(S.drill).length;
    var chips = Dr.DRILLS.map(function (d) {
      var badge = d.id === 'missed' ? ' <span class="badge">' + missedN + '</span>' : '';
      return '<button type="button" class="chip' + (S.ui.drill === d.id ? ' on' : '') + '" data-drill="' + d.id + '">' + esc(d.label) + badge + '</button>';
    }).join('');
    var body;
    if (!drillHand) {
      body = '<div class="felt empty"><p>No missed hands to practise. Every hand you get wrong, here or at the table, comes back here until you get it right twice in a row.</p>'
        + '<button type="button" class="primary" data-drill="mixed">Back to Mixed</button></div>';
    } else {
      var open = Dr.options(drillHand), marks = {};
      if (drillDone) {
        open = { H: false, S: false, D: false, P: false, R: false };
        marks[drillDone.action] = drillDone.g.right ? 'is-right' : 'is-wrong';
        if (!drillDone.g.right) marks[drillDone.g.best] = 'is-best';
      }
      var fb = '';
      if (drillDone) {
        var g = drillDone.g;
        fb = '<div class="feedback ' + (g.right ? 'good' : 'bad') + '" role="status">'
          + '<div class="fb-head">' + (g.right ? '✓ Right: ' + NAMES[g.best] : '✗ ' + NAMES[g.best] + ', not ' + NAMES[drillDone.action].toLowerCase()) + '</div>'
          + '<div class="fb-sit">' + esc(g.situation) + '</div>'
          + '<div class="fb-why">' + esc(g.why) + '</div>'
          + '<div class="fb-buttons"><button type="button" class="link" data-chart-hl="' + esc(JSON.stringify(cellOf(g.rec))) + '">Show on chart</button>'
          + '<button type="button" class="primary" id="drillNext">Next hand</button></div></div>';
      }
      body = '<div class="felt">'
        + '<div class="seat"><div class="seat-label">Dealer</div><div class="cards">' + cardHTML(drillHand.up) + '</div></div>'
        + '<div class="seat"><div class="seat-label">You' + (drillDone ? ' · ' + esc(totalLabel(drillHand.cards)) : '') + '</div><div class="cards">' + cardsHTML(drillHand.cards) + '</div></div>'
        + '</div>'
        + '<div class="actions">' + actionButtons('drillAct', open, marks) + '</div>' + fb;
    }
    var d = S.drill;
    el.innerHTML = '<div class="chips" role="group" aria-label="Drill">' + chips + '</div>' + body
      + '<div class="scoreline" id="drillScore">Right ' + d.correct + ' of ' + d.answered + ' (' + pct(d.correct, d.answered) + ') · streak ' + d.streak + ' · best ' + d.best + '</div>';
  }

  // ----------------------------------------------------------------- table
  var lastDecision = null;

  function betsNow() {
    var b = S.table.bets, out = [];
    for (var i = 0; i < b.boxes; i++) out.push({ main: b.main, pair: b.pair, lucky8: b.lucky8 });
    return out;
  }
  function dealRound() {
    var r = S.table.round;
    if (r && r.phase === 'play') return;
    lastDecision = null;
    r = M.deal(betsNow());
    S.table.round = r;
    if (r.phase === 'done') commit(r);
    save();
    renderTable();
  }
  function actTable(a) {
    var r = S.table.round;
    if (!r || r.phase !== 'play' || !M.legal(r)[a]) return;
    var n = r.decisions.length;
    M.act(r, a);
    var d = r.decisions[n];
    lastDecision = d;
    Dr.noteMissed(S.drill, d.cards, d.up, d.correct);
    if (r.phase === 'done') commit(r);
    save();
    renderTable();
  }
  /** A finished round goes into the session's figures once. */
  function commit(r) {
    if (r.committed) return;
    r.committed = true;
    var ss = S.table.session;
    ss.rounds += 1;
    var box = function (i) { return ss.boxes[i] || (ss.boxes[i] = { rounds: 0, decisions: 0, correct: 0, main: 0 }); };
    r.decisions.forEach(function (d) {
      ss.decisions += 1; if (d.correct) ss.correct += 1;
      var bx = box(d.box); bx.decisions += 1; if (d.correct) bx.correct += 1;
      var c = ss.cells[d.key] || (ss.cells[d.key] = { n: 0, wrong: 0, label: d.situation, best: d.best, chose: {} });
      c.n += 1;
      if (!d.correct) { c.wrong += 1; c.chose[d.chosen] = (c.chose[d.chosen] || 0) + 1; }
    });
    r.boxes.forEach(function (b, i) {
      var bx = box(i); bx.rounds += 1; bx.main += b.net.main;
      if (b.side.pair) {
        var p = ss.side.pair; p.bets += 1; p.staked += b.side.pair.stake; p.net += b.side.pair.net; if (b.side.pair.win) p.hits += 1;
      }
      if (b.side.lucky8) {
        var l = ss.side.lucky8; l.bets += 1; l.staked += b.side.lucky8.stake; l.net += b.side.lucky8.net;
        if (b.side.lucky8.win) { l.wins += 1; l.kinds[b.side.lucky8.label] = (l.kinds[b.side.lucky8.label] || 0) + 1; }
      }
    });
    ['main', 'pair', 'lucky8', 'total'].forEach(function (k) { ss.pl[k] += r.net[k]; });
  }

  function stepBet(field, dir) {
    var b = S.table.bets;
    if (field === 'boxes') { b.boxes = Math.max(1, Math.min(3, b.boxes + dir)); }
    else {
      var L = M.LIMITS[field], v = b[field];
      if (field === 'main') v = Math.max(L[0], Math.min(L[1], v + dir * L[2]));
      else {           // side bets: Off, then the table minimum up to the maximum
        if (dir > 0) v = v === 0 ? L[0] : Math.min(L[1], v + L[2]);
        else v = v <= L[0] ? 0 : v - L[2];
      }
      b[field] = v;
    }
    save();
    renderTable();
  }

  function resultText(h) {
    if (h.result === 'dealer blackjack' && h.net === 0) return 'Bet returned (original bet only)';
    var map = { win: 'Win', lose: 'Lose', push: 'Push', bust: 'Bust', blackjack: 'Blackjack', surrender: 'Surrendered', 'dealer blackjack': 'Dealer blackjack' };
    return (map[h.result] || '') + (h.result ? ' ' + money(h.net, true) : '');
  }
  /** What a hand is doing before the round settles. */
  function handState(h) {
    if (h.surrendered) return ' · surrendered';
    if (h.busted) return ' · bust';
    if (h.blackjack) return ' · blackjack';
    if (h.doubled) return ' · doubled';
    return '';
  }
  function sideText(side) {
    var out = [];
    if (side.pair) out.push('<span class="' + (side.pair.win ? 'won' : 'lost') + '">Pair ' + (side.pair.win ? money(side.pair.net, true) : '✗') + '</span>');
    if (side.lucky8) out.push('<span class="' + (side.lucky8.win ? 'won' : 'lost') + '">Lucky 8 ' + (side.lucky8.win ? esc(side.lucky8.label) + ' ' + money(side.lucky8.net, true) : '✗') + '</span>');
    return out.join(' · ');
  }

  function renderTable() {
    var el = $('tab-table'), r = S.table.round, b = S.table.bets;
    var playing = r && r.phase === 'play';
    var felt = '<div class="felt table-felt">';
    if (r) {
      var dv = M.handValue(r.dealer);
      felt += '<div class="seat dealer"><div class="seat-label">Dealer · ' + esc(r.dealer.length > 1 ? totalLabel(r.dealer) : M.upKey(r.dealer[0])) + (r.dealerBlackjack ? ' · Blackjack' : dv.total > 21 ? ' · Bust' : '') + '</div><div class="cards">' + cardsHTML(r.dealer) + '</div></div>';
      var bb = r.boxes[0].bet;
      felt += '<div class="each-box">Each box: Main ' + money(bb.main) + (bb.pair ? ' · Pair ' + money(bb.pair) : '') + (bb.lucky8 ? ' · Lucky 8 ' + money(bb.lucky8) : '') + '</div>';
      felt += '<div class="boxes n' + r.boxes.length + '">';
      r.boxes.forEach(function (bx, bi) {
        felt += '<div class="box' + (playing && r.active && r.active.box === bi ? ' active' : '') + '"><div class="box-label">Box ' + (bi + 1) + '</div>';
        bx.hands.forEach(function (h, hi) {
          var on = playing && r.active && r.active.box === bi && r.active.hand === hi;
          felt += '<div class="hand' + (on ? ' active' : '') + (h.result ? ' r-' + h.result.replace(/ /g, '-') : '') + '">'
            + '<div class="cards">' + cardsHTML(h.cards) + '</div>'
            + '<div class="hand-total">' + esc(totalLabel(h.cards)) + esc(h.result ? (h.doubled ? ' · doubled' : '') : handState(h)) + '</div>'
            + (h.result ? '<div class="hand-result">' + esc(resultText(h)) + '</div>' : '') + '</div>';
        });
        felt += '<div class="box-side">' + sideText(bx.side) + '</div></div>';
      });
      felt += '</div>';
    } else {
      felt += '<p class="hint">Set your bets and press Deal. The dealer gets one card; the second comes after you play, as at MBS.</p>';
    }
    felt += '</div>';

    var fb = '';
    if (lastDecision) {
      var d = lastDecision;
      fb = '<div class="feedback compact ' + (d.correct ? 'good' : 'bad') + '" role="status">'
        + (d.correct ? '✓ ' + NAMES[d.chosen] + ' — ' + esc(d.situation)
          : '✗ Card says <b>' + NAMES[d.best] + '</b>, you chose ' + NAMES[d.chosen].toLowerCase() + ' — ' + esc(d.situation)
            + '<div class="fb-why">' + esc(d.why || '') + '</div>'
            + (d.cell ? '<button type="button" class="link" data-chart-hl="' + esc(JSON.stringify(cellOf(d.cell))) + '">Show on chart</button>' : ''))
        + '</div>';
    }

    var controls;
    if (playing) {
      controls = '<div class="actions">' + actionButtons('tblAct', M.legal(r)) + '</div>';
    } else {
      var res = '';
      if (r && r.phase === 'done') {
        res = '<div class="round-result ' + (r.net.total >= 0 ? 'up' : 'down') + '">This round ' + money(r.net.total, true)
          + ' <span class="muted">(main ' + money(r.net.main, true) + (b.pair || r.net.pair ? ' · Pair ' + money(r.net.pair, true) : '') + (b.lucky8 || r.net.lucky8 ? ' · Lucky 8 ' + money(r.net.lucky8, true) : '') + ')</span></div>';
      }
      controls = res + '<div class="betbar">'
        + stepper('boxes', 'Boxes', String(b.boxes))
        + stepper('main', 'Main', money(b.main))
        + stepper('pair', 'Pair', b.pair ? money(b.pair) : 'Off')
        + stepper('lucky8', 'Lucky 8', b.lucky8 ? money(b.lucky8) : 'Off')
        + '</div><button type="button" class="primary deal" id="dealBtn">' + (r ? 'Deal again' : 'Deal') + '</button>';
    }
    var ss = S.table.session;
    var strip = '<div class="scoreline" id="tableScore">Rounds ' + ss.rounds + ' · right ' + ss.correct + ' of ' + ss.decisions + ' (' + pct(ss.correct, ss.decisions) + ') · '
      + '<span class="' + (ss.pl.total >= 0 ? 'up' : 'down') + '">' + money(ss.pl.total, true) + '</span>'
      + ' <span class="muted">main ' + money(ss.pl.main, true) + ' · Pair ' + money(ss.pl.pair, true) + ' · Lucky 8 ' + money(ss.pl.lucky8, true) + '</span></div>';
    el.innerHTML = felt + fb + controls + strip + (saveFailed ? '<p class="warn">This phone did not save the last round (storage full or turned off).</p>' : '');
  }
  function stepper(field, label, value) {
    return '<div class="stepper"><span class="st-label">' + label + '</span><div class="st-row">'
      + '<button type="button" class="st-btn" data-step="' + field + '" data-dir="-1" aria-label="Less ' + label + '">−</button>'
      + '<span class="st-val" id="bet-' + field + '">' + esc(value) + '</span>'
      + '<button type="button" class="st-btn" data-step="' + field + '" data-dir="1" aria-label="More ' + label + '">+</button></div></div>';
  }

  // ----------------------------------------------------------------- chart
  function cellOf(rec) {
    var t = rec.kind === 'pair' ? 'pairs' : rec.kind === 'soft' ? 'soft' : rec.kind === 'soft-many' ? 'softMany' : 'hard';
    var row = rec.row;
    if (t === 'hard') { var n = Number(row); row = n <= 8 ? '4-8' : n >= 17 ? '17+' : String(n); }
    if (t === 'softMany') { var m = Number(row); row = m <= 17 ? '17-' : m === 18 ? '18' : '19+'; }
    if (t === 'soft') { row = String(row); }
    return { t: t, row: row, up: rec.up };
  }
  function renderChart(hl) {
    var C = M.CHART, ups = M.UPS;
    var head = '<tr><th></th>' + ups.map(function (u) { return '<th>' + u + '</th>'; }).join('') + '</tr>';
    var row = function (t, key, label, letters) {
      return '<tr><th>' + esc(label) + '</th>' + letters.split('').map(function (L, i) {
        var on = hl && hl.t === t && hl.row === key && hl.up === ups[i];
        return '<td class="c-' + L + (on ? ' hl' : '') + '">' + L + '</td>';
      }).join('') + '</tr>';
    };
    var hard = row('hard', '4-8', '4–8', C.hard[8]);
    for (var t = 9; t <= 16; t++) hard += row('hard', String(t), String(t), C.hard[t]);
    hard += row('hard', '17+', '17+', C.hard[17]);
    var soft = row('soft', '13', 'A,2', C.soft[13]) + row('soft', '14', 'A,3', C.soft[14]) + row('soft', '15', 'A,4', C.soft[15]) + row('soft', '16', 'A,5', C.soft[16])
      + row('soft', '17', 'A,6', C.soft[17]) + row('soft', '18', 'A,7', C.soft[18]) + row('soft', '19', 'A,8', C.soft[19]) + row('soft', '20', 'A,9', C.soft[20]);
    var many = row('softMany', '17-', 'Soft 17 or less', 'HHHHHHHHHH') + row('softMany', '18', 'Soft 18', C.softMany[18]) + row('softMany', '19+', 'Soft 19+', 'SSSSSSSSSS');
    var pairs = ['A', '10', '9', '8', '7', '6', '5', '4', '3', '2'].map(function (k) { return row('pairs', k, k === 'A' ? 'A,A' : k + ',' + k, C.pairs[k]); }).join('');
    var E = M.sideEdges();
    $('tab-chart').innerHTML =
      '<div class="legend"><span class="c-H">H Hit</span><span class="c-S">S Stand</span><span class="c-D">D Double</span><span class="c-P">P Split</span><span class="c-R">R Surrender</span></div>'
      + '<h2>Hard totals — first two cards</h2><table class="chart">' + head + hard + '</table>'
      + '<p class="note">After 3+ cards: D or R means Hit.</p>'
      + '<h2>Soft totals — first two cards</h2><table class="chart">' + head + soft + '</table>'
      + '<p class="note">Double only on your first two cards. If you cannot: Hit, except A,7 v 3–6 Stand.</p>'
      + '<h2>Soft totals — 3 or more cards</h2><table class="chart">' + head + many + '</table>'
      + '<h2>Pairs</h2><table class="chart">' + head + pairs + '</table>'
      + '<p class="note">7,7 v 10: surrender, otherwise Hit. 8,8 v 10: surrender, otherwise Split.</p>'
      + '<h2>What is different at MBS</h2><ul class="notes">'
      + '<li>A dealer blackjack takes only your original bet. So 11 v 10 is Double, and A,A and 8,8 v Ace are Split.</li>'
      + '<li>Surrender (half your bet) on your first two cards, before anyone draws, never against an Ace and never after a split: hard 14–16 and 7,7 / 8,8 v 10; hard 16 v 9 (8,8 v 9 is Split).</li>'
      + '<li>A,7 v 2 is Stand.</li>'
      + '<li>8 decks on a continuous shuffler: the cards left never change the odds, so counting does not help.</li>'
      + '<li>No insurance and no even money.</li></ul>'
      + '<h2>Side bets</h2><ul class="notes">'
      + '<li>Pair pays 11 to 1 when your first two cards are the same rank (K-K yes, K-Q no). On average every S$100 on Pair loses ' + money(-E.pair * 100) + '.</li>'
      + '<li>Lucky 8 uses your two cards and the dealer\'s card: three suited 8s 1000 to 1, three 8s 100 to 1, two suited 8s 10 to 1, two 8s 5 to 1, any other two of a kind 3 to 1. On average every S$100 on Lucky 8 loses ' + money(-E.lucky8 * 100) + '.</li>'
      + '<li>Both are paid even when the dealer has blackjack.</li></ul>'
      + '<h2>10-second memory strip</h2><ul class="notes strip">'
      + '<li><b>Hard:</b> 9 D3–6 · 10 D2–9 · 11 D2–10 · 12 S4–6 · 13–16 S2–6 · 17+ S</li>'
      + '<li><b>Surrender:</b> v 10 hard 14–16 (incl. 7,7 / 8,8) · v 9 hard 16 (except 8,8)</li>'
      + '<li><b>Soft:</b> A2/3 D5–6 · A4/5 D4–6 · A6 D3–6 · A7 D3–6, S2,7–8, H9–A · A8/A9 S</li>'
      + '<li><b>Soft 3+ cards:</b> 17 or less H · 18 S2–8, H9–A · 19+ S</li>'
      + '<li><b>Pairs:</b> AA always split · 88 split except R v 10 · 55 / 10-10 never split</li></ul>'
      + '<p class="source">From Ram\'s MBS Ready Reckoner, checked against the GRA\'s Blackjack Lucky 8 (MBS) rules, Version 5.</p>';
    var on = document.querySelector('#tab-chart td.hl');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'center' });
  }

  // ----------------------------------------------------------------- stats
  function renderStats() {
    var d = S.drill, ss = S.table.session, E = M.sideEdges();
    var byDrill = Dr.DRILLS.filter(function (x) { return d.byDrill[x.id]; }).map(function (x) {
      var b = d.byDrill[x.id]; return '<tr><td>' + esc(x.label) + '</td><td>' + b.n + '</td><td>' + pct(b.correct, b.n) + '</td></tr>';
    }).join('');
    var missed = Dr.mostMissed(d, 8).map(function (c) { return '<li>' + esc(c.label) + ' — wrong ' + c.wrong + ' of ' + c.n + '</li>'; }).join('');
    var tableCells = Object.keys(ss.cells).map(function (k) { var c = ss.cells[k]; return c; })
      .filter(function (c) { return c.wrong > 0; })
      .sort(function (a, b) { return b.wrong - a.wrong; }).slice(0, 8)
      .map(function (c) {
        var chose = Object.keys(c.chose || {}).sort(function (a, b) { return c.chose[b] - c.chose[a]; })[0];
        return '<li>' + esc(c.label) + ': ' + NAMES[c.best] + (chose ? ', you chose ' + NAMES[chose].toLowerCase() : '') + ' — wrong ' + c.wrong + ' of ' + c.n + '</li>';
      }).join('');
    var boxes = ss.boxes.map(function (b, i) {
      return b ? '<tr><td>Box ' + (i + 1) + '</td><td>' + b.rounds + '</td><td>' + pct(b.correct, b.decisions) + '</td><td>' + money(b.main, true) + '</td></tr>' : '';
    }).join('');
    var p = ss.side.pair, l = ss.side.lucky8;
    var sideAnswer = function (name, s, edge) {
      if (!s.bets) return '<li><b>' + name + ':</b> not played yet. Every S$100 more loses ' + money(-edge * 100) + ' on average.</li>';
      var expected = s.staked * edge, luck = s.net - expected;
      return '<li><b>' + name + ': do not raise it for profit.</b> Every S$100 more loses ' + money(-edge * 100) + ' on average. '
        + 'You staked ' + money(s.staked) + ' and are ' + money(s.net, true) + '; expected was ' + money(expected, true) + ', so ' + money(luck, true) + ' is luck. '
        + 'With a continuous shuffler the odds are the same every round, so there is never a better moment to raise it.</li>';
    };
    var l8kinds = Object.keys(l.kinds || {}).map(function (k) { return esc(k) + ' ' + l.kinds[k]; }).join(' · ');
    $('tab-stats').innerHTML =
      '<h2>Drill</h2><p>' + plural(d.answered, 'hand') + ' · ' + pct(d.correct, d.answered) + ' right · best streak ' + d.best + '</p>'
      + (byDrill ? '<table class="list"><tr><th>Drill</th><th>Hands</th><th>Right</th></tr>' + byDrill + '</table>' : '')
      + '<h3>Most missed in the drill</h3>' + (missed ? '<ol>' + missed + '</ol>' : '<p class="muted">Nothing missed yet.</p>')
      + '<button type="button" class="primary" data-goto-drill="missed">Practise missed hands (' + Dr.missedList(d).length + ')</button>'
      + '<h2>Table session</h2><p>' + plural(ss.rounds, 'round') + ' · ' + plural(ss.decisions, 'decision') + ' · ' + pct(ss.correct, ss.decisions) + ' right</p>'
      + '<table class="list"><tr><th></th><th>Result</th></tr>'
      + '<tr><td>Main</td><td>' + money(ss.pl.main, true) + '</td></tr>'
      + '<tr><td>Pair</td><td>' + money(ss.pl.pair, true) + (p.bets ? ' <span class="muted">(' + plural(p.hits, 'pair') + ' in ' + plural(p.bets, 'bet') + ')</span>' : '') + '</td></tr>'
      + '<tr><td>Lucky 8</td><td>' + money(ss.pl.lucky8, true) + (l.bets ? ' <span class="muted">(' + plural(l.wins, 'win') + ' in ' + plural(l.bets, 'bet') + (l8kinds ? ': ' + l8kinds : '') + ')</span>' : '') + '</td></tr>'
      + '<tr><th>Total</th><th>' + money(ss.pl.total, true) + '</th></tr></table>'
      + (boxes ? '<h3>By box</h3><table class="list"><tr><th></th><th>Rounds</th><th>Right</th><th>Main</th></tr>' + boxes + '</table>' : '')
      + '<h3>Where you are making mistakes</h3>' + (tableCells ? '<ol>' + tableCells + '</ol>' : '<p class="muted">No mistakes at the table yet.</p>')
      + '<h3>Can you raise your side bets?</h3><ul class="notes">' + sideAnswer('Pair', p, E.pair) + sideAnswer('Lucky 8', l, E.lucky8) + '</ul>'
      + '<p class="muted">The results are play money, worked out to MBS pays, to show where the money goes.</p>'
      + '<div class="resets"><button type="button" class="link danger" id="resetTable">Start a new table session</button>'
      + '<button type="button" class="link danger" id="resetDrill">Clear drill scores</button></div>'
      + '<h2>Install</h2><p class="muted" id="installNote">' + installText() + '</p>'
      + (installEvent ? '<button type="button" class="primary" id="installBtn2">Install on this phone</button>' : '');
  }

  // --------------------------------------------------------------- install
  var installEvent = null;
  function installText() {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return 'Installed: it opens on its own and works without a signal.';
    var ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    if (ios) return 'On iPhone: tap Share, then "Add to Home Screen". It then works without a signal.';
    return installEvent ? 'Install it to open it like an app. It works without a signal.' : 'Once it has loaded here it works without a signal. To install, use the browser\'s menu: "Install app" or "Add to Home screen".';
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    var b = $('installBtn'); if (b) b.hidden = false;
    if (S.ui.tab === 'stats') renderStats();
  });
  function install() {
    if (!installEvent) return;
    installEvent.prompt();
    installEvent = null;
    var b = $('installBtn'); if (b) b.hidden = true;
  }

  // ---------------------------------------------------------------- events
  document.addEventListener('click', function (e) {
    var t = e.target.closest('button, [data-tab]');
    if (!t) return;
    if (t.dataset.tab) { showTab(t.dataset.tab); return; }
    if (t.dataset.drill) { setDrill(t.dataset.drill); return; }
    if (t.dataset.gotoDrill) { S.ui.drill = t.dataset.gotoDrill; drillHand = null; showTab('drill'); newDrillHand(); return; }
    if (t.dataset.chartHl) { showTab('chart', { highlight: JSON.parse(t.dataset.chartHl) }); return; }
    if (t.dataset.step) { stepBet(t.dataset.step, Number(t.dataset.dir)); return; }
    if (t.dataset.act) {
      if (t.closest('#tab-drill')) answerDrill(t.dataset.act); else actTable(t.dataset.act);
      return;
    }
    if (t.id === 'drillNext') { newDrillHand(); return; }
    if (t.id === 'dealBtn') { dealRound(); return; }
    if (t.id === 'installBtn' || t.id === 'installBtn2') { install(); return; }
    if (t.id === 'resetTable') {
      if (S.table.round && S.table.round.phase === 'play') { alert('Finish the round first.'); return; }
      if (!confirm('Start a new table session? This session\'s figures are cleared.')) return;
      S.table.session = emptySession(); S.table.round = null; lastDecision = null; save(); renderStats(); return;
    }
    if (t.id === 'resetDrill') {
      if (!confirm('Clear the drill scores and the missed list?')) return;
      S.drill = Dr.empty(); save(); renderStats(); return;
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = e.key.toUpperCase();
    if (ORDER.indexOf(k) !== -1) {
      if (S.ui.tab === 'drill') answerDrill(k);
      else if (S.ui.tab === 'table') actTable(k);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (S.ui.tab === 'drill' && drillDone) { e.preventDefault(); newDrillHand(); }
      else if (S.ui.tab === 'table' && !(S.table.round && S.table.round.phase === 'play')) { e.preventDefault(); dealRound(); }
    }
  });

  // ------------------------------------------------------------------ start
  try { localStorage.setItem('bjfMbsVisited', '1'); } catch (e) { /* no storage */ }
  showTab(S.ui.tab || 'drill');
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/mbs/sw.js', { scope: '/mbs/' }).catch(function () { /* offline install is a bonus */ });
    });
  }
  // For the tests only: the cards to deal next.
  window.BJF_MBS = { state: function () { return S; }, drillHand: function () { return drillHand; }, stack: M.stack, clearStack: M.clearStack, deal: dealRound, act: actTable };
})();
