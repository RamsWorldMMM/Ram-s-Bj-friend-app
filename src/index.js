// Cloudflare Worker: API for Ram's BJ Friend.
// Static assets (the app itself) are served by the [assets] binding; anything
// that isn't a file falls through to this fetch handler.

import {
  authenticate, verifyPassword, issueToken,
  sessionCookie, clearCookie,
} from './auth.js';
import * as repo from './repo.js';
import { cleanSession, summariseReal } from './real.js';
import { analyseSession, analyseLifetime, answerFollowUp, analyseCard, DEFAULT_MODEL } from './vertex.js';
import { cardFacts } from './card.js';
import { rowsForSession, toCSV, caveatsFor, COLUMNS } from './export.js';
import { ensureSchema, schemaReport } from './migrate.js';
import { buildDigests, buildStakingDigest, buildReportDigest,
         buildDeviationDigest, lifetimeViewFromFragments, practiceFromFragments, practiceAfterFrom } from './digest.js';
import { publishDigests, currentFragments } from './publish.js';

// The live table's phone ↔ screen relay (a Durable Object class must be exported
// from the main module).
export { LiveLink } from './livelink.js';

const json = (data, init = {}) => new Response(JSON.stringify(data), {
  ...init,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(init.headers || {}),
  },
});

const error = (message, status = 400) => json({ error: message }, { status });

/** Cookies must not be marked Secure over plain-http localhost dev. */
const isSecure = (request) => new URL(request.url).protocol === 'https:';

/* Who may publish. The digests are read as one player's record, so the account
 * that writes them has to be fixed rather than "whoever is signed in". Username
 * comparison is case-insensitive because the users table is COLLATE NOCASE. */
/* Set while a publish is running, so a second one is refused rather than
 * interleaved. Module scope, so it lives as long as the isolate. */
/* Held as a TIMESTAMP, not a flag.
 *
 * A boolean plus finally looks sufficient and is not: when the runtime kills a
 * request for exceeding CPU, the finally never runs. The marker stayed set and
 * every later send on that isolate answered 409 "already running" — forever.
 * Twenty-five sends in a row showed it exactly: one 503, then nine straight
 * 409s that would only have cleared when the isolate recycled.
 *
 * A publish that has not finished in this long is not running any more. Ten
 * seconds, not ninety: a send takes under four, and the window is how long
 * publishing stays wedged after a request is killed. Ninety seconds of 409s is
 * a far worse failure than the overlap the lock exists to prevent — and an
 * overlap that does slip through is caught by the sha retry in publish.js
 * anyway. The drain is released before this, since it runs past the reply. */
const PUBLISH_LOCK_MS = 10_000;
let publishStartedAt = 0;
/* A deferred archive drain keeps running on this isolate after its reply has
 * gone, and it competes for the same CPU allowance as whatever arrives next.
 * A send landing on top of one is how an otherwise fine publish returned 503.
 * Counted, so a send can decline to add a drain while one is still going. */
let drainStartedAt = 0;

function publisherName(env) {
  return (env.PUBLISH_USER || 'ram').trim();
}
function canPublish(env, user) {
  return String(user?.username || '').trim().toLowerCase()
    === publisherName(env).toLowerCase();
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) {
      // Not an API path — hand back to static assets.
      return env.ASSETS
        ? env.ASSETS.fetch(request)
        : new Response('Not found', { status: 404 });
    }

    // Live table link (camera phone ↔ screen): a WebSocket relay per pairing code.
    // No database and no account: it works signed out, like the live table.
    const link = url.pathname.match(/^\/api\/link\/([A-Z2-9]{6})$/);
    if (link) {
      if (!env.LIVE_LINK) return new Response('Live link is not configured', { status: 503 });
      return env.LIVE_LINK.get(env.LIVE_LINK.idFromName(link[1])).fetch(request);
    }

    try {
      return await route(request, env, ctx, url);
    } catch (err) {
      console.error('Unhandled error:', err?.stack || err);
      return error(err?.message || 'Internal error', 500);
    }
  },
};

