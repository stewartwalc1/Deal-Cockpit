import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../server/db.js';
import { createApiServer } from '../server/index.js';
import { signoffNumbersChanged } from '../server/routes.js';

describe('server/db', () => {
  const db = openDb(':memory:');

  it('seeds the four dev users', () => {
    expect(db.users.list().map((u) => u.id).sort()).toEqual(['u-finance', 'u-noaccess', 'u-owner', 'u-vertical']);
  });

  it('inserts and reads a deal, keeping its JSON', () => {
    const row = db.deals.insert('d1', 'u-owner', { name: 'Acme RFP', client: 'Acme', stage: 'triage', score: 90 });
    expect(row.data).toMatchObject({ name: 'Acme RFP' });
    expect(row).toMatchObject({ owner_id: 'u-owner', client: 'Acme', stage: 'triage', score: 90 });
    const next = db.deals.update('d1', { ...row.data, stage: 'strategy' });
    expect(next.stage).toBe('strategy');
    expect(next.updated_at > row.updated_at).toBe(true);
  });

  it('stores approvals and only lists deals to their owner or assignees', () => {
    const { rows, newlyAssigned } = db.approvals.replace('d1', [
      { role: 'Finance Department Approval', assignee_id: 'u-finance' },
      { role: 'Vertical Lead Approval', assignee_id: null },
    ]);
    expect(rows).toHaveLength(2);
    expect(newlyAssigned).toEqual([expect.objectContaining({ assignee_id: 'u-finance' })]);
    expect(db.deals.forUser('u-finance').map((d) => d.id)).toEqual(['d1']);
    expect(db.deals.forUser('u-noaccess')).toEqual([]);
    expect(db.approvals.mine('u-finance')[0]).toMatchObject({ deal_name: 'Acme RFP', role: 'Finance Department Approval' });
  });

  it('keeps a decision when the assignee is unchanged, and resets it when changed', () => {
    const a = db.approvals.forDeal('d1')[0];
    db.approvals.decide(a.id, 'u-finance', 'approved');
    db.approvals.replace('d1', [{ role: a.role, assignee_id: 'u-finance' }, { role: 'Vertical Lead Approval', assignee_id: null }]);
    expect(db.approvals.get(a.id).status).toBe('approved');
    db.approvals.replace('d1', [{ role: a.role, assignee_id: 'u-vertical' }]);
    expect(db.approvals.get(a.id)).toMatchObject({ status: 'pending', assignee_id: 'u-vertical', decided_by: null });
    expect(db.approvals.forDeal('d1')).toHaveLength(1);
  });

  it('writes outbox rows', () => {
    db.outbox.add('u-finance', 'Approval requested: Acme RFP', 'Please review.');
    expect(db.outbox.forUser('u-finance')).toEqual([expect.objectContaining({ subject: 'Approval requested: Acme RFP' })]);
  });
});

describe('signoffNumbersChanged', () => {
  const view = { staffing: [{ fte: '10' }], milestones: [], commercials: [], levers: { settings: { automation: 30 } } };
  it('is true when the levers or figures change', () => {
    expect(signoffNumbersChanged({ signoffView: view }, { signoffView: { ...view, levers: { settings: { automation: 40 } } } })).toBe(true);
    expect(signoffNumbersChanged({ signoffView: view }, { signoffView: { ...view, staffing: [{ fte: '12' }] } })).toBe(true);
  });
  it('is true for the first edited view after a run (nothing saved to compare with)', () => {
    expect(signoffNumbersChanged({ signoff: { x: 1 } }, { signoff: { x: 1 }, signoffView: view })).toBe(true);
  });
  it('is false for other edits', () => {
    expect(signoffNumbersChanged({ signoffView: view }, { signoffView: { ...view, summary: 'new words' } })).toBe(false);
    expect(signoffNumbersChanged({ signoffView: view }, { signoffView: view, strategyView: { x: 1 } })).toBe(false);
  });
});

