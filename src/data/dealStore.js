// The deal store, backed by the Deal Cockpit API (server/db.js).
//
// The exported functions keep their old names and stay synchronous, so the
// pages did not have to change: reads come from an in-memory copy loaded at
// start-up (session.js -> hydrateDeals), and every change is written through
// to the API in the background. A failed save (including a 409, when someone
// else saved first) is reported through onSaveError and shown as a banner:
// it never fails silently.

import { useSyncExternalStore } from 'react';
import { setPath } from '../utils/paths.js';
import { api } from './api.js';

const deals = new Map(); // id -> deal data
const meta = new Map(); // id -> { ownerId, ownerName, updatedAt, access, saved }
const approvals = new Map(); // id -> server approval rows

// --- Change notifications ---------------------------------------------------

let version = 0;
const listeners = new Set();
const notify = () => {
  version += 1;
  for (const fn of listeners) fn();
};
/** For useSyncExternalStore: re-render when deals, approvals or save state change. */
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const storeVersion = () => version;
/** Re-render the calling component when deals, approvals or save state change. */
export const useDealStore = () => useSyncExternalStore(subscribe, storeVersion);

let saveError = null; // { message, conflict, dealId }
export const currentSaveError = () => saveError;
const setSaveError = (e) => {
  saveError = e;
  notify();
};

const createdListeners = new Set();
/** Called once a new deal exists on the server (fileStore uploads then). */
export const onDealCreated = (fn) => (createdListeners.add(fn), () => createdListeners.delete(fn));

// --- Loading -------------------------------------------------------------------

function absorb({ deal, meta: m, approvals: rows }) {
  deals.set(deal.id, deal);
  meta.set(deal.id, { ...m, saved: true });
  if (rows) approvals.set(deal.id, rows);
}

/** Replace the in-memory copy with the deals the API returned. */
export function hydrateDeals(list = []) {
  deals.clear();
  meta.clear();
  approvals.clear();
  for (const item of list) absorb(item);
  notify();
}

/** Reload one deal (and its approvals) from the server. */
export async function refreshDeal(id) {
  absorb(await api(`/api/deals/${encodeURIComponent(id)}`));
  notify();
  return deals.get(id);
}

// --- Write-through ----------------------------------------------------------------

const queue = new Map(); // id -> { running, dirty }

/** Save the deal's current in-memory state. Calls coalesce: one request at a time per deal. */
function persist(id) {
  const q = queue.get(id) ?? { running: false, dirty: false };
  queue.set(id, q);
  q.dirty = true;
  if (q.running) return;
  q.running = true;
  (async () => {
    try {
      while (q.dirty) {
        q.dirty = false;
        const deal = deals.get(id);
        const m = meta.get(id);
        if (!deal) break;
        const created = m?.saved;
        const result = created
          ? await api(`/api/deals/${encodeURIComponent(id)}`, { method: 'PATCH', body: { deal, updatedAt: m.updatedAt } })
          : await api('/api/deals', { method: 'POST', body: { id, deal } });
        // Keep any change made while the request was in flight.
        const latest = deals.get(id);
        absorb(result);
        if (q.dirty) deals.set(id, latest);
        if (!created) for (const fn of createdListeners) fn(id);
        if (saveError?.dealId === id) saveError = null;
        notify();
      }
    } catch (err) {
      setSaveError({
        dealId: id,
        conflict: err.status === 409,
        message:
          err.status === 409
            ? 'Not saved: someone else changed this deal since you opened it. Reload to get the latest version (your last change will be lost).'
            : `Not saved: ${err.message}`,
      });
    } finally {
      q.running = false;
    }
  })();
}

/** Retry the save that failed (not used for conflicts, which need a reload). */
export function retrySave() {
  const id = saveError?.dealId;
  if (!id) return;
  saveError = null;
  notify();
  persist(id);
}

// --- Reads (same names as before) ----------------------------------------------------

