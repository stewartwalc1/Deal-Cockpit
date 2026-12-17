// Qi Studio / LEO agentic runtime proxy.
//
// The runtime token is a bearer credential and must never reach the browser,
// so all calls go through here. Token resolution, first match wins:
//
//   manual     -> QISTUDIO_RUNTIME_TOKEN in .env.local (an override)
//   automatic  -> client-credentials grant at QISTUDIO_TOKEN_URL with
//                 QISTUDIO_CLIENT_ID / QISTUDIO_CLIENT_SECRET, cached in memory
//   deployed   -> Key Vault secret named by QISTUDIO_TOKEN_SECRET_NAME,
//                 read with the managed identity
//
// API shape per the Qi Studio "API Reference" panel (Invoke tab).

import { getSecret } from './credential.js';
import { collectStructuredData, findMessages } from '../shared/orchestrationOutput.js';

const BASE_URL = (process.env.QISTUDIO_BASE_URL ?? 'https://api-leouat.gep.com/leo-agentic-runtime-node-api').replace(/\/$/, '');

// Path version differs per agent (the stream endpoint is v1; an earlier agent
// showed v2 for invoke), so keep it configurable rather than hardcoded.
const API_VERSION = process.env.QISTUDIO_API_VERSION ?? 'v1';

// Tenant/profile scope and target environment, both sent in every body.
// BPC is a GEP-internal identifier - confirm the right value for your app
// rather than copying one from an API example.
const BPC = process.env.QISTUDIO_BPC ?? '';
const ENVIRONMENT = process.env.QISTUDIO_ENVIRONMENT ?? 'UAT';

// Named orchestrations, so callers ask for "triage" rather than a GUID.
//
// Deliberately a server-side registry: the client never sends a raw agent id.
// Otherwise anything running in the browser could point our runtime token at
// an arbitrary agent. Each screen has its own Qi Studio agent, set in
// .env.local as QISTUDIO_AGENT_<NAME>.
export const AGENTS = {
  triage: process.env.QISTUDIO_AGENT_TRIAGE ?? '',
  strategy: process.env.QISTUDIO_AGENT_STRATEGY ?? '',
  storyboard: process.env.QISTUDIO_AGENT_STORYBOARD ?? '',
  signoff: process.env.QISTUDIO_AGENT_SIGNOFF ?? '',
  delivery: process.env.QISTUDIO_AGENT_DELIVERY ?? '',
};
const DEFAULT_AGENT = 'triage';

// --- Runtime token -----------------------------------------------------------

const DEFAULT_LIFETIME_S = 30 * 60;

/** The `exp` claim of a JWT, in seconds since the epoch, or null. */
function jwtExpiry(token) {
  const part = String(token).split('.')[1];
  if (!part) return null;
  try {
    const claims = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return Number.isFinite(claims.exp) ? claims.exp : null;
  } catch {
    return null;
  }
}

const tokenError = (message, status = 502) => Object.assign(new Error(message), { status });

/**
 * Where the runtime token comes from, and a cached getter for it.
 * Exposed as a factory so tests can supply their own env, fetch and clock.
 *
 * Errors never carry the response body, the client secret or a token.
 */
