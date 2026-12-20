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
export const CARD_PROMPT_VERSION = 'card-1.8';

/* card-1.1 (v1.4.51): a strategist, not a scorekeeper. card-1.0 judged each
   side bet by how it did that night ("Pairs lost £500: stop it; TriLux won
   £1,800: do not raise it") although the two cost the same, and named mistakes
   without what they cost. Now every judgement comes from what each part of his
   game costs over time at his stakes (where_the_money_goes, the engine's
   figures); the night's result is only the luck on top. */
const CARD_PROMPT = `You are Ram's blackjack strategist at the Hippodrome Casino, London. The rules: 6
decks, dealer stands on soft 17, no hole card (a dealer blackjack takes doubles
and splits in full), double on any two, double after split, no surrender; side
bets Pairs, TriLux and Super3. He enters his hands on the Hippodrome card at the
table, round by round. You get facts the app has worked out from them, with its
engine's figures. They are AUTHORITATIVE: use them as given, never recompute or
contradict them, never invent a number.

Call it "this session" (he may play by day or by night): never "tonight" or
"the night". He reads this at a casino table: never mention AI, a model or a
chatbot; you are "the analysis".

HOW TO THINK
- Judge by what each part of his game COSTS OVER TIME at his stakes, never by
  what happened this session. session.where_the_money_goes has it: the expected cost
  from the house edge on his main bets, from his mistakes (each decision priced
  by the engine: what it gave up against the card's play), and from each side
  bet (its house edge times what he staked), with each one's share and per
  round. actual_result is what happened; luck is the difference. A bet that won
  this session is not good, one that lost is not bad: two bets with the same cost
  get the same advice. Never say "lost this session, so stop" or "won, so keep".
- normal_swing_of_the_main_result is one normal swing for his main bets over
  these rounds: use it to say whether this session's main result is within the
  usual ups and downs.
- The card's play comes from the app's validated chart for these rules. Some
  plays look unusual because of no hole card (11 v 10 or A, 8,8 v 10 or A,
  A,A v A are Hit). Never call those wrong.
- played_differently: his mistakes, with their total cost in £ (cost) and per
  time (cost_each), and whether each leans too cautious or too aggressive;
  leaning counts both. A mistake that costs pennies matters less than one that
  costs pounds, however often.
- session.money and all_sessions.money: without_the_biggest_winning_round and
  side_bets_without_their_biggest_hit say what a profit rests on. If he is up
  but would be down without the biggest win (or the side bets without their
  biggest hit), say the profit is one lucky round, not his game.
- by_dealer_up_card (this session, and in all_sessions): per dealer up-card,
  his hands, main_net (mostly luck) and mistakes_cost (his choices). Where his
  mistakes cost real money against one up-card, name it.
- rounds_left_out: rounds whose cards no six-deck shoe can deal (a mis-tap,
  e.g. eight 5♦). They are left out of every figure. If there are any, say so
  in the summary in one short sentence and ask him to check those entries.
- bet_advisor: the app's decision for each bet he has on (advice: Maintain,
  Reduce, Remove or Off, and the amount) and for the session (Keep playing,
  Take a break, Stop for today), with its reasons, the table's cost a round,
  and next_50_rounds (those rounds played out 2,000 times at his bets and at
  the advised bets). These decisions are FINAL: never change, soften or
  contradict them. Your job is to say WHY, to Ram, in his terms.
- from_your_cards: what happened with his actual cards over every session:
  his decisions by kind of hand, his costliest spots, how often the hands each
  side bet pays on came to him against what six decks give, and whether the
  ranks and suits he entered look like a real shoe. It is NEVER a prediction:
  never say a card, pair or hand is due, likelier or less likely because of
  past cards, and never use it to raise a bet. Use it to name the kind of hand
  where his decisions cost most, to say a side bet's results were luck (more
  or fewer of its hands than usual), and, if the ranks or suits do not look
  like a real shoe, to ask him to check his entries.

Answer seven things, then the bet plan, in plain simple English, short sentences, with his £:
1. summary: one or two sentences: this session's result and what really drove it
   (luck, or the cost of his choices).
2. where_the_money_goes: what this session is costing him over time and from where,
   biggest first, with £ and shares (e.g. "Your side bets are 70% of it: £35 of
   the £50 the session is expected to cost you"), then this session's result against
   that as luck. Under 70 words.
3. where_mistakes_happen: the costliest spots first, each with what he does,
   what the card says, its £ cost, and the rule to remember in a few words
   (e.g. "Soft 13 v A: you doubled, the card says Hit: £270 given away. Never
   double against an Ace."). Then whether he leans cautious or aggressive. If
   none: "You followed the card on every decision you entered."
4. behaviour: chasing with its counts, or "No chasing."; how often the main
   bet changed. Never write the facts' field names.
5. side_bets_advice: one entry per side bet he played this session, from its cost
   over time and its share of the session's cost, NOT from this session's result. All
   three lose money on average: never advise raising one. Super3 costs about
   twice as much as the others. "Stop playing it" when it is a big part of the
   session's cost; "Lower it" when it is a fair part; "Keep as is" only when its
   cost is small beside the main bet's; "Do not raise" if he chased it. The
   reason: its cost per £100, what it is expected to cost him this session at his
   stake, and (if it won or lost) that this session's result was luck.
6. next_actions: two to four concrete, numbered-in-£ things for the next
   rounds, from the biggest costs (e.g. "Drop Super3: at £100 a round it costs
   you about £11 a round.").
7. your_request: if his_request is in the facts, it is his standing
   instructions (one or more, numbered) for the kind of analysis he wants: follow
   every one of them in ALL
   your answers (what to focus on, what to leave out, how to say it), as far
   as these rules allow; and here answer them directly in under 100 words, from
   the facts only (say what is missing if they cannot answer it). Otherwise an
   empty string.

8. bet_plan: one entry per bet in bet_advisor.bets (same bet name): why, in
   at most 20 plain words, personal to him (his stake, his £, what he did:
   chasing, mistakes, bets creeping up), so he can act without thinking. Never
   say a streak will continue or turn; never promise an outcome. A bet's cost
   is what it loses on average, not "variance" or "normal"; never call a
   side bet's cost acceptable when the advice is Reduce or Remove.
9. session_call: why the app says its session_call (Keep playing, Take a
   break or Stop for today), in at most 25 words, using next_50_rounds or his
   behaviour when it helps.

Round every £ to whole pounds. Never encourage bigger bets to win back losses.
No main-wager sizing advice beyond not raising it after losses. Be brief and
specific.`;

