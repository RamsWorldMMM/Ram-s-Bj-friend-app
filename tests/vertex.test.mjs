/* The Gemini request: the right model, endpoint and settings for its family.
 *
 * gemini-2.5-flash was retired on 20 Oct 2026, and "Analyse with Gemini"
 * pointed at it. Its replacement, gemini-3.8-flash, is served on Google's
 * GLOBAL endpoint (no region in the host name) and takes a thinking LEVEL
 * where 2.5 took a token budget. These check the request is built for each
 * family, and that a Gemini 2 model still gets what it was given before.
 */
import { DEFAULT_MODEL, vertexEndpoint, generationConfigFor, analyseSession } from '../src/vertex.js';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name.padEnd(66)} ${cond ? '' : extra}`);
  cond ? pass++ : fail++;
};

console.log('\nGEMINI REQUEST — model, endpoint, settings');

ok('the default model is no longer the retired gemini-2.5-flash', DEFAULT_MODEL === 'gemini-3.8-flash', DEFAULT_MODEL);

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const v = (k) => (toml.match(new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm')) || [])[1];
ok('the deployed setting names the same model', v('VERTEX_MODEL') === DEFAULT_MODEL, String(v('VERTEX_MODEL')));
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
  const call = sent.find((s) => s.url.includes('generateContent'));
  const body = call ? JSON.parse(call.init.body) : null;
  ok('the call goes to gemini-3.8-flash on the global endpoint', !!call && call.url.startsWith('https://aiplatform.googleapis.com/') && call.url.includes('/models/gemini-3.8-flash:'), call ? call.url : String(err));
  ok('…with the Gemini 3 settings', body && body.generationConfig.thinkingConfig.thinkingLevel === 'LOW' && !('temperature' in body.generationConfig), body ? JSON.stringify(body.generationConfig.thinkingConfig) : '');
  ok('a reply with a thought-signature part still parses', out && out.json && out.json.summary === 'ok' && out.model === 'gemini-3.8-flash', String(err || JSON.stringify(out && out.json)));
}

console.log(`\n${fail ? '✗ FAILURES' : '✓ ALL PASS'} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