/** Deals this user can open, newest first. */
export function getDeals() {
  return [...deals.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export function getDeal(id) {
  return deals.get(id) ?? null;
}

/** Owner, access ('owner' | 'assignee') and save version for a deal. */
export const dealMeta = (id) => meta.get(id) ?? null;

/** The deal's approval rows from the server. */
export const getApprovals = (id) => approvals.get(id) ?? [];

// --- Writes (same names and behaviour as before) -----------------------------------------

/**
 * Build the dashboard row from a triage result, keeping the full payload so
 * the Triage window can rehydrate after a refresh.
 */
export function saveDealFromTriage(dealId, triage, extra = {}) {
  const client = triage?.deal_vitals?.client_name ?? triage?.client_name ?? 'Unknown Client';
  const deal = {
    id: dealId,
    name: `${client} RFP`,
    client,
    stage: 'triage',
    lastUpdated: new Date().toISOString().slice(0, 10),
    decision: triage?.triage_decision === 'NO_BID' ? 'NO_BID' : 'BID',
    score: Number(triage?.deal_viability_score) || 0,
    createdAt: Date.now(),
    triage,
    ...extra,
  };
  deals.set(dealId, deal);
  if (!meta.has(dealId)) meta.set(dealId, { access: 'owner', saved: false });
  notify();
  persist(dealId);
  return deal;
}

/** Apply `change(deal)` to one deal and save it. Returns the new deal. */
function mutateDeal(id, change) {
  const deal = deals.get(id);
  if (!deal) return null;
  const next = { ...change(deal), lastUpdated: new Date().toISOString().slice(0, 10) };
  deals.set(id, next);
  notify();
  persist(id);
  return next;
}

/**
 * Save a team edit to one triage field. The agent's original payload is kept
 * once, on the first edit, so what the team changed can always be told apart
 * from what the agents returned.
 */
export function setTriageField(id, path, value) {
  return mutateDeal(id, (deal) => ({
    ...deal,
    triageOriginal: deal.triageOriginal ?? deal.triage,
    triage: setPath(deal.triage, path, value),
    triageEdits: [...new Set([...(deal.triageEdits ?? []), path])],
  }));
}

/** Apply a Triage re-run (gaps filled, first-run findings and team edits kept). */
export function applyTriageRerun(id, merged, rerun) {
  return mutateDeal(id, (deal) => ({
    ...deal,
    triageOriginal: deal.triageOriginal ?? deal.triage,
    triage: merged,
    triageReruns: [...(deal.triageReruns ?? []), rerun],
    ...(rerun.workbook && !deal.workbook ? { workbook: rerun.workbook } : {}),
  }));
}

/**
 * Store a stage agent's result on the deal as `<stage>`, with run details as
 * `<stage>Run`. Earlier edits to that stage (`<stage>View`) are dropped.
 */
export function saveStageResult(id, stage, output, runInfo = {}) {
  return mutateDeal(id, (deal) => ({
    ...deal,
    stage,
    [stage]: output,
    [`${stage}Run`]: { ...runInfo, generatedAt: Date.now() },
    [`${stage}View`]: null,
  }));
}

/** Persist a stage's window as the team has edited it. */
export function saveStageView(id, stage, view) {
  return mutateDeal(id, (deal) => ({ ...deal, [`${stage}View`]: view }));
}

export const saveStrategy = (id, strategy, runInfo) => saveStageResult(id, 'strategy', strategy, runInfo);
export const saveStrategyView = (id, view) => saveStageView(id, 'strategy', view);

/** Move a deal along the workflow (triage -> strategy -> ...). */
export function updateDealStage(id, stage) {
  return mutateDeal(id, (deal) => ({ ...deal, stage }));
}

/** Forget the in-memory copy (the server keeps the deals). */
export function clearDeals() {
  hydrateDeals([]);
}

// --- Approvals ----------------------------------------------------------------------

/**
 * Owner only: set the approval roles and who is assigned to each.
 * @param {{ role: string, assignee_id: string|null, brief?: any }[]} list
 */
export async function setApprovers(id, list) {
  const { approvals: rows } = await api(`/api/deals/${encodeURIComponent(id)}/approvals`, { method: 'PUT', body: { approvals: list } });
  approvals.set(id, rows);
  notify();
  return rows;
}

/** Assignee only: approve or reject. Who and when are recorded by the server. */
export async function decideApproval(id, approvalId, decision) {
  const { approval } = await api(`/api/deals/${encodeURIComponent(id)}/approvals/${encodeURIComponent(approvalId)}/decision`, {
    method: 'POST',
    body: { decision },
  });
  approvals.set(id, getApprovals(id).map((a) => (a.id === approval.id ? approval : a)));
  notify();
  return approval;
}