describe('API routes', () => {
  let dir;
  let server;
  let base;
  const cookies = {};

  const call = async (path, { as, method = 'GET', body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(as ? { cookie: cookies[as] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'cockpit-test-'));
    server = createApiServer({ db: openDb(join(dir, 'test.db')), env: { DEV_AUTH: 'on', DEV_SESSION_SECRET: 'test-secret' } });
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://localhost:${server.address().port}`;
    for (const id of ['u-owner', 'u-finance', 'u-vertical', 'u-noaccess']) {
      const res = await fetch(`${base}/api/dev/login?user=${id}`);
      cookies[id] = res.headers.get('set-cookie').split(';')[0];
    }
    await call('/api/deals', {
      as: 'u-owner',
      method: 'POST',
      body: { id: 'deal-1', deal: { name: 'Acme RFP', client: 'Acme', stage: 'signoff', signoffView: { staffing: [{ fte: '10' }], levers: { settings: { automation: 30 } } } } },
    });
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });

  it('health is open; everything else needs a cookie (401)', async () => {
    expect((await call('/api/health')).status).toBe(200);
    expect((await call('/api/me')).status).toBe(401);
    expect((await call('/api/deals')).status).toBe(401);
    expect((await call('/api/orchestrate', { method: 'POST', body: { message: 'x' } })).status).toBe(401);
    expect((await call('/api/chat', { method: 'POST', body: {} })).status).toBe(401);
  });

  it('rejects a forged cookie', async () => {
    const res = await fetch(`${base}/api/me`, { headers: { cookie: 'cockpit_session=u-owner.9999999999.forged' } });
    expect(res.status).toBe(401);
  });

  it('returns the signed-in user', async () => {
    expect((await call('/api/me', { as: 'u-owner' })).json.user).toMatchObject({ id: 'u-owner' });
  });

  it('403 for a non-owner reading a deal', async () => {
    expect((await call('/api/deals/deal-1', { as: 'u-noaccess' })).status).toBe(403);
    expect((await call('/api/deals/deal-1', { as: 'u-owner' })).json.meta.access).toBe('owner');
  });

  it('only the owner sets approvers; an assignee can then read the deal', async () => {
    expect((await call('/api/deals/deal-1/approvals', { as: 'u-finance', method: 'PUT', body: { approvals: [] } })).status).toBe(403);
    const put = await call('/api/deals/deal-1/approvals', {
      as: 'u-owner',
      method: 'PUT',
      body: { approvals: [{ role: 'Finance Department Approval', assignee_id: 'u-finance' }, { role: 'Vertical Lead Approval', assignee_id: 'u-vertical' }] },
    });
    expect(put.status).toBe(200);
    const shared = await call('/api/deals/deal-1', { as: 'u-finance' });
    expect(shared.status).toBe(200);
    expect(shared.json.meta.access).toBe('assignee');
    expect((await call('/api/approvals/mine', { as: 'u-finance' })).json.approvals).toHaveLength(1);
    expect(server.db.outbox.forUser('u-finance')).toEqual([expect.objectContaining({ subject: 'Approval requested: Acme RFP' })]);
  });

  it('403 for a non-assignee deciding an approval', async () => {
    const [finance] = (await call('/api/deals/deal-1', { as: 'u-owner' })).json.approvals;
    for (const who of ['u-owner', 'u-vertical', 'u-noaccess']) {
      const r = await call(`/api/deals/deal-1/approvals/${finance.id}/decision`, { as: who, method: 'POST', body: { decision: 'approved' } });
      expect(r.status).toBe(403);
    }
  });

  it('a decision records the session user and the time, not the body', async () => {
    const [finance] = (await call('/api/deals/deal-1', { as: 'u-owner' })).json.approvals;
    const before = new Date().toISOString();
    const r = await call(`/api/deals/deal-1/approvals/${finance.id}/decision`, {
      as: 'u-finance',
      method: 'POST',
      body: { decision: 'approved', decided_by: 'u-owner', decided_at: '2000-01-01T00:00:00Z' },
    });
    expect(r.status).toBe(200);
    expect(r.json.approval).toMatchObject({ status: 'approved', decided_by: 'u-finance', decided_by_name: 'Finance Approver' });
    expect(r.json.approval.decided_at >= before).toBe(true);
  });

  it('a numbers change reopens the approval and writes an outbox row', async () => {
    const current = await call('/api/deals/deal-1', { as: 'u-owner' });
    const deal = { ...current.json.deal, signoffView: { ...current.json.deal.signoffView, levers: { settings: { automation: 40 } } } };
    const r = await call('/api/deals/deal-1', { as: 'u-owner', method: 'PATCH', body: { deal, updatedAt: current.json.meta.updatedAt } });
    expect(r.status).toBe(200);
    const finance = r.json.approvals.find((a) => a.assignee_id === 'u-finance');
    expect(finance).toMatchObject({ status: 'pending', reopened: 1, decided_by: null });
    expect(server.db.outbox.forUser('u-finance').at(-1).subject).toMatch(/^Approval reopened/);
  });

  it('409 when saving against an older version', async () => {
    const current = await call('/api/deals/deal-1', { as: 'u-owner' });
    const r = await call('/api/deals/deal-1', { as: 'u-owner', method: 'PATCH', body: { deal: current.json.deal, updatedAt: '2000-01-01T00:00:00.000Z' } });
    expect(r.status).toBe(409);
  });

  it('stores and returns intake files', async () => {
    const data = Buffer.from('hello workbook').toString('base64');
    const up = await call('/api/deals/deal-1/files', { as: 'u-owner', method: 'POST', body: { files: [{ name: 'client.csv', type: 'text/csv', data }] } });
    expect(up.json.files[0]).toMatchObject({ name: 'client.csv', size: 14 });
    const res = await fetch(`${base}/api/deals/deal-1/files/${up.json.files[0].id}`, { headers: { cookie: cookies['u-owner'] } });
    expect(await res.text()).toBe('hello workbook');
    expect((await call('/api/deals/deal-1/files', { as: 'u-noaccess' })).status).toBe(403);
  });

  it('records activity for stage runs and decisions', async () => {
    const actions = server.db.activity.forDeal('deal-1').map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['deal:created', 'approval:approved:Finance Department Approval', 'approval:reopened:Finance Department Approval']));
  });
});

describe('dev sign-in safety', () => {
  it('refuses DEV_AUTH=on in production', () => {
    expect(() => createApiServer({ db: openDb(':memory:'), env: { DEV_AUTH: 'on', NODE_ENV: 'production' } })).toThrow(/refused/);
  });
});
