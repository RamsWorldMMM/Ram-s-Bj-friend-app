/* The Gemini request: the right model, endpoint and settings for its family.
 *
 * gemini-2.5-flash was retired on 20 Oct 2026, and "Analyse with Gemini"
 * pointed at it. Its replacement, gemini-3.8-flash, is served on Google's
 * GLOBAL endpoint (no region in the host name) and takes a thinking LEVEL
 * where 2.5 took a token budget. These check the request is built for each
 * family, and that a Gemini 2 model still gets what it was given before.
 */
import { DEFAULT_MODEL, FALLBACK_MODEL, vertexEndpoint, generationConfigFor, analyseSession, answerFollowUp, firstAnswer } from '../src/vertex.js';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};

console.log('\nGEMINI REQUEST — model, endpoint, settings');

ok('the default model is no longer the retired gemini-2.5-flash', DEFAULT_MODEL === 'gemini-3.5-flash-lite', DEFAULT_MODEL);
ok('…with gemini-3.8-flash as the backup', FALLBACK_MODEL === 'gemini-3.8-flash', FALLBACK_MODEL);

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const v = (k) => (toml.match(new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm')) || [])[1];
ok('the deployed setting names the same model', v('VERTEX_MODEL') === DEFAULT_MODEL, String(v('VERTEX_MODEL')));
ok('…and the same backup, asked after 5 s', v('VERTEX_FALLBACK_MODEL') === FALLBACK_MODEL && v('VERTEX_HEDGE_MS') === '5000',
  `${v('VERTEX_FALLBACK_MODEL')} ${v('VERTEX_HEDGE_MS')}`);
ok('…on the global endpoint', v('VERTEX_LOCATION') === 'global', String(v('VERTEX_LOCATION')));
ok('…thinking at a level Gemini 3 accepts', ['LOW', 'MEDIUM', 'HIGH'].includes(v('VERTEX_THINKING_LEVEL')), String(v('VERTEX_THINKING_LEVEL')));

ok('global endpoint: no region in the host',
  vertexEndpoint('p1', 'global', 'gemini-3.8-flash')
    === 'https://aiplatform.googleapis.com/v1/projects/p1/locations/global/publishers/google/models/gemini-3.8-flash:generateContent');
ok('a region keeps its own host, as before',
  vertexEndpoint('p1', 'us-central1', 'gemini-2.5-flash')
    === 'https://us-central1-aiplatform.googleapis.com/v1/projects/p1/locations/us-central1/publishers/google/models/gemini-2.5-flash:generateContent');

const env = { VERTEX_MAX_OUTPUT_TOKENS: '32000', VERTEX_THINKING_LEVEL: 'LOW', VERTEX_THINKING_BUDGET: '4096' };
const g3 = generationConfigFor('gemini-3.8-flash', env);
ok('Gemini 3: a thinking level, not a token budget', g3.thinkingConfig.thinkingLevel === 'LOW' && !('thinkingBudget' in g3.thinkingConfig), JSON.stringify(g3.thinkingConfig));
ok('Gemini 3: temperature left at Google\'s default', !('temperature' in g3), String(g3.temperature));
ok('Gemini 3: JSON to the schema, with the output ceiling', g3.responseMimeType === 'application/json' && !!g3.responseSchema && g3.maxOutputTokens === 32000);
ok('a lower-case level is sent as Google spells it', generationConfigFor('gemini-3.8-flash', { VERTEX_THINKING_LEVEL: 'medium' }).thinkingConfig.thinkingLevel === 'MEDIUM');
ok('no level set: LOW', generationConfigFor('gemini-3.8-flash', {}).thinkingConfig.thinkingLevel === 'LOW');

const g2 = generationConfigFor('gemini-2.5-flash', env);
ok('Gemini 2 (if set back): the token budget and 0.2, as before', g2.thinkingConfig.thinkingBudget === 4096 && g2.temperature === 0.2
  && !('thinkingLevel' in g2.thinkingConfig), JSON.stringify(g2));

// The whole call, with fetch and Google's sign-in stubbed: what goes out.
{
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), init });
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 });
    return new Response(JSON.stringify({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ thoughtSignature: 'x' }, { text: '{"summary":"ok"}' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
    }), { status: 200 });
  };
  // A throwaway key, made here: only its shape matters to the signing step.
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64');
  const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  let out = null, err = null;
  try {
    out = await analyseSession({
      GCP_PROJECT_ID: 'p1', VERTEX_LOCATION: v('VERTEX_LOCATION'), VERTEX_MODEL: v('VERTEX_MODEL'),
      VERTEX_MAX_OUTPUT_TOKENS: v('VERTEX_MAX_OUTPUT_TOKENS'), VERTEX_THINKING_LEVEL: v('VERTEX_THINKING_LEVEL'),
      GCP_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'sa@p1.iam.gserviceaccount.com', private_key: pem, token_uri: 'https://oauth2.googleapis.com/token' }),
    }, { reportText: 'Rounds: 1', context: {}, previousCheckpoint: null });
  } catch (e) { err = e; }
  const calls = sent.filter((s) => s.url.includes('generateContent'));
  const call = calls[0];
  const body = call ? JSON.parse(call.init.body) : null;
  ok('the call goes to gemini-3.5-flash-lite on the global endpoint', !!call && call.url.startsWith('https://aiplatform.googleapis.com/') && call.url.includes('/models/gemini-3.5-flash-lite:'), call ? call.url : String(err));
  ok('…with the Gemini 3 settings', body && body.generationConfig.thinkingConfig.thinkingLevel === 'LOW' && !('temperature' in body.generationConfig), body ? JSON.stringify(body.generationConfig.thinkingConfig) : '');
  ok('…and the quick coach\'s schema and ceiling', body && !!body.generationConfig.responseSchema.properties.side_bets_advice && body.generationConfig.maxOutputTokens === 4000, body ? JSON.stringify(body.generationConfig).slice(0, 120) : '');
  ok('a reply with a thought-signature part still parses', out && out.json && out.json.summary === 'ok' && out.model === 'gemini-3.5-flash-lite', String(err || JSON.stringify(out && out.json)));
  ok('a quick answer: the backup is never asked', calls.length === 1, String(calls.length));
}

