// Local dev API server for the SPN/managed-identity model path.
//
// Run with:  npm run dev:api
//
// Holds no secrets. Authentication to Azure OpenAI uses an Azure AD token from
// the managed identity (or your `az login` session locally) - see credential.js.
//
// Dependency-free HTTP layer (node:http) so `handleChat` lifts cleanly into an
// Azure Function later.

import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { getToken, getModelToken, getModelEndpoint, getSecret, KEY_VAULT_URI, SECRET_NAMES } from './credential.js';
import { invokeAgent, streamAgent, QISTUDIO_CONFIG } from './qistudio.js';
import { buildPromptFromUpload } from './extract.js';
import { openDb } from './db.js';
import { createAuth } from './auth.js';
import { createRoutes } from './routes.js';

const PORT = Number(process.env.PORT ?? 5174);

// Endpoint normally comes from the vault secret "llm-openai-endpoint". This env
// var is an override for local work; the vault wins when it is unset.
const OPENAI_HOST_OVERRIDE = (process.env.AZURE_OPENAI_ENDPOINT ?? '').replace(/\/$/, '');
const API_VERSION = process.env.AZURE_OPENAI_API_VERSION ?? '2025-01-01-preview';
const COGNITIVE_SCOPE = 'https://cognitiveservices.azure.com/.default';

// 'spn' (default) follows GEP guidance: managed identity opens the vault, and
// the SPN credentials from the vault authenticate to the model.
// 'managed-identity' calls the model with the MI directly, which only works if
// the identity has been granted Foundry/OpenAI User on the resource.
const MODEL_AUTH = process.env.AZURE_MODEL_AUTH ?? 'spn';

async function resolveHost() {
  if (OPENAI_HOST_OVERRIDE) return OPENAI_HOST_OVERRIDE;
  return (await getModelEndpoint()).replace(/\/$/, '');
}

// Named deployments, so callers ask for a tier rather than pasting a URL.
const DEPLOYMENTS = {
  full: process.env.AZURE_OPENAI_DEPLOYMENT_FULL ?? 'gpt-4o-rfp-response-accelerator',
  mini: process.env.AZURE_OPENAI_DEPLOYMENT_MINI ?? 'gpt-4o-mini-rfp-response-accelerator',
};
const DEFAULT_MODEL = 'full';

// Optional: set only if the resource has AAD auth disabled and requires a key.
// The key itself still lives in Key Vault, never in a file.
const OPENAI_KEY_SECRET_NAME = process.env.AZURE_OPENAI_KEY_SECRET_NAME ?? '';

// Mock mode: return canned completions instead of calling Azure, so UI work
// needs no Azure credential at all. Opt-in via MOCK_MODEL=1 in .env.local, and
// refused outside development so it cannot be switched on in a deployment.
const MOCK_MODEL =
  /^(1|true|yes)$/i.test(process.env.MOCK_MODEL ?? '') && process.env.NODE_ENV !== 'production';

/**
 * A canned response in the exact shape Azure OpenAI returns, so client code
 * cannot tell the difference. Echoes the last user message so it is obvious
 * which request produced which reply while clicking through the UI.
 */