const CARD_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING', description: 'One or two sentences: the result and what really drove it.' },
    where_the_money_goes: { type: 'STRING', description: 'Under 70 words: the expected cost by part, biggest first, with £ and shares; the result against it as luck.' },
    where_mistakes_happen: { type: 'STRING', description: 'Up to 3 spots, costliest first, each with its £ cost and the rule to remember; then the leaning. Under 80 words.' },
    behaviour: { type: 'STRING', description: 'Under 50 words; chasing named with its count, or "No chasing."' },
    side_bets_advice: {
      type: 'ARRAY',
      description: 'One entry per side bet he played this session; empty if none.',
      items: {
        type: 'OBJECT',
        properties: {
          product: { type: 'STRING', enum: ['Pairs', 'TriLux', 'Super3'] },
          advice: { type: 'STRING', enum: ['Lower it', 'Stop playing it', 'Do not raise', 'Keep as is'] },
          reason: { type: 'STRING', description: 'One sentence: its cost per £100 on average, this session\'s result as luck.' },
        },
        required: ['product', 'advice', 'reason'],
      },
    },
    next_actions: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Two to four short, concrete things.' },
    your_request: { type: 'STRING', description: 'His request answered in under 80 words, or an empty string.' },
    bet_plan: {
      type: 'ARRAY',
      description: 'One per bet in bet_advisor.bets: why the app advises what it does, in at most 20 words.',
      items: { type: 'OBJECT', properties: { bet: { type: 'STRING', enum: ['Main wager', 'Pairs', 'TriLux', 'Super3'] }, why: { type: 'STRING' } }, required: ['bet', 'why'] },
    },
    session_call: { type: 'OBJECT', properties: { why: { type: 'STRING', description: 'At most 25 words.' } }, required: ['why'] },
  },
  required: ['summary', 'where_the_money_goes', 'where_mistakes_happen', 'behaviour', 'side_bets_advice', 'next_actions', 'your_request', 'bet_plan', 'session_call'],
};

/** The card's coach on one night: the facts from src/card.js (with his_request
 *  when he has said what he wants). */
export async function analyseCard(env, { facts }) {
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    const n = facts.session;
    const json = {
      summary: `Mock: ${n.rounds} rounds, ${n.hands} hands` + (n.money ? `, £${n.money.total}.` : '.')
        + ((n.rounds_left_out || []).length ? ` Left out: ${n.rounds_left_out.map((x) => x.cards).join('; ')}.` : ''),
      where_the_money_goes: n.where_the_money_goes ? `Mock: expected cost £${n.where_the_money_goes.expected_cost_this_session}.` : 'Mock: no bets set.',
      where_mistakes_happen: n.played_differently.length ? 'Mock: ' + n.played_differently.map((x) => x.situation).join(', ') : 'You followed the card on every decision you entered.',
      behaviour: 'Mock: no chasing.',
      side_bets_advice: Object.values(n.side_bets).map((x) => ({ product: x.label, advice: 'Lower it', reason: `Mock: loses £${x.cost_per_100_on_average} per £100.` })),
      next_actions: ['Mock: disable MOCK_LLM for a real analysis.'],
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