export function createTokenSource({ env = process.env, fetchImpl, now = () => Date.now(), readSecret = getSecret } = {}) {
  const manual = env.QISTUDIO_RUNTIME_TOKEN ?? '';
  const tokenUrl = env.QISTUDIO_TOKEN_URL ?? '';
  const secretName = env.QISTUDIO_TOKEN_SECRET_NAME ?? '';
  const mode = manual ? 'manual (.env)' : tokenUrl ? 'token endpoint' : secretName ? 'Key Vault' : 'none';

  let cached = null; // { token, refreshAt }
  let inflight = null;

  async function fetchToken() {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: env.QISTUDIO_CLIENT_ID ?? '',
      client_secret: env.QISTUDIO_CLIENT_SECRET ?? '',
    });
    if (env.QISTUDIO_TOKEN_SCOPE) body.set('scope', env.QISTUDIO_TOKEN_SCOPE);

    let response;
    try {
      response = await (fetchImpl ?? globalThis.fetch)(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
    } catch {
      throw tokenError('Qi Studio token endpoint could not be reached. Check QISTUDIO_TOKEN_URL.');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw tokenError(`Qi Studio token endpoint returned ${response.status}. Check QISTUDIO_TOKEN_URL and the client credentials.`);
    }
    let json;
    try {
      json = await response.json();
    } catch {
      throw tokenError('Qi Studio token endpoint returned a response that was not JSON.');
    }
    const token = json?.access_token;
    if (!token || typeof token !== 'string') throw tokenError('Qi Studio token endpoint returned no access_token.');

    const issued = now();
    const exp = jwtExpiry(token);
    const lifetime = Number(json.expires_in) > 0 ? Number(json.expires_in) : exp ? exp - issued / 1000 : DEFAULT_LIFETIME_S;
    // Refresh 5 minutes early; short-lived tokens at half their lifetime.
    const early = lifetime > 600 ? 300 : lifetime / 2;
    cached = { token, refreshAt: issued + Math.max(0, lifetime - early) * 1000 };
    return token;
  }

  async function getToken() {
    if (manual) return manual;
    if (tokenUrl) {
      if (cached && now() < cached.refreshAt) return cached.token;
      // Concurrent callers share one request.
      inflight ??= fetchToken().finally(() => {
        inflight = null;
      });
      return inflight;
    }
    if (secretName) return readSecret(secretName);
    throw tokenError(
      'No Qi Studio runtime token. Set QISTUDIO_TOKEN_URL, QISTUDIO_CLIENT_ID and QISTUDIO_CLIENT_SECRET for an automatic token, ' +
        'QISTUDIO_RUNTIME_TOKEN in .env.local for a manual one, or QISTUDIO_TOKEN_SECRET_NAME to read it from Key Vault.',
      500
    );
  }

  /** Drop the cached token (after a 401), so the next call fetches a new one. */
  function invalidate() {
    cached = null;
  }

  return { mode, getToken, invalidate };
}

const tokenSource = createTokenSource();

/**
 * POST with the runtime bearer token. When the token came from the endpoint
 * and is rejected (401), the cached one is dropped and the request is retried
 * once with a fresh token.
 */
export async function postWithToken(url, { headers = {}, body } = {}, source = tokenSource, fetchImpl) {
  const send = async () =>
    (fetchImpl ?? globalThis.fetch)(url, {
      method: 'POST',
      headers: { ...headers, Authorization: `Bearer ${await source.getToken()}` },
      body,
    });
  const response = await send();
  if (response.status !== 401 || source.mode !== 'token endpoint') return response;
  await response.body?.cancel().catch(() => {});
  source.invalidate();
  return send();
}

export const QISTUDIO_CONFIG = {
  baseUrl: BASE_URL,
  apiVersion: API_VERSION,
  environment: ENVIRONMENT,
  bpcConfigured: Boolean(BPC),
  agents: AGENTS,
  // Stages with no agent id set yet.
  missingAgents: Object.keys(AGENTS).filter((name) => !AGENTS[name]),
  // Where the runtime token comes from: 'manual (.env)' | 'token endpoint' | 'Key Vault' | 'none'.
  tokenSource: tokenSource.mode,
};

/** Resolve a registry name to an agent id. Throws on an unknown name. */
export function resolveAgentId(name = DEFAULT_AGENT) {
  if (!(name in AGENTS)) {
    throw Object.assign(
      new Error(`Unknown orchestration "${name}". Valid names: ${Object.keys(AGENTS).join(', ')}.`),
      { status: 400 }
    );
  }
  const id = AGENTS[name];
  if (!id) {
    throw new Error(
      `No agent id configured for "${name}". Set QISTUDIO_AGENT_${name.toUpperCase()} in .env.local.`
    );
  }
  return id;
}

function agentUrl(agentId, endpoint) {
  return `${BASE_URL}/${API_VERSION}/workflow-engine/${agentId}/${endpoint}`;
}

/** The request body, identical for invoke and stream. */
function buildBody({ message, sessionId, eventCode, resume, includeIntermediateParts = true, inputs = {} }) {
  return {
    ...(BPC ? { bpc: BPC } : {}),
    environment: ENVIRONMENT,
    // "message" is the user's query; other inputs pass through alongside it.
    interface: { inputs: { ...inputs, ...(message !== undefined ? { message } : {}) } },
    options: {
      includeIntermediateParts,
      ...(sessionId ? { sessionId } : {}),
      ...(resume ? { resume } : {}),
    },
    ...(eventCode ? { eventCode } : {}),
  };
}

function failure(response, text, agentId) {
  const hint =
    response.status === 401
      ? tokenSource.mode === 'token endpoint'
        ? ' The automatic token was rejected even after a refresh. Check QISTUDIO_TOKEN_URL and the client credentials.'
        : ' The runtime token was rejected - it may have expired. Copy a fresh one from Quantum Dev after publishing.'
      : response.status === 404
        ? ` Agent "${agentId}" was not found at ${BASE_URL}/${API_VERSION}. Check QISTUDIO_API_VERSION.`
        : response.status === 400
          ? ' Check QISTUDIO_BPC and QISTUDIO_ENVIRONMENT - a wrong scope usually fails here.'
          : '';
  return Object.assign(new Error(`Qi Studio ${response.status} ${response.statusText}.${hint}`), {
    status: response.status,
    detail: text.slice(0, 2000),
  });
}

