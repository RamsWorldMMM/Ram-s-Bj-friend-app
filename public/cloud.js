/* Ram's BJ Friend — cloud layer (auth, D1 sync, Vertex AI analysis, history).
 *
 * DESIGN CONSTRAINT: this file must not alter gameplay. It never touches the
 * strategy matrices, shoe handling, settlement, or any rule. It only:
 *   1. reads the game's state after the game has finished writing it,
 *   2. wraps three global functions to piggyback on events that already occur,
 *   3. adds its own UI, injected at runtime.
 *
 * The game script declares `state`, `shoe` and `lastBets` with top-level `let`,
 * which puts them in the shared global lexical environment — readable and
 * assignable by bare name from this classic script. Its `function` declarations
 * land on `window`, so wrapping window.saveSession is picked up by the
 * unqualified `saveSession()` call inside settleRound.
 */
(function () {
  'use strict';

  var META_KEY = 'bjfCloudMeta';
  var APP_VERSION = "Ram's BJ Friend v1.4.113";
  var STRATEGY_VERSION = "HIP-ENHC-S17-v1";
  var RULES_PROFILE = "6D / S17 / ENHC-full-loss / DOA / DAS";
  var API = {
    me: '/api/me',
    login: '/api/login',
    logout: '/api/logout',
    sync: '/api/sessions/sync',
    latest: '/api/sessions/latest',
    sessions: '/api/sessions',
  };

  var meta = loadMeta();
  var currentUser = null;
  var syncTimer = null;
  var syncPending = false;
  var lastSyncedAt = null;

  /* A sync carries only rounds the server has not confirmed, at most this many
     at a time. Ram's rounds run ~2,300 characters, so a full batch is ~230 KB;
     the whole-history payload it replaces was 5.5 MB and got every sync killed. */
  var SYNC_BATCH = 100;
  // Rounds asked for when this phone picks up a saved game: the server holds the
  // rest, and the on-screen history needs only the newest few.
  var RESUME_TAIL = 300;
  // The engine's raw events sent with state. The AI context uses the newest 400,
  // and the server keeps no more than that.
  var EVENTS_SENT = 400;

  var syncInFlight = false;
  var syncAgain = false;
  var retryTimer = null;
  var retryDelay = 0;
  var bootRounds = null;      // state.rounds when this page loaded
  var health = { failStreak: 0, lastOkAt: null, lastOkRound: null, forked: false };
  /* Nothing is sent until the server has said what it holds for this session.
     A phone that reloaded from a stale copy must find that out BEFORE its copy
     reaches the server — sent first, a stale copy is how a game forks. Rounds
     played while this waits are saved on the phone and go up once it is known. */
  var resumeChecked = false;
  var resumeDelay = 0;
  var syncWaiters = [];       // callers waiting for everything to land (syncNow)
  var restoreWanted = false;  // "Go to saved game": switch once this screen's rounds have landed

  // ---------------------------------------------------------------- helpers

  function loadMeta() {
    var m;
    try { m = JSON.parse(localStorage.getItem(META_KEY) || '{}'); } catch (e) { m = {}; }
    if (!m.deviceId) m.deviceId = uuid();
    if (!m.sessionId) m.sessionId = uuid();
    saveMeta(m);
    return m;
  }

  function saveMeta(m) {
    try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* quota */ }
  }

  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (crypto.getRandomValues(new Uint8Array(1))[0] % 16) | 0;
      var v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function api(path, options) {
    return fetch(path, Object.assign({
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    }, options || {})).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          var err = new Error(body.error || ('Request failed (' + res.status + ')'));
          err.status = res.status;
          err.body = body;
          throw err;
        }
        return body;
      });
    });
  }

  function el(id) { return document.getElementById(id); }

  function money(n) {
    var v = Number(n) || 0;
    return (v < 0 ? '-' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 2 });
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    // D1 datetime('now') returns 'YYYY-MM-DD HH:MM:SS' in UTC.
    var d = new Date(iso.indexOf('T') === -1 ? iso.replace(' ', 'T') + 'Z' : iso);
    return isNaN(d) ? iso : d.toLocaleString('en-GB', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }

  // ------------------------------------------------------------------ styles

  function injectStyles() {
    var css = ''
      // Wide screens (v1.4.92): the game gives its boxes three equal columns
      // however many he plays, so two boxes filled two thirds and sat on the
      // left. As many columns as boxes, filling the width (bets and table).
      + '@media (min-width:851px){.wager-grid,.box-grid{grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}}'
      // Report scopes (§18) and the AI coach's follow-ups / lifetime review.
      + '.bjf-scope-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 8px;font-size:.8rem}'
      + '.bjf-scope-bar span{color:var(--muted);margin-right:2px}'
      + '.bjf-scope-bar button[aria-pressed="true"]{background:var(--accent,#0b5d3b);color:#fff;border-color:transparent}'
      + '.ai-buttons{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}'
      + '.ai-scope{font-size:.78rem;font-weight:700;color:var(--muted);margin-bottom:6px}'
      + '.ai-followups{margin-top:16px;border-top:1px solid rgba(0,0,0,.08);padding-top:10px}'
      + '.ai-qa{margin:8px 0;font-size:.88rem}.ai-qa .q{font-weight:700}.ai-qa .a{white-space:pre-wrap;margin-top:3px}'
      + '.ai-ask{display:flex;gap:6px;margin-top:8px}.ai-ask input{flex:1;min-width:0;padding:6px 8px;font-size:.9rem}'
      + '.ai-ask-q{margin:10px 0;padding:10px 12px;border-radius:10px;background:rgba(11,93,59,.06);font-size:.9rem}'
      + '.ai-ask-q strong{display:block;margin-bottom:4px}.ai-side{margin-top:4px}'
      // "Use app live": see injectUI. Its own class, so the phone rule that
      // shrinks .cloud-pill to a dot leaves it readable.
      + '.live-cta{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:5px 6px 5px 11px;'
      + 'background:linear-gradient(135deg,#12804f,#0b5d3b);color:#fff;text-decoration:none;font-weight:700;'
      + 'font-size:.78rem;line-height:1;white-space:nowrap;border:1px solid #094d31;'
      + 'box-shadow:0 2px 8px rgba(11,93,59,.32);transition:filter .12s ease}'
      + '.live-cta:hover{filter:brightness(1.08)}'
      + '.live-cta:visited{color:#fff}'
      + '.live-light{position:relative;width:8px;height:8px;border-radius:50%;background:#7dffb3;flex:0 0 8px;'
      + 'box-shadow:0 0 6px rgba(125,255,179,.9)}'
      + '.live-beta{font-size:.6rem;font-weight:800;letter-spacing:.08em;color:#2e2200;padding:3px 6px;border-radius:999px;'
      + 'background:repeating-linear-gradient(135deg,#ffd23f 0 5px,#f0b400 5px 10px);border:1px solid rgba(0,0,0,.18)}'
      + '.live-cta.is-new{animation:liveGlow 2.4s ease-in-out infinite}'
      + '.live-cta.is-new .live-light::after{content:"";position:absolute;inset:-4px;border-radius:50%;'
      + 'border:2px solid #7dffb3;animation:livePing 1.6s ease-out infinite}'
      + '@keyframes livePing{0%{transform:scale(.6);opacity:.9}100%{transform:scale(1.9);opacity:0}}'
      + '@keyframes liveGlow{0%,100%{box-shadow:0 2px 8px rgba(11,93,59,.32)}'
      + '50%{box-shadow:0 0 0 4px rgba(125,255,179,.28),0 2px 12px rgba(11,93,59,.5)}}'
      + '@media (prefers-reduced-motion:reduce){.live-cta.is-new,.live-cta.is-new .live-light::after{animation:none}}'
      + '@media (max-width:560px){.live-cta{font-size:.72rem;padding:4px 5px 4px 9px;gap:5px}'
      + '.live-beta{padding:2px 5px}}'
      // "MBS practice": the separate Marina Bay Sands rules page (/mbs/). Gold,
      // so it is not mistaken for the live table.
      + '.mbs-cta{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:5px 6px 5px 11px;'
      + 'background:#f6efd8;color:#4a3a00;text-decoration:none;font-weight:700;font-size:.78rem;line-height:1;'
      + 'white-space:nowrap;border:1px solid #c9a227}'
      + '.mbs-cta:visited{color:#4a3a00}.mbs-cta:hover{filter:brightness(1.04)}'
      + '@media (max-width:560px){.mbs-cta{font-size:.72rem;padding:4px 5px 4px 9px;gap:5px}}'
      // The BETA buttons' own row, under the pinned header: it scrolls away (v1.4.68).
      + '.beta-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:1180px;margin:0 auto;padding:10px 16px 0}'
      + '.beta-row [hidden]{display:none!important}'
      + '@media (max-width:560px){.beta-row{padding:8px 12px 0;gap:5px}}'
      + '.cloud-pill{border:1px solid var(--border);border-radius:999px;padding:6px 12px;font-size:.76rem;'
      + 'display:inline-flex;align-items:center;gap:7px;background:#fff;white-space:nowrap}'
      + '.cloud-dot{width:8px;height:8px;border-radius:50%;background:#b9c4be;flex:0 0 8px}'
      + '.cloud-dot.ok{background:#1f9d55}.cloud-dot.busy{background:#d09500}.cloud-dot.err{background:#9d2727}'
      // Who is signed in, on a phone too (v1.4.114): there the pill drops its text to the dot (theme.css),
      // so the name has its own label, shown only on narrow screens and only when signed in.
      + '.cloud-name{display:none}'
      + '@media (max-width:560px){.app-header .cloud-pill .cloud-name:not(:empty){display:inline-block;max-width:30vw;overflow:hidden;'
      + 'text-overflow:ellipsis;vertical-align:middle;margin-left:5px;font-weight:600}}'
      // add-funds control, sitting in Session controls beside the reset field
      + '.add-funds-row{display:grid;grid-template-columns:1fr auto;gap:7px}'
      + '.add-funds-row input{min-width:0}'
      + '.add-funds-row button{white-space:nowrap;min-height:44px}'
      + '.cloud-overlay{position:fixed;inset:0;z-index:100;background:rgba(12,32,22,.62);'
      + 'backdrop-filter:blur(6px);display:grid;place-items:center;padding:18px}'
      + '.cloud-login{background:#fff;border-radius:20px;padding:26px;width:min(400px,100%);'
      + 'box-shadow:0 20px 60px rgba(0,0,0,.32);display:grid;gap:14px}'
      + '.cloud-login h2{margin:0;font-size:1.2rem}'
      + '.cloud-login .muted{margin:0}'
      + '.cloud-error{background:#fdeaea;border:1px solid #e6b8b8;color:var(--danger);'
      + 'border-radius:10px;padding:10px;font-size:.82rem}'
      + '.ai-panel .ai-body{white-space:pre-wrap;line-height:1.5;font-size:.9rem;'
      + 'border:1px solid var(--border);border-radius:13px;padding:14px;background:#fbfdfc}'
      + '.ai-grade{display:inline-flex;align-items:center;justify-content:center;min-width:42px;height:42px;'
      + 'padding:0 12px;border-radius:12px;background:var(--green);color:#fff;font-weight:700;font-size:1.05rem}'
      + '.recon{border-radius:10px;padding:9px 11px;font-size:.78rem;margin-bottom:12px}'
      + '.recon.reconciles{background:#eaf6ef;border:1px solid #bcd8ca;color:#1f7a4d}'
      + '.recon.failed{background:#fdeaea;border:1px solid #e6b8b8;color:var(--danger);font-weight:700}'
      + '.recon.insufficient_data{background:#f5f7f6;border:1px solid var(--border);color:var(--muted)}'
      + '.integrity{margin-top:14px;background:var(--warn);border:1px solid #e7d17d;'
      + 'border-radius:11px;padding:11px;font-size:.82rem}'
      + '.integrity ul{margin:6px 0 0;padding-left:18px}'
      + '.ai-head{display:flex;align-items:center;gap:12px;margin-bottom:12px}'
      + '.ai-head strong{font-size:1rem}'
      + '.ai-meta{color:var(--muted);font-size:.74rem;margin-top:8px}'
      + '.leak{border:1px solid var(--border);border-left:4px solid var(--green);'
      + 'border-radius:11px;padding:11px;margin-top:8px;font-size:.84rem}'
      + '.leak b{display:block;margin-bottom:4px}'
      + '.leak span{display:block;color:var(--muted);margin-top:3px}'
      + '.hist-row{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:center;'
      + 'border:1px solid var(--border);border-radius:12px;padding:11px;margin-top:8px;font-size:.85rem}'
      + '.hist-row .sub{color:var(--muted);font-size:.75rem;margin-top:3px}'
      + '.hist-row .pl{font-weight:700}'
      + '.hist-row .pl.up{color:#1f7a4d}.hist-row .pl.down{color:var(--danger)}'
      + '.cloud-banner{background:#eef5f1;border:1px solid #bcd8ca;border-radius:13px;'
      + 'padding:12px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}'
      + '@media(max-width:850px){.hist-row{grid-template-columns:1fr auto}}';
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ------------------------------------------------------------------ markup

  function injectUI() {
    // Status pill in the header, next to the existing version pill.
    var header = document.querySelector('.app-header');
    if (header) {
      var pill = document.createElement('span');
      pill.className = 'cloud-pill';
      pill.id = 'cloudPill';
      pill.innerHTML = '<span class="cloud-dot" id="cloudDot"></span><span class="cloud-name" id="cloudName"></span><span id="cloudText">Connecting…</span>';
      header.appendChild(pill);

      // The live-table companion is its own page (/table): its own shoe and
      // storage, nothing mixed into practice. Up here, away from every control
      // used during a round, so it cannot be hit by mistake mid-hand.
      //
      // It has to catch his eye, and say plainly that it is still being built:
      // brand green, a "live" light, and a construction-striped BETA tag. The
      // light pulses only until he has opened the live table once (the page
      // sets bjfLiveVisited), so it never keeps tugging at him during practice.
      var live = document.createElement('a');
      live.className = 'live-cta';
      live.id = 'liveTableLink';
      live.href = '/table';
      live.title = 'New — still being built. Try it at a real table.';
      live.innerHTML = '<span class="live-light" aria-hidden="true"></span>'
        + '<span class="live-label">Use app live</span>'
        + '<span class="live-beta" title="Still being built">BETA</span>';
      try { if (!localStorage.getItem('bjfLiveVisited')) live.classList.add('is-new'); } catch (e) { /* no storage */ }
      /* The BETA buttons have a row of their own under the header (v1.4.68):
         the header stays pinned (his bankroll is there during play), this row
         scrolls away with the page, so the pinned bar is slim again. */
      var row = document.createElement('nav');
      row.className = 'beta-row';
      row.id = 'betaRow';
      row.setAttribute('aria-label', 'Other pages');
      header.parentNode.insertBefore(row, header.nextSibling);
      row.appendChild(live);

      // MBS practice (v1.4.26): Marina Bay Sands rules, its own page and its own
      // storage. This game, its chart and its history are not touched by it.
      var mbs = document.createElement('a');
      mbs.className = 'mbs-cta';
      mbs.id = 'mbsLink';
      mbs.href = '/mbs/';
      mbs.title = 'Practise to Marina Bay Sands rules: 8 decks, surrender, original bet only, Pair and Lucky 8';
      mbs.title = 'New — still being built. ' + mbs.title;
      // Still being built: the same striped BETA tag as "Use app live".
      mbs.innerHTML = '<span class="mbs-label">MBS practice</span>'
        + '<span class="live-beta" title="Still being built">BETA</span>';
      row.appendChild(mbs);

      // Hippodrome card (v1.4.29): the pocket reference for his London trip,
      // drawn from this game's own chart. Same look as MBS practice.
      var hip = document.createElement('a');
      hip.className = 'mbs-cta';
      hip.id = 'hippoLink';
      hip.href = '/hippodrome/';
      hip.title = 'New — still being built. Pocket card for the Hippodrome, London: lookup, chart, side bets. Works offline.';
      hip.innerHTML = '<span class="mbs-label">Hippodrome card</span>'
        + '<span class="live-beta" title="Still being built">BETA</span>';
      row.appendChild(hip);

      // Real sessions (v1.4.30): casino visits logged afterwards, analysed
      // beside his practice.
      var real = document.createElement('a');
      real.className = 'mbs-cta';
      real.id = 'realLink';
      real.href = '/real/';
      real.title = 'New — still being built. Log a casino visit and the hands you remember; analysed beside your practice.';
      real.innerHTML = '<span class="mbs-label">Real sessions</span>'
        + '<span class="live-beta" title="Still being built">BETA</span>';
      row.appendChild(real);

      /* Hidden for now (v1.4.84): the user asked to show only the Hippodrome
         card here. The pages still work at their addresses (/table, /mbs/,
         /real/); set one to false to bring its button back. */
      var HIDE = { live: true, mbs: true, real: true };
      live.hidden = HIDE.live; mbs.hidden = HIDE.mbs; real.hidden = HIDE.real;
    }

    // Login overlay.
    var overlay = document.createElement('div');
    overlay.className = 'cloud-overlay hidden';
    overlay.id = 'cloudOverlay';
    overlay.innerHTML =
      '<form class="cloud-login" id="cloudLoginForm">' +
        '<h2>Sign in</h2>' +
        '<p class="muted">Your sessions and AI analyses are stored against this account.</p>' +
        '<div id="cloudLoginError" class="cloud-error hidden"></div>' +
        '<label class="field"><span>Username</span>' +
          '<input id="cloudUsername" autocomplete="username" required /></label>' +
        '<label class="field"><span>Password</span>' +
          '<input id="cloudPassword" type="password" autocomplete="current-password" required /></label>' +
        '<button class="primary large" type="submit" id="cloudLoginBtn">Sign in</button>' +
        '<button class="secondary" type="button" id="cloudOfflineBtn">Continue offline</button>' +
      '</form>';
    document.body.appendChild(overlay);

    // AI analysis panel + history panel, placed after the existing
    // "Session analysis" section so nothing existing moves.
    var analysisPanel = el('analysisReport') ? el('analysisReport').closest('section.panel') : null;
    var aiSection = document.createElement('section');
    aiSection.className = 'panel ai-panel';
    aiSection.id = 'aiPanel';
    aiSection.innerHTML =
      '<div class="section-heading">' +
        '<div><h2>Gemini session analysis</h2>' +
        '<p>Generated automatically by Gemini on Vertex AI and saved with the session.</p></div>' +
        '<div class="ai-buttons"><button id="aiLifetimeBtn" class="secondary small" type="button">Analyse every session</button>' +
        '<button id="aiRefreshBtn" class="secondary small">Reload latest</button></div>' +
      '</div>' +
      '<div id="aiContent" class="muted" style="margin-top:12px">' +
        'Press “Analyse with Gemini” above after playing some rounds.</div>';

    var histSection = document.createElement('section');
    histSection.className = 'panel';
    histSection.id = 'historyPanel';
    histSection.innerHTML =
      '<div class="section-heading">' +
        '<div><h2>Session history</h2>' +
        '<p>Every synced session and its stored AI insights.</p></div>' +
        '<button id="histRefreshBtn" class="secondary small">Refresh</button>' +
      '</div>' +
      '<div id="historyList" class="muted" style="margin-top:12px">Sign in to view history.</div>';

    if (analysisPanel && analysisPanel.parentNode) {
      analysisPanel.parentNode.insertBefore(aiSection, analysisPanel.nextSibling);
      aiSection.parentNode.insertBefore(histSection, aiSection.nextSibling);
    } else {
      document.querySelector('main').appendChild(aiSection);
      document.querySelector('main').appendChild(histSection);
    }
  }

  function setStatus(kind, text) {
    var dot = el('cloudDot'), label = el('cloudText');
    if (!dot || !label) return;
    dot.className = 'cloud-dot' + (kind ? ' ' + kind : '');
    label.textContent = text;
    // The signed-in name for a phone's pill (v1.4.114); empty when signed out.
    var nm = el('cloudName');
    if (nm) nm.textContent = currentUser && currentUser.username ? String(currentUser.username) : '';
  }

  // -------------------------------------------------------------- game hooks

  /** How far the server holds THIS session, or null until it has said. */
  function knownThrough() {
    return meta.logThroughFor === meta.sessionId && typeof meta.logThrough === 'number'
      ? meta.logThrough : null;
  }

  /** The server holds everything up to `n`: remember it, and let the round log
   *  drop the confirmed rounds it no longer needs to keep. */
  function noteThrough(n, sessionId) {
    if (typeof n !== 'number') return;
    meta.logThrough = n;
    meta.logThroughFor = sessionId || meta.sessionId;
    saveMeta(meta);
    if (typeof window.BJF_ROUNDS_ACKED === 'function') window.BJF_ROUNDS_ACKED(n);
  }

  /* What the save warning reads. Plain facts; savewatch.js decides what to say. */
  function healthSnapshot() {
    return {
      signedIn: Boolean(currentUser),
      failStreak: health.failStreak,
      lastOkAt: health.lastOkAt,
      lastOkRound: health.lastOkRound,
      forked: health.forked,
      pending: syncPending || syncInFlight,
      // Signed in, but the server has not yet said what it holds — so nothing
      // has been sent. bootRounds lets the warning count rounds since the load.
      holding: Boolean(currentUser) && !resumeChecked,
      bootRounds: bootRounds,
      restoring: restoreWanted,
    };
  }
  function emitHealth() {
    try { window.dispatchEvent(new CustomEvent('bjf:sync', { detail: healthSnapshot() })); }
    catch (e) { /* a status line is never worth an exception */ }
  }
  window.BJF_SYNC_HEALTH = healthSnapshot;

  /** State as sent: the raw event list cut to what anything reads. A copy — the
   *  game's own state is never touched here. */
  function stateToSend() {
    /* global state */
    if (!state || !Array.isArray(state.eventLog) || state.eventLog.length <= EVENTS_SENT) return state;
    var copy = {};
    for (var k in state) {
      if (Object.prototype.hasOwnProperty.call(state, k)) copy[k] = state[k];
    }
    copy.eventLog = state.eventLog.slice(-EVENTS_SENT);
    return copy;
  }

  /** Snapshot of the live game state. Read-only — never mutated here. */
  function snapshot() {
    /* global state, shoe, lastBets */
    var through = knownThrough();
    return {
      v: 2,
      sessionId: meta.sessionId,
      deviceId: meta.deviceId,
      // Explicit, not document.title — the production title is now just the
      // app name, but reports still need the build identifier.
      appVersion: APP_VERSION,
      mode: window.BJF_MODE || 'practice',
      /* Only rounds the server has not confirmed, oldest first, a batch at a
         time. Until it has said how far it holds — the first sync after a load —
         send none: its reply says where to start. Sending the whole log blind is
         what made every sync 5.5 MB and got each one killed.
         An empty list cannot wipe anything: the server only ever appends. */
      newRounds: through == null || typeof window.BJF_ROUNDS_SINCE !== 'function'
        ? [] : window.BJF_ROUNDS_SINCE(through, SYNC_BATCH),
      strategyVersion: STRATEGY_VERSION,
      rulesProfileId: RULES_PROFILE,
      state: stateToSend(),
      shoe: shoe,
      lastBets: lastBets,
    };
  }

  /* A hand in progress: dealRound has counted the round and taken the stake, but
     nothing has settled. A snapshot from now, restored later, would bring back
     the stake without the hand. settleRound's save re-arms the sync. */
  function midHand() {
    /* global state */
    return typeof state !== 'undefined' && state && (state.phase === 'player' || state.phase === 'dealer');
  }

  /* Every settled round marks the game as waiting to go up, signed in or not.
     Signed out it used to mark nothing, so signing in afterwards sent nothing:
     rounds played signed out (no signal, or "Continue offline") stayed on the
     phone until another round was played signed in, and the last ones of a
     session never went up at all. Measured 11 Sep: 5 rounds, then sign-in, 0 on
     the server. Now sign-in sends them (resumeDone). */
  function scheduleSync() {
    syncPending = true;
    if (!currentUser) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(flushSync, 400);
  }

  /* This phone holds rounds of its game that the server has not confirmed: the
     round log keeps every one until the server says it has it (history.js), so
     this survives a reload. A game with no rounds has nothing to send, and is
     never sent just for being there: an empty copy must not become the newest
     saved game. */
  function hasUnsent() {
    /* global state */
    if (typeof state === 'undefined' || !state || !state.rounds) return false;
    if (typeof window.BJF_ROUNDS_SINCE !== 'function' || typeof window.BJF_ACK_THROUGH !== 'function') return false;
    return window.BJF_ROUNDS_SINCE(window.BJF_ACK_THROUGH(), 1).length > 0;
  }

  function settleWaiters(err) {
    var list = syncWaiters; syncWaiters = [];
    list.forEach(function (w) { if (err) w.reject(err); else w.resolve(); });
  }

  /** Resolves once everything this screen holds has landed — for a caller that
   *  must not act before it has (the AI analysis; "Go to saved game"). */
  function syncNow() {
    return new Promise(function (resolve, reject) {
      syncWaiters.push({ resolve: resolve, reject: reject });
      syncPending = true;
      flushSync();
    });
  }

  function flushSync() {
    if (!currentUser || !syncPending) return;
    if (!resumeChecked) return;          // re-flushed the moment the check answers
    if (midHand()) return;               // the settle re-arms it
    // One request at a time. A round that settles while one is out re-arms it,
    // and it goes as soon as this one answers.
    if (syncInFlight) { syncAgain = true; return; }
    clearTimeout(retryTimer);
    syncInFlight = true;
    syncPending = false;
    var sentFor = meta.sessionId;
    var before = knownThrough();
    var payload = snapshot();
    setStatus('busy', 'Saving…');
    api(API.sync, { method: 'POST', body: JSON.stringify(payload) })
      .then(function (res) {
        syncInFlight = false;
        retryDelay = 0;
        lastSyncedAt = new Date();
        if (res && meta.sessionId === sentFor) noteThrough(res.logThrough, sentFor);
        health.failStreak = 0;
        health.lastOkAt = Date.now();
        health.lastOkRound = payload.state && typeof payload.state.rounds === 'number'
          ? payload.state.rounds : health.lastOkRound;
        // Kept beside the stored session rather than over it: this screen's game
        // has diverged from the saved one. See src/repo.js resolveTarget.
        health.forked = Boolean(res && res.forked);
        setStatus(health.forked ? 'err' : 'ok',
          currentUser.username + (health.forked ? ' · saved separately' : ' · saved'));
        emitHealth();
        /* More to send — a capped batch, or the first sync only learning where to
           start — but ONLY if the reply moved where sending starts. A reply that
           does not (an older server with no logThrough, or rounds the server
           would not take) re-armed this at zero delay forever before. */
        var through = knownThrough();
        var moved = typeof res.logThrough === 'number' && res.logThrough !== before;
        var more = moved && through != null && typeof window.BJF_ROUNDS_SINCE === 'function'
          && window.BJF_ROUNDS_SINCE(through, 1).length > 0;
        if (more || syncAgain) {
          syncAgain = false;
          syncPending = true;
          setTimeout(flushSync, 0);
          return res;
        }
        settleWaiters(null);
        if (restoreWanted) finishGoToSavedGame();
        return res;
      })
      .catch(function (err) {
        syncInFlight = false;
        syncPending = true;              // still dirty
        settleWaiters(err);
        if (err && err.status === 401) { emitHealth(); return requireLogin(); }
        health.failStreak += 1;
        // Said plainly. "Offline — will retry" in a small chip is all Ram had for
        // a day of syncs that never landed.
        setStatus('err', 'Not saved — retrying');
        emitHealth();
        // Retry on a timer as well as on the next round, so stopping play does
        // not leave the last rounds stranded. Backs off to two minutes so a
        // struggling server is not hammered.
        retryDelay = Math.min(120000, retryDelay ? retryDelay * 3 : 4000);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(flushSync, retryDelay);
      });
  }

  function installHooks() {
    // 1. Piggyback on the existing save point (fires once per settled round).
    var originalSave = window.saveSession;
    if (typeof originalSave === 'function') {
      window.saveSession = function () {
        var result = originalSave.apply(this, arguments);
        try { scheduleSync(); } catch (e) { console.warn('cloud sync hook failed', e); }
        return result;
      };
    }

    // 2. A reset starts a brand-new cloud session, leaving the old one intact.
    var originalReset = window.resetSession;
    if (typeof originalReset === 'function') {
      window.resetSession = function () {
        var result = originalReset.apply(this, arguments);
        meta.sessionId = uuid();
        // A new session: the server holds none of it, so syncing starts at 0.
        meta.logThrough = 0; meta.logThroughFor = meta.sessionId;
        saveMeta(meta);
        renderAnalysis(null);
        loadHistory();
        return result;
      };
    }

    // 3. Repurpose "Share session" as the AI trigger. Replacing the node drops
    //    the original listener without editing the game script.
    var share = el('shareReportBtn');
    if (share) {
      var fresh = share.cloneNode(true);
      fresh.textContent = 'Analyse with Gemini';
      share.parentNode.replaceChild(fresh, share);
      fresh.addEventListener('click', runAnalysis);
    }

    // 4. The engine writes accuracy to one decimal place, so 2,661 correct of
    //    2,662 read "100.0%" on the box line and 99.96% anywhere else. An
    //    imperfect score must never read 100%. updateUI() ends by calling
    //    refreshAnalysis() by bare name, so wrapping that one function re-states
    //    every figure after the engine has written it: the header stat, the
    //    report's Accuracy line and each box line.
    // 5. updateUI() also writes the header's Accuracy, after every action
    //    (takeAction ends with it, without refreshAnalysis). Re-state it there
    //    too, and hold it mid-round when feedback is "after each round" (§12).
    var originalUpdateUI = window.updateUI;
    if (typeof originalUpdateUI === 'function') {
      window.updateUI = function () {
        var result = originalUpdateUI.apply(this, arguments);
        try {
          var stat = el('accuracyStat');
          if (stat && state.decisions) stat.textContent = accuracyText(state.correct, state.decisions);
          holdOrShowFigures();
        } catch (e) { /* the engine's figures stand */ }
        return result;
      };
    }

    var originalRefresh = window.refreshAnalysis;
    if (typeof originalRefresh === 'function') {
      window.refreshAnalysis = function () {
        var result = originalRefresh.apply(this, arguments);
        try { restateAccuracy(); } catch (e) { /* the engine's figure stands */ }
        return result;
      };
      // The engine drew the page before this file loaded.
      try { restateAccuracy(); } catch (e) { /* as above */ }
    }
  }

  /* FEEDBACK MODE (§12). The header's Accuracy, and the Correct / Mistakes
     counts, change the instant a decision is made, so a mistake shows before
     the hand is over. Ram's brief asked for that to be opt-in. "After each
     round" (the default) holds them at the round's start until it settles;
     "After each move" is how it always was. Only the display waits: every
     decision is graded and recorded exactly as before. */
  var FEEDBACK_KEY = 'bjfFeedbackMode';
  function feedbackMode() { try { return localStorage.getItem(FEEDBACK_KEY) || 'round'; } catch (e) { return 'round'; } }
  var heldFigures = null;     // what was showing when the round began
  function holdOrShowFigures() {
    /* global state */
    var ids = ['accuracyStat', 'correctStat', 'mistakesStat'];
    var mid = state.phase === 'player' || state.phase === 'dealer';
    if (!mid) {
      heldFigures = ids.map(function (id) { return el(id) ? el(id).textContent : null; });
    } else if (feedbackMode() === 'round' && heldFigures) {
      ids.forEach(function (id, i) { if (el(id) && heldFigures[i] !== null) el(id).textContent = heldFigures[i]; });
    }
  }
  function injectFeedbackSwitch() {
    var clear = el('clearBetsBtn');
    var row = clear ? clear.closest('.bet-actions') : null;
    if (!row || el('bjfFeedbackBar')) return;
    var bar = document.createElement('div');
    bar.id = 'bjfFeedbackBar';
    bar.className = 'bjf-scope-bar';
    bar.innerHTML = '<span>Show accuracy:</span>'
      + '<button type="button" class="secondary small" data-feedback="round">After each round</button>'
      + '<button type="button" class="secondary small" data-feedback="move">After each move</button>';
    var paint = function () {
      Array.prototype.forEach.call(bar.querySelectorAll('button'), function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-feedback') === feedbackMode() ? 'true' : 'false');
      });
    };
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-feedback]');
      if (!b) return;
      try { localStorage.setItem(FEEDBACK_KEY, b.getAttribute('data-feedback')); } catch (err) { /* this load only */ }
      paint();
      if (typeof window.refreshAnalysis === 'function') window.refreshAnalysis();
    });
    row.parentNode.insertBefore(bar, row.nextSibling);
    paint();
  }

  var CHECKED_MARK = '\nChecked by the app';
  // history.js calls this once a settled round is in the running total.
  window.BJF_REFRESH_CHECKED = function () { try { restateAccuracy(); } catch (e) { /* report stands */ } };

  function restateAccuracy() {
    /* global state */
    if (typeof state === 'undefined' || !state) return;
    var stat = el('accuracyStat');
    if (stat && state.decisions) stat.textContent = accuracyText(state.correct, state.decisions);
    try { holdOrShowFigures(); } catch (e) { /* the engine's figures stand */ }
    var report = el('analysisReport');
    if (report && report.value) {
      var text = report.value;
      // Written once: a second pass without the engine rewriting the report
      // replaces the block instead of adding another.
      var at = text.indexOf(CHECKED_MARK);
      if (at !== -1) text = text.slice(0, at).replace(/\n+$/, '');
      text = text
        .replace(/^Accuracy: .*$/m, 'Accuracy: ' + accuracyText(state.correct, state.decisions))
        .replace(/^(Box \d+): [^(\n]*\((\d+)\/(\d+)\)/gm, function (m, box, c, d) {
          return box + ': ' + accuracyText(Number(c), Number(d)) + ' (' + c + '/' + d + ')';
        });
      // §14, §19, §20 and skill vs luck: the app's own figures, in the report
      // Ram reads, signed in or not. Not mid-hand: the stakes are out but not
      // booked, so the books cannot balance until the round settles.
      try {
        if (state.rounds && state.phase !== 'player' && state.phase !== 'dealer') {
          var lines = scopedBlock();
          if (lines) text += '\n' + lines.join('\n');
        }
      } catch (e) { /* the engine's report stands without it */ }
      report.value = text;
    }
  }

  // ------------------------------------------------------------- AI analysis

  /**
   * Accuracy string that can never read 100% unless every decision was correct
   * (system prompt, Section 17). Adds precision until the text stops rounding up.
   */
  function accuracyText(correct, decisions) {
    if (!decisions) return '—';
    if (correct === decisions) return '100%';
    var pct = (correct / decisions) * 100;
    for (var dp = 1; dp <= 6; dp++) {
      var s = pct.toFixed(dp);
      if (Number(s) < 100) return s + '%';
    }
    return '99.999999%';
  }

  /** Rules metadata, so the model never has to assume a profile (Section 3). */
  function rulesProfile() {
    return {
      variant: 'European No Hole Card (ENHC)',
      decks: 6,
      dealerFirstCardOnly: true,
      dealerStandsOnSoft17: true,
      blackjackPays: '3:2',
      surrender: false,
      doubleAfterSplit: 'allowed except on split Aces',
      resplitAces: true,
      cardsPerSplitAce: 1,
      sideBets: ['Pairs', 'Trilux', 'Trilux Super'],
      shuffle: 'manual shuffle simulation',
      appVersion: APP_VERSION,
      strategyVersion: STRATEGY_VERSION,
      rulesProfileId: RULES_PROFILE,
      validatedStrategyMatrix: true,
      strategyNote:
        'Total-dependent basic strategy matrix, locked in the app. The trainer grades '
        + 'against this matrix only; no count-based deviations exist. '
        + 'Strategy HIP-ENHC-S17-v1 is the corrected Hippodrome ENHC profile. It '
        + 'fixes: (a) the multi-card soft fallback — where the chart says Double but '
        + 'Double is unavailable, the fallback is Stand for soft 18/19 and Hit for '
        + 'soft 13-17; (b) A,8 (Soft 19) now STANDS against every up-card, including '
        + '5 and 6, because under full-loss ENHC a doubled wager is also lost to a '
        + 'dealer natural; (c) A,7 (Soft 18) doubles vs 2-6; (d) A,A splits vs 2-10. '
        + 'Decisions in THIS session are graded by that profile and are genuine. '
        + 'Sessions carrying no strategyVersion field are LEGACY (v1.4.1 grading) and '
        + 'their Soft-19-vs-6 "mistakes" were the app\'s error, not the player\'s.',
    };
  }

  /** Structured context sent alongside the report text. */
  /* Deterministic financial reconciliation, from the game's own totals: the
     main game plus the side bets must equal what the bankroll moved, and the
     boxes must add up to the main game. Used by the AI context AND written into
     the session report (§14), so the verdict is the app's, never the model's. */
  function reconciliationNow() {
    /* global state */
    var mainPL = state.mainPL;
    var sideParts = { pairs: state.pairsPL, trilux: state.triluxPL, super: state.superPL };
    var sidePLsum = sideParts.pairs + sideParts.trilux + sideParts.super;
    var sessionPL = state.bankroll - state.start;
    var boxMainSum = Object.keys(state.boxStats || {}).reduce(function (n, k) {
      return n + (state.boxStats[k].mainPL || 0);
    }, 0);
    var delta = Math.round((mainPL + sidePLsum - sessionPL) * 100) / 100;
    var boxDelta = Math.round((boxMainSum - mainPL) * 100) / 100;

    return {
      verdict: (Math.abs(delta) < 0.005 && Math.abs(boxDelta) < 0.005) ? 'PASS' : 'FAIL',
      mainPL: mainPL,
      pairsPL: sideParts.pairs,
      triluxPL: sideParts.trilux,
      superPL: sideParts.super,
      sidePLTotal: sidePLsum,
      sessionPL: sessionPL,
      mainPlusSide: Math.round((mainPL + sidePLsum) * 100) / 100,
      differenceFromSessionPL: delta,
      sumOfBoxMainPL: boxMainSum,
      boxSumMinusMainPL: boxDelta,
      phase: state.phase,
      note: 'These figures are computed by the app from a single settled '
        + 'snapshot and are AUTHORITATIVE. Use this verdict for '
        + 'financial_reconciliation; do not recompute it from the text report, '
        + 'and do not report a mismatch that contradicts it.',
    };
  }

  /** This session's figures the app checks itself (figures.js), or null. */
  function checkedFigures() {
    if (!window.BJFFigures) return null;
    return window.BJFFigures.summary(window.BJFFigures.ledger(meta.sessionId).agg);
  }

  /* §18 REPORT SCOPES. The checked block can show this round, this shoe, this
     session or every session. Round and shoe come from the round log on this
     phone (a shoe is ~25 rounds, always still on it); the session from its
     running total; the lifetime from the server, which holds every session.
     The analysis sent to Gemini always uses the session. */
  var SCOPE_KEY = 'bjfFiguresScope';
  var figScope = (function () { try { return localStorage.getItem(SCOPE_KEY) || 'session'; } catch (e) { return 'session'; } }());
  var lifetimeFigs = null;      // { at, sessions, figures } once fetched
  var lifetimeBusy = false;

  function scopedBlock() {
    var F = window.BJFFigures;
    if (!F) return null;
    var log = typeof window.BJF_ROUND_LOG === 'function' ? window.BJF_ROUND_LOG() : [];
    var last = log.length ? log[log.length - 1] : null;
    if (figScope === 'round') {
      return F.reportLines(F.summary(F.aggregate(last ? [last] : [])), null, 0,
        'Checked by the app — this round' + (last ? ' (round ' + last.round + ')' : ''));
    }
    if (figScope === 'shoe') {
      var shoeRounds = last ? log.filter(function (r) { return r.shoeNumber === last.shoeNumber; }) : [];
      return F.reportLines(F.summary(F.aggregate(shoeRounds)), null, 0,
        'Checked by the app — this shoe' + (last ? ' (shoe ' + last.shoeNumber + ', ' + shoeRounds.length + ' rounds)' : ''));
    }
    if (figScope === 'lifetime') {
      if (!currentUser) return ['', 'Checked by the app — every session', 'Sign in to see the figures for every session.'];
      if (!lifetimeFigs) {
        loadLifetimeFigures();
        return ['', 'Checked by the app — every session', 'Loading…'];
      }
      if (!lifetimeFigs.figures) return ['', 'Checked by the app — every session', 'No sessions stored yet.'];
      return F.reportLines(lifetimeFigs.figures, null, 0, 'Checked by the app — every session ('
        + lifetimeFigs.sessions + ' sessions, as of ' + lifetimeFigs.at.toLocaleTimeString() + ')');
    }
    var figs = checkedFigures();
    return figs ? F.reportLines(figs, reconciliationNow(), state.rounds, 'Checked by the app — this session') : null;
  }

  function loadLifetimeFigures() {
    if (lifetimeBusy || !currentUser) return;
    lifetimeBusy = true;
    api('/api/figures/lifetime').then(function (res) {
      lifetimeFigs = { at: new Date(), sessions: res.sessions, figures: res.figures };
    }).catch(function () {
      lifetimeFigs = { at: new Date(), sessions: 0, figures: null };
    }).then(function () { lifetimeBusy = false; restateAccuracy(); });
  }

  function setScope(scope) {
    figScope = scope;
    try { localStorage.setItem(SCOPE_KEY, scope); } catch (e) { /* this load only */ }
    if (scope === 'lifetime') lifetimeFigs = null;     // fresh each time it is chosen
    renderScopeButtons();
    restateAccuracy();
  }

  function renderScopeButtons() {
    var bar = el('bjfScopeBar');
    if (!bar) return;
    Array.prototype.forEach.call(bar.querySelectorAll('button[data-scope]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-scope') === figScope ? 'true' : 'false');
    });
  }

  function injectScopeBar() {
    var report = el('analysisReport');
    if (!report || el('bjfScopeBar')) return;
    var bar = document.createElement('div');
    bar.id = 'bjfScopeBar';
    bar.className = 'bjf-scope-bar';
    bar.innerHTML = '<span>Checked figures for:</span>'
      + [['round', 'This round'], ['shoe', 'This shoe'], ['session', 'This session'], ['lifetime', 'Every session']]
        .map(function (x) { return '<button type="button" class="secondary small" data-scope="' + x[0] + '">' + x[1] + '</button>'; }).join('');
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-scope]');
      if (b) setScope(b.getAttribute('data-scope'));
    });
    report.parentNode.insertBefore(bar, report);
    renderScopeButtons();
  }

  /* What the quick coach is sent (v1.4.24): the facts the app has worked out,
     compact (~2 KB where the raw event log, round history and every mistake
     came to ~40 KB). Gemini reads this and answers in about five seconds. */
  function compactFigures(f) {
    var side = {};
    ['pairs', 'trilux', 'super'].forEach(function (p) {
      var x = f.side_bets[p];
      if (!x || !x.bets) return;
      side[p] = { label: x.label, bets: x.bets, staked: x.staked, net: x.net, loss_per_extra_100: x.loss_per_extra_100,
                  luck: x.luck, worth_it_rounds: x.worth_it_rounds, rounds_checked_at_deal: x.rounds_checked_at_deal,
                  verdict: x.verdict };
    });
    return { rounds: f.rounds, books: f.books, exposure: f.exposure, side_bets: side, leaks: f.leaks,
             most_often_wrong: f.most_often_wrong, skill_and_luck: f.skill_and_luck };
  }

  function buildContext() {
    /* global state */
    var figs = checkedFigures();
    var rl = typeof window.BJF_ROUND_LOG === 'function' ? window.BJF_ROUND_LOG() : [];
    var recon = reconciliationNow();
    // The costliest mistakes on this phone, each with what it gave up on average.
    var costly = [];
    rl.forEach(function (r) {
      (r.boxes || []).forEach(function (bx) {
        (bx.decisions || []).forEach(function (d) {
          if (d.correct === false && typeof d.evCost === 'number') {
            costly.push({ round: r.round, hand: (d.hand || []).join(' '), dealer: d.dealerFirst, chose: d.chosen,
                          correct_play: d.recommended, expected_cost: d.evCost });
          }
        });
      });
    });
    costly.sort(function (a, b) { return b.expected_cost - a.expected_cost; });
    return {
      mode: (window.BJF_MODE || 'practice'),
      summary: {
        rounds: state.rounds, decisions: state.decisions, correct: state.correct, mistakes: state.mistakes.length,
        accuracy: accuracyText(state.correct, state.decisions),
        start_bankroll: state.start, bankroll: state.bankroll, session_pl: state.bankroll - state.start,
        main_pl: state.mainPL, side_pl: state.pairsPL + state.triluxPL + state.superPL, max_drawdown: state.maxDrawdown,
      },
      books: { verdict: recon.verdict, main_pl: recon.mainPL, side_pl: recon.sidePLTotal, session_pl: recon.sessionPL },
      figures: figs ? compactFigures(figs) : null,
      behaviour: window.BJFFigures ? window.BJFFigures.behaviour(rl) : null,
      costliest_mistakes: costly.slice(0, 10),
      decision_mix: state.decisionMix,
    };
  }

  function runAnalysis() {
    var btn = el('shareReportBtn');
    var report = el('analysisReport') ? el('analysisReport').value : '';

    if (!currentUser) { requireLogin(); return; }
    if (!report.trim() || !state.rounds) {
      renderMessage('Play at least one round before requesting an analysis.');
      return;
    }
    // Mid-round the main stakes have left the bankroll but have not been booked
    // into mainPL yet, so Session P/L cannot equal main + side. Analysing here
    // produces spurious "data integrity" failures. Finish the round first.
    if (state.phase === 'player' || state.phase === 'dealer') {
      renderMessage('Finish the current round first — mid-round the wagers are '
        + 'committed but not yet settled, so the figures cannot reconcile.');
      return;
    }
    // Guarantee the text report and the JSON context come from the same instant,
    // and that the checked block in it is the session's, whatever is on screen.
    var shownScope = figScope;
    figScope = 'session';
    if (typeof window.refreshAnalysis === 'function') window.refreshAnalysis();
    report = el('analysisReport') ? el('analysisReport').value : report;
    figScope = shownScope;
    restateAccuracy();

    if (btn) { btn.disabled = true; btn.textContent = 'Analysing…'; }
    renderMessage('Sending this session to Gemini on Vertex AI…');

    // The session must exist server-side before it can be analysed. Through the
    // same one-at-a-time sync as everything else: posting beside it let two
    // syncs of one session cross in flight.
    syncNow()
      .then(function () {
        return api('/api/sessions/' + meta.sessionId + '/analyze', {
          method: 'POST',
          body: JSON.stringify({ reportText: report, context: buildContext() }),
        });
      })
      .then(function (res) {
        renderAnalysis(res.analysis);
        setStatus('ok', currentUser.username + ' · analysed');
        loadHistory();
        // The panel is collapsed by default and this takes several seconds, so
        // say plainly that it finished, then open it and scroll it into view.
        var reveal = function () {
          var d = typeof window.BJF_OPEN_FOLD === 'function'
            ? window.BJF_OPEN_FOLD('aiPanel') : null;
          var target = d || el('aiPanel');
          if (target && target.scrollIntoView) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        };
        if (typeof window.BJF_NOTICE === 'function') {
          window.BJF_NOTICE('Gemini analysis complete',
            'Your session has been analysed and saved with it.', reveal);
        } else {
          reveal();
        }
      })
      .catch(function (err) {
        if (err.status === 401) { requireLogin(); return; }
        renderMessage('Analysis failed: ' + err.message +
          (err.body && err.body.analysisId ? ' (recorded as a failed attempt)' : ''));
        setStatus('err', 'Analysis failed');
      })
      .then(function () {
        if (btn) { btn.disabled = false; btn.textContent = 'Analyse with Gemini'; }
      });
  }

  function renderMessage(msg) {
    var box = el('aiContent');
    if (box) { box.className = 'muted'; box.textContent = msg; }
  }

  function renderAnalysis(analysis) {
    var box = el('aiContent');
    if (!box) return;
    if (!analysis) {
      box.className = 'muted';
      box.textContent = 'Press “Analyse with Gemini” above after playing some rounds.';
      return;
    }

    var a = analysis.json || {};
    var html = '';

    var quick = a.summary !== undefined && a.next_actions !== undefined;   // the quick coach (v1.4.24)
    html += '<div class="ai-head">';
    if (a.accuracy_display) {
      html += '<span class="ai-grade">' + escapeHTML(a.accuracy_display) + '</span>';
    }
    html += '<strong>' + escapeHTML(a.summary || a.session_assessment || 'Session analysed') + '</strong></div>';

    // Reconciliation is a data-trust signal, so it gets its own badge.
    if (a.financial_reconciliation) {
      var raw = String(a.financial_reconciliation || '').toLowerCase();
      // Accept both the current PASS/FAIL vocabulary and the earlier wording.
      var kind = (raw === 'pass' || raw === 'reconciles') ? 'reconciles'
        : (raw === 'fail' || raw === 'failed') ? 'failed'
        : 'insufficient_data';
      var recLabel = kind === 'reconciles' ? 'Financial reconciliation: PASS'
        : kind === 'failed' ? 'Financial reconciliation: FAIL — treat figures as unreliable'
        : 'Financial reconciliation: insufficient data';
      html += '<div class="recon ' + kind + '">' + escapeHTML(recLabel) + '</div>';
    }

    // The two questions Ram asks every time, first.
    if (a.where_mistakes_happen) {
      html += '<div class="ai-ask-q"><strong>Where you are making mistakes</strong>'
        + '<div>' + escapeHTML(a.where_mistakes_happen) + '</div></div>';
    }
    if (a.behaviour) {
      html += '<div class="ai-ask-q"><strong>Your behaviour</strong><div>' + escapeHTML(a.behaviour) + '</div></div>';
    }
    if (a.practice_vs_real) {
      html += '<div class="ai-ask-q"><strong>Practice against the casino</strong><div>' + escapeHTML(a.practice_vs_real) + '</div></div>';
    }
    if (a.side_bets_advice && a.side_bets_advice.length) {
      html += '<div class="ai-ask-q"><strong>Can you raise your side bets?</strong>'
        + a.side_bets_advice.map(function (x) {
          return '<div class="ai-side"><b>' + escapeHTML(x.product) + ': ' + escapeHTML(x.advice) + '.</b> '
            + escapeHTML(x.reason) + '</div>';
        }).join('') + '</div>';
    }
    if (a.next_actions && a.next_actions.length) {
      html += '<div class="ai-ask-q"><strong>Next time</strong><ul style="margin:4px 0 0;padding-left:18px">'
        + a.next_actions.map(function (x) { return '<li>' + escapeHTML(x) + '</li>'; }).join('') + '</ul></div>';
    }

    if (analysis.text && !quick) {
      html += '<div class="ai-body">' + escapeHTML(analysis.text) + '</div>';
    }

    if (a.mistake_breakdown && a.mistake_breakdown.length) {
      html += '<div style="margin-top:14px"><strong style="font-size:.9rem">' +
        'Mistake breakdown</strong>';
      a.mistake_breakdown.forEach(function (m) {
        html += '<div class="leak"><b>' + escapeHTML(m.reference) + '</b>' +
          '<span>Strategy result: ' + escapeHTML(m.strategy_result) + '</span>' +
          '<span>Behavioural cause: ' + escapeHTML(m.behavioural_cause) + '</span>' +
          (m.note ? '<span>' + escapeHTML(m.note) + '</span>' : '') +
          '</div>';
      });
      html += '</div>';
    }

    if (a.data_integrity_flags && a.data_integrity_flags.length) {
      html += '<div class="integrity"><strong>Data integrity flags</strong><ul>';
      a.data_integrity_flags.forEach(function (f) {
        html += '<li>' + escapeHTML(f) + '</li>';
      });
      html += '</ul></div>';
    }

    var bits = [];
    if (analysis.model) bits.push('Model: ' + analysis.model);
    if (analysis.promptVersion || analysis.prompt_version) {
      bits.push('Prompt v' + (analysis.promptVersion || analysis.prompt_version));
    }
    if (analysis.totalTokens || analysis.total_tokens) {
      bits.push((analysis.totalTokens || analysis.total_tokens) + ' tokens');
    }
    if (analysis.latencyMs || analysis.latency_ms) {
      bits.push((analysis.latencyMs || analysis.latency_ms) + ' ms');
    }
    if (analysis.hadPreviousCheckpoint) bits.push('delta vs previous checkpoint');
    if (analysis.created_at) bits.push(fmtDate(analysis.created_at));
    if (bits.length) html += '<div class="ai-meta">' + escapeHTML(bits.join(' · ')) + '</div>';

    // Follow-up questions, for a session analysis that is stored.
    if (analysis.id && !analysis.lifetime) {
      html += '<div class="ai-followups"><strong style="font-size:.9rem">Ask Gemini about this analysis</strong>'
        + '<div id="aiFollowList"></div>'
        + '<form id="aiAskForm" class="ai-ask"><input id="aiAskInput" type="text" maxlength="1000" '
        + 'placeholder="e.g. Which mistake cost me the most?" autocomplete="off">'
        + '<button type="submit" class="secondary small">Ask</button></form></div>';
    }

    box.className = '';
    box.innerHTML = (analysis.lifetime
      ? '<div class="ai-scope">Every session: ' + escapeHTML(String(analysis.sessions || '?')) + ' sessions, '
        + escapeHTML(String(analysis.rounds || '?')) + ' rounds</div>' : '') + html;
    if (analysis.id && !analysis.lifetime) wireFollowups(analysis.id);
  }

  function renderFollowups(list) {
    var box = el('aiFollowList');
    if (!box) return;
    box.innerHTML = (list || []).map(function (f) {
      return '<div class="ai-qa"><div class="q">' + escapeHTML(f.question) + '</div>'
        + '<div class="a">' + (f.status === 'complete' ? escapeHTML(f.answer || '')
          : f.status === 'pending' ? '<span class="muted">Thinking…</span>'
          : '<span class="muted">Could not answer: ' + escapeHTML(f.error_message || 'error') + '</span>')
        + '</div></div>';
    }).join('');
  }

  function wireFollowups(analysisId) {
    var list = [];
    if (currentUser) {
      // Earlier questions go in FRONT of any asked meanwhile: replacing the list
      // dropped a question asked before this arrived, and its answer with it.
      api('/api/analyses/' + analysisId + '/followups').then(function (res) {
        Array.prototype.unshift.apply(list, res.followups || []); renderFollowups(list);
      }).catch(function () { /* none shown */ });
    }
    var form = el('aiAskForm');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!currentUser) { requireLogin(); return; }
      var input = el('aiAskInput'), q = (input.value || '').trim();
      if (!q) return;
      input.value = '';
      var pending = { question: q, status: 'pending' };
      list.push(pending); renderFollowups(list);
      api('/api/analyses/' + analysisId + '/ask', { method: 'POST', body: JSON.stringify({ question: q }) })
        .then(function (res) { pending.status = 'complete'; pending.answer = res.followup.answer; })
        .catch(function (err) { pending.status = 'error'; pending.error_message = err.message; })
        .then(function () { renderFollowups(list); });
    });
  }

  /* A Gemini review of every session at once (§18 Lifetime). */
  function runLifetimeAnalysis() {
    if (!currentUser) { requireLogin(); return; }
    var btn = el('aiLifetimeBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Analysing…'; }
    renderMessage('Sending every session to Gemini… this takes up to a minute.');
    syncNow().catch(function () { /* the server reviews what it holds */ })
      .then(function () { return api('/api/analyses/lifetime', { method: 'POST' }); })
      .then(function (res) {
        var a = res.analysis;
        renderAnalysis({ json: a.analysis_json, text: a.analysis_text, model: a.model,
          lifetime: true, sessions: a.sessions, rounds: a.rounds });
      })
      .catch(function (err) { renderMessage('The lifetime analysis failed: ' + err.message); })
      .then(function () { if (btn) { btn.disabled = false; btn.textContent = 'Analyse every session'; } });
  }

  // ----------------------------------------------------------------- history

  var SESSIONS_VISIBLE = 2;
  var sessionsExpanded = false;

  function loadHistory() {
    var list = el('historyList');
    if (!list) return;
    if (!currentUser) {
      list.className = 'muted';
      list.textContent = 'Sign in to view history.';
      return;
    }
    api(API.sessions).then(function (res) {
      var rows = res.sessions || [];
      if (!rows.length) {
        list.className = 'muted';
        list.textContent = 'No sessions stored yet. Play a round to create one.';
        return;
      }
      list.className = '';
      var shown = sessionsExpanded ? rows : rows.slice(0, SESSIONS_VISIBLE);
      var hiddenCount = rows.length - shown.length;
      list.innerHTML = shown.map(function (s) {
        var pl = (s.bankroll || 0) - (s.start_bankroll || 0);
        var acc = accuracyText(s.correct, s.decisions);
        var isCurrent = s.id === meta.sessionId;
        return '<div class="hist-row">' +
            '<div><strong>' + fmtDate(s.updated_at) + (isCurrent ? ' · current' : '') + '</strong>' +
              '<div class="sub">' + s.rounds + ' rounds · ' + acc + ' accuracy · ' +
                s.mistakes_count + ' mistakes · ' + s.analyses +
                (s.analyses === 1 ? ' Gemini analysis' : ' Gemini analyses') + '</div></div>' +
            '<span class="pl ' + (pl >= 0 ? 'up' : 'down') + '">' + money(pl) + '</span>' +
            '<button class="secondary small" data-session="' + escapeHTML(s.id) + '">View</button>' +
          '</div>';
      }).join('')
        + (hiddenCount > 0
            ? '<button type="button" class="secondary small hist-more" id="sessionsMore">'
              + 'View more (' + hiddenCount + ' earlier session'
              + (hiddenCount === 1 ? '' : 's') + ')</button>'
            : (sessionsExpanded && rows.length > SESSIONS_VISIBLE
                ? '<button type="button" class="secondary small hist-more" id="sessionsLess">Show less</button>'
                : ''));

      list.querySelectorAll('button[data-session]').forEach(function (b) {
        b.addEventListener('click', function () { viewSession(b.getAttribute('data-session')); });
      });
      var sm = el('sessionsMore');
      if (sm) sm.addEventListener('click', function () { sessionsExpanded = true; loadHistory(); });
      var sl = el('sessionsLess');
      if (sl) sl.addEventListener('click', function () { sessionsExpanded = false; loadHistory(); });
    }).catch(function (err) {
      if (err.status === 401) return requireLogin();
      list.className = 'muted';
      list.textContent = 'Could not load history: ' + err.message;
    });
  }

  function viewSession(id) {
    api('/api/sessions/' + id).then(function (detail) {
      var complete = (detail.analyses || []).filter(function (a) { return a.status === 'complete'; });
      if (!complete.length) {
        renderMessage('That session has no stored Gemini analysis yet.');
      } else {
        var a = complete[0];
        renderAnalysis({
          id: a.id,
          json: a.analysis_json,
          text: a.analysis_text,
          model: a.model,
          promptVersion: a.prompt_version,
          totalTokens: a.total_tokens,
          latencyMs: a.latency_ms,
          created_at: a.created_at,
        });
      }
      if (typeof window.BJF_SET_ROUND_LOG === 'function') {
        var rl = detail.session && detail.session.round_log_json
          ? JSON.parse(detail.session.round_log_json) : [];
        window.BJF_SET_ROUND_LOG(rl, 'stored session · ' + fmtDate(detail.session.updated_at));
      }
      el('aiPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function (err) {
      renderMessage('Could not load that session: ' + err.message);
    });
  }

  // -------------------------------------------------------------------- auth

  function requireLogin() {
    currentUser = null;
    resumeChecked = false;          // the next sign-in checks again
    setStatus('err', 'Signed out');
    el('cloudOverlay').classList.remove('hidden');
    emitHealth();
  }

  function onSignedIn(user, opts) {
    currentUser = user;
    el('cloudOverlay').classList.add('hidden');
    setStatus('ok', user.username);
    showPublishControl(user.canPublish === true);
    loadHistory();
    // Every sign-in checks what the server holds before anything is sent. A
    // sign-in that skipped the check would otherwise hold syncs forever.
    if (opts && opts.offerRestore) maybeRestore();
    else resumeDone();
    if (syncPending) flushSync();
    emitHealth();
  }

  /* Does this phone's game agree with another copy at round n? Judged on the
     engine's own per-round ledger (roundHistory): the money after round n, both
     ways. Agreement there means the shorter copy is simply the longer one cut
     off — the same game, not a different one. */
  function roundAt(st, n) {
    var h = st && Array.isArray(st.roundHistory) ? st.roundHistory : [];
    for (var i = h.length - 1; i >= 0; i -= 1) {
      if (h[i] && h[i].round === n) return h[i];
      if (h[i] && h[i].round < n) break;
    }
    return null;
  }
  function lastSettled(st) {
    var h = st && Array.isArray(st.roundHistory) ? st.roundHistory : [];
    return h.length && h[h.length - 1] ? (h[h.length - 1].round || 0) : 0;
  }
  function sameGame(mineState, theirState) {
    var at = Math.min(lastSettled(mineState), lastSettled(theirState));
    if (at < 1) return true;                       // nothing settled on one side
    var a = roundAt(mineState, at), b = roundAt(theirState, at);
    if (!a || !b) return false;                    // cannot confirm: assume not
    return Math.abs((a.totalNet || 0) - (b.totalNet || 0)) < 0.005
        && Math.abs((a.bankroll || 0) - (b.bankroll || 0)) < 0.005;
  }

  /* Once the check has answered: start sending, and say so. Whatever this phone
     holds that the server does not goes up now, without waiting for the next
     round: play from before sign-in, or from before a reload. */
  function resumeDone() {
    resumeChecked = true;
    resumeDelay = 0;
    if (hasUnsent()) syncPending = true;
    emitHealth();
    if (syncPending) flushSync();
  }

  /**
   * On every load, asks the server what it holds before anything is sent.
   *
   * THE SAME SESSION. This used to return without a look, on the grounds that
   * the phone's own copy of its own session must be current. On 26 October it was
   * not — storage had been full since R1609 — and twice the reload came back at
   * R1609 and the phone synced that older game over newer rounds the server held.
   * Now: if the server is further ahead in the SAME game and nothing has been
   * played here since the page loaded, this phone simply catches up — lossless,
   * and said so. If this phone holds play of its own the server does not (it
   * diverged, or was played on while unreachable), nothing here is thrown away:
   * its rounds go up beside the saved game, and Ram chooses.
   *
   * A failed check is retried, not dropped. Until one answers, nothing is sent.
   */
  function maybeRestore() {
    api(API.latest + '?tail=' + RESUME_TAIL).then(function (res) {
      var remote = res.session;
      if (!remote || !remote.state) { resumeDone(); return; }

      // Mid-hand on this screen: decide once the hand has settled.
      if (midHand()) { setTimeout(maybeRestore, 1500); return; }

      if (remote.id === meta.sessionId) {
        var theirs = remote.state.rounds || 0;
        var mine = (typeof state !== 'undefined' && state && state.rounds) || 0;
        var same = sameGame(state, remote.state);
        var theirsMidHand = remote.state.phase === 'player' || remote.state.phase === 'dealer';
        if (theirs > mine && same && mine === bootRounds && !theirsMidHand) {
          applyRestore(remote, 'newer', true);       // a prefix of it: nothing to lose
        } else if (theirs > mine) {
          showRestoreBanner(remote, same ? 'newer' : 'diverged');
        } else if (same) {
          noteThrough(remote.logThrough, remote.id); // level or ahead, same game: send the rest
        }
        // Ahead on a DIFFERENT game: say nothing about where to start. The first
        // sync's reply decides it, so every one of this phone's rounds goes up.
        resumeDone();
        return;
      }

      resumeDone();
      if (!remote.state.rounds) return;
      if (state.rounds === 0) {
        applyRestore(remote);
      } else {
        showRestoreBanner(remote);
      }
    }).catch(function (err) {
      if (err && err.status === 401) return;         // requireLogin handles it
      // Retried, not swallowed: until this answers, nothing is sent.
      resumeDelay = Math.min(60000, resumeDelay ? resumeDelay * 2 : 2000);
      emitHealth();
      setTimeout(maybeRestore, resumeDelay);
    });
  }

  /* "Go to saved game". Never strands this screen's own rounds: they are sent
     first (they land beside the saved game), and only then does it switch. */
  function goToSavedGame() {
    if (!currentUser) { requireLogin(); return; }
    restoreWanted = true;
    emitHealth();
    syncPending = true;
    if (!syncInFlight) flushSync();
    if (!syncInFlight && !syncPending) finishGoToSavedGame();
  }
  function finishGoToSavedGame() {
    restoreWanted = false;
    api(API.latest + '?tail=' + RESUME_TAIL).then(function (res) {
      if (res && res.session && res.session.state) applyRestore(res.session, 'chosen', true);
      else emitHealth();
    }).catch(function () { emitHealth(); });
  }
  window.BJF_GO_TO_SAVED_GAME = goToSavedGame;

  function applyRestore(remote, reason, lossless) {
    /* global state, shoe, lastBets, makeShoe */
    // Assigning the game's global `let` bindings by bare name.
    state = remote.state;
    shoe = remote.shoe && remote.shoe.length ? remote.shoe : shoe;
    lastBets = remote.lastBets || [];

    // The game clears these on its own load path; mirror that exactly.
    state.phase = 'ready';
    state.dealer = [];
    state.boxes = [];

    meta.sessionId = remote.id;
    saveMeta(meta);
    if (typeof window.BJF_LOAD_ROUND_LOG === 'function') {
      window.BJF_LOAD_ROUND_LOG(remote.roundLog || [], remote.id, remote.logThrough);
    }
    noteThrough(remote.logThrough, remote.id);
    health.forked = false;
    bootRounds = state.rounds;

    if (typeof window.buildWagerCards === 'function') window.buildWagerCards();
    if (typeof window.updateUI === 'function') window.updateUI();
    if (typeof window.refreshAnalysis === 'function') window.refreshAnalysis();
    if (typeof window.saveSession === 'function') window.saveSession();

    var banner = el('cloudRestoreBanner');
    if (banner) banner.remove();
    setStatus('ok', currentUser.username + ' · restored');
    // Said out loud: his bankroll and round count just changed on screen, and
    // he should know why rather than wonder whether something went wrong.
    // "Nothing was lost" only when that is known to be true.
    try {
      window.dispatchEvent(new CustomEvent('bjf:restored', {
        detail: { rounds: state.rounds, reason: reason || 'device', lossless: Boolean(lossless) },
      }));
    } catch (e) { /* the restore stands without the notice */ }
    emitHealth();
  }

  function showRestoreBanner(remote, reason) {
    if (el('cloudRestoreBanner')) return;
    var main = document.querySelector('main');
    var div = document.createElement('div');
    div.className = 'cloud-banner';
    div.id = 'cloudRestoreBanner';
    var lead, sub, yes, no;
    if (reason === 'newer' || reason === 'diverged') {
      // The same session, saved further ahead than this screen.
      lead = 'Your saved game is further ahead than this screen — round '
        + remote.state.rounds + ', saved ' + fmtDate(remote.updatedAt) + '.';
      sub = 'Rounds played on this screen are kept too, saved separately, so nothing is lost.';
      yes = 'Go to saved game';
      no = 'Not now';
    } else {
      lead = 'A newer session from another device is available — '
        + remote.state.rounds + ' rounds, updated ' + fmtDate(remote.updatedAt) + '.';
      sub = 'Restoring replaces the session on this device.';
      yes = 'Restore';
      no = 'Keep this device';
    }
    div.innerHTML =
      '<div>' + escapeHTML(lead) + '<div class="muted">' + escapeHTML(sub) + '</div></div>' +
      '<div style="display:flex;gap:8px">' +
        '<button class="primary small" id="cloudRestoreYes">' + escapeHTML(yes) + '</button>' +
        '<button class="secondary small" id="cloudRestoreNo">' + escapeHTML(no) + '</button></div>';
    main.insertBefore(div, main.firstChild);
    el('cloudRestoreYes').addEventListener('click', function () {
      if (reason === 'newer' || reason === 'diverged') { div.remove(); goToSavedGame(); }
      else applyRestore(remote);
    });
    el('cloudRestoreNo').addEventListener('click', function () { div.remove(); });
  }

  /** The About panel hard-codes a build string that nobody remembers to edit.
   *  Drive it from APP_VERSION so it can never disagree with what is running. */
  function stampBuild() {
    var slot = el('aboutVersion');
    if (slot) slot.textContent = APP_VERSION.replace(/^.*\bv/, 'v');
  }

  /* ------------------------------------------------------- ADD CAPITAL
   * Ram needs to top up mid-session, the way he would buy more chips at the
   * table. The trap is the accounting: Session P/L is bankroll - start, and
   * the AI's reconciliation FAILS unless main P/L + side P/L equals it. Adding
   * money to bankroll alone would read as a £X profit and flag a data-integrity
   * error on the next analysis.
   *
   * So a deposit shifts the whole baseline rather than the balance:
   *   start, bankroll, high, low, peakBankroll, roundStart  all += amount
   * Session P/L is then unchanged by the deposit (correct — capital is not
   * winnings), peakBankroll - bankroll is unchanged, so drawdown stays honest,
   * and every existing formula keeps working untouched. The deposits array is
   * the audit trail, and rides to D1 inside state_json automatically.
   */
  function addCapital(amount) {
    /* global state */
    amount = Math.round(Number(amount) * 100) / 100;
    if (!isFinite(amount) || amount <= 0) return { ok: false, why: 'Enter an amount above zero.' };
    // Mid-round the stakes have left the bankroll but are not yet settled, so a
    // deposit then would land in the middle of an unbalanced ledger.
    if (state.phase === 'player' || state.phase === 'dealer') {
      return { ok: false, why: 'Finish the current round before adding funds.' };
    }
    ['start', 'bankroll', 'high', 'low', 'peakBankroll', 'roundStart'].forEach(function (k) {
      if (typeof state[k] === 'number') state[k] += amount;
    });
    if (!Array.isArray(state.deposits)) state.deposits = [];
    state.deposits.push({ amount: amount, round: state.rounds, at: new Date().toISOString() });

    if (typeof window.updateUI === 'function') window.updateUI();
    if (typeof window.refreshAnalysis === 'function') window.refreshAnalysis();
    // saveSession is wrapped by this file, so this also queues the D1 sync.
    if (typeof window.saveSession === 'function') window.saveSession();
    return { ok: true, amount: amount, bankroll: state.bankroll };
  }
  window.BJF_ADD_CAPITAL = addCapital;

  /** Puts the control in Session controls, beside the reset bankroll field. */
  function injectCapitalControl() {
    if (el('addFundsBtn')) return;
    var startField = el('startBankroll');
    var grid = startField && startField.closest ? startField.closest('.controls-grid') : null;
    if (!grid) return;
    var label = document.createElement('label');
    label.className = 'field';
    label.innerHTML =
      '<span>Add funds to bankroll</span>' +
      '<div class="add-funds-row">' +
        '<input id="addFunds" type="number" inputmode="decimal" min="0" step="500" value="1000" />' +
        '<button type="button" id="addFundsBtn" class="secondary">Add</button>' +
      '</div>';
    grid.insertBefore(label, startField.closest('.field').nextSibling);

    var note = document.createElement('p');
    note.className = 'fine-print';
    note.id = 'addFundsNote';
    note.textContent = 'A top-up is capital, not winnings — Session P/L does not move.';
    grid.parentNode.insertBefore(note, grid.nextSibling);

    el('addFundsBtn').addEventListener('click', function () {
      var r = addCapital(el('addFunds').value);
      note.textContent = r.ok
        ? 'Added ' + fmtMoney(r.amount) + '. Bankroll is now ' + fmtMoney(r.bankroll)
          + '. Session P/L is unchanged — a top-up is capital, not winnings.'
        : r.why;
    });
  }

  function fmtMoney(n) {
    return (typeof money === 'function')
      ? money(n)
      : (n < 0 ? '-' : '') + '£' + Math.abs(Number(n) || 0).toLocaleString('en-GB');
  }

  /* ------------------------------------------------ PUBLISH FOR CHATGPT
   * Ram's ChatGPT can read the GitHub repository but cannot reach this app's
   * data, which sits behind a login. This pushes a compact summary of his play
   * to that repository so the chat he already uses can analyse it.
   *
   * Deliberately a button rather than an automatic sync: the app syncs after
   * every settled round, and committing that often would bury the repository
   * history in hundreds of near-identical commits.
   */
  /* Shown only for the account whose record these files are. Sign out and it
     goes again, so it is never sitting there under the wrong name. */
  function showPublishControl(allowed) {
    var b = el('publishDataBtn');
    if (b) b.classList.toggle('hidden', !allowed);
    // The status line is driven by what is happening, not by who is signed in;
    // signing out only ever hides it.
    var n = el('publishNote');
    if (n && !allowed) { n.textContent = ''; n.classList.add('hidden'); }
  }

  function injectPublishControl() {
    if (el('publishDataBtn')) return;
    // Sits directly above "Analyse with Gemini". Both hand the session over for
    // review, so they belong together rather than one of them being down in
    // Session controls among the bankroll and reset machinery.
    var anchor = el('shareReportBtn');
    var host = anchor && anchor.parentNode;
    if (!host) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'publishDataBtn';
    // Hidden until the server says this account is the publisher. The files are
    // read as one player's record, so a stray press from another account
    // rewrites that record — which has already happened once.
    btn.classList.add('hidden');
    // Named for what he is doing, not for what the machine does. "Publish
    // data" describes plumbing; "Submit to ChatGPT" is the act he has in mind.
    btn.className = 'primary';
    btn.textContent = 'Submit to ChatGPT';
    host.insertBefore(btn, anchor);

    var note = document.createElement('p');
    note.className = 'fine-print hidden';
    note.id = 'publishNote';
    host.insertBefore(note, anchor);

    /* Status only. It used to carry standing instruction — "Sends your play to
       ChatGPT so it can review it" — which sat under the button on every load
       and pushed the figures down the screen for a sentence nobody needs twice.
       The button says what it does; this now speaks only while something is
       happening, and says nothing the rest of the time. */
    function say(text) {
      note.textContent = text || '';
      note.classList.toggle('hidden', !text);
    }

    btn.addEventListener('click', function () {
      if (!currentUser) { requireLogin(); return; }
      btn.disabled = true;
      btn.textContent = 'Sending…';
      say('Sending your play to ChatGPT…');
      api('/api/publish', { method: 'POST' })
        .then(function (r) {
          var what = r.rounds + ' rounds from ' + r.sessions + ' session' + (r.sessions === 1 ? '' : 's');
          if (!r.pending) {
            say('Sent at ' + new Date(r.publishedAt).toLocaleTimeString() + '. ChatGPT '
              + 'can now read ' + what + ' — ask it to review your play.');
            return;
          }
          /* v1.4.27: the server replies as soon as the files are built and
             writes them to GitHub behind the reply. Say so, then say when it
             has landed — or plainly that it has not. */
          say('Sent — ChatGPT can read ' + what + ' in a few seconds.');
          if (r.id) watchPublish(r.id, what, say);
        })
        .catch(function (err) {
          // Server messages already end in a full stop; appending another gave
          // "…that account's record.. Your play is still saved here".
          var why = (err && err.message ? err.message : 'unknown error')
            .replace(/\.\s*$/, '');
          say('Could not send: ' + why
            + '. Your play is still saved here — try again in a moment.');
        })
        .then(function () {
          btn.disabled = false;
          btn.textContent = 'Submit to ChatGPT';
        });
    });
  }

  /* Follows a send that replied early until GitHub has it (v1.4.27). */
  function watchPublish(id, what, say) {
    var tries = 0;
    var tick = function () {
      tries += 1;
      api('/api/publish/status?id=' + encodeURIComponent(id))
        .then(function (st) {
          if (st.status === 'done') {
            say('On GitHub at ' + new Date().toLocaleTimeString() + '. ChatGPT can now read '
              + what + ' — ask it to review your play.');
          } else if (st.status === 'error') {
            say('Could not save to GitHub: ' + String(st.error || 'unknown error').replace(/\.\s*$/, '')
              + '. Your play is still saved here — press Submit again.');
          } else if (tries < 30) {
            setTimeout(tick, 1000);
          } else {
            say('Still saving to GitHub. It usually finishes on its own — press Submit again if ChatGPT cannot see it.');
          }
        })
        .catch(function () { if (tries < 30) setTimeout(tick, 1500); });
    };
    setTimeout(tick, 1200);
  }

  function wireAuthUI() {
    el('cloudLoginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = el('cloudLoginBtn');
      var errBox = el('cloudLoginError');
      errBox.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = 'Signing in…';

      api(API.login, {
        method: 'POST',
        body: JSON.stringify({
          username: el('cloudUsername').value,
          password: el('cloudPassword').value,
        }),
      }).then(function (res) {
        el('cloudPassword').value = '';
        onSignedIn(res.user, { offerRestore: true });
      }).catch(function (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }).then(function () {
        btn.disabled = false;
        btn.textContent = 'Sign in';
      });
    });

    el('cloudOfflineBtn').addEventListener('click', function () {
      el('cloudOverlay').classList.add('hidden');
      setStatus('', 'Offline: saved here, sent when you sign in');
    });

    el('cloudPill').addEventListener('click', function () {
      if (!currentUser) { requireLogin(); return; }
      if (!confirm('Sign out? Play carries on here and is sent when you sign in again.')) return;
      api(API.logout, { method: 'POST' }).then(function () {
        currentUser = null;
        resumeChecked = false;
        showPublishControl(false);
        setStatus('', 'Signed out');
        loadHistory();
        el('cloudOverlay').classList.remove('hidden');
        emitHealth();
      });
    });

    el('aiLifetimeBtn').addEventListener('click', runLifetimeAnalysis);
    el('aiRefreshBtn').addEventListener('click', function () {
      if (!currentUser) { requireLogin(); return; }
      viewSession(meta.sessionId);
    });
    el('histRefreshBtn').addEventListener('click', loadHistory);
  }

  // -------------------------------------------------------------------- boot

  // Live mode switches start a fresh session so live and practice data are
  // never blended in history or analysis.
  window.startNewCloudSession = function () {
    meta.sessionId = uuid();
    meta.logThrough = 0; meta.logThroughFor = meta.sessionId;
    saveMeta(meta);
    if (typeof window.BJF_RESET_ROUND_LOG === 'function') window.BJF_RESET_ROUND_LOG(meta.sessionId);
    renderAnalysis(null);
    loadHistory();
  };

  /* Tablets (v1.4.87): a touch screen 900px or wider, held upright, is laid
     out at 820px and scaled to fill it, so the game picks its tablet layout
     instead of the wide laptop one with small text (Ram's tablet reports about
     1200px). Only the page's size changes: nothing in the game is touched.
     Laptops (no touch), phones and tablets on their side are left as they are. */
  function fitTablet() {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'viewport'; document.head.appendChild(meta); }
    if (!fitTablet.orig) fitTablet.orig = meta.getAttribute('content') || 'width=device-width, initial-scale=1';
    var touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var upright = !!(window.matchMedia && window.matchMedia('(orientation: portrait)').matches);
    var tablet = touch && upright && Math.min(screen.width, screen.height) >= 900;
    var want = tablet ? 'width=820' : fitTablet.orig;
    if (meta.getAttribute('content') !== want) meta.setAttribute('content', want);
    document.documentElement.style.zoom = '';
    // A browser that ignores it (a "desktop site" setting): zoom the page instead.
    if (tablet) setTimeout(function () {
      if (window.innerWidth >= 900) document.documentElement.style.zoom = String(Math.round(Math.min(1.8, window.innerWidth / 820) * 100) / 100);
    }, 250);
  }
  fitTablet();
  window.addEventListener('orientationchange', function () { setTimeout(fitTablet, 200); });

  function boot() {
    /* global state */
    // The engine has already restored its save by now (its own script runs
    // before this deferred one), so this is the round the page loaded at.
    bootRounds = (typeof state !== 'undefined' && state && state.rounds) || 0;
    injectStyles();
    injectUI();
    injectScopeBar();
    injectFeedbackSwitch();
    stampBuild();
    injectCapitalControl();
    injectPublishControl();
    wireAuthUI();
    installHooks();

    // When connectivity returns: retry a stalled sync, or the sign-in check that
    // never got through.
    window.addEventListener('online', function () {
      if (meUnreachable) { meDelay = 0; checkMe(); }
      else if (syncPending) flushSync();
    });

    watchForUpdates();
    checkMe(true);
  }

  /* ------------------------------------------------ ALWAYS THE LATEST (v1.4.28)
   * Ram keeps the game open in a tab for days. On 17 Dec his phone was still
   * running 1.4.17 while 1.4.21 was live, so every fix since sat unused until
   * he happened to refresh. Now, whenever the page comes back into view (he
   * switches back to it, unlocks the phone), when the signal returns, and every
   * fifteen minutes while he is looking at it, it asks the server which version
   * is live. If that is newer, the page reloads itself:
   *   - only between rounds, never with a hand in play;
   *   - never while he is typing, or while a sync, a send or an analysis runs;
   *   - after sending any rounds the server does not have yet (they are kept
   *     on the phone anyway, so a reload loses nothing).
   * If the reloaded page is somehow still behind, it does not try again for
   * that version: no reload loops. "What's new" then says what changed. */
  var UPDATE_EVERY_MS = 15 * 60 * 1000;
  var updateAskedAt = 0, updateWanted = null, reloadTimer = null;

  function versionOf(v) {
    var m = String(v || '').match(/(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }
  function isNewer(a, b) {
    a = versionOf(a); b = versionOf(b);
    if (!a || !b) return false;
    for (var i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
  }
  function busyForReload() {
    if (midHand()) return true;
    if (syncInFlight) return true;
    var f = document.activeElement;
    if (f && (f.tagName === 'TEXTAREA' || f.tagName === 'INPUT' || f.isContentEditable) && f.value) return true;
    return ['shareReportBtn', 'publishDataBtn', 'aiLifetimeBtn'].some(function (id) {
      var b = el(id); return !!(b && b.disabled);
    });
  }
  function checkForUpdate(force) {
    var now = Date.now();
    if (!force && now - updateAskedAt < 60000) return;
    updateAskedAt = now;
    fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (h) {
        if (!h || !isNewer(h.appVersion, APP_VERSION)) return;
        var tried = null;
        try { tried = sessionStorage.getItem('bjfReloadedFor'); } catch (e) { tried = null; }
        if (tried === h.appVersion) return;            // reloaded for it once already
        updateWanted = h.appVersion;
        reloadWhenSafe();
      })
      .catch(function () { /* no signal: asked again when it returns */ });
  }
  function reloadWhenSafe() {
    clearTimeout(reloadTimer);
    if (!updateWanted) return;
    if (busyForReload()) { reloadTimer = setTimeout(reloadWhenSafe, 2000); return; }
    try { sessionStorage.setItem('bjfReloadedFor', updateWanted); } catch (e) { /* no storage */ }
    var go = function () { window.location.reload(); };
    if (currentUser && hasUnsent()) {
      Promise.race([
        syncNow().catch(function () {}),
        new Promise(function (r) { setTimeout(r, 4000); }),
      ]).then(go);
    } else {
      go();
    }
  }
  function watchForUpdates() {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') checkForUpdate(false);
    });
    // Back from the browser's page cache (back button, app switch on iPhone).
    window.addEventListener('pageshow', function (e) { if (e.persisted) checkForUpdate(true); });
    window.addEventListener('online', function () { checkForUpdate(true); });
    setInterval(function () { if (document.visibilityState === 'visible') checkForUpdate(true); }, UPDATE_EVERY_MS);
    // Once just after opening too: a page the browser served from its own
    // store, with yesterday's scripts, is caught here.
    setTimeout(function () { checkForUpdate(true); }, 5000);
    window.BJF_CHECK_UPDATE = function () { checkForUpdate(true); };   // for the tests
  }

  /* Who is signed in. Opened with no signal, the page used to say "Local only"
     and never ask again: everything played until a reload stayed on the phone.
     Now it keeps asking, backing off to two minutes, and asks at once when the
     phone says it is back online. Rounds played meanwhile go up on sign-in. */
  var meUnreachable = false;
  var meDelay = 0;
  var meTimer = null;
  function checkMe(first) {
    clearTimeout(meTimer);
    api(API.me)
      .then(function (res) {
        meUnreachable = false;
        onSignedIn(res.user, { offerRestore: true });
      })
      .catch(function (err) {
        if (err.status === 401) {
          meUnreachable = false;
          setStatus('', 'Sign in to sync');
          // On load, ask. Later (the signal came back mid-game), ask only between
          // hands: the pill still says it, and a tap on it opens the sign-in.
          if (first || !midHand()) el('cloudOverlay').classList.remove('hidden');
          emitHealth();
        } else {
          // No API reachable: no signal, or the Worker is down.
          meUnreachable = true;
          setStatus('', 'Offline: saved here, sent when back online');
          meDelay = Math.min(120000, meDelay ? meDelay * 2 : 5000);
          meTimer = setTimeout(checkMe, meDelay);
        }
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
