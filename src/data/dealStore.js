// Session-scoped store for deals created during a run.
//
// Backed by sessionStorage: survives refreshes and navigation while the tab is
// open, and clears when it closes. That is deliberate for the prototype - the
// platform team will replace this with a real backend at deployment time.
//
// SWAP POINT: every read and write goes through this module, so replacing the
// body of these functions with API calls is the whole migration. If that
// backend is async, make these async and await them in the three callers
// (IntakePortal, DealsDashboard, TriageDashboard).

import { setPath } from '../utils/paths.js';

const STORAGE_KEY ='gep-deal-cockpit:deals:v1';

/** sessionStorage throws in some privacy modes, so every access is guarded. */
function readAll() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(deals) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(deals));
    return true;
  } catch {
    // Quota exceeded or storage blocked. The run still works; the deal just
    // will not appear on the dashboard.
    return false;
  }
}

/** Deals created this session, newest first. */
export function getDeals() {
  return readAll();
}

export function getDeal(id) {
  return readAll().find((d) => d.id === id) ?? null;
}

/**
 * Build the dashboard row from a triage result, keeping the full payload so
 * the Triage window can rehydrate after a refresh.
 *
 * @param {string} dealId
 * @param {object} triage   structured output from the orchestration
 * @param {object} [extra]  sessionId, fileIssues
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

  const deals = readAll().filter((d) => d.id !== dealId);
  writeAll([deal, ...deals]);
  return deal;
}

/** Apply `change(deal)` to one stored deal and save it. Returns the new deal. */
function mutateDeal(id, change) {
  const deals = readAll();
  const index = deals.findIndex((d) => d.id === id);
  if (index === -1) return null;
  const next = { ...change(deals[index]), lastUpdated: new Date().toISOString().slice(0, 10) };
  deals[index] = next;
  writeAll(deals);
  return next;
}

/**
 * Save a team edit to one triage field. The agent's original payload is kept
 * once, on the first edit, so what the team changed can always be told apart
 * from what the agents returned.
 *
 * @param {string} path dotted path into the triage payload
 */
export function setTriageField(id, path, value) {
  return mutateDeal(id, (deal) => ({
    ...deal,
    triageOriginal: deal.triageOriginal ?? deal.triage,
    triage: setPath(deal.triage, path, value),
    triageEdits: [...new Set([...(deal.triageEdits ?? []), path])],
  }));
}

/**
 * Apply a Triage re-run: the merged payload (gaps filled, first-run findings
 * and team edits kept), what it filled, and the second run's own verdict.
 */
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
 * `<stage>Run`. Any earlier edits to that stage (`<stage>View`) are dropped,
 * because they were made against the previous result.
 *
 * @param {'strategy'|'signoff'|'storyboard'|'delivery'} stage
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
  const deals = readAll();
  const deal = deals.find((d) => d.id === id);
  if (!deal) return null;

  deal.stage = stage;
  deal.lastUpdated = new Date().toISOString().slice(0, 10);
  writeAll(deals);
  return deal;
}

export function clearDeals() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do; the store was unavailable anyway.
  }
}
