// Client-side service for the SPN-backed model path.
//
// Contains no credentials by design: it calls the local dev API server
// (see server/index.js) through Vite's /api proxy, and that server holds the
// service principal secret. Mirrors the shape of orchestrationAPI.js so pages
// can call either one.

// BASE_URL always ends in '/', so this is '/api' locally and '/<app-name>/api'
// when deployed under sre.gep.com.
const API_BASE = `${import.meta.env.BASE_URL}api`;

async function postJson(path, body) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (networkError) {
    throw new Error(
      `Could not reach the API server at ${API_BASE}${path}. Is "npm run dev:api" running? (${networkError.message})`
    );
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errorBody = await response.json();
      detail = errorBody.detail ? `${errorBody.error}: ${errorBody.detail}` : errorBody.error;
    } catch {
      detail = await response.text().catch(() => '<unreadable response body>');
    }
    throw new Error(`API error ${response.status} on ${path} - ${detail}`);
  }

  return response.json();
}

/** Model tiers exposed by the API server. 'full' = gpt-4o, 'mini' = gpt-4o-mini. */
export const MODELS = { FULL: 'full', MINI: 'mini' };

/**
 * Send a chat completion request through the managed-identity proxy.
 * @param {Array<{role: string, content: string}>} messages
 * @param {{model?: string, temperature?: number, maxTokens?: number}} [options]
 * @returns {Promise<string>} the assistant's reply text.
 */
export async function runCompletion(messages, options = {}) {
  const data = await postJson('/chat', {
    messages,
    model: options.model,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
  });

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error(`Model response had no message content. Received: ${JSON.stringify(data).slice(0, 500)}`);
  }
  return content;
}

/**
 * Convenience wrapper for a single prompt with an optional system message.
 */
export async function runPrompt(prompt, { system, ...options } = {}) {
  const messages = system
    ? [{ role: 'system', content: system }, { role: 'user', content: prompt }]
    : [{ role: 'user', content: prompt }];
  return runCompletion(messages, options);
}

/**
 * Check whether the API server is up and can actually mint a token.
 * @returns {Promise<{canAuthenticate: boolean, authMode: string, authError?: string}>}
 */
export async function checkApiHealth() {
  const response = await fetch(`${API_BASE}/health`);
  if (!response.ok) throw new Error(`Health check failed with ${response.status}`);
  return response.json();
}
