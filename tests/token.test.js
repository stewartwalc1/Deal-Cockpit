import { describe, expect, it, vi } from 'vitest';
import { createTokenSource, postWithToken } from '../server/qistudio.js';

const SECRET = 'super-secret-value';
const env = { QISTUDIO_TOKEN_URL: 'https://login.test/token', QISTUDIO_CLIENT_ID: 'client-1', QISTUDIO_CLIENT_SECRET: SECRET };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A fake token endpoint that hands out tok-1, tok-2, ... */
function tokenEndpoint(expiresIn = 3600) {
  let n = 0;
  return vi.fn(async () => json({ access_token: `tok-${++n}`, ...(expiresIn ? { expires_in: expiresIn } : {}) }));
}

describe('createTokenSource', () => {
  it('picks the source in order: manual, token endpoint, Key Vault, none', () => {
    expect(createTokenSource({ env: { ...env, QISTUDIO_RUNTIME_TOKEN: 'manual' } }).mode).toBe('manual (.env)');
    expect(createTokenSource({ env }).mode).toBe('token endpoint');
    expect(createTokenSource({ env: { QISTUDIO_TOKEN_SECRET_NAME: 'qi-token' } }).mode).toBe('Key Vault');
    expect(createTokenSource({ env: {} }).mode).toBe('none');
  });

  it('sends a client-credentials request, with scope only when set', async () => {
    const fetchImpl = tokenEndpoint();
    await createTokenSource({ env, fetchImpl }).getToken();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(env.QISTUDIO_TOKEN_URL);
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(init.body)).toEqual({ grant_type: 'client_credentials', client_id: 'client-1', client_secret: SECRET });

    const scoped = tokenEndpoint();
    await createTokenSource({ env: { ...env, QISTUDIO_TOKEN_SCOPE: 'qi.read' }, fetchImpl: scoped }).getToken();
    expect(scoped.mock.calls[0][1].body.get('scope')).toBe('qi.read');
  });

  it('caches the token', async () => {
    const fetchImpl = tokenEndpoint();
    const source = createTokenSource({ env, fetchImpl });
    expect(await source.getToken()).toBe('tok-1');
    expect(await source.getToken()).toBe('tok-1');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('concurrent callers share one request', async () => {
    const fetchImpl = tokenEndpoint();
    const source = createTokenSource({ env, fetchImpl });
    const tokens = await Promise.all([source.getToken(), source.getToken(), source.getToken()]);
    expect(tokens).toEqual(['tok-1', 'tok-1', 'tok-1']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refreshes 5 minutes before expiry', async () => {
    let now = 0;
    const fetchImpl = tokenEndpoint(3600);
    const source = createTokenSource({ env, fetchImpl, now: () => now });
    await source.getToken();
    now = (3600 - 301) * 1000;
    expect(await source.getToken()).toBe('tok-1');
    now = (3600 - 299) * 1000;
    expect(await source.getToken()).toBe('tok-2');
  });

  it('refreshes short-lived tokens at half their lifetime', async () => {
    let now = 0;
    const source = createTokenSource({ env, fetchImpl: tokenEndpoint(120), now: () => now });
    await source.getToken();
    now = 59_000;
    expect(await source.getToken()).toBe('tok-1');
    now = 61_000;
    expect(await source.getToken()).toBe('tok-2');
  });

  it("falls back to the JWT exp claim, then 30 minutes", async () => {
    const exp = 1000 + 3600;
    const jwt = `x.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.y`;
    let now = 1000 * 1000;
    const fetchImpl = vi.fn(async () => json({ access_token: jwt }));
    const source = createTokenSource({ env, fetchImpl, now: () => now });
    await source.getToken();
    now = (exp - 301) * 1000;
    await source.getToken();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    let t = 0;
    const plain = tokenEndpoint(0);
    const fallback = createTokenSource({ env, fetchImpl: plain, now: () => t });
    await fallback.getToken();
    t = (1800 - 301) * 1000;
    await fallback.getToken();
    expect(plain).toHaveBeenCalledTimes(1);
    t = (1800 - 299) * 1000;
    await fallback.getToken();
    expect(plain).toHaveBeenCalledTimes(2);
  });

  it('fails with the status only: no body, secret or token in the error', async () => {
    const fetchImpl = vi.fn(async () => json({ error: 'invalid_client', echo: SECRET }, 401));
    const err = await createTokenSource({ env, fetchImpl }).getToken().catch((e) => e);
    expect(err.status).toBe(502);
    expect(err.message).toMatch(/401/);
    expect(JSON.stringify({ message: err.message, detail: err.detail, stack: err.stack })).not.toContain(SECRET);
    expect(err.message).not.toContain('invalid_client');
  });
});

describe('postWithToken', () => {
  it('sends the bearer token', async () => {
    const source = createTokenSource({ env, fetchImpl: tokenEndpoint() });
    const fetchImpl = vi.fn(async () => json({ ok: true }));
    await postWithToken('https://qi.test/invoke', { headers: { 'Content-Type': 'application/json' }, body: '{}' }, source, fetchImpl);
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer tok-1');
  });

  it('on a 401 from an endpoint token, refreshes and retries exactly once', async () => {
    const tokens = tokenEndpoint();
    const source = createTokenSource({ env, fetchImpl: tokens });
    const fetchImpl = vi.fn(async () => new Response('denied', { status: 401 }));
    const res = await postWithToken('https://qi.test/invoke', { body: '{}' }, source, fetchImpl);
    expect(res.status).toBe(401);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls.map((c) => c[1].headers.Authorization)).toEqual(['Bearer tok-1', 'Bearer tok-2']);
    expect(tokens).toHaveBeenCalledTimes(2);
  });

  it('a retry that succeeds returns the good response', async () => {
    const source = createTokenSource({ env, fetchImpl: tokenEndpoint() });
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response('', { status: 401 })).mockResolvedValueOnce(json({ ok: true }));
    expect((await postWithToken('https://qi.test/invoke', { body: '{}' }, source, fetchImpl)).status).toBe(200);
  });

  it('does not retry a manual token', async () => {
    const source = createTokenSource({ env: { QISTUDIO_RUNTIME_TOKEN: 'manual' } });
    const fetchImpl = vi.fn(async () => new Response('', { status: 401 }));
    await postWithToken('https://qi.test/invoke', { body: '{}' }, source, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
