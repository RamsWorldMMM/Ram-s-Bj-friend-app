// Gemini on Vertex AI, called directly from a Cloudflare Worker.
//
// Vertex needs a Google OAuth2 access token. There is no googleapis SDK that
// runs on Workers, so we mint a service-account JWT with Web Crypto and
// exchange it ourselves. Tokens are cached in the isolate until they expire.

import { SYSTEM_PROMPT, RESPONSE_SCHEMA, PROMPT_VERSION } from './prompt.js';
import { FAST_PROMPT, FAST_SCHEMA, FAST_PROMPT_VERSION } from './prompt_fast.js';

const enc = new TextEncoder();

let cachedToken = null; // { token, expiresAt } — per-isolate, best-effort

function b64url(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : new Uint8Array(input);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem) {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '');
  const bin = atob(body);
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  return der;
}

function credentials(env) {
  if (!env.GCP_SERVICE_ACCOUNT_JSON) {
    throw new Error('GCP_SERVICE_ACCOUNT_JSON secret is not configured');
  }
  try {
    return JSON.parse(env.GCP_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new Error('GCP_SERVICE_ACCOUNT_JSON is not valid JSON');
  }
}

async function postToken(tokenUri, params, kind) {
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed (${res.status}, ${kind}): ${await res.text()}`);
  }
  return res.json();
}

/**
 * Obtains a cloud-platform access token. Two credential shapes are accepted:
 *
 *   service_account  — the production path. An RS256 JWT is minted here and
 *                      exchanged for a token. Not tied to any human account.
 *   authorized_user  — gcloud ADC (`gcloud auth application-default login`).
 *                      Handy for testing with credentials you already have,
 *                      but it is a personal refresh token: it can be revoked
 *                      when the password changes and it carries your own IAM
 *                      rights, so prefer a service account for deployment.
 */
async function getAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt > now + 60) return cachedToken.token;

  const creds = credentials(env);
  const tokenUri = creds.token_uri || 'https://oauth2.googleapis.com/token';

  if (creds.type === 'authorized_user') {
    if (!creds.refresh_token || !creds.client_id || !creds.client_secret) {
      throw new Error('authorized_user credentials need refresh_token, client_id and client_secret');
    }
    const data = await postToken(tokenUri, {
      grant_type: 'refresh_token',
      refresh_token: creds.refresh_token,
      client_id: creds.client_id,
      client_secret: creds.client_secret,
    }, 'authorized_user');
    cachedToken = { token: data.access_token, expiresAt: now + (data.expires_in || 3600) };
    return cachedToken.token;
  }

  if (creds.type && creds.type !== 'service_account') {
    throw new Error(`Unsupported credential type "${creds.type}"`);
  }
  if (!creds.private_key || !creds.client_email) {
    throw new Error('service_account credentials need private_key and client_email');
  }

  const sa = creds;
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }));

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claims}`)
  );
  const assertion = `${header}.${claims}.${b64url(signature)}`;

  const data = await postToken(tokenUri, {
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }, 'service_account');

  cachedToken = { token: data.access_token, expiresAt: now + (data.expires_in || 3600) };
  return cachedToken.token;
}

/** Assembles the user turn: report text, structured context, prior checkpoint. */
function buildUserPrompt({ reportText, context, previousCheckpoint }) {
  const parts = [
    'Session report produced by the trainer:',
    '',
    reportText,
    '',
    'Structured session context (JSON). Raw events are under `eventLog` and take '
      + 'precedence over the aggregates per Section 20. The `reconciliation` block '
      + 'is computed by the application from a single settled snapshot and is '
      + 'AUTHORITATIVE for Section 9 — copy its `verdict` into '
      + '`financial_reconciliation` and do NOT recompute the arithmetic yourself '
      + 'from the formatted currency strings in the text report:',
    JSON.stringify(context ?? {}, null, 2),
  ];

  if (previousCheckpoint) {
    parts.push(
      '',
      'PREVIOUS CHECKPOINT for this same continuing session. Per Section 7, compute '
        + 'the delta and populate `latest_segment`:',
      JSON.stringify(previousCheckpoint, null, 2)
    );
  } else {
    parts.push(
      '',
      'No previous checkpoint exists for this session — this is the first analysis. '
        + 'Return an empty string for `latest_segment`.'
    );
  }

  return parts.join('\n');
}

