// Deals, files, users and approvals. Every route needs a signed-in user, and
// access is decided here on the server, never trusted from the browser:
//
//   owner     - created the deal: full access, sets approvers
//   assignee  - has an approval on the deal: can read and edit it, and decide
//               their own approval
//   anyone else gets 403

const STAGES = ['triage', 'strategy', 'signoff', 'storyboard', 'delivery'];

/** The Sign-Off figures an approval is given against. */
function signoffNumbers(data) {
  const v = data?.signoffView;
  if (!v) return null;
  return JSON.stringify({
    staffing: v.staffing ?? null,
    milestones: v.milestones ?? null,
    commercials: v.commercials ?? null,
    levers: v.levers?.settings ?? null,
  });
}

/** True when a save changed the Sign-Off numbers (an edit, the levers or a new run). */
export function signoffNumbersChanged(before, after) {
  const a = signoffNumbers(before);
  const b = signoffNumbers(after);
  if (a !== null && b !== null && a !== b) return true;
  // The first team edit: until now the page showed the agent's own figures,
  // rebuilt on every load, so there is nothing saved to compare with. Treat it
  // as a change: an approval given on the untouched figures gets a second look.
  if (a === null && b !== null) return true;
  // A new Sign-Off run replaces the package the approvals were given on.
  return Boolean(before?.signoff) && JSON.stringify(before.signoff) !== JSON.stringify(after?.signoff ?? null);
}

/** Stage runs recorded by a save, for the activity log. */
function stageRuns(before, after) {
  const runs = STAGES.filter((s) => after?.[`${s}Run`]?.generatedAt && after[`${s}Run`].generatedAt !== before?.[`${s}Run`]?.generatedAt);
  if ((after?.triageReruns?.length ?? 0) > (before?.triageReruns?.length ?? 0)) runs.push('triage-rerun');
  return runs;
}

const dealName = (data) => data?.name ?? data?.client ?? 'a deal';

/**
 * @param {object} deps
 * @param {object} deps.db    openDb()
 * @param {object} deps.auth  createAuth()
 * @param {Function} deps.readJsonBody
 * @param {Function} deps.sendJson
 * @returns {(req, res, url) => Promise<boolean>} handles the request and returns true, or false if no route matched
 */