async function route(request, env, ctx, url) {
  const path = url.pathname;
  const method = request.method;

  if (!env.DB) return error('D1 binding "DB" is not configured', 500);
  if (!env.AUTH_SECRET) return error('AUTH_SECRET is not configured', 500);

  // A database created by an earlier release is missing later columns; reconcile
  // before touching it. Cached per isolate, so this is one PRAGMA on a cold start.
  await ensureSchema(env.DB);

  // --- unauthenticated ------------------------------------------------------

  if (path === '/api/health' && method === 'GET') {
    const schema = await schemaReport(env.DB);
    return json({
      ok: schema.ok,
      llm: env.MOCK_LLM === '1' ? 'mock' : 'vertex-ai',
      model: env.VERTEX_MODEL || DEFAULT_MODEL,
      appVersion: '1.4.112',
      schema,
    });
  }

  if (path === '/api/login' && method === 'POST') {
    const { username, password } = await request.json().catch(() => ({}));
    if (!username || !password) return error('Username and password are required', 400);

    const user = await env.DB.prepare(
      'SELECT * FROM users WHERE username = ?'
    ).bind(String(username).trim()).first();

    // Same message and roughly the same work either way, so a wrong username
    // is indistinguishable from a wrong password.
    if (!user || !(await verifyPassword(String(password), user))) {
      return error('Invalid username or password', 401);
    }

    ctx.waitUntil(env.DB.prepare(
      "UPDATE users SET last_login_at = datetime('now') WHERE id = ?"
    ).bind(user.id).run());

    const token = await issueToken(user.id, env.AUTH_SECRET);
    return json(
      { ok: true, user: { id: user.id, username: user.username, canPublish: canPublish(env, user) } },
      { headers: { 'Set-Cookie': sessionCookie(token, { secure: isSecure(request) }) } }
    );
  }

  if (path === '/api/logout' && method === 'POST') {
    return json(
      { ok: true },
      { headers: { 'Set-Cookie': clearCookie({ secure: isSecure(request) }) } }
    );
  }

  // --- everything below requires a session ---------------------------------

  const user = await authenticate(request, env);
  if (!user) return error('Not authenticated', 401);

  if (path === '/api/me' && method === 'GET') {
    return json({ user: { ...user, canPublish: canPublish(env, user) } });
  }

  // Persist a session snapshot. Called after every settled round.
  if (path === '/api/sessions/sync' && method === 'POST') {
    const body = await request.json().catch(() => null);
    if (!body?.sessionId || !body?.state) {
      return error('sessionId and state are required', 400);
    }
    try {
      const result = await repo.syncSession(env.DB, user.id, {
        sessionId: String(body.sessionId),
        deviceId: body.deviceId,
        appVersion: body.appVersion,
        mode: body.mode,
        state: body.state,
        shoe: body.shoe,
        lastBets: body.lastBets,
        // A current phone sends newRounds; an older build still sends its whole
        // roundLog. Either way only rounds the server lacks are taken.
        newRounds: body.newRounds,
        roundLog: body.roundLog,
        strategyVersion: body.strategyVersion,
        rulesProfileId: body.rulesProfileId,
      });
      return json({ ok: true, ...result });
    } catch (err) {
      if (err && err.status) return error(err.message, err.status);
      throw err;
    }
  }

  // Most recent session across devices, for resume-on-login.
  if (path === '/api/sessions/latest' && method === 'GET') {
    /* ?tail=N is what a current phone asks for: it keeps only recent rounds,
       because the server holds the rest. An older build asks without it and
       treats what it gets as the whole history — so it must still get the whole
       history, or it would believe its log had shrunk.
       Built without parsing anything large: see repo.latestSessionText. */
    const tail = Number(url.searchParams.get('tail'));
    const text = await repo.latestSessionText(env.DB, user.id,
      Number.isInteger(tail) && tail > 0 ? tail : null);
    if (!text) return json({ session: null });
    // Same headers as json(): no-store matters — a cached copy of this is
    // exactly the stale game this endpoint exists to prevent.
    return new Response(text, {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  // Raw event-log export. CSV for spreadsheets, JSON for tooling.
  //   /api/export/rounds.csv            all sessions
  //   /api/export/rounds.csv?session=ID one session
  //   /api/export/rounds.json           same data plus caveats
  if (path.startsWith('/api/export/rounds') && method === 'GET') {
    const wantCsv = path.endsWith('.csv');
    const only = url.searchParams.get('session');
    const sessions = await repo.exportSessions(env.DB, user.id, only);

    const rows = sessions.flatMap((s) => rowsForSession(s));
    const caveats = caveatsFor(sessions);

    if (wantCsv) {
      // Leading caveats as CSV comments so they travel with the file.
      const header = caveats.length
        ? caveats.map((c) => '# ' + c.replace(/[\r\n]+/g, ' ')).join('\r\n') + '\r\n'
        : '';
      return new Response('\uFEFF' + header + toCSV(rows), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="bj-friend-rounds.csv"',
          'Cache-Control': 'no-store',
        },
      });
    }
    return json({
      columns: COLUMNS,
      sessions: sessions.length,
      rows: rows.length,
      caveats,
      data: rows,
    });
  }

  // Compact, model-readable summaries of stored play. These are what get
  // published to the repository for ChatGPT to read: the full CSV is too large
  // for it to consume, these are not.
  if (path === '/api/digests' && method === 'GET') {
    const sessions = await repo.exportSessions(env.DB, user.id, null);
    const generatedAt = new Date().toISOString();
    const digests = buildDigests(sessions, { generatedAt, appVersion: '1.4.112' });
    // Everything the publish button writes, so what will be published can be
    // inspected without publishing it.
    return json({
      ...digests,
      staking: buildStakingDigest(sessions, { generatedAt }),
      reports: buildReportDigest(sessions, { generatedAt }),
      deviations: buildDeviationDigest(sessions, { generatedAt }),
    });
  }

  // Pushes the digests to the repository Ram's ChatGPT already reads.
  //
  // One account only. The published files are read as "Ram's play", so a test
  // account publishing two rounds at 40% accuracy describes him as a beginner —
  // which is exactly what happened once. The button is hidden for everyone else,
  // but the button is a courtesy and this check is the actual rule.
  if (path === '/api/publish' && method === 'POST') {
    if (!canPublish(env, user)) {
      return error('Only ' + publisherName(env) + ' can publish gameplay data. '
        + 'These files are read as that account\'s record.', 403);
    }
    /* ONE PUBLISH AT A TIME.
     *
     * Publishing used to be a button press, so two could not overlap. Now the
     * shoe-end publish fires on its own, and it can start while he presses Send
     * now, or two shoe ends can land close together, or a second tab can be
     * open. Two runs interleaving is what produced the 409 Ram saw — both read
     * the same sha, the slower one writes against a file that has already moved.
     *
     * The retry in publish.js recovers from that; this stops it happening. The
     * lock is per isolate rather than global, which is the honest limit: it
     * catches the overlapping-tab and auto-plus-manual cases that actually
     * occur, not two requests landing in different Cloudflare colos at once.
     */
    if (publishStartedAt && (Date.now() - publishStartedAt) < PUBLISH_LOCK_MS) {
      return json({
        ok: false,
        error: 'A send is already running. It will finish on its own — '
          + 'nothing is lost.',
      }, { status: 409 });
    }
    publishStartedAt = Date.now();
    /* ?backlog=0 is the automatic send: digests only, so Ram is not waiting
       half a minute between shoes. Send now does the archive too. */
    const url2 = new URL(request.url);
    const backlog = url2.searchParams.get('backlog') !== '0';
    /* REPLY WHEN THE FILES ARE BUILT (v1.4.27).
     *
     * Building them takes a fraction of a second; writing them to GitHub takes
     * a few more, all of it GitHub's. So the reply goes as soon as they are
     * built, the write finishes behind it, and publish_log records how it
     * ended: the page asks /api/publish/status and says "On GitHub at …", or
     * why not. ?wait=1 keeps the old behaviour: reply when GitHub is done. */
    const waitForGitHub = url2.searchParams.get('wait') === '1';
    let built;
    const builtSignal = new Promise((resolve) => { built = resolve; });
    const job = publishDigests(env, user.id, {
      appVersion: '1.4.112',
      backlog,
      onBuilt: (info) => built(info),
      // Lets the archive finish after the reply has gone, so Ram is not
      // waiting on fifteen seconds of raw-shoe writes he did not ask for.
      // Never more than one drain at a time, and never while another is
      // still going — the queue is recorded, so skipping one simply means it
      // happens on the next press instead of fighting for the same CPU.
      waitUntil: (drainStartedAt && (Date.now() - drainStartedAt) < PUBLISH_LOCK_MS)
        ? null
        : (pr) => {
          drainStartedAt = Date.now();
          ctx.waitUntil(pr.finally(() => { drainStartedAt = 0; }));
        },
    });
    const release = () => { publishStartedAt = 0; };   // however it ended
    const failed = (err) => {
      console.error('Publish failed:', err?.stack || err);
      return json({ ok: false, error: err?.message || 'Publish failed' }, { status: 502 });
    };
    if (waitForGitHub) {
      try { return json(await job); } catch (err) { return failed(err); } finally { release(); }
    }
    let first;
    try {
      first = await Promise.race([builtSignal.then((info) => ({ info })), job.then((done) => ({ done }))]);
    } catch (err) {
      release();
      return failed(err);
    }
    if (first.done) { release(); return json(first.done); }
    const id = crypto.randomUUID();
    let logged = true;
    try { await repo.startPublish(env.DB, { id, userId: user.id, sessions: first.info.sessions, rounds: first.info.rounds }); }
    catch (err) { logged = false; console.error('publish_log start failed:', err?.message || err); }
    ctx.waitUntil(job.then(async (r) => {
      const changed = (r.files || []).filter((f) => !f.skipped);
      if (logged) {
        await repo.finishPublish(env.DB, id, {
          status: 'done', filesWritten: changed.length,
          commit: changed.map((f) => f.commit).filter(Boolean)[0] || null,
        });
      }
    }, async (err) => {
      console.error('Publish failed:', err?.stack || err);
      if (logged) await repo.finishPublish(env.DB, id, { status: 'error', error: String(err?.message || err).slice(0, 300) });
    }).catch((e) => console.error('publish_log finish failed:', e?.message || e)).finally(release));
    return json({
      ok: true,
      pending: true,
      id: logged ? id : null,
      publishedAt: first.info.publishedAt,
      sessions: first.info.sessions,
      rounds: first.info.rounds,
    });
  }

  // How a send that replied early ended on GitHub (v1.4.27).
  if (path === '/api/publish/status' && method === 'GET') {
    const id = new URL(request.url).searchParams.get('id') || '';
    const row = id ? await repo.getPublish(env.DB, user.id, id) : null;
    if (!row) return error('No such send.', 404);
    return json({
      id: row.id, status: row.status, sessions: row.sessions, rounds: row.rounds,
      filesWritten: row.files_written, commit: row.commit_sha, error: row.error_message,
      startedAt: row.started_at, finishedAt: row.finished_at,
    });
  }

  // The side-bet staking verdict across every session, not just the device in
  // hand. The panel falls back to computing locally when this cannot be reached,
  // so signing out narrows the answer rather than removing it.
  if (path === '/api/staking' && method === 'GET') {
    const sessions = await repo.exportSessions(env.DB, user.id, null);
    return json(buildStakingDigest(sessions, { generatedAt: new Date().toISOString() }));
  }

  if (path === '/api/sessions' && method === 'GET') {
    const { results } = await repo.listSessions(env.DB, user.id);
    return json({ sessions: results ?? [] });
  }

  // ---- lifetime (§18) and the AI coach's follow-ups (v1.4.21) -------------

  // Every session's figures as one total, for the report's Lifetime scope.
  // His practice decisions for the Hippodrome card (v1.4.99): signed in only.
  if (path === '/api/card/practice' && method === 'GET') {
    const { sessions, frags } = await currentFragments(env, user.id);
    const out = practiceFromFragments(sessions, frags);
    // ?after=1 (v1.4.106): after a win against after a loss, for "your habits".
    // The card asks for it at most twice a day; the database does the reading.
    if (new URL(request.url).searchParams.get('after') === '1') {
      try { out.after = practiceAfterFrom(await repo.practiceAfterRows(env.DB, user.id)); }
      catch (err) { out.after = null; out.after_error = String(err && err.message || err).slice(0, 200); }
    }
    return json(out);
  }
  if (path === '/api/figures/lifetime' && method === 'GET') {
    const { sessions, frags } = await currentFragments(env, user.id);
    const view = lifetimeViewFromFragments(sessions, frags);
    return json({ sessions: sessions.length, figures: view.checked_by_app_lifetime });
  }

  // ---- real sessions: casino visits logged afterwards (v1.4.30) ----------
  if (path === '/api/real-sessions' && method === 'GET') {
    return json({ sessions: await repo.listRealSessions(env.DB, user.id), deleted: await repo.deletedRealSessionIds(env.DB, user.id) });
  }
  const realMatch = path.match(/^\/api\/real-sessions\/([A-Za-z0-9_-]{8,64})$/);
  if (realMatch && method === 'PUT') {
    const body = await request.text();
    if (body.length > 300000) return error('That session is too large to save.', 413);
    let s;
    try { s = cleanSession({ ...JSON.parse(body), id: realMatch[1] }); }
    catch (err) { return error(String(err && err.message || err), 400); }
    try {
      const saved = await repo.saveRealSession(env.DB, user.id, s);
      if (saved === 'deleted') return json({ error: 'That visit was deleted.', deleted: true, id: s.id }, { status: 410 });
      return json({ ok: true, saved, id: s.id });
    } catch (err) { return error(String(err && err.message || err), 409); }
  }
  if (realMatch && method === 'DELETE') {
    await repo.deleteRealSession(env.DB, user.id, realMatch[1]);
    return json({ ok: true });
  }

  // ---- the Hippodrome card's coach (v1.4.50) --------------------------------
  // After every round he enters, and when he asks: one night, the quick coach's
  // answers plus his own request. Kept beside the lifetime reviews (card-*).
  if (path === '/api/card/analyse' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const stakes = body.stakes && typeof body.stakes === 'object'
      ? Object.fromEntries(['main', 'pairs', 'trilux', 'super3'].map((k) => [k, Math.max(0, Math.min(100000, Number(body.stakes[k]) || 0))])) : undefined;
    const facts = cardFacts(await repo.listRealSessions(env.DB, user.id), { visitId: typeof body.visit_id === 'string' ? body.visit_id : undefined, stakes });
    if (!facts) return error('No Hippodrome hands to look at yet.', 400);
    // His instructions (v1.4.64): a list of chips, each a short name and what to do; or one text (before).
    const asks = (Array.isArray(body.requests) ? body.requests : []).slice(0, 8)
      .map((x) => ({ name: String(x && x.name || '').trim().slice(0, 24), text: String(x && x.text || '').trim().slice(0, 300) }))
      .filter((x) => x.text);
    const ask = asks.length ? asks.map((x, i) => `${i + 1}. ${x.name || 'Instruction'}: ${x.text}`).join('\n')
      : String(body.request || '').trim().slice(0, 500);
    if (ask) facts.his_request = ask;
    const id = crypto.randomUUID();
    try {
      const result = await analyseCard(env, { facts });
      // The bet plan (v1.4.77): the maths decides each bet's advice and the session call; the AI only says why.
      const math = facts.bet_advisor;
      const aiWhy = Object.fromEntries((result.json.bet_plan || []).map((x) => [x.bet, String(x.why || '').slice(0, 240)]));
      result.json.bet_plan = math.bets.map((b) => ({ bet: b.bet, advice: b.advice, to: b.to, why: aiWhy[b.bet] || b.reasons[0] || '' }));
      result.json.session_call = { verdict: math.session_call, why: String((result.json.session_call || {}).why || math.session_reasons.join(' ')).slice(0, 300) };
      const out = { ...result.json, asked: ask || undefined, asked_list: asks.length ? asks : undefined, session: facts.session.date, rounds: facts.session.rounds, hands: facts.session.hands,
        visit_id: facts.visitId, left_out: facts.session.rounds_left_out.length || undefined,
        hand_rules: facts.hand_rules, limits: facts.limits };
      if (out.plan && Array.isArray(out.plan.steps)) out.plan.steps = out.plan.steps.slice(0, 3).map((x) => String(x).slice(0, 200));
      await repo.saveLifetimeAnalysis(env.DB, {
        id, userId: user.id, status: 'complete', model: result.model, promptVersion: result.promptVersion,
        sessions: 1 + facts.earlier_sessions.length, rounds: facts.session.rounds, analysisText: result.text, analysisJson: out,
        promptTokens: result.promptTokens, candidateTokens: result.candidateTokens, totalTokens: result.totalTokens, latencyMs: result.latencyMs,
      });
      return json({ analysis: { id, status: 'complete', model: result.model, latency_ms: result.latencyMs, analysis_json: out } });
    } catch (err) {
      const message = String(err && err.message || err).slice(0, 2000);
      await repo.saveLifetimeAnalysis(env.DB, { id, userId: user.id, status: 'error', promptVersion: 'card-1.0', errorMessage: message,
        rounds: facts.session.rounds });
      return error('The coach could not answer: ' + message, 502);
    }
  }
  if (path === '/api/card/analyses/latest' && method === 'GET') {
    // The newest analysis of a visit he still has (v1.4.69): one of a deleted
    // visit is not his latest. Older analyses name only the visit's date.
    const alive = (await repo.listRealSessions(env.DB, user.id)).filter((v) => v.casino === 'hippodrome' && (v.lookups || []).length);
    const ids = new Set(alive.map((v) => v.id)), days = new Set(alive.map((v) => v.played_on));
    const row = (await repo.recentCardAnalyses(env.DB, user.id, 20)).map((x) => {
      try { return { ...x, analysis_json: x.analysis_json ? JSON.parse(x.analysis_json) : null }; } catch { return null; }
    }).find((x) => x && x.analysis_json && (x.analysis_json.visit_id ? ids.has(x.analysis_json.visit_id) : days.has(x.analysis_json.session)));
    return json({ analysis: row || null });
  }

  if (path === '/api/analyses/lifetime/latest' && method === 'GET') {
    const row = await repo.latestLifetimeAnalysis(env.DB, user.id);
    return json({ analysis: row ? { ...row, analysis_json: row.analysis_json ? JSON.parse(row.analysis_json) : null } : null });
  }

  // A Gemini review of every session at once.
  if (path === '/api/analyses/lifetime' && method === 'POST') {
    const { sessions, frags } = await currentFragments(env, user.id);
    const realSessions = await repo.listRealSessions(env.DB, user.id);
    if (!sessions.length && !realSessions.length) return error('No sessions to review yet.', 400);
    const view = lifetimeViewFromFragments(sessions, frags);
    const L = view.lifetime;
    const summaryText = `${sessions.length} sessions, ${L.rounds} rounds, ${L.decisions} decisions, `
      + `accuracy ${L.accuracy_pct}%, total P/L £${L.total_pl}, main P/L £${L.main_pl}, side-bet P/L £${L.side_pl}.`;
    // Compact, for the quick coach: the figures that matter and the trend.
    const F = view.checked_by_app_lifetime || {};
    const facts = {
      lifetime: L,
      figures: { books: F.books, exposure: F.exposure, side_bets: F.side_bets, leaks: F.leaks,
                 most_often_wrong: F.most_often_wrong, skill_and_luck: F.skill_and_luck },
      sessions_trend: view.sessions.slice(-30).map((r) => ({ started: r.started_at, rounds: r.rounds,
        accuracy_pct: r.accuracy_pct, session_pl: r.session_pl, side_pl: r.side_pl })),
      mistake_patterns: view.mistake_patterns.slice(0, 10),
      // What he played at real casinos, logged afterwards (v1.4.30).
      real_play: summariseReal(realSessions, (F.leaks || []).map((l) => l.situation)),
      // Said outright: Flash-Lite once read visits as "none logged" with no practice beside them.
      has_practice: (L.rounds || 0) > 0,
      has_casino_visits: realSessions.length > 0,
    };
    const id = crypto.randomUUID();
    try {
      const result = await analyseLifetime(env, { summaryText, context: facts });
      await repo.saveLifetimeAnalysis(env.DB, {
        id, userId: user.id, status: 'complete', model: result.model, promptVersion: result.promptVersion,
        sessions: sessions.length, rounds: L.rounds, analysisText: result.text, analysisJson: result.json,
        promptTokens: result.promptTokens, candidateTokens: result.candidateTokens,
        totalTokens: result.totalTokens, latencyMs: result.latencyMs,
      });
      return json({ analysis: { id, status: 'complete', model: result.model, sessions: sessions.length,
        rounds: L.rounds, analysis_text: result.text, analysis_json: result.json } });
    } catch (err) {
      const message = String(err && err.message || err).slice(0, 2000);
      await repo.saveLifetimeAnalysis(env.DB, { id, userId: user.id, status: 'error', errorMessage: message,
        sessions: sessions.length, rounds: L.rounds });
      return error('The lifetime analysis failed: ' + message, 502);
    }
  }

  // Follow-up questions on an analysis: the earlier ones, and a new one.
  const askMatch = path.match(/^\/api\/analyses\/([A-Za-z0-9_-]+)\/(ask|followups)$/);
  if (askMatch) {
    const analysisId = askMatch[1];
    const a = await repo.analysisForFollowUp(env.DB, user.id, analysisId);
    if (!a) return error('Analysis not found', 404);
    if (askMatch[2] === 'followups' && method === 'GET') {
      return json({ followups: await repo.listFollowups(env.DB, user.id, analysisId) });
    }
    if (askMatch[2] === 'ask' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const question = String(body.question || '').trim().slice(0, 1000);
      if (!question) return error('Ask a question first.', 400);
      const history = (await repo.listFollowups(env.DB, user.id, analysisId))
        .filter((f) => f.status === 'complete').slice(-6);
      const id = crypto.randomUUID();
      try {
        const r = await answerFollowUp(env, {
          reportText: a.report_text,
          context: a.context_json ? JSON.parse(a.context_json) : {},
          analysis: a.analysis_json ? JSON.parse(a.analysis_json) : { text: a.analysis_text },
          history, question,
        });
        await repo.saveFollowup(env.DB, { id, analysisId, userId: user.id, question, answer: r.text,
          status: 'complete', model: r.model, totalTokens: r.totalTokens, latencyMs: r.latencyMs });
        return json({ followup: { id, question, answer: r.text, status: 'complete' } });
      } catch (err) {
        const message = String(err && err.message || err).slice(0, 2000);
        await repo.saveFollowup(env.DB, { id, analysisId, userId: user.id, question, status: 'error', errorMessage: message });
        return error('Could not answer: ' + message, 502);
      }
    }
  }

  if (path === '/api/analyses' && method === 'GET') {
    const { results } = await repo.listAnalyses(env.DB, user.id);
    return json({
      analyses: (results ?? []).map((a) => ({
        ...a,
        analysis_json: a.analysis_json ? JSON.parse(a.analysis_json) : null,
      })),
    });
  }

  // /api/sessions/:id  and  /api/sessions/:id/analyze
  const sessionMatch = path.match(/^\/api\/sessions\/([A-Za-z0-9_-]+)(\/analyze)?$/);
  if (sessionMatch) {
    const sessionId = sessionMatch[1];
    const isAnalyze = Boolean(sessionMatch[2]);

    if (!isAnalyze && method === 'GET') {
      const detail = await repo.getSession(env.DB, user.id, sessionId);
      if (!detail) return error('Session not found', 404);
      return json(detail);
    }

    if (isAnalyze && method === 'POST') {
      return analyzeHandler(request, env, user, sessionId);
    }
  }

  return error('Not found', 404);
}

/**
 * Captures the shared report, sends it to Vertex AI, and persists the result.
 * The analysis row is written whether the model succeeds or fails, so every
 * attempt is auditable.
 */
async function analyzeHandler(request, env, user, sessionId) {
  const body = await request.json().catch(() => ({}));
  const reportText = String(body.reportText || '').trim();
  if (!reportText) return error('reportText is required', 400);

  // The session must already have been synced — that is what ties the shared
  // report to stored gameplay data.
  const owned = await repo.ownsSession(env.DB, user.id, sessionId);
  if (!owned) return error('Session not found. Play at least one round first.', 404);

  // Captured before the new report is stored, so it really is the *previous* one.
  const previousCheckpoint = await repo.previousCheckpoint(env.DB, sessionId);

  const sharedReportId = crypto.randomUUID();
  await repo.saveSharedReport(env.DB, {
    id: sharedReportId,
    sessionId,
    userId: user.id,
    reportText,
    context: body.context,
  });

  const analysisId = crypto.randomUUID();
  try {
    const result = await analyseSession(env, {
      reportText,
      context: body.context,
      previousCheckpoint,
    });

    await repo.recordAnalysis(env.DB, {
      id: analysisId,
      sessionId,
      sharedReportId,
      userId: user.id,
      status: 'complete',
      model: result.model,
      promptVersion: result.promptVersion,
      analysisText: result.text,
      analysisJson: result.json,
      promptTokens: result.promptTokens,
      candidateTokens: result.candidateTokens,
      totalTokens: result.totalTokens,
      latencyMs: result.latencyMs,
    });

    return json({
      ok: true,
      analysis: {
        id: analysisId,
        sharedReportId,
        status: 'complete',
        model: result.model,
        promptVersion: result.promptVersion,
        text: result.text,
        json: result.json,
        totalTokens: result.totalTokens,
        latencyMs: result.latencyMs,
        hadPreviousCheckpoint: Boolean(previousCheckpoint),
      },
    });
  } catch (err) {
    const message = err?.message || 'Analysis failed';
    console.error('Vertex analysis failed:', err?.stack || err);

    await repo.recordAnalysis(env.DB, {
      id: analysisId,
      sessionId,
      sharedReportId,
      userId: user.id,
      status: 'error',
      model: env.VERTEX_MODEL || DEFAULT_MODEL,
      errorMessage: message,
    });

    return json(
      { ok: false, error: message, analysisId, sharedReportId },
      { status: 502 }
    );
  }
}