console.log('\nTHE BACKUP — a slow, failed or broken answer');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reply = (text) => new Response(JSON.stringify({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  }), { status: 200 });
  /* fetch stubbed per model: each behaviour is (signal) => Promise<Response>. */
  const run = async (behaviour, extraEnv = {}, fn = 'session') => {
    const sent = [];
    const aborted = [];
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 });
      const model = u.match(/models\/([^:]+):/)[1];
      sent.push({ model, at: Date.now() });
      init.signal && init.signal.addEventListener('abort', () => aborted.push(model));
      return behaviour[model](init.signal);
    };
    const env = { GCP_PROJECT_ID: 'p1', VERTEX_LOCATION: 'global', VERTEX_MODEL: 'gemini-3.5-flash-lite',
      VERTEX_FALLBACK_MODEL: 'gemini-3.8-flash', VERTEX_HEDGE_MS: '80',
      GCP_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: 'authorized_user', client_id: 'c', client_secret: 's', refresh_token: 'r' }),
      ...extraEnv };
    const t0 = Date.now();
    let out = null, err = null;
    try {
      out = fn === 'session'
        ? await analyseSession(env, { reportText: 'Rounds: 1', context: {}, previousCheckpoint: null })
        : await answerFollowUp(env, { reportText: 'Rounds: 1', context: {}, analysis: {}, history: [], question: 'Why?' });
    } catch (e) { err = e; }
    await sleep(20);
    return { out, err, sent, aborted, ms: Date.now() - t0 };
  };
  // Waits until aborted, like a request stuck in Google's queue.
  const stuck = (signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));

  let r = await run({ 'gemini-3.5-flash-lite': stuck, 'gemini-3.8-flash': async () => reply('{"summary":"from the backup"}') });
  ok('first stuck: the backup is asked after the wait…', r.sent.length === 2 && r.sent[1].model === 'gemini-3.8-flash' && r.sent[1].at - r.sent[0].at >= 70, JSON.stringify(r.sent));
  ok('…its answer is used, and the model that gave it recorded', r.out && r.out.json.summary === 'from the backup' && r.out.model === 'gemini-3.8-flash', String(r.err || JSON.stringify(r.out)));
  ok('…and the stuck request is cancelled', r.aborted.includes('gemini-3.5-flash-lite') && !r.aborted.includes('gemini-3.8-flash'), JSON.stringify(r.aborted));

  r = await run({ 'gemini-3.5-flash-lite': async () => { await sleep(150); return reply('{"summary":"first, late"}'); },
                  'gemini-3.8-flash': stuck });
  ok('first slow but answers before the backup: its answer is used', r.out && r.out.json.summary === 'first, late' && r.out.model === 'gemini-3.5-flash-lite', String(r.err || JSON.stringify(r.out)));
  ok('…and the backup still waiting is cancelled', r.sent.length === 2 && r.aborted.includes('gemini-3.8-flash'), JSON.stringify(r));

  r = await run({ 'gemini-3.5-flash-lite': async () => new Response('{"error":"overloaded"}', { status: 503 }),
                  'gemini-3.8-flash': async () => reply('{"summary":"backup after an error"}') });
  ok('first fails: the backup is asked at once, not after the wait', r.out && r.out.json.summary === 'backup after an error' && r.sent[1].at - r.sent[0].at < 70, String(r.err || JSON.stringify(r.sent)));

  r = await run({ 'gemini-3.5-flash-lite': async () => reply('{"summary": "cut off'),
                  'gemini-3.8-flash': async () => reply('{"summary":"whole"}') });
  ok('first answers with broken JSON: the backup\'s answer is used', r.out && r.out.json.summary === 'whole', String(r.err || JSON.stringify(r.out)));

  r = await run({ 'gemini-3.5-flash-lite': async () => new Response('no', { status: 404 }),
                  'gemini-3.8-flash': async () => new Response('busy', { status: 429 }) });
  ok('both fail: one error naming both', r.err && /404/.test(r.err.message) && /then gemini-3\.8-flash/.test(r.err.message) && /429/.test(r.err.message), String(r.err && r.err.message));

  r = await run({ 'gemini-3.5-flash-lite': async () => new Response('no', { status: 500 }) }, { VERTEX_FALLBACK_MODEL: '' });
  ok('backup turned off (""): one request, its error', r.sent.length === 1 && r.err && /500/.test(r.err.message), JSON.stringify(r.sent));

  r = await run({ 'gemini-3.5-flash-lite': stuck, 'gemini-3.8-flash': async () => reply('Because the chart says so.') }, {}, 'followup');
  ok('follow-up questions use the backup too', r.out && r.out.text === 'Because the chart says so.' && r.out.model === 'gemini-3.8-flash', String(r.err || JSON.stringify(r.out)));

  // firstAnswer alone: three in a row, the last one wins.
  const order = [];
  const got = await firstAnswer((m, signal) => { order.push(m); return m === 'c' ? Promise.resolve('c answered') : stuck(signal); }, ['a', 'b', 'c'], 20);
  ok('firstAnswer: each next one after the wait, until one answers', got === 'c answered' && order.join() === 'a,b,c', order.join());
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
