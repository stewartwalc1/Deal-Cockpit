// Local database for deals, intake files, approvals, activity and the outbox.
//
// Uses Node's built-in SQLite (node:sqlite), so there is no dependency to
// install. The file lives at DATABASE_FILE (default ./data/cockpit.db), which
// is gitignored. A deal's `data` column holds the same JSON object the browser
// used to keep in sessionStorage.

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT
);
CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  client TEXT,
  decision TEXT,
  score REAL,
  stage TEXT,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deal_files (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT,
  bytes BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  assignee_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT REFERENCES users(id),
  decided_at TEXT,
  reopened INTEGER NOT NULL DEFAULT 0,
  brief TEXT
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deal_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_user_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deals_owner ON deals(owner_id);
CREATE INDEX IF NOT EXISTS approvals_deal ON approvals(deal_id);
CREATE INDEX IF NOT EXISTS approvals_assignee ON approvals(assignee_id);
`;

/** Development users, created when the users table is empty. */
export const DEV_USERS = [
  { id: 'u-owner', email: 'owner@dev.local', name: 'Deal Owner', role: 'owner' },
  { id: 'u-finance', email: 'finance@dev.local', name: 'Finance Approver', role: 'finance' },
  { id: 'u-vertical', email: 'vertical@dev.local', name: 'Vertical Lead', role: 'vertical_lead' },
  { id: 'u-noaccess', email: 'noaccess@dev.local', name: 'No Access User', role: 'none' },
];

const parse = (row) => (row ? { ...row, data: JSON.parse(row.data) } : null);

/**
 * Open (and create if needed) the database.
 * @param {string} file  path, or ':memory:'
 */
export function openDb(file = process.env.DATABASE_FILE || './data/cockpit.db') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);

  // updated_at must strictly increase, or two saves in the same millisecond
  // would both pass the stale-version check.
  let last = '';
  const stamp = () => {
    let t = new Date().toISOString();
    if (t <= last) t = new Date(Date.parse(last) + 1).toISOString();
    last = t;
    return t;
  };

  const q = (sql) => db.prepare(sql);

  const users = {
    list: () => q('SELECT * FROM users ORDER BY name').all(),
    get: (id) => q('SELECT * FROM users WHERE id = ?').get(id) ?? null,
    search: (text = '') => {
      const like = `%${String(text).trim().toLowerCase()}%`;
      return q('SELECT * FROM users WHERE lower(name) LIKE ? OR lower(email) LIKE ? ORDER BY name LIMIT 20').all(like, like);
    },
    insert: (u) => q('INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, ?)').run(u.id, u.email, u.name, u.role ?? null),
  };

  const summary = (data) => ({
    client: data?.client ?? null,
    decision: data?.decision ?? null,
    score: Number.isFinite(Number(data?.score)) ? Number(data.score) : null,
    stage: data?.stage ?? null,
  });

  const deals = {
    get: (id) => parse(q('SELECT * FROM deals WHERE id = ?').get(id)),
    insert: (id, ownerId, data) => {
      const now = stamp();
      const s = summary(data);
      q('INSERT INTO deals (id, owner_id, client, decision, score, stage, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        id,
        ownerId,
        s.client,
        s.decision,
        s.score,
        s.stage,
        JSON.stringify(data),
        now,
        now
      );
      return deals.get(id);
    },
    update: (id, data) => {
      const s = summary(data);
      q('UPDATE deals SET client = ?, decision = ?, score = ?, stage = ?, data = ?, updated_at = ? WHERE id = ?').run(
        s.client,
        s.decision,
        s.score,
        s.stage,
        JSON.stringify(data),
        stamp(),
        id
      );
      return deals.get(id);
    },
    /** Deals the user owns or is an approval assignee on. */
    forUser: (userId) =>
      q(
        `SELECT * FROM deals WHERE owner_id = ?
         OR id IN (SELECT deal_id FROM approvals WHERE assignee_id = ?)
         ORDER BY updated_at DESC`
      )
        .all(userId, userId)
        .map(parse),
    isAssignee: (dealId, userId) => Boolean(q('SELECT 1 FROM approvals WHERE deal_id = ? AND assignee_id = ?').get(dealId, userId)),
  };

  const files = {
    replace: (dealId, list) => {
      q('DELETE FROM deal_files WHERE deal_id = ?').run(dealId);
      const insert = q('INSERT INTO deal_files (id, deal_id, name, mime, bytes) VALUES (?, ?, ?, ?, ?)');
      return list.map((f) => {
        const id = randomUUID();
        insert.run(id, dealId, f.name, f.mime ?? null, f.bytes);
        return { id, name: f.name, mime: f.mime ?? null, size: f.bytes.length };
      });
    },
    list: (dealId) => q('SELECT id, name, mime, length(bytes) AS size FROM deal_files WHERE deal_id = ? ORDER BY rowid').all(dealId),
    get: (dealId, id) => q('SELECT * FROM deal_files WHERE deal_id = ? AND id = ?').get(dealId, id) ?? null,
  };

  const APPROVAL_SELECT = `
    SELECT a.*, au.name AS assignee_name, du.name AS decided_by_name
    FROM approvals a
    LEFT JOIN users au ON au.id = a.assignee_id
    LEFT JOIN users du ON du.id = a.decided_by`;

  const approvals = {
    forDeal: (dealId) => q(`${APPROVAL_SELECT} WHERE a.deal_id = ? ORDER BY a.rowid`).all(dealId),
    get: (id) => q(`${APPROVAL_SELECT} WHERE a.id = ?`).get(id) ?? null,
    /** Pending approvals waiting on a user, with the deal's name and client. */
    mine: (userId) =>
      q(
        `${APPROVAL_SELECT.replace('SELECT a.*,', "SELECT a.*, d.client AS deal_client, json_extract(d.data, '$.name') AS deal_name,")}
         JOIN deals d ON d.id = a.deal_id
         WHERE a.assignee_id = ? AND a.status = 'pending' ORDER BY a.rowid`
      ).all(userId),
    /**
     * Set a deal's approval roles and assignees. A role whose assignee is
     * unchanged keeps its status; a new or changed assignee starts pending.
     * @returns {{ rows, newlyAssigned: object[] }}
     */
    replace: (dealId, list) => {
      const existing = new Map(approvals.forDeal(dealId).map((a) => [a.role, a]));
      const keep = new Set();
      const newlyAssigned = [];
      for (const item of list) {
        const role = String(item.role ?? '').trim();
        if (!role) continue;
        keep.add(role);
        const assignee = item.assignee_id || null;
        const brief = item.brief === undefined ? null : typeof item.brief === 'string' ? item.brief : JSON.stringify(item.brief);
        const old = existing.get(role);
        if (old && old.assignee_id === assignee) {
          q('UPDATE approvals SET brief = COALESCE(?, brief) WHERE id = ?').run(brief, old.id);
        } else if (old) {
          q("UPDATE approvals SET assignee_id = ?, status = 'pending', decided_by = NULL, decided_at = NULL, reopened = 0, brief = COALESCE(?, brief) WHERE id = ?").run(assignee, brief, old.id);
          if (assignee) newlyAssigned.push({ id: old.id, role, assignee_id: assignee });
        } else {
          const id = randomUUID();
          q('INSERT INTO approvals (id, deal_id, role, assignee_id, brief) VALUES (?, ?, ?, ?, ?)').run(id, dealId, role, assignee, brief);
          if (assignee) newlyAssigned.push({ id, role, assignee_id: assignee });
        }
      }
      for (const [role, a] of existing) if (!keep.has(role)) q('DELETE FROM approvals WHERE id = ?').run(a.id);
      return { rows: approvals.forDeal(dealId), newlyAssigned };
    },
    decide: (id, userId, status) => {
      q('UPDATE approvals SET status = ?, decided_by = ?, decided_at = ?, reopened = 0 WHERE id = ?').run(status, userId, new Date().toISOString(), id);
      return approvals.get(id);
    },
    /** Send approved approvals back to pending; returns the ones reopened. */
    reopenApproved: (dealId) => {
      const reopened = approvals.forDeal(dealId).filter((a) => a.status === 'approved');
      for (const a of reopened) {
        q("UPDATE approvals SET status = 'pending', reopened = 1, decided_by = NULL, decided_at = NULL WHERE id = ?").run(a.id);
      }
      return reopened;
    },
  };

  const activity = {
    add: (dealId, userId, action) => q('INSERT INTO activity (deal_id, user_id, action, at) VALUES (?, ?, ?, ?)').run(dealId, userId, action, new Date().toISOString()),
    forDeal: (dealId) => q('SELECT * FROM activity WHERE deal_id = ? ORDER BY id').all(dealId),
  };

  const outbox = {
    add: (toUserId, subject, body) => {
      q('INSERT INTO outbox (to_user_id, subject, body, created_at) VALUES (?, ?, ?, ?)').run(toUserId, subject, body ?? null, new Date().toISOString());
      const to = users.get(toUserId);
      console.log(`[outbox] to ${to?.name ?? toUserId}: ${subject}`);
    },
    forUser: (userId) => q('SELECT * FROM outbox WHERE to_user_id = ? ORDER BY id').all(userId),
  };

  if (!q('SELECT COUNT(*) AS n FROM users').get().n) for (const u of DEV_USERS) users.insert(u);

  return { raw: db, users, deals, files, approvals, activity, outbox, close: () => db.close() };
}
