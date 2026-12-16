// Gemini on Vertex AI, called directly from a Cloudflare Worker.
//
// Vertex needs a Google OAuth2 access token. There is no googleapis SDK that
// runs on Workers, so we mint a service-account JWT with Web Crypto and
// exchange it ourselves. Tokens are cached in the isolate until they expire.

import { SYSTEM_PROMPT, RESPONSE_SCHEMA, PROMPT_VERSION } from './prompt.js';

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
   20 Oct 2026 (Google's Gemini model lifecycle page); gemini-3.8-flash is listed
   as its replacement and is supported until at least 2 Sep 2027. */
export const DEFAULT_MODEL = 'gemini-3.8-flash';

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

/** One generateContent call: the model, endpoint and Google sign-in shared by
 *  every use here. Returns the raw reply, its text and token counts. */
async function callGemini(env, { systemText, userText, generationConfig }) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
  const project = env.GCP_PROJECT_ID;
  const location = env.VERTEX_LOCATION || 'global';
  if (!project || project.startsWith('REPLACE_WITH')) {
    throw new Error('GCP_PROJECT_ID is not configured');
  }
  const token = await getAccessToken(env);
  const res = await fetch(vertexEndpoint(project, location, model), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig,
    }),
  });
  if (!res.ok) {
    throw new Error(`Vertex AI request failed (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  const candidate = data.candidates?.[0];
  return {
    model,
    finish: candidate?.finishReason,
    // Thought-signature parts carry no text; join() treats them as empty.
    text: candidate?.content?.parts?.map((p) => p.text).join('') ?? '',
    usage: data.usageMetadata || {},
  };
}

/** The structured analysis: JSON to RESPONSE_SCHEMA, with the errors that say
 *  which setting to change when the token ceiling cuts it short. */
async function structuredAnalysis(env, systemText, userText, started) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
  const r = await callGemini(env, { systemText, userText, generationConfig: generationConfigFor(model, env) });
  const { text, finish, usage } = r;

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

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    // A truncated response is the usual cause, and it is fixable by config.
    throw new Error(
      finish === 'MAX_TOKENS'
        ? 'Vertex AI response was truncated mid-JSON. Raise VERTEX_MAX_OUTPUT_TOKENS.'
        : `Vertex AI returned malformed JSON (finishReason: ${finish || 'unknown'})`
    );
  }
  return {
    model: r.model,
    promptVersion: PROMPT_VERSION,
    json: parsed,
    text: renderAnalysis(parsed),
    promptTokens: usage.promptTokenCount ?? null,
    candidateTokens: usage.candidatesTokenCount ?? null,
    totalTokens: usage.totalTokenCount ?? null,
    latencyMs: Date.now() - started,
  };
}

export async function analyseSession(env, { reportText, context, previousCheckpoint }) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    return mockAnalysis(model, started, context, previousCheckpoint);
  }
  return structuredAnalysis(env, SYSTEM_PROMPT,
    buildUserPrompt({ reportText, context, previousCheckpoint }), started);
}

/* ------------------------------------------------------------ lifetime --- */

const LIFETIME_RULES = `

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

/** A review of every session at once: the same output as a session analysis. */
export async function analyseLifetime(env, { summaryText, context }) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
  const started = Date.now();
  if (env.MOCK_LLM === '1' || env.MOCK_LLM === 'true') {
    return mockAnalysis(model, started, context, null);
  }
  const userText = 'LIFETIME SUMMARY\n' + summaryText
    + '\n\nLIFETIME CONTEXT (JSON, computed by the app; authoritative)\n' + JSON.stringify(context);
  return structuredAnalysis(env, SYSTEM_PROMPT + LIFETIME_RULES, userText, started);
}

/* ---------------------------------------------------------- follow-ups --- */

const FOLLOW_UP_RULES = `

==================================================
FOLLOW-UP QUESTION (this request)
==================================================

You already wrote the analysis given below for this session. Ram is now asking
a follow-up question about it. Answer that question directly:
- in plain, simple English, short sentences, at most about 200 words;
- using only the session data, the app-checked figures and your analysis;
  use the app-checked figures as given and never recompute them;
- if the data cannot answer the question, say so and say what is missing;
- follow the responsible-coaching rules above.
Answer in plain text, not JSON.`;

/** An answer to a question about an analysis already given. Plain text. */
export async function answerFollowUp(env, { reportText, context, analysis, history, question }) {
  const model = env.VERTEX_MODEL || DEFAULT_MODEL;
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
  const cfg = generationConfigFor(model, env);
  delete cfg.responseSchema;
  cfg.responseMimeType = 'text/plain';
  cfg.maxOutputTokens = Math.min(cfg.maxOutputTokens, 8000);
  const r = await callGemini(env, { systemText: SYSTEM_PROMPT + FOLLOW_UP_RULES, userText, generationConfig: cfg });
  if (!r.text) throw new Error(`Vertex AI returned no answer (${r.finish || 'no candidates returned'})`);
  return { model: r.model, text: r.text.trim(), totalTokens: r.usage.totalTokenCount ?? null, latencyMs: Date.now() - started };
}

export function renderAnalysis(a) {
  const lines = ['SESSION ASSESSMENT', ''];
  if (a.session_assessment) lines.push(a.session_assessment, '');
  if (a.strategy) lines.push('Strategy:', a.strategy, '');
  if (a.mistakes) lines.push('Mistakes:', a.mistakes, '');
  if (a.financial) lines.push('Financial:', a.financial, '');
  if (a.risk) lines.push('Risk:', a.risk, '');
  if (a.latest_segment) lines.push('Latest segment:', a.latest_segment, '');
  if (a.next_focus) lines.push('Next focus:', a.next_focus);
  return lines.join('\n').trim();
}

function mockAnalysis(model, started, context, previousCheckpoint) {
  const s = context?.summary ?? {};
  const json = {
    session_assessment:
      `Mock analysis of ${s.rounds ?? 0} round(s). MOCK_LLM is enabled, so no Vertex AI `
      + 'call was made; this proves the capture → store → analyse → persist pipeline.',
    strategy: `Placeholder strategy commentary. Accuracy as supplied: ${s.accuracy ?? '—'}.`,
    mistakes: `Placeholder mistake commentary. ${s.mistakes ?? 0} recorded.`,
    financial: `Placeholder financial commentary. Main P/L ${s.mainPL ?? 0}, side P/L ${s.sidePL ?? 0}.`,
    risk: `Placeholder risk commentary. True maximum drawdown ${s.maxDrawdown ?? 0}.`,
    latest_segment: previousCheckpoint
      ? `Previous checkpoint had ${previousCheckpoint.rounds} rounds; this one has ${s.rounds}.`
      : '',
    next_focus: 'Disable MOCK_LLM and configure Vertex credentials for real analysis.',
    accuracy_display: s.accuracy ?? '—',
    financial_reconciliation: 'insufficient_data',
    mistake_breakdown: (context?.mistakes ?? []).slice(0, 3).map((m, i) => ({
      reference: `Round ${m.round}, Box ${m.box} — ${m.label} vs ${m.dealer}`,
      strategy_result: 'Incorrect',
      behavioural_cause: 'Unknown',
      note: `Placeholder entry ${i + 1}; cause unconfirmed.`,
    })),
    data_integrity_flags: [],
  };
  return {
    model: `${model} (mock)`,
    promptVersion: PROMPT_VERSION,
    json,
    text: renderAnalysis(json),
    promptTokens: null,
    candidateTokens: null,
    totalTokens: null,
    latencyMs: Date.now() - started,
  };
}
