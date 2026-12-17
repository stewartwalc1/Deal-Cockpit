// Dev sign-in: pick a seeded user and get a signed session cookie.
//
// Deliberately thin. Only the login step is dev-specific, so Microsoft sign-in
// can replace /api/dev/login later while requireUser() and every route stay
// the same. Active only with DEV_AUTH=on, and refused in production.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const COOKIE = 'cockpit_session';
const MAX_AGE_S = 12 * 60 * 60;

/**
 * @param {object} opts
 * @param {object} opts.db   openDb() result
 * @param {object} [opts.env]
 */
/**
 * A random signing secret, kept beside the database file (in the gitignored
 * data/ folder) so that `npm run dev:api` restarting on a file change does not
 * sign everyone out. With no database file (tests), a fresh one per start.
 */
function devSecret(dbFile) {
  const fresh = () => randomBytes(32).toString('hex');
  if (!dbFile || dbFile === ':memory:') return fresh();
  const file = join(dirname(dbFile), 'dev-session-secret');
  try {
    if (existsSync(file)) return readFileSync(file, 'utf8').trim();
    mkdirSync(dirname(file), { recursive: true });
    const value = fresh();
    writeFileSync(file, value, { mode: 0o600 });
    return value;
  } catch {
    return fresh();
  }
}

export function createAuth({ db, env = process.env }) {
  const enabled = /^on$/i.test(env.DEV_AUTH ?? '');
  if (enabled && env.NODE_ENV === 'production') {
    throw new Error('DEV_AUTH=on is refused when NODE_ENV=production. Remove DEV_AUTH from the production settings.');
  }
  const secret = env.DEV_SESSION_SECRET || devSecret(env.DATABASE_FILE);
  const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url');

  function cookieFor(userId) {
    const value = `${userId}.${Math.floor(Date.now() / 1000) + MAX_AGE_S}`;
    return `${COOKIE}=${value}.${sign(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}`;
  }

  /** The signed-in user, or null. */
  function userFrom(req) {
    if (!enabled) return null;
    const raw = (req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    if (!raw) return null;
    const cut = raw.lastIndexOf('.');
    const value = raw.slice(0, cut);
    const given = Buffer.from(raw.slice(cut + 1));
    const expected = Buffer.from(sign(value));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const [userId, exp] = value.split('.');
    if (!(Number(exp) > Date.now() / 1000)) return null;
    return db.users.get(userId);
  }

  const send = (res, status, payload, headers = {}) => {
    const body = JSON.stringify(payload);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers });
    res.end(body);
  };

  /**
   * The signed-in user, or null after sending a 401.
   * Use at the top of every protected route.
   */
  function requireUser(req, res) {
    const user = userFrom(req);
    if (user) return user;
    send(res, 401, {
      error: enabled ? 'Not signed in.' : 'Sign-in is not set up. Set DEV_AUTH=on in .env.local for local development.',
      devAuth: enabled,
    });
    return null;
  }

  /** GET /api/dev/login?user=<id> */
  function devLogin(req, res, url) {
    if (!enabled) return send(res, 404, { error: 'Dev sign-in is off.' });
    const user = db.users.get(url.searchParams.get('user') ?? '');
    if (!user) return send(res, 404, { error: 'No such user.' });
    return send(res, 200, { user }, { 'Set-Cookie': cookieFor(user.id) });
  }

  /** POST /api/dev/logout */
  function devLogout(req, res) {
    return send(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0` });
  }

  /** GET /api/dev/users: who can be picked on the sign-in screen. */
  function devUsers(req, res) {
    if (!enabled) return send(res, 404, { error: 'Dev sign-in is off.' });
    return send(res, 200, { users: db.users.list() });
  }

  return { enabled, requireUser, userFrom, devLogin, devLogout, devUsers, cookieFor };
}
