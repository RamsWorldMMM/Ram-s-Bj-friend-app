/* Self-healing schema.
 *
 * `CREATE TABLE IF NOT EXISTS` in schema.sql does nothing to a table that
 * already exists, so columns added in a later release never reach a database
 * created by an earlier one. On 2026-09-05 that took production down silently:
 * `sessions.strategy_version` was missing, so every sync INSERT and every
 * session SELECT returned 500 and no play was being recorded at all.
 *
 * Rather than depend on someone remembering an ALTER TABLE at deploy time, the
 * Worker now reconciles its own schema on first use in each isolate. Adding a
 * column here is all a future release needs to do.
 */

const REQUIRED_COLUMNS = [
  // table,        column,             definition
  ['sessions',    'mode',             "TEXT NOT NULL DEFAULT 'practice'"],
  ['sessions',    'round_log_json',   'TEXT'],
  ['sessions',    'round_log_meta',   'TEXT'],
  ['sessions',    'strategy_version', 'TEXT'],
  ['sessions',    'rules_profile',    'TEXT'],
  ['ai_analyses', 'prompt_version',   'TEXT'],
  /* A finished session's contribution to the digests never changes, but it was
     being recomputed from its round log on every publish — 37 MB of JSON read
     from D1 and parsed five times over, for data that had been settled for
     weeks. These hold the reduced form per session, so a publish reads the
     round log of the session still being played and nothing else. */
  ['sessions',    'digest_cache_json', 'TEXT'],
  ['sessions',    'digest_cache_at',   'TEXT'],
  /* The round log stopped being one replaced blob on 2026-10-27 — see
     round_detail below. log_through is the highest round the server holds
     for the session, which is what a phone needs to know to send only what is
     missing. fork_of marks a copy whose line of play diverged from the stored
     session and was kept beside it rather than written over it. */
  ['sessions',    'log_through',      'INTEGER'],
  ['sessions',    'fork_of',          'TEXT'],
];

/* Tables added after the first release. CREATE TABLE IF NOT EXISTS is a no-op
   on a database that already has them, so running these on every cold isolate
   is safe. */
const REQUIRED_TABLES = [
  /* One row per round, appended and never replaced (see src/repo.js). A round
     is ~2,300 characters against D1's 2 MB row limit; the single field this
     replaces was 3.7 M. INSERT ... ON CONFLICT DO NOTHING on the primary key is
     the whole concurrency story: there is no read-modify-write to race. */
  ['round_detail', `CREATE TABLE IF NOT EXISTS round_detail (
      session_id TEXT    NOT NULL,
      round      INTEGER NOT NULL,
      data       TEXT    NOT NULL,
      stored_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (session_id, round)
    )`],
  /* Follow-up questions on an analysis, and analyses of every session at
     once (v1.4.21). Separate tables: a lifetime analysis has no one session,
     and ai_analyses.session_id must name one. */
  /* Each "Submit to ChatGPT" (v1.4.27): the button replies once the files are
     built and GitHub is written behind it; this is how the page learns that
     the write landed, or why it did not. */
  /* Casino visits Ram logs afterwards (v1.4.30): kept apart from practice, so
     no practice figure changes; read beside it by the lifetime analysis. */
  ['real_sessions', `CREATE TABLE IF NOT EXISTS real_sessions (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL,
      casino      TEXT NOT NULL,
      played_on   TEXT NOT NULL,
      data_json   TEXT NOT NULL,
      deleted     INTEGER NOT NULL DEFAULT 0,
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    )`],
  ['publish_log', `CREATE TABLE IF NOT EXISTS publish_log (
      id            TEXT PRIMARY KEY,
      user_id       TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'running',
      sessions      INTEGER,
      rounds        INTEGER,
      files_written INTEGER,
      commit_sha    TEXT,
      error_message TEXT,
      started_at    TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at   TEXT
    )`],
  ['ai_followups', `CREATE TABLE IF NOT EXISTS ai_followups (
      id            TEXT PRIMARY KEY,
      analysis_id   TEXT NOT NULL,
      user_id       TEXT NOT NULL,
      question      TEXT NOT NULL,
      answer        TEXT,
      status        TEXT NOT NULL DEFAULT 'pending',
      model         TEXT,
      error_message TEXT,
      total_tokens  INTEGER,
      latency_ms    INTEGER,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    )`],
  ['ai_lifetime_analyses', `CREATE TABLE IF NOT EXISTS ai_lifetime_analyses (
      id               TEXT PRIMARY KEY,
      user_id          TEXT NOT NULL,
      status           TEXT NOT NULL DEFAULT 'pending',
      model            TEXT,
      prompt_version   TEXT,
      sessions         INTEGER,
      rounds           INTEGER,
      analysis_text    TEXT,
      analysis_json    TEXT,
      error_message    TEXT,
      prompt_tokens    INTEGER,
      candidate_tokens INTEGER,
      total_tokens     INTEGER,
      latency_ms       INTEGER,
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    )`],
];

let settled = false;          // per-isolate: reconcile once, not per request

/** Existing column names for a table, or null if the shape can't be read. */
async function columnsOf(db, table) {
  try {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
    if (!results || !results.length) return null;
    return new Set(results.map((r) => r.name));
  } catch {
    return null;               // some D1 versions restrict PRAGMA
  }
}

/**
 * Adds any missing column. Safe to call concurrently and repeatedly: a race
 * that loses simply hits "duplicate column name", which is not an error here.
 */
export async function ensureSchema(db) {
  if (settled) return { skipped: true };

  const added = [];
  const failed = [];
  const cache = new Map();

  for (const [table, sql] of REQUIRED_TABLES) {
    try {
      await db.prepare(sql).run();
    } catch (err) {
      failed.push(`${table}: ${String(err && err.message || err)}`);
    }
  }

  for (const [table, column, definition] of REQUIRED_COLUMNS) {
    if (!cache.has(table)) cache.set(table, await columnsOf(db, table));
    const existing = cache.get(table);

    // A null set means the shape is unreadable — attempt the ALTER anyway and
    // let the duplicate-column error tell us it was already there.
    if (existing && existing.has(column)) continue;

    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
      added.push(`${table}.${column}`);
    } catch (err) {
      const msg = String(err && err.message || err);
      if (/duplicate column name/i.test(msg)) continue;   // already present
      failed.push(`${table}.${column}: ${msg}`);
    }
  }

  // Only latch once the schema is actually correct, so a transient failure is
  // retried on the next request instead of being cached as "done".
  if (!failed.length) settled = true;
  if (added.length) console.log('Schema reconciled, added:', added.join(', '));
  if (failed.length) console.error('Schema reconcile failed:', failed.join(' | '));

  return { added, failed };
}

/** Exposed for the health endpoint so a deploy can be verified without playing. */
export async function schemaReport(db) {
  const report = {};
  for (const [table] of REQUIRED_COLUMNS) {
    if (report[table]) continue;
    const cols = await columnsOf(db, table);
    report[table] = cols ? [...cols] : null;
  }
  const missing = REQUIRED_COLUMNS
    .filter(([t, c]) => report[t] && !report[t].includes(c))
    .map(([t, c]) => `${t}.${c}`);
  return { missing, ok: missing.length === 0 };
}