function mockCompletion({ messages, deployment }) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const preview = lastUser.replace(/\s+/g, ' ').trim().slice(0, 180);

  const text =
    `[MOCK RESPONSE - no model was called]\n\n` +
    `Deployment: ${deployment}\n` +
    `Prompt received (${lastUser.length} chars): "${preview}${lastUser.length > 180 ? '…' : ''}"\n\n` +
    `Set MOCK_MODEL=0 in .env.local and authenticate to get real completions.`;

  // Rough token estimate; enough for the UI to render a usage figure.
  const promptTokens = Math.ceil(messages.reduce((n, m) => n + (m.content?.length ?? 0), 0) / 4);
  const completionTokens = Math.ceil(text.length / 4);

  return {
    id: `chatcmpl-mock-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: deployment,
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}

function deploymentUrl(host, deployment) {
  return `${host}/openai/deployments/${deployment}/chat/completions?api-version=${API_VERSION}`;
}

/**
 * Auth headers for the model call. Default is the SPN read from Key Vault.
 */
async function getAuthHeaders() {
  if (OPENAI_KEY_SECRET_NAME) {
    return { 'api-key': await getSecret(OPENAI_KEY_SECRET_NAME) };
  }
  if (MODEL_AUTH === 'managed-identity') {
    return { Authorization: `Bearer ${await getToken(COGNITIVE_SCOPE)}` };
  }
  return { Authorization: `Bearer ${await getModelToken(COGNITIVE_SCOPE)}` };
}

// --- HTTP helpers ------------------------------------------------------------

// Base64-encoded uploads make bodies large; cap them so a runaway request
// cannot exhaust memory.
const MAX_BODY_BYTES = 60 * 1024 * 1024;

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error(`Request body exceeds ${MAX_BODY_BYTES / 1024 / 1024}MB.`), { status: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  return JSON.parse(raw);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

// --- Routes ------------------------------------------------------------------

/**
 * POST /api/chat
 * Body: { messages: [{role, content}], model?: 'full'|'mini',
 *         temperature?, maxTokens?, stream? }
 */
async function handleChat(req, res) {
  let payload;
  try {
    payload = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: 'Request body was not valid JSON.' });
  }

  const { messages, model = DEFAULT_MODEL, temperature = 0.2, maxTokens = 4096, stream = false } = payload;

  if (!Array.isArray(messages) || messages.length === 0) {
    return sendJson(res, 400, { error: 'Body must include a non-empty "messages" array.' });
  }

  const deployment = DEPLOYMENTS[model];
  if (!deployment) {
    return sendJson(res, 400, {
      error: `Unknown model "${model}". Valid options: ${Object.keys(DEPLOYMENTS).join(', ')}.`,
    });
  }

  // Short-circuit before any credential work, so mock mode needs no Azure access.
  if (MOCK_MODEL) {
    // Small delay so loading states are actually visible while developing.
    await new Promise((resolve) => setTimeout(resolve, 400));
    return sendJson(res, 200, mockCompletion({ messages, deployment }));
  }

  const [headers, host] = await Promise.all([getAuthHeaders(), resolveHost()]);
  const upstream = await fetch(deploymentUrl(host, deployment), {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, temperature, max_tokens: maxTokens, stream }),
  });

  if (!upstream.ok) {
    const detail = await upstream.text();
    const hint =
      upstream.status === 401
        ? ' The token was rejected. Check the identity has the "Cognitive Services OpenAI User" role on the resource.'
        : upstream.status === 404
          ? ` Deployment "${deployment}" was not found on ${host}.`
          : '';
    return sendJson(res, upstream.status, {
      error: `Model request failed (${upstream.status} ${upstream.statusText}).${hint}`,
      detail: detail.slice(0, 2000),
    });
  }

  if (!stream) {
    return sendJson(res, 200, await upstream.json());
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const reader = upstream.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

/**
 * POST /api/orchestrate
 * Body: { message, sessionId?, eventCode?, resume?, inputs?,
 *         includeIntermediateParts? }
 * Proxies to the Qi Studio agent runtime, keeping the token server-side.
 */
async function handleOrchestrate(req, res) {
  let payload;
  try {
    payload = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: 'Request body was not valid JSON.' });
  }

  // A resume call carries no new message, so only require one otherwise.
  if (!payload.resume && typeof payload.message !== 'string') {
    return sendJson(res, 400, { error: 'Body must include a "message" string (or a "resume" payload).' });
  }

  try {
    // Pass named fields only - never spread the body, so the client cannot
    // supply a raw agentId and point our runtime token wherever it likes.
    return sendJson(
      res,
      200,
      await invokeAgent({
        message: payload.message,
        sessionId: payload.sessionId,
        eventCode: payload.eventCode,
        resume: payload.resume,
        inputs: payload.inputs,
        includeIntermediateParts: payload.includeIntermediateParts,
        agent: payload.agent,
      })
    );
  } catch (err) {
    return sendJson(res, err.status ?? 500, { error: err.message, detail: err.detail });
  }
}

/**
 * POST /api/orchestrate/stream
 * Same body as /api/orchestrate, but pipes the runtime's event stream straight
 * through to the browser so the UI can render progress as it arrives.
 */
async function handleOrchestrateStream(req, res) {
  let payload;
  try {
    payload = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: 'Request body was not valid JSON.' });
  }

  // Uploaded documents are converted to text and folded into the prompt,
  // since the runtime's interface takes a message string.
  let message = payload.message;
  let extracted = [];
  let workbook = null;
  if (Array.isArray(payload.files) && payload.files.length > 0) {
    const built = await buildPromptFromUpload({ notes: payload.notes ?? payload.message ?? '', files: payload.files });
    message = built.message;
    extracted = built.extracted;
    workbook = built.workbook;
  } else if (typeof payload.notes === 'string' && !message) {
    message = payload.notes;
  }

  if (!payload.resume && (typeof message !== 'string' || !message.trim())) {
    const failed = extracted.filter((f) => f.error);
    return sendJson(res, 400, {
      error:
        failed.length > 0
          ? `Nothing could be read from the upload. ${failed.map((f) => `${f.name}: ${f.error}`).join(' ')}`
          : 'Provide notes, a document, or a "resume" payload.',
    });
  }

  let upstream;
  try {
    // Named fields only - the client never supplies a raw agent id.
    upstream = await streamAgent({
      message,
      sessionId: payload.sessionId,
      eventCode: payload.eventCode,
      resume: payload.resume,
      inputs: payload.inputs,
      includeIntermediateParts: payload.includeIntermediateParts,
      agent: payload.agent,
    });
  } catch (err) {
    // Failures before the stream opens can still be reported as JSON.
    return sendJson(res, err.status ?? 500, { error: err.message, detail: err.detail });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    // Stops nginx-style proxies buffering the stream into one lump.
    'X-Accel-Buffering': 'no',
  });

  // Tell the client what was read from the upload before agent events start,
  // so a failed or empty document surfaces immediately rather than silently.
  if (extracted.length > 0) {
    const summary = extracted.map(({ name, chars, error }) => ({ name, chars, error }));
    // The workbook profile (volumes, pricing lines, SLA/transition templates)
    // goes back too, so the app can keep it with the deal.
    res.write(`event: FILES_EXTRACTED\ndata: ${JSON.stringify({ type: 'FILES_EXTRACTED', files: summary, workbook })}\n\n`);
  }

  const reader = upstream.body.getReader();

  // If the browser navigates away, stop pulling from the runtime.
  let aborted = false;
  res.on('close', () => {
    aborted = true;
    reader.cancel().catch(() => {});
  });

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done || aborted) break;
      res.write(value);
    }
  } catch (err) {
    // Headers are already sent, so surface the error inside the stream.
    console.error('[api] stream interrupted:', err);
    res.write(`data: ${JSON.stringify({ error: `Stream interrupted: ${err.message}` })}\n\n`);
  } finally {
    res.end();
  }
}

/**
 * GET /api/health - reports config and whether a token can actually be minted,
 * which is the thing most likely to be broken.
 */
async function handleHealth(req, res) {
  const authMode = OPENAI_KEY_SECRET_NAME
    ? 'api-key (from Key Vault)'
    : MODEL_AUTH === 'managed-identity'
      ? 'managed identity direct to model'
      : 'SPN from Key Vault (GEP standard)';

  const result = {
    apiVersion: API_VERSION,
    deployments: DEPLOYMENTS,
    keyVaultUri: KEY_VAULT_URI || null,
    authMode,
    mockMode: MOCK_MODEL,
    qiStudio: QISTUDIO_CONFIG,
    // Reported separately so a failure points at the stage that broke.
    stage1_keyVault: null,
    stage2_modelToken: null,
  };

  if (MOCK_MODEL) {
    return sendJson(res, 200, { ...result, note: 'Mock mode - no credential is used.' });
  }

  // Stage 1: can the managed identity (or az login) read the vault?
  try {
    result.host = await resolveHost();
    result.stage1_keyVault = 'ok';
  } catch (err) {
    result.stage1_keyVault = `failed: ${err.message}`;
    return sendJson(res, 200, result);
  }

  // Stage 2: can the SPN from that vault mint a model token?
  try {
    await getAuthHeaders();
    result.stage2_modelToken = 'ok';
  } catch (err) {
    result.stage2_modelToken = `failed: ${err.message}`;
  }

  return sendJson(res, 200, result);
}

// --- Server ------------------------------------------------------------------

/**
 * Build the API server. Tests pass their own database; `npm run dev:api`
 * opens DATABASE_FILE.
 *
 * @param {object} [opts]
 * @param {object} [opts.db]   openDb() result
 * @param {object} [opts.env]
 */
export function createApiServer({ db = openDb(), env = process.env } = {}) {
  const auth = createAuth({ db, env });
  const routes = createRoutes({ db, auth, readJsonBody, sendJson });

  // Routes that existed before sign-in; they now need a signed-in user too.
  const protectedRoutes = {
    'POST /api/chat': handleChat,
    'POST /api/orchestrate': handleOrchestrate,
    'POST /api/orchestrate/stream': handleOrchestrateStream,
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;

    try {
      // Open routes: health, and the dev sign-in itself.
      if (req.method === 'GET' && pathname === '/api/health') return await handleHealth(req, res);
      if (req.method === 'GET' && pathname === '/api/dev/login') return auth.devLogin(req, res, url);
      if (req.method === 'GET' && pathname === '/api/dev/users') return auth.devUsers(req, res);
      if (req.method === 'POST' && pathname === '/api/dev/logout') return auth.devLogout(req, res);

      const handler = protectedRoutes[`${req.method} ${pathname}`];
      if (handler) {
        if (!auth.requireUser(req, res)) return;
        return await handler(req, res);
      }
      if (await routes(req, res, url)) return;
      // Unknown paths still need sign-in, so they cannot be used to probe.
      if (!auth.requireUser(req, res)) return;
      return sendJson(res, 404, { error: `No route for ${req.method} ${pathname}` });
    } catch (err) {
      console.error('[api] unhandled error:', err);
      if (!res.headersSent) {
        return sendJson(res, 500, { error: err.message ?? 'Internal server error' });
      }
      res.end();
    }
  });
  server.on('close', () => db.close());
  return Object.assign(server, { auth, db });
}

// Started directly (npm run dev:api), not imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApiServer();
  server.listen(PORT, () => {
    console.log(`[api] listening on http://localhost:${PORT}`);
    if (MOCK_MODEL) {
      console.log('[api] *** MOCK MODE *** returning canned responses, no Azure calls, no credential needed.');
    }
    console.log(`[api] endpoint: ${OPENAI_HOST_OVERRIDE || `from Key Vault secret "${SECRET_NAMES.endpoint}"`}`);
    console.log(`[api] model auth: ${MODEL_AUTH}`);
    console.log(`[api] deployments: full=${DEPLOYMENTS.full} mini=${DEPLOYMENTS.mini}`);
    console.log(`[api] Qi Studio token: ${QISTUDIO_CONFIG.tokenSource}`);
    console.log(`[api] sign-in: ${server.auth.enabled ? 'dev sign-in (DEV_AUTH=on)' : 'OFF - set DEV_AUTH=on to sign in locally'}`);
    console.log('[api] GET /api/health to verify authentication');
  });
}