/**
 * Runs the session report through Gemini and returns structured insights.
 * Set MOCK_LLM=1 to exercise the full pipeline without GCP credentials.
 */
/* The model when VERTEX_MODEL is not set. gemini-2.5-flash was retired on
   20 Oct 2026 (Google's Gemini model lifecycle page); the listed replacements
   are gemini-3.8-flash and gemini-3.5-flash-lite. Since v1.4.25 the quick coach
   runs on Flash-Lite: timed 17 Dec 2026 on the same facts, Flash-Lite answered
   in 2.1-2.4 s every time, while 3.8 Flash took 3.5 s on a good run and 15-17 s
   when Google queued it. 3.8 Flash stays as the backup (FALLBACK_MODEL). */
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_MODEL = 'gemini-3.8-flash';
/* How long to wait for the first answer before asking the backup as well. */
export const DEFAULT_HEDGE_MS = 5000;

/** The generateContent URL. "global" is Google's global endpoint, which has no
 *  region in its host name; a region (us-central1, …) has its own host. */
export function vertexEndpoint(project, location, model) {
  const host = location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:generateContent`;
}

/** Generation settings for the model family. Gemini 2.x takes a thinking
 *  BUDGET in tokens and ran here at temperature 0.2; Gemini 3 takes a thinking
 *  LEVEL (LOW / MEDIUM / HIGH; MINIMAL is refused), and Google advises leaving
 *  its temperature at the default 1.0: lower values can make it loop. */
export function generationConfigFor(model, env) {
  const cfg = {
    // Thinking tokens are drawn from this same budget, so it must cover the
    // reasoning AND the JSON answer. Too low and the response is truncated
    // mid-object, which fails to parse.
    maxOutputTokens: Number(env.VERTEX_MAX_OUTPUT_TOKENS) || 12000,
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
  };
  if (/^gemini-2\./.test(model)) {
    cfg.temperature = 0.2;        // analysis should be reproducible, not creative
    cfg.thinkingConfig = { thinkingBudget: Number(env.VERTEX_THINKING_BUDGET ?? 4096) };
  } else {
    cfg.thinkingConfig = { thinkingLevel: String(env.VERTEX_THINKING_LEVEL || 'LOW').toUpperCase() };
  }
  return cfg;
}

/** The first good answer from a list of attempts. The first starts at once;
 *  the next starts when the one before has not answered within `hedgeMs`, or
 *  straight away when it fails. The first success wins and the others are
 *  cancelled; only if every attempt fails is the error thrown, naming each.
 *  `attempt(model, signal)` returns a promise. */
export function firstAnswer(attempt, models, hedgeMs) {
  return new Promise((resolve, reject) => {
    const controllers = [];
    const errors = [];
    let launched = 0, settled = false, timer = null;
    const finish = (fn, v) => {
      settled = true;
      clearTimeout(timer);
      controllers.forEach((c) => c.abort());
      fn(v);
    };
    const launch = () => {
      if (settled || launched >= models.length) return;
      const i = launched++;
      const ac = new AbortController();
      controllers[i] = ac;
      clearTimeout(timer);
      if (launched < models.length) timer = setTimeout(launch, hedgeMs);
      Promise.resolve().then(() => attempt(models[i], ac.signal)).then((r) => {
        if (settled) return;
        controllers[i] = new AbortController();      // the winner is not cancelled
        finish(resolve, r);
      }, (e) => {
        if (settled) return;
        errors[i] = e;
        if (launched < models.length) { launch(); return; }   // a failure asks the next now
        if (errors.filter(Boolean).length === launched) {
          const err = new Error(errors.map((x, j) => (j ? `then ${models[j]}: ` : '') + (x?.message || x)).join(' | '));
          err.cause = errors[0];
          finish(reject, err);
        }
      });
    };
    launch();
  });
}

/** One question to Gemini: the model, endpoint and Google sign-in shared by
 *  every use here. It goes to VERTEX_MODEL; if no good answer has come within
 *  VERTEX_HEDGE_MS, or the first model fails, the same question also goes to
 *  VERTEX_FALLBACK_MODEL and whichever answers well first is used. `shape(cfg)`
 *  adjusts the model's settings (generationConfigFor) for this use; `accept(r)`
 *  checks an answer and throws if it is no good, so a bad answer also falls
 *  back. Returns the model that answered, its text and token counts. */
async function callGemini(env, { systemText, userText, shape, accept }) {
  const primary = env.VERTEX_MODEL || DEFAULT_MODEL;
  const fallback = env.VERTEX_FALLBACK_MODEL ?? FALLBACK_MODEL;   // "" turns the backup off
  const hedgeMs = Number(env.VERTEX_HEDGE_MS) || DEFAULT_HEDGE_MS;
  const project = env.GCP_PROJECT_ID;
  const location = env.VERTEX_LOCATION || 'global';
  if (!project || project.startsWith('REPLACE_WITH')) {
    throw new Error('GCP_PROJECT_ID is not configured');
  }
  const token = await getAccessToken(env);

  const ask = async (model, signal) => {
    const generationConfig = generationConfigFor(model, env);
    if (shape) shape(generationConfig);
    const res = await fetch(vertexEndpoint(project, location, model), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        generationConfig,
      }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`Vertex AI request failed (${res.status}, ${model}): ${await res.text()}`);
    }
    const data = await res.json();
    const candidate = data.candidates?.[0];
    const r = {
      model,
      finish: candidate?.finishReason,
      // Thought-signature parts carry no text; join() treats them as empty.
      text: candidate?.content?.parts?.map((p) => p.text).join('') ?? '',
      usage: data.usageMetadata || {},
    };
    if (accept) r.accepted = accept(r);
    return r;
  };
  const models = fallback && fallback !== primary ? [primary, fallback] : [primary];
  return firstAnswer(ask, models, hedgeMs);
}

/** The structured analysis: JSON to RESPONSE_SCHEMA, with the errors that say
 *  which setting to change when the token ceiling cuts it short. */
async function structuredAnalysis(env, systemText, userText, started, opts = {}) {
  const shape = (cfg) => {
    if (opts.schema) cfg.responseSchema = opts.schema;
    if (opts.maxTokens) cfg.maxOutputTokens = Math.min(cfg.maxOutputTokens, opts.maxTokens);
  };
  // Checked inside the attempt, so an empty or broken answer from one model
  // lets the other answer instead.
  const accept = ({ text, finish, usage }) => {
    if (!text) {
      if (finish === 'MAX_TOKENS') {
        throw new Error(
          `Vertex AI hit the token ceiling before answering (thinking used `
          + `${usage.thoughtsTokenCount ?? '?'} tokens). Raise VERTEX_MAX_OUTPUT_TOKENS `
          + 'or lower the thinking (VERTEX_THINKING_LEVEL, or VERTEX_THINKING_BUDGET on Gemini 2).'
        );
      }
      throw new Error(`Vertex AI returned no analysis (${finish || 'no candidates returned'})`);
    }
    try {
      return JSON.parse(text);
    } catch {
      // A truncated response is the usual cause, and it is fixable by config.
      throw new Error(
        finish === 'MAX_TOKENS'
          ? 'Vertex AI response was truncated mid-JSON. Raise VERTEX_MAX_OUTPUT_TOKENS.'
          : `Vertex AI returned malformed JSON (finishReason: ${finish || 'unknown'})`
      );
    }
  };
  const r = await callGemini(env, { systemText, userText, shape, accept });
  const { usage } = r;
  const parsed = r.accepted;
  return {
    model: r.model,
    promptVersion: opts.version || PROMPT_VERSION,
    json: parsed,
    text: renderAnalysis(parsed),
    promptTokens: usage.promptTokenCount ?? null,
    candidateTokens: usage.candidatesTokenCount ?? null,
    totalTokens: usage.totalTokenCount ?? null,
    latencyMs: Date.now() - started,
  };
}

/* THE QUICK COACH (v1.4.24). Five short answers (prompt_fast.js) from the
   compact facts the phone sends: the app has already worked out the books, the
   exposure, the side bets, where the mistakes are and his behaviour, so Gemini
   reads ~2,000 tokens instead of ~37,000 and writes ~450 instead of ~4,500:
   about 5 s instead of 21-29 s, and about 2 s on Flash-Lite (v1.4.25). The
   long brief (prompt.js) is kept for the record and for analyses made before. */
const QUICK = { schema: FAST_SCHEMA, version: FAST_PROMPT_VERSION, maxTokens: 4000 };

export async function analyseSession(env, { reportText, context, previousCheckpoint }) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    return mockAnalysis(model, started, context, previousCheckpoint);
  }
  return structuredAnalysis(env, FAST_PROMPT,
    'SESSION FACTS (JSON, worked out by the app; authoritative)\n' + JSON.stringify(context || {}), started, QUICK);
}

/* ------------------------------------------------------------ lifetime --- */

const LIFETIME_RULES_LONG = `

==================================================
LIFETIME REVIEW (this request)
==================================================

This request is NOT one session. It is a review of every session Ram has
recorded, given as per-session rows, lifetime totals, the app-checked lifetime
figures and his recurring mistake patterns. Fill the same output structure, but
answer across sessions:
- trends over time (is accuracy improving? which mistakes persist or have gone?),
- what drives the lifetime result: main game, side bets, mistakes or luck (use
  checked_by_app_lifetime.skill_and_luck, which covers only the rounds that
  recorded expected values, and say how many those are),
- which habit, if fixed, is worth the most.
Where a field is about "this session", answer it for the lifetime instead and
say so. Never invent per-round detail that the summary does not contain.`;

const LIFETIME_RULES = `

THIS REQUEST covers EVERY session he has recorded, not one. summary: how he is
doing overall and the trend. where_mistakes_happen: his lasting leaks. behaviour:
what the trend across sessions shows (sessions_trend: accuracy and result per
session). side_bets_advice and next_actions as usual.

real_play (when present) is what he played at REAL casinos, logged afterwards
from memory: visits (casino, hours, cash in and out, boxes, bets) and the hands
he remembered, each checked against that casino's chart. It is in that casino's
currency (Hippodrome £, MBS S$). Remembered hands are NOT a fair sample: never
turn them into an accuracy figure. practice_vs_real: compare him at the casino
with him in practice, in under 80 words: do the same mistakes carry over
(same_mistakes_as_in_practice), does he bet or play differently, how the visits
went in money and hours. Go by has_casino_visits and has_practice. If
has_casino_visits is false: "No casino visit is logged yet." If has_practice is
false, begin with "No practice to compare with yet." and then describe the
visits. Hours are optional: when a visit's hours are null, do not mention its
hours at all. real_play.looked_up_on_the_card (when present) lists the hands
he looked up on the Hippodrome card at the table: the spots he was unsure of,
not mistakes. Say which come up most and whether they are also his practice
leaks (also_a_practice_leak): those are the ones to learn by heart. Its
played_differently_from_the_card (when present) lists the spots where he told
the card what he did and did not do what it said: real mistakes at the table.
Name them in mistakes and practice_vs_real (situation, what the card said, what
he did); never turn them into an accuracy figure. next_actions: what to practise before the next
visit when real_play shows a mistake that carries over.`;

/* The lifetime answers: the quick coach's five, and practice against the casino. */
const LIFETIME_SCHEMA = {
  ...FAST_SCHEMA,
  properties: {
    ...FAST_SCHEMA.properties,
    practice_vs_real: { type: 'STRING', description: 'Under 80 words: him at real casinos against him in practice.' },
  },
  required: [...FAST_SCHEMA.required, 'practice_vs_real'],
};

/** A review of every session at once: the same five answers, across sessions. */
export async function analyseLifetime(env, { summaryText, context }) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    return mockAnalysis(model, started, context, null);
  }
  const userText = 'EVERY SESSION: ' + summaryText
    + '\n\nFACTS (JSON, worked out by the app; authoritative)\n' + JSON.stringify(context);
  return structuredAnalysis(env, FAST_PROMPT + LIFETIME_RULES, userText, started, { ...QUICK, schema: LIFETIME_SCHEMA });
}

/* ------------------------------------------ the Hippodrome card's coach --- */

/* (v1.4.50) After every round he enters on the Hippodrome card, and when he
   asks: the same five short answers as the quick coach, about that night, from
   facts src/card.js works out, and a sixth when he has said what he wants. */
export const CARD_PROMPT_VERSION = 'card-2.0';

/* card-1.1 (v1.4.51): a strategist, not a scorekeeper. card-1.0 judged each
   side bet by how it did that night ("Pairs lost £500: stop it; TriLux won
   £1,800: do not raise it") although the two cost the same, and named mistakes
   without what they cost. Now every judgement comes from what each part of his
   game costs over time at his stakes (where_the_money_goes, the engine's
   figures); the night's result is only the luck on top. */
/* card-2.0 (v1.4.83): a plan, not a report. Ram said the analysis "gives him
   nothing": it read back the app's numbers (77% of the cost, £162 of £211)
   instead of telling him what to do. Now: three lines for the next rounds
   (bets, the one play to fix, the stop point), the hands to remember and the
   stop point worked out by the app (never by the model), and a short why. */
const CARD_PROMPT = `You are the analysis on Ram's Hippodrome card. He reads you at a blackjack
table, glancing at his phone between rounds. Tell him WHAT TO DO, in plain
words. This is a plan, not a report. The game: 6 decks, dealer stands on soft
17, no hole card (a dealer blackjack takes doubles and splits), double on any
two and after a split, no surrender; side bets Pairs, TriLux and Super3.

You get FACTS worked out by the app (JSON). They are authoritative: never
recompute, contradict or invent a number. The app has already decided:
- bet_advisor: each bet's advice (Maintain, Reduce to £X, Remove, Off) and the
  session call (Keep playing, Take a break, Stop for today). FINAL.
- hand_rules: the hands he plays differently from the card, costliest first,
  each with the card's play. FINAL: never add a hand or change a play. Some
  plays look unusual because of no hole card (11 v 10 or A, 8,8 v 10 or A,
  A,A v A are Hit): never call them wrong.
- limits: his stop point (stop_if_down: how far down this session may go
  before he stops; break_at_round).

Write:
1. plan.headline: at most 10 words, the one thing for the next rounds
   (e.g. "Keep going, but take Super3 off").
2. plan.steps: exactly three short lines, each under 18 words:
   - his bets for the next rounds in £, as bet_advisor says
     (e.g. "Bets: £50 main, Pairs £10, TriLux £50, no Super3.");
   - the one play to fix, from hand_rules[0] (e.g. "A,A v 2: split, every
     time."); if hand_rules is empty: "Keep playing every hand as the card says.";
   - the stop point from limits (e.g. "Stop if this session reaches −£1,000;
     break after round 150."). If the session call is Take a break or Stop for
     today, this line says that, plainly.
3. why: at most 35 words: the main reason behind the plan (what costs him most
   over time, from where_the_money_goes, and his behaviour). Mention luck only
   when his result is far from the expected cost, in a few words. At most two
   £ figures. If rounds_left_out is not empty, end with "Check the cards of the
   round left out."
4. bet_plan: one entry per bet in bet_advisor.bets (same name): why, at most
   15 plain words.
5. session_call.why: at most 20 words.
6. your_request: if his_request is in the facts, those are his standing
   instructions: follow them in everything above, and answer them here in at
   most 50 words. Otherwise an empty string.

Never: write like a report, use percentages (none at all) or repeat numbers he
did not ask for; say a streak will continue or turn, or that a card is due; promise an
outcome; encourage a bigger bet or chasing losses; mention AI, a model or a
chatbot (you are "the analysis"); say "tonight" (say "this session"). Whole
pounds only.`;

const CARD_SCHEMA = {
  type: 'OBJECT',
  properties: {
    plan: {
      type: 'OBJECT',
      properties: {
        headline: { type: 'STRING', description: 'At most 10 words: the one thing for the next rounds.' },
        steps: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Exactly three lines: bets in £, the one play to fix, the stop point.' },
      },
      required: ['headline', 'steps'],
    },
    why: { type: 'STRING', description: 'At most 35 words: the main reason behind the plan.' },
    bet_plan: {
      type: 'ARRAY',
      description: 'One per bet in bet_advisor.bets: why the app advises what it does, in at most 15 words.',
      items: { type: 'OBJECT', properties: { bet: { type: 'STRING', enum: ['Main wager', 'Pairs', 'TriLux', 'Super3'] }, why: { type: 'STRING' } }, required: ['bet', 'why'] },
    },
    session_call: { type: 'OBJECT', properties: { why: { type: 'STRING', description: 'At most 20 words.' } }, required: ['why'] },
    your_request: { type: 'STRING', description: 'His instructions answered in at most 50 words, or an empty string.' },
  },
  required: ['plan', 'why', 'bet_plan', 'session_call', 'your_request'],
};

/** The card's coach on one night: the facts from src/card.js (with his_request
 *  when he has said what he wants). */
export async function analyseCard(env, { facts }) {
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    const n = facts.session;
    const json = {
      plan: { headline: 'Mock plan for the next rounds', steps: [
        'Bets: ' + (facts.bet_advisor ? facts.bet_advisor.bets.filter((b) => b.stake).map((b) => b.bet + ' ' + b.advice).join(', ') : 'not set') + '.',
        facts.hand_rules && facts.hand_rules.length ? facts.hand_rules[0].hand + ': ' + facts.hand_rules[0].play.toLowerCase() + '.' : 'Keep playing every hand as the card says.',
        facts.limits ? `Stop if this session reaches −£${facts.limits.stop_if_down}.` : 'Set your main bet for a stop point.'] },
      why: `Mock: ${n.rounds} rounds, ${n.hands} hands` + (n.money ? `, £${n.money.total}.` : '.')
        + ((n.rounds_left_out || []).length ? ` Left out: ${n.rounds_left_out.map((x) => x.cards).join('; ')}.` : ''),
      your_request: facts.his_request ? 'Mock answer to: ' + facts.his_request : '',
      bet_plan: (facts.bet_advisor ? facts.bet_advisor.bets : []).map((b) => ({ bet: b.bet, why: `Mock: ${b.advice} — £${b.cost_per_round} a round.` })),
      session_call: { why: 'Mock: ' + (facts.bet_advisor ? facts.bet_advisor.session_call : '') },
    };
    return { model: 'mock', promptVersion: CARD_PROMPT_VERSION, json, text: renderAnalysis(json),
      promptTokens: 0, candidateTokens: 0, totalTokens: 0, latencyMs: Date.now() - started };
  }
  const userText = 'THE SESSION AT THE HIPPODROME\n\nFACTS (JSON, worked out by the app; authoritative)\n' + JSON.stringify(facts);
  return structuredAnalysis(env, CARD_PROMPT, userText, started, { schema: CARD_SCHEMA, version: CARD_PROMPT_VERSION, maxTokens: 3000 });
}

/* ---------------------------------------------------------- follow-ups --- */

const FOLLOW_UP_RULES = `

==================================================
FOLLOW-UP QUESTION (this request)
==================================================

You already gave the analysis below for this session. Ram is now asking a
follow-up question about it. Answer that question directly:
- in plain, simple English, short sentences, at most about 120 words;
- using only the session data, the app-checked figures and your analysis;
  use the app-checked figures as given and never recompute them;
- if the data cannot answer the question, say so and say what is missing;
- follow the responsible-coaching rules above.
Answer in plain text, not JSON.`;

/** An answer to a question about an analysis already given. Plain text. */
export async function answerFollowUp(env, { reportText, context, analysis, history, question }) {
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    return { model: 'mock', text: `Mock answer to: ${question}`, totalTokens: 0, latencyMs: Date.now() - started };
  }
  const earlier = (history || []).map((h, i) => `Q${i + 1}: ${h.question}\nA${i + 1}: ${h.answer}`).join('\n\n');
  const userText = 'SESSION REPORT\n' + (reportText || '(none)')
    + '\n\nSESSION CONTEXT (JSON)\n' + JSON.stringify(context || {})
    + '\n\nYOUR ANALYSIS (JSON)\n' + JSON.stringify(analysis || {})
    + (earlier ? '\n\nEARLIER QUESTIONS AND YOUR ANSWERS\n' + earlier : '')
    + '\n\nQUESTION\n' + question;
  const shape = (cfg) => {
    delete cfg.responseSchema;
    cfg.responseMimeType = 'text/plain';
    cfg.maxOutputTokens = Math.min(cfg.maxOutputTokens, 2000);
  };
  const accept = (r) => {
    if (!r.text) throw new Error(`Vertex AI returned no answer (${r.finish || 'no candidates returned'})`);
  };
  const r = await callGemini(env, { systemText: FAST_PROMPT + FOLLOW_UP_RULES, userText, shape, accept });
  return { model: r.model, text: r.text.trim(), totalTokens: r.usage.totalTokenCount ?? null, latencyMs: Date.now() - started };
}

export function renderAnalysis(a) {
  // The card's plan (v1.4.83).
  if (a && a.plan && Array.isArray(a.plan.steps)) {
    return [a.plan.headline, ...a.plan.steps.map((x, i) => `${i + 1}. ${x}`), '', a.why || '', a.your_request ? '\n' + a.your_request : ''].join('\n').trim();
  }
  // The quick coach's five answers (v1.4.24).
  if (a && a.summary !== undefined && a.next_actions !== undefined) {
    const out = [a.summary, ''];
    if (a.where_mistakes_happen) out.push('Where you are making mistakes:', a.where_mistakes_happen, '');
    if (a.behaviour) out.push('Your behaviour:', a.behaviour, '');
    if (a.practice_vs_real) out.push('Practice against the casino:', a.practice_vs_real, '');
    if (Array.isArray(a.side_bets_advice) && a.side_bets_advice.length) {
      out.push('Can you raise your side bets?');
      a.side_bets_advice.forEach((x) => out.push(`${x.product}: ${x.advice}. ${x.reason}`));
      out.push('');
    }
    if (Array.isArray(a.next_actions) && a.next_actions.length) {
      out.push('Next time:'); a.next_actions.forEach((x) => out.push('- ' + x));
    }
    return out.join('\n').trim();
  }
  const lines = ['SESSION ASSESSMENT', ''];
  if (a.session_assessment) lines.push(a.session_assessment, '');
  if (a.strategy) lines.push('Strategy:', a.strategy, '');
  if (a.mistakes) lines.push('Mistakes:', a.mistakes, '');
  if (a.where_mistakes_happen) lines.push('Where you are making mistakes:', a.where_mistakes_happen, '');
  if (Array.isArray(a.side_bets_advice) && a.side_bets_advice.length) {
    lines.push('Can you raise your side bets?');
    a.side_bets_advice.forEach((x) => lines.push(`${x.product}: ${x.advice}. ${x.reason}`));
    lines.push('');
  }
  if (a.financial) lines.push('Financial:', a.financial, '');
  if (a.risk) lines.push('Risk:', a.risk, '');
  if (a.latest_segment) lines.push('Latest segment:', a.latest_segment, '');
  if (a.next_focus) lines.push('Next focus:', a.next_focus);
  return lines.join('\n').trim();
}

function mockAnalysis(model, started, context, previousCheckpoint) {
  const f = (context && (context.figures || context.checkedFigures)) || {};
  const json = {
    summary: 'Mock analysis: the session data arrived and the quick coach answered.',
    where_mistakes_happen: (f.leaks || []).length ? 'Mock: ' + f.leaks.map((x) => x.situation).join(', ') : 'Mock: no mistakes recorded.',
    behaviour: context && context.behaviour ? 'Mock: ' + context.behaviour.rounds + ' rounds measured.' : 'Mock: nothing measured.',
    side_bets_advice: ['pairs', 'trilux', 'super'].map((p) => f.side_bets && f.side_bets[p]).filter((x) => x && x.bets)
      .map((x) => ({ product: x.label, advice: 'Do not raise', reason: 'Mock: ' + (x.verdict || '') })),
    next_actions: ['Mock: disable MOCK_LLM for a real analysis.'],
  };
  if (context && 'real_play' in context) {
    json.practice_vs_real = context.real_play
      ? 'Mock: ' + context.real_play.visits + ' casino visits, ' + context.real_play.remembered_hands + ' remembered hands.'
      : 'Mock: no casino visit logged yet.';
  }
  return {
    model: 'mock', promptVersion: FAST_PROMPT_VERSION, json, text: renderAnalysis(json),
    promptTokens: 0, candidateTokens: 0, totalTokens: 0, latencyMs: Date.now() - started,
    hadPreviousCheckpoint: Boolean(previousCheckpoint),
  };
}