/**
 * Open the streaming endpoint and return the raw upstream Response, so the
 * caller can either pipe it onward or parse events from it.
 */
export async function streamAgent(args) {
  const agentId = resolveAgentId(args.agent);

  const response = await postWithToken(agentUrl(agentId, 'stream'), {
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(buildBody(args)),
  });

  if (!response.ok) {
    throw failure(response, await response.text(), agentId);
  }
  if (!response.body) {
    throw new Error('Qi Studio stream returned no body.');
  }
  return response;
}

/**
 * Parse one SSE frame into an event object.
 *
 * The runtime sends real SSE: an "event:" name line, an "id:" line, then one
 * or more "data:" lines. ONLY the data lines carry JSON - folding the others
 * in corrupts the payload. Multi-line data is rejoined with newlines, per the
 * SSE spec. Plain newline-delimited JSON (no field prefixes) also works.
 *
 * The event name is attached as `sseEvent` so callers can switch on it even
 * when the JSON body has no `type`.
 */
export function parseSseFrame(chunk) {
  let eventName = null;
  const dataLines = [];
  let bare = '';

  for (const line of chunk.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue; // blank or comment
    if (line.startsWith('event:')) eventName = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
    else if (line.startsWith('id:') || line.startsWith('retry:')) continue;
    else bare += line; // not SSE-framed, treat as raw JSON
  }

  const payload = (dataLines.length > 0 ? dataLines.join('\n') : bare).trim();
  if (!payload || payload === '[DONE]') return null;

  try {
    const parsed = JSON.parse(payload);
    return eventName && !parsed.type ? { ...parsed, sseEvent: eventName } : parsed;
  } catch {
    // Keep unparsable payloads rather than dropping them.
    return { raw: payload, ...(eventName ? { sseEvent: eventName } : {}) };
  }
}

/**
 * Parse a stream into discrete events. Tolerates SSE and newline-delimited
 * JSON, and reassembles events split across chunk boundaries.
 */
export async function* readEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  // Decide the framing once, from the first bytes, and stick to it. Switching
  // per chunk splits SSE frames down their internal newlines, which silently
  // corrupts every event.
  let isSse = null;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    if (isSse === null && buffer.length > 0) {
      isSse = /^(event|data|id|retry):/m.test(buffer);
    }

    if (isSse) {
      // SSE frames end at a blank line. Never split on a single newline.
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^(\r?\n){2}/, '');
        const event = parseSseFrame(frame);
        if (event) yield event;
      }
    } else {
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const event = parseSseFrame(line);
        if (event) yield event;
      }
    }
  }

  // Whatever is left after the stream closes is the final frame.
  buffer += decoder.decode();
  if (buffer.trim()) {
    const last = parseSseFrame(buffer);
    if (last) yield last;
  }
}

/**
 * Pull the agent's structured output out of a RUN_FINISHED event.
 *
 * Merges flow variables, per-node structured output and the prose messages;
 * see shared/orchestrationOutput.js for why all three are read.
 *
 * @returns {{data: object, messages: object[], sources: Record<string,string>,
 *   shapes: string[], failedNodes: object[], raw: object}|null}
 */
export function extractStructuredOutput(event) {
  const { data, sources, shapes, failedNodes } = collectStructuredData(event);
  if (Object.keys(data).length === 0) return null;

  return { data, messages: findMessages(event), sources, shapes, failedNodes, raw: event };
}

/**
 * Call the agent runtime.
 *
 * @param {object} args
 * @param {string} args.message                 the user's query
 * @param {string} [args.sessionId]             omit to let the runtime generate one
 * @param {string} [args.eventCode]             routes to a Trigger node instead of Start
 * @param {object} [args.resume]                HITL resume payload
 * @param {boolean} [args.includeIntermediateParts]
 * @param {Record<string, unknown>} [args.inputs] extra interface inputs
 * @param {string} [args.agent] registry name, e.g. 'triage' or 'strategy'
 */
export async function invokeAgent(args) {
  const agentId = resolveAgentId(args.agent);

  const response = await postWithToken(agentUrl(agentId, 'invoke'), {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildBody(args)),
  });

  const text = await response.text();

  if (!response.ok) {
    throw failure(response, text, agentId);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Qi Studio returned a non-JSON response: ${text.slice(0, 500)}`);
  }
}