export function createRoutes({ db, auth, readJsonBody, sendJson }) {
  const payloadFor = (row, userId) => ({
    deal: row.data,
    meta: {
      ownerId: row.owner_id,
      ownerName: db.users.get(row.owner_id)?.name ?? null,
      updatedAt: row.updated_at,
      createdAt: row.created_at,
      access: row.owner_id === userId ? 'owner' : 'assignee',
    },
    approvals: db.approvals.forDeal(row.id),
  });

  /** The deal if the user may open it; otherwise sends 404/403 and returns null. */
  function dealFor(res, id, user) {
    const row = db.deals.get(id);
    if (!row) {
      sendJson(res, 404, { error: 'Deal not found.' });
      return null;
    }
    if (row.owner_id !== user.id && !db.deals.isAssignee(id, user.id)) {
      sendJson(res, 403, { error: 'You do not have access to this deal.' });
      return null;
    }
    return row;
  }

  async function body(req, res) {
    try {
      return await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.status ?? 400, { error: err.status ? err.message : 'Request body was not valid JSON.' });
      return null;
    }
  }

  return async function handle(req, res, url) {
    const { pathname } = url;
    const m = req.method;
    if (!pathname.startsWith('/api/')) return false;

    if (m === 'GET' && pathname === '/api/me') {
      const user = auth.requireUser(req, res);
      if (user) sendJson(res, 200, { user });
      return true;
    }

    if (m === 'GET' && pathname === '/api/users') {
      const user = auth.requireUser(req, res);
      if (user) sendJson(res, 200, { users: db.users.search(url.searchParams.get('q') ?? '') });
      return true;
    }

    if (m === 'GET' && pathname === '/api/approvals/mine') {
      const user = auth.requireUser(req, res);
      if (user) sendJson(res, 200, { approvals: db.approvals.mine(user.id) });
      return true;
    }

    if (pathname === '/api/deals') {
      const user = auth.requireUser(req, res);
      if (!user) return true;
      if (m === 'GET') {
        sendJson(res, 200, { deals: db.deals.forUser(user.id).map((row) => payloadFor(row, user.id)) });
        return true;
      }
      if (m === 'POST') {
        const b = await body(req, res);
        if (!b) return true;
        const data = b.deal;
        const id = String(b.id ?? data?.id ?? '');
        if (!id || !data || typeof data !== 'object') {
          sendJson(res, 400, { error: 'Body must include "id" and a "deal" object.' });
          return true;
        }
        if (db.deals.get(id)) {
          sendJson(res, 409, { error: 'A deal with this id already exists.' });
          return true;
        }
        const row = db.deals.insert(id, user.id, { ...data, id });
        db.activity.add(id, user.id, 'deal:created');
        for (const s of stageRuns(null, row.data)) db.activity.add(id, user.id, `run:${s}`);
        sendJson(res, 201, payloadFor(row, user.id));
        return true;
      }
      return false;
    }

    const parts = pathname.split('/').filter(Boolean); // api, deals, :id, ...
    if (parts[1] !== 'deals' || !parts[2]) return false;
    const user = auth.requireUser(req, res);
    if (!user) return true;
    const id = decodeURIComponent(parts[2]);
    const rest = parts.slice(3);

    // GET / PATCH /api/deals/:id
    if (rest.length === 0) {
      const row = dealFor(res, id, user);
      if (!row) return true;
      if (m === 'GET') {
        sendJson(res, 200, payloadFor(row, user.id));
        return true;
      }
      if (m === 'PATCH') {
        const b = await body(req, res);
        if (!b) return true;
        if (!b.deal || typeof b.deal !== 'object') {
          sendJson(res, 400, { error: 'Body must include a "deal" object.' });
          return true;
        }
        // Reject a save made against an older version than the one stored.
        if (b.updatedAt && b.updatedAt !== row.updated_at) {
          sendJson(res, 409, { error: 'This deal was changed elsewhere since you opened it. Reload to see the latest version.', updatedAt: row.updated_at });
          return true;
        }
        const next = db.deals.update(id, { ...b.deal, id });
        for (const s of stageRuns(row.data, next.data)) db.activity.add(id, user.id, `run:${s}`);
        if (signoffNumbersChanged(row.data, next.data)) {
          for (const a of db.approvals.reopenApproved(id)) {
            if (a.assignee_id) {
              db.outbox.add(a.assignee_id, `Approval reopened: ${dealName(next.data)}`, `The Sign-Off numbers for ${dealName(next.data)} changed after you approved "${a.role}". Please review them again.`);
            }
            db.activity.add(id, user.id, `approval:reopened:${a.role}`);
          }
        }
        sendJson(res, 200, payloadFor(next, user.id));
        return true;
      }
      return false;
    }

    // Intake files
    if (rest[0] === 'files') {
      const row = dealFor(res, id, user);
      if (!row) return true;
      if (m === 'POST' && rest.length === 1) {
        const b = await body(req, res);
        if (!b) return true;
        if (!Array.isArray(b.files)) {
          sendJson(res, 400, { error: 'Body must include a "files" array.' });
          return true;
        }
        const stored = db.files.replace(
          id,
          b.files.map((f) => ({ name: String(f.name ?? 'file'), mime: f.type || null, bytes: Buffer.from(String(f.data ?? ''), 'base64') }))
        );
        sendJson(res, 200, { files: stored });
        return true;
      }
      if (m === 'GET' && rest.length === 1) {
        sendJson(res, 200, { files: db.files.list(id) });
        return true;
      }
      if (m === 'GET' && rest.length === 2) {
        const file = db.files.get(id, rest[1]);
        if (!file) {
          sendJson(res, 404, { error: 'File not found.' });
          return true;
        }
        const bytes = Buffer.from(file.bytes);
        res.writeHead(200, {
          'Content-Type': file.mime || 'application/octet-stream',
          'Content-Length': bytes.length,
          'Content-Disposition': `attachment; filename="${encodeURIComponent(file.name)}"`,
        });
        res.end(bytes);
        return true;
      }
      return false;
    }

    // Approvals
    if (rest[0] === 'approvals') {
      if (m === 'PUT' && rest.length === 1) {
        const row = db.deals.get(id);
        if (!row) {
          sendJson(res, 404, { error: 'Deal not found.' });
          return true;
        }
        if (row.owner_id !== user.id) {
          sendJson(res, 403, { error: 'Only the deal owner can set approvers.' });
          return true;
        }
        const b = await body(req, res);
        if (!b) return true;
        if (!Array.isArray(b.approvals)) {
          sendJson(res, 400, { error: 'Body must include an "approvals" array.' });
          return true;
        }
        const unknown = b.approvals.find((a) => a.assignee_id && !db.users.get(a.assignee_id));
        if (unknown) {
          sendJson(res, 400, { error: `Unknown user "${unknown.assignee_id}".` });
          return true;
        }
        const { rows, newlyAssigned } = db.approvals.replace(id, b.approvals);
        for (const a of newlyAssigned) {
          db.outbox.add(a.assignee_id, `Approval requested: ${dealName(row.data)}`, `${user.name} asked you to review "${a.role}" for ${dealName(row.data)}.`);
          db.activity.add(id, user.id, `approval:assigned:${a.role}`);
        }
        sendJson(res, 200, { approvals: rows });
        return true;
      }
      if (m === 'POST' && rest.length === 3 && rest[2] === 'decision') {
        const approval = db.approvals.get(rest[1]);
        if (!approval || approval.deal_id !== id) {
          sendJson(res, 404, { error: 'Approval not found.' });
          return true;
        }
        if (approval.assignee_id !== user.id) {
          sendJson(res, 403, { error: 'Only the assigned approver can decide this approval.' });
          return true;
        }
        const b = await body(req, res);
        if (!b) return true;
        if (!['approved', 'rejected'].includes(b.decision)) {
          sendJson(res, 400, { error: 'decision must be "approved" or "rejected".' });
          return true;
        }
        // Who and when come from the session and the server clock, never the body.
        const decided = db.approvals.decide(approval.id, user.id, b.decision);
        db.activity.add(id, user.id, `approval:${b.decision}:${approval.role}`);
        sendJson(res, 200, { approval: decided });
        return true;
      }
      return false;
    }

    return false;
  };
}
