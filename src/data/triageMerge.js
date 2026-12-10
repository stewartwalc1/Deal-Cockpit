// Merge a second Triage run into the first, filling only the gaps.
//
// The research agents sometimes come back with "Not found" on a first pass and
// find it on a second. A re-run should add what the second pass found without
// losing anything the first pass (or the team) already had:
//
//   - a value the first run found is kept, even if the second run missed it
//   - a field the team edited is never touched
//   - an empty or "not found" field takes the second run's value
//   - a list of strings gains the second run's new items
//
// The decision and score are kept from the first run; the second run's
// verdict is reported alongside so the team can decide whether it matters.

const NOT_FOUND =
  /^\s*(not (stated|found|specified|available|provided|mentioned|disclosed|identified|known|applicable|publicly (available|disclosed))|no (data|information|details?|public information)( (found|available))?|information not (found|available)|unknown|n\/?a|tbd|to be (confirmed|determined)|none (found|identified|available)|unable to (find|determine|locate))\b/i;

/** True for a value that carries no finding: empty, or a "not found" phrase. */
export function isEmptyValue(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string') return !v.trim() || NOT_FOUND.test(v);
  if (Array.isArray(v)) return v.length === 0 || v.every(isEmptyValue);
  if (typeof v === 'object') return Object.keys(v).length === 0 || Object.values(v).every(isEmptyValue);
  return false; // numbers and booleans are findings
}

const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const KEEP_FROM_FIRST = new Set(['triage_decision', 'deal_viability_score']);
// Run bookkeeping, not findings.
const SKIP = new Set(['sessionId', 'session_id', 'run_id', 'timestamp', 'generated_at']);

/** Paths in `locked` (team edits) cover their children too. */
const isLocked = (path, locked) => locked.some((p) => path === p || path.startsWith(`${p}.`));

/**
 * @param {object} first   the current triage (including team edits)
 * @param {object} second  the re-run's output
 * @param {string[]} [locked] paths the team edited
 * @returns {{ merged: object, filled: string[], added: string[] }}
 */
export function mergeTriage(first, second, locked = []) {
  const filled = [];
  const added = [];

  const walk = (a, b, path) => {
    if (path && (isLocked(path, locked) || SKIP.has(path.split('.').pop()))) return a;
    if (b === undefined) return a;
    // Sections are merged field by field, so a team edit inside an otherwise
    // empty section is still protected.
    if (isPlainObject(a) && isPlainObject(b)) {
      const out = { ...a };
      for (const key of Object.keys(b)) {
        const childPath = path ? `${path}.${key}` : key;
        out[key] = walk(a[key], b[key], childPath);
      }
      return out;
    }
    if (isEmptyValue(a)) {
      if (isEmptyValue(b)) return a ?? b;
      filled.push(path);
      return b;
    }
    if (Array.isArray(a) && Array.isArray(b) && a.every((x) => typeof x === 'string') && b.every((x) => typeof x === 'string')) {
      const seen = new Set(a.map((x) => x.trim().toLowerCase()));
      const extra = b.filter((x) => !isEmptyValue(x) && !seen.has(x.trim().toLowerCase()));
      if (extra.length) added.push(path);
      return extra.length ? [...a, ...extra] : a;
    }
    return a; // the first run's finding stands
  };

  const merged = { ...(first ?? {}) };
  for (const key of Object.keys(second ?? {})) {
    if (KEEP_FROM_FIRST.has(key) && !isEmptyValue(first?.[key])) continue;
    merged[key] = walk(first?.[key], second[key], key);
  }
  return { merged, filled, added };
}

// Empty on purpose, not missing findings: internal ids, decline drafts on a
// BID, "nothing missing" lists, and summaries that repeat fields counted
// elsewhere (deal vitals repeats commercial hints; scoring repeats the rest).
const NOT_A_GAP = new Set(['deal_id', 'gap_count', 'decline_email_draft', 'internal_decline_summary', 'not_counted', 'ingestion_check']);
const DERIVED = ['deal_vitals', 'scoring_points', 'scoring_breakdown', 'scoring_rationale'];
const notAGap = (path) => {
  const key = path.split('.').pop();
  return NOT_A_GAP.has(key) || /_gaps$/.test(key) || DERIVED.some((d) => path === d || path.startsWith(`${d}.`));
};

// Fields read from the client's documents: if the RFP does not state them, a
// re-run will not find them either. The rest come from web research.
const FROM_DOCUMENTS = /^(client_name|source_summary|scope_and_requirements|stated_timeline|commercial_hints|stated_strategic_priorities)(\.|$)/;

/** "documents" when the field comes from the RFP itself, "research" otherwise. */
export const gapSource = (path) => (FROM_DOCUMENTS.test(path) ? 'documents' : 'research');

/** Every empty or "not found" finding in a triage payload, as dotted paths. */
export function listGaps(triage, locked = []) {
  const gaps = [];
  const walk = (v, path) => {
    if (path && (isLocked(path, locked) || SKIP.has(path.split('.').pop()) || notAGap(path))) return;
    if (isPlainObject(v) && Object.keys(v).length) {
      for (const [k, child] of Object.entries(v)) walk(child, path ? `${path}.${k}` : k);
      return;
    }
    if (isEmptyValue(v)) gaps.push(path);
  };
  walk(triage ?? {}, '');
  return gaps;
}

/** "company_and_business.revenue_and_employees" -> "Company and business › Revenue and employees". */
export function pathLabel(path) {
  return path
    .split('.')
    .map((p) => p.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()))
    .join(' › ');
}
