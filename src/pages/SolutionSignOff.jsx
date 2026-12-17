import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { dealMeta, decideApproval, useDealStore, getApprovals, getDeal, saveStageView, saveStageResult, setApprovers } from '../data/dealStore.js';
import { currentUser, searchUsers } from '../data/session.js';
import { buildSignoffView, leverSummary, withoutSamples, missingSignoffKeys, signoffDetailFor, signoffForHandoff, totalFte } from '../data/signoff.js';
import { buildStrategyView, strategyForHandoff } from '../data/strategy.js';
import { extractStructuredOutput, startSignoff } from '../services/orchestrationAPI.js';
import { startStoryboard } from '../services/storyboardAPI.js';
import { useRuns } from '../runs/RunsProvider.jsx';
import {
  ApproverBrief,
  BenchmarkSources,
  DataTable,
  DeliveryDetail,
  DetailSection,
  PricingCard,
  ReadinessCard,
  RoiWorkings,
  ScopeDetail,
  levelChip,
} from '../components/SignoffDetail.jsx';
import EditableText from '../components/EditableText.jsx';
import { linkify } from '../utils/formatters.jsx';
import { buildClientTemplates } from '../data/clientTemplates.js';
import { ClientTemplateCard, VolumeSizingCard } from '../components/ClientTemplates.jsx';
import { downloadPricingWorkbook } from '../data/pricingWorkbook.js';
import LeverPanel from '../components/LeverPanel.jsx';
import { applyLevers, buildLeverBase, defaultSettings, normalizeSettings } from '../data/levers.js';

const cardClass = 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm';
const TIER_COLORS = ['bg-brand-700', 'bg-brand-500', 'bg-sky-400', 'bg-sky-300', 'bg-slate-400'];

/** Where a section's content came from. Sample copy is flagged so it never passes as a finding. */
function SourceChip({ source }) {
  const styles = {
    live: ['From this run', 'bg-emerald-50 text-emerald-700 ring-emerald-200'],
    strategy: ['From Strategy', 'bg-indigo-50 text-indigo-700 ring-indigo-200'],
    edited: ['Edited by team', 'bg-brand-50 text-brand-800 ring-brand-200'],
    adjusted: ['Adjusted by levers', 'bg-violet-100 text-violet-800 ring-violet-300'],
    sample: ['Not in this run', 'bg-slate-100 text-slate-600 ring-slate-300'],
  };
  const [label, tone] = styles[source] ?? styles.sample;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tone}`}>{label}</span>;
}

function SectionCard({ label, title, source, children }) {
  return (
    <section className={`${cardClass} flex flex-col`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">{label}</p>
        {source && <SourceChip source={source} />}
      </div>
      <h3 className="mt-1 text-lg font-semibold text-slate-900">{title}</h3>
      <div className="mt-5 flex-1">{children}</div>
    </section>
  );
}

const removeBtn =
  'shrink-0 rounded p-1 text-xs text-slate-300 hover:bg-rose-50 hover:text-rose-600 print:hidden';
const addBtn = 'mt-3 text-xs font-medium text-brand-700 hover:underline print:hidden';

function ResourcePyramid({ staffing, onChange }) {
  const total = totalFte(staffing);
  const nums = staffing.map((s) => Number(String(s.fte).replace(/[^\d.]/g, '')) || 0);
  const max = Math.max(1, ...nums);
  const set = (i, field, value) => onChange(staffing.map((s, j) => (j === i ? { ...s, [field]: value } : s)));

  return (
    <div className="space-y-5">
      <div className="flex flex-col items-center gap-1.5">
        {staffing.map((s, i) => (
          <div
            key={i}
            style={{ width: `${Math.max((nums[i] / max) * 100, 20)}%` }}
            className={`${TIER_COLORS[i % TIER_COLORS.length]} flex h-9 items-center justify-center rounded text-sm font-semibold text-white`}
          >
            {s.fte || '?'} FTE
          </div>
        ))}
      </div>

      <ul className="space-y-3">
        {staffing.map((s, i) => (
          <li key={i} className="flex gap-3 text-sm">
            <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-sm ${TIER_COLORS[i % TIER_COLORS.length]}`} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-1 font-medium text-slate-900">
                <EditableText value={s.tier} onChange={(v) => set(i, 'tier', v)} placeholder="Tier" />
                <span className="font-normal text-slate-500">(</span>
                <EditableText value={s.location} allowEmpty onChange={(v) => set(i, 'location', v)} placeholder="location" className="font-normal text-slate-500" />
                <span className="font-normal text-slate-500">):</span>
                <EditableText value={s.fte} allowEmpty onChange={(v) => set(i, 'fte', v)} placeholder="?" />
                <span>FTEs</span>
              </div>
              <EditableText value={s.roles} allowEmpty multiline onChange={(v) => set(i, 'roles', v)} placeholder="Roles" className="text-slate-600" />
              {s.roleDetail?.length > 0 && (
                <details className="mt-1.5 text-xs">
                  <summary className="cursor-pointer font-semibold text-brand-700">Role breakdown</summary>
                  <ul className="mt-1.5 space-y-1.5">
                    {s.roleDetail.map((d) => (
                      <li key={d.role}>
                        <span className="font-semibold text-slate-800">{d.role}</span>
                        {d.fte && <span className="text-slate-500"> · {d.fte} FTE</span>}
                        {d.responsibilities && <p className="text-slate-500">{d.responsibilities}</p>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            <button type="button" onClick={() => onChange(staffing.filter((_, j) => j !== i))} className={removeBtn} aria-label="Remove tier" title="Remove tier">
              ✕
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => onChange([...staffing, { tier: 'New tier', location: '', fte: '', roles: '' }])}
        className={addBtn}
      >
        + Add tier
      </button>

      <p className="border-t border-slate-100 pt-3 text-sm font-semibold text-slate-700">
        Total: {total !== null ? `${total} FTEs` : '—'}
      </p>
    </div>
  );
}

function MilestoneTracker({ milestones, onChange }) {
  const set = (i, field, value) => onChange(milestones.map((m, j) => (j === i ? { ...m, [field]: value } : m)));
  return (
    <>
      <ol className="relative">
        {milestones.map((m, i) => (
          <li key={i} className="relative flex gap-4 pb-6 last:pb-0">
            {i < milestones.length - 1 && <span className="absolute left-4 top-8 h-full w-0.5 -translate-x-1/2 bg-brand-100" />}
            <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <EditableText
                value={m.when}
                allowEmpty
                onChange={(v) => set(i, 'when', v)}
                placeholder="Add timeframe"
                className="text-xs font-semibold uppercase tracking-wider text-brand-600"
              />
              <EditableText
                value={m.label}
                multiline
                onChange={(v) => set(i, 'label', v)}
                className="mt-0.5 text-sm font-medium text-slate-800"
              />
              {(m.activities?.length > 0 || m.exitCriteria?.length > 0 || m.dependencies?.length > 0) && (
                <details className="mt-1.5 text-xs">
                  <summary className="cursor-pointer font-semibold text-brand-700">Activities &amp; exit criteria</summary>
                  {[
                    ['Key activities', m.activities],
                    ['Exit criteria', m.exitCriteria],
                    ['Client dependencies', m.dependencies],
                  ].map(([label, items]) =>
                    items?.length ? (
                      <div key={label} className="mt-2">
                        <p className="font-semibold uppercase tracking-wider text-slate-400">{label}</p>
                        <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-slate-600">
                          {items.map((x, k) => (
                            <li key={k}>{x}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null
                  )}
                </details>
              )}
            </div>
            <button type="button" onClick={() => onChange(milestones.filter((_, j) => j !== i))} className={removeBtn} aria-label="Remove milestone" title="Remove milestone">
              ✕
            </button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => onChange([...milestones, { when: '', label: 'New milestone' }])} className={addBtn}>
        + Add milestone
      </button>
    </>
  );
}

/** "-$84K", "(-8%)", "−7.7%": a loss, which must not be styled as savings. */
const isNegative = (v) => /^\s*\(?\s*[-−]/.test(String(v ?? ''));

function CostTakeout({ commercials, onChange, roi }) {
  const set = (i, field, value) => onChange(commercials.map((c, j) => (j === i ? { ...c, [field]: value } : c)));
  return (
    <>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {commercials.map((c, i) => (
          <div key={i} className="relative rounded-lg bg-slate-50 p-4">
            <button
              type="button"
              onClick={() => onChange(commercials.filter((_, j) => j !== i))}
              className={`${removeBtn} absolute right-1 top-1`}
              aria-label="Remove figure"
              title="Remove figure"
            >
              ✕
            </button>
            <dt className="pr-5 text-xs font-medium text-slate-500">
              <EditableText value={c.label} onChange={(v) => set(i, 'label', v)} />
            </dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <EditableText
                value={c.value}
                onChange={(v) => set(i, 'value', v)}
                className={`text-2xl font-bold tracking-tight ${isNegative(c.value) ? 'text-rose-600' : 'text-slate-900'}`}
              />
              <EditableText
                value={c.note}
                allowEmpty
                onChange={(v) => set(i, 'note', v)}
                placeholder="+ note"
                render={(t) => (
                  <span
                    className={`rounded-full px-2 py-0.5 text-sm font-semibold ${
                      isNegative(t) ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {t}
                  </span>
                )}
                className="text-xs text-slate-400"
              />
            </dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={() => onChange([...commercials, { label: 'New figure', value: '—', note: '' }])} className={addBtn}>
        + Add figure
      </button>
      {roi?.rows.some((r) => /estimat/i.test(r.basis ?? '')) && (
        <p className="mt-3 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
          The current run-rate is an <span className="font-semibold">estimate</span>: the client did not provide a cost
          baseline. Confirm it before these savings go in front of the client.
        </p>
      )}
      <RoiWorkings roi={roi} />
    </>
  );
}

/** An editable bullet list. Clearing a bullet removes it. */
function ListCard({ title, items, source, onChange, bullet, bulletClass, addLabel, empty }) {
  const setItem = (i, v) => onChange(v ? items.map((x, j) => (j === i ? v : x)) : items.filter((_, j) => j !== i));
  return (
    <section className={cardClass}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
        {source !== 'live' && items.length > 0 && <SourceChip source={source} />}
      </div>
      {items.length === 0 && <p className="mt-2 text-sm italic text-slate-400">{empty}</p>}
      <ul className="mt-3 space-y-2 text-sm text-slate-700">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2">
            <span className={bulletClass}>{bullet}</span>
            <EditableText multiline allowEmpty value={item} onChange={(v) => setItem(i, v)} render={linkify} className="flex-1" />
          </li>
        ))}
        <li className="print:hidden">
          <EditableText multiline value="" onChange={(v) => onChange([...items, v])} placeholder={addLabel} className="text-xs text-slate-400" />
        </li>
      </ul>
    </section>
  );
}

function StatusIcon({ status }) {
  if (status === 'approved') {
    return (
      <svg className="h-6 w-6 shrink-0 text-emerald-600" viewBox="0 0 24 24" fill="currentColor" aria-label="Approved">
        <path fillRule="evenodd" d="M12 2.25a9.75 9.75 0 100 19.5 9.75 9.75 0 000-19.5zm4.28 7.53a.75.75 0 00-1.06-1.06l-4.47 4.47-1.97-1.97a.75.75 0 10-1.06 1.06l2.5 2.5a.75.75 0 001.06 0l5-5z" clipRule="evenodd" />
      </svg>
    );
  }
  if (status === 'rejected') {
    return (
      <svg className="h-6 w-6 shrink-0 text-rose-600" viewBox="0 0 24 24" fill="currentColor" aria-label="Rejected">
        <path fillRule="evenodd" d="M12 2.25a9.75 9.75 0 100 19.5 9.75 9.75 0 000-19.5zM9.53 8.47a.75.75 0 00-1.06 1.06L10.94 12l-2.47 2.47a.75.75 0 101.06 1.06L12 13.06l2.47 2.47a.75.75 0 101.06-1.06L13.06 12l2.47-2.47a.75.75 0 00-1.06-1.06L12 10.94 9.53 8.47z" clipRule="evenodd" />
      </svg>
    );
  }
  return (
    <svg className="h-6 w-6 shrink-0 text-amber-500" viewBox="0 0 24 24" fill="currentColor" aria-label="Pending">
      <path fillRule="evenodd" d="M12 2.25a9.75 9.75 0 100 19.5 9.75 9.75 0 000-19.5zM12.75 6a.75.75 0 00-1.5 0v6c0 .2.08.39.22.53l3 3a.75.75 0 101.06-1.06l-2.78-2.78V6z" clipRule="evenodd" />
    </svg>
  );
}

const APPROVAL_TONE = {
  approved: ['border-emerald-200 bg-emerald-50', 'text-emerald-700'],
  rejected: ['border-rose-200 bg-rose-50', 'text-rose-700'],
  pending: ['border-amber-200 bg-amber-50', 'text-amber-700'],
};

/**
 * The view's approvals with the recorded decisions from the server, matched
 * by role. The server is the record of who approved and when.
 */
function withServerApprovals(approvals, rows) {
  return approvals.map((a) => {
    const r = rows.find((x) => x.role === a.role);
    if (!r) return { ...a, status: 'pending', by: '', at: null, reopened: false, assigneeId: null, assignee: '' };
    return {
      ...a,
      approvalId: r.id,
      status: r.status,
      by: r.decided_by_name ?? '',
      at: r.decided_at,
      reopened: Boolean(r.reopened),
      assigneeId: r.assignee_id,
      assignee: r.assignee_name ?? '',
    };
  });
}

/** Typeahead over /api/users to choose an approver. */
function ApproverPicker({ value, onPick }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const t = setTimeout(() => {
      searchUsers(q)
        .then((u) => live && setResults(u))
        .catch(() => live && setResults([]));
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open]);
  return (
    <div className="relative mt-2">
      <input
        type="text"
        value={open ? q : value}
        placeholder="Assign approver…"
        onFocus={() => {
          setQ('');
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
        className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
        aria-label="Assign approver"
      />
      {open && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-md border border-slate-200 bg-white text-xs shadow-lg">
          {results.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(u);
                  setOpen(false);
                }}
                className="block w-full px-2 py-1.5 text-left hover:bg-brand-50"
              >
                <span className="font-medium text-slate-800">{u.name}</span> <span className="text-slate-400">{u.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Approvals: the agent suggests the roles; the deal owner assigns a person to
 * each, and only that person can approve or reject. Decisions are recorded by
 * the server (who and when come from the signed-in session).
 */
function ApprovalPanel({ dealId, approvals, adjusted }) {
  const me = currentUser();
  const isOwner = dealMeta(dealId)?.access === 'owner';
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const approvedCount = approvals.filter((a) => a.status === 'approved').length;

  const act = async (key, fn) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const assign = (i, user) =>
    act(`assign-${i}`, () =>
      setApprovers(
        dealId,
        approvals.map((a, j) => ({ role: a.role, assignee_id: j === i ? user.id : a.assigneeId, brief: a.brief ?? null }))
      )
    );

  const detail = (a) => {
    const when = a.at ? new Date(a.at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    if (a.status === 'approved') return `Approved by ${a.by || 'unknown'}${when ? ` (${when})` : ''}`;
    if (a.status === 'rejected') return `Rejected by ${a.by || 'unknown'}${when ? ` (${when})` : ''}`;
    if (a.reopened) return 'Pending review: reopened because the numbers changed after approval';
    if (!a.assigneeId) return 'Not assigned yet';
    return `Pending review by ${a.assignee}`;
  };

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">Stakeholder Sign-off Status</h3>
        <span className="text-sm text-slate-500">
          {approvedCount} of {approvals.length} approved
        </span>
      </div>
      {adjusted && (
        <p className="mt-2 rounded-md bg-violet-50 px-3 py-2 text-xs text-violet-800">
          The approver briefs were written by the agent for its original quote. The levers have changed the numbers:
          approve against the adjusted figures in Sections A, B and C.
        </p>
      )}
      {error && <p className="mt-2 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {approvals.map((a, i) => {
          const [box, tone] = APPROVAL_TONE[a.status] ?? APPROVAL_TONE.pending;
          const mine = Boolean(me && a.assigneeId === me.id && a.approvalId);
          const why = mine ? '' : a.assigneeId ? `Only ${a.assignee} can decide this approval` : 'Assign an approver first';
          return (
            <div key={a.role} className={`rounded-lg border p-4 ${box}`}>
              <div className="flex items-start gap-3">
                <StatusIcon status={a.status} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">{a.role}</p>
                  <p className={`text-sm ${tone}`}>{detail(a)}</p>
                  {isOwner ? (
                    <ApproverPicker value={a.assignee} onPick={(u) => assign(i, u)} />
                  ) : (
                    a.assignee && <p className="mt-1 text-xs text-slate-500">Approver: {a.assignee}</p>
                  )}
                </div>
              </div>
              <ApproverBrief brief={a.brief} />
              <div className="mt-3 flex flex-wrap gap-2 print:hidden">
                {['approved', 'rejected'].map((decision) => (
                  <button
                    key={decision}
                    type="button"
                    disabled={!mine || busy !== null || a.status === decision}
                    title={why || undefined}
                    onClick={() => act(`${decision}-${i}`, () => decideApproval(dealId, a.approvalId, decision))}
                    className={
                      decision === 'approved'
                        ? 'rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40'
                        : 'rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40'
                    }
                  >
                    {decision === 'approved' ? 'Approve' : 'Reject'}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RunStatus({ dealId, hasRun, missing, failedNodes, generatedAt }) {
  if (!hasRun) {
    return (
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span className="font-semibold">No sign-off package has been generated for this deal yet</span>, so the
        sections below are empty. Go back to{' '}
        <Link to={`/deal/${dealId}/strategy`} className="font-semibold underline">
          Strategy
        </Link>{' '}
        and click <span className="font-semibold">Proceed to Solution Sign-Off</span>.
      </div>
    );
  }
  if (missing.length === 0 && failedNodes.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        Generated by the Sign-Off agent{generatedAt ? ` on ${new Date(generatedAt).toLocaleString()}` : ''}. Click any
        text to edit; changes and approvals are saved.
      </p>
    );
  }
  return (
    <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">The Sign-Off agent&apos;s output did not fill every section</p>
      {missing.length > 0 && (
        <p className="mt-1">
          Missing or empty: <span className="font-mono text-xs">{missing.join(', ')}</span>. Those sections are left
          empty, marked <span className="font-semibold">Not in this run</span> (see docs/signoff-agent-schema.md).
        </p>
      )}
      {failedNodes.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-lg bg-white/70 px-3 py-2 text-xs">
          {failedNodes.map((f) => (
            <li key={f.node}>
              <span className="font-mono font-semibold">{f.node}</span> — {f.error}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function SolutionSignOff() {
  // Re-render when approvals are assigned or decided, or the deal is saved.
  useDealStore();
  const { dealId } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();

  const stored = getDeal(dealId);
  const output = stored?.signoff ?? state?.signoff ?? null;
  const runInfo = stored?.signoffRun ?? state ?? {};
  const dealName = stored?.name ?? 'Untitled Deal';

  // The delivery model the Strategy window settled on, including a team override.
  const sv = stored?.strategyView?.deliveryModel;
  const strategyModel = sv ? (sv.override ? sv.manual : sv.ai) : null;

  // The client's workbook (read at intake) gives the pricing, SLA and
  // transition templates and the volumes staffing is sized from.
  const workbook = stored?.workbook ?? null;
  const [view, setView] = useState(() => {
    const v = stored?.signoffView ? withoutSamples(stored.signoffView) : buildSignoffView(output, strategyModel);
    return v.templates ? v : { ...v, templates: buildClientTemplates(output, workbook) };
  });

  // Persist edits, but not the first render (see StrategyViewer for why).
  const touched = useRef(false);
  useEffect(() => {
    if (touched.current && stored) saveStageView(dealId, 'signoff', view);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (field, section) => (value) => {
    touched.current = true;
    setView((v) => ({ ...v, [field]: value, sources: section ? { ...v.sources, [section]: 'edited' } : v.sources }));
  };

  // --- Commercial levers: recalculate A, B and C from the agent's quote.
  const leverBase = useMemo(() => buildLeverBase(output), [output]);
  const leverSettings = leverBase ? normalizeSettings(leverBase, view.levers?.settings ?? defaultSettings(leverBase)) : null;
  const changeLevers = (settings, rateCard) => {
    touched.current = true;
    setView((v) => {
      const next = applyLevers(v, leverBase, settings);
      return rateCard ? { ...next, levers: { ...next.levers, rateCard } } : next;
    });
  };
  const resetLevers = () => {
    touched.current = true;
    setView((v) => {
      const next = applyLevers(v, leverBase, defaultSettings(leverBase));
      return { ...next, levers: { ...next.levers, rateCard: null } };
    });
  };

  const updateTemplate = (part) => (value) => {
    touched.current = true;
    setView((v) => {
      const next = {
        ...v,
        templates: { ...v.templates, [part]: value, sources: { ...v.templates.sources, [part]: 'edited' } },
      };
      // Volume-based sizing feeds the levers: keep A, B and C in step.
      return part === 'sizing' && next.levers?.settings?.sizing === 'volumes' ? applyLevers(next, leverBase, next.levers.settings) : next;
    });
  };

  // --- The filled-in client pricing workbook (dollar figures live here, not in the deck).
  const [workbookState, setWorkbookState] = useState(null);
  const downloadWorkbook = async () => {
    setWorkbookState({ busy: true });
    try {
      const r = await downloadPricingWorkbook({ dealId, dealName, view: shown, detail: signoffDetailFor(view, output) });
      setWorkbookState({
        note:
          r.mode === 'client-file'
            ? `Filled ${r.written} cell${r.written === 1 ? '' : 's'} in the client's workbook and added a GEP Response Summary sheet.`
            : 'No client workbook was kept for this deal, so a new workbook was built with the same sections.',
      });
    } catch (e) {
      console.error(e);
      setWorkbookState({ error: `Could not build the workbook: ${e.message}` });
    }
  };

  const missing = output ? missingSignoffKeys(output) : [];
  const detail = signoffDetailFor(view, output);
  const failedNodes = runInfo.failedNodes ?? [];
  const approvals = withServerApprovals(view.approvals, getApprovals(dealId));
  const shown = { ...view, approvals };
  const pending = approvals.filter((a) => a.status !== 'approved');
  const rejected = approvals.filter((a) => a.status === 'rejected');

  // --- Storyboard generation: hand the approved package to the next agent.
  const { startRun, activeRun, bringToFront } = useRuns();
  const hasStoryboard = Boolean(stored?.storyboard);

  const generateStoryboard = () => {
    const running = activeRun('storyboard', dealId);
    if (running) return bringToFront(running.id);
    if (rejected.length > 0) {
      window.alert(`${rejected.map((a) => a.role).join(', ')} rejected this package. Adjust it, or reset that approval, before continuing.`);
      return;
    }
    if (pending.length > 0 && !window.confirm(`${pending.length} approval${pending.length === 1 ? ' is' : 's are'} still pending. Generate the storyboard anyway?`)) {
      return;
    }
    const current = getDeal(dealId) ?? stored;
    if (current?.storyboardView && !window.confirm('Regenerating replaces the current storyboard, including edits made there. Continue?')) {
      return;
    }

    const { approvedSolution, solutionPackage, storyboardBrief, slideDataPack, editedSections } = signoffForHandoff(shown, output);
    const triage = current?.triage ?? null;
    const strategyView = current?.strategyView ?? (current?.strategy ? buildStrategyView(current.strategy) : null);
    const strategy = strategyView ? strategyForHandoff(strategyView, current.strategy, triage).strategy : null;
    const editNote = editedSections.length
      ? ` with ${editedSections.length} section${editedSections.length === 1 ? '' : 's'} edited by the team`
      : '';

    startRun({
      kind: 'storyboard',
      dealId,
      title: 'Building Proposal Storyboard',
      failTitle: 'Storyboard could not be generated',
      doneLabel: 'Storyboard ready',
      subject: current?.client ?? dealName,
      detail: `Sending the approved sign-off package${editNote} to the Storyboard agent.`,
      task: async (onEvent) => {
        const events = await startStoryboard({
          deal: { id: dealId, client: current?.client ?? dealName, decision: current?.decision, score: current?.score },
          approvedSolution,
          solutionPackage,
          storyboardBrief,
          slideDataPack,
          editedSections,
          strategy,
          triage,
          onEvent,
        });
        const structured = extractStructuredOutput(events);
        if (!structured) throw new Error('The Storyboard orchestration finished without returning a result.');
        const info = {
          sessionId: structured.sessionId,
          shapes: structured.shapes,
          failedNodes: structured.failedNodes,
          dataKeys: Object.keys(structured.data),
        };
        saveStageResult(dealId, 'storyboard', structured.data, info);
        return { path: `/deal/${dealId}/storyboard`, state: { storyboard: structured.data, ...info } };
      },
    });
  };

  // --- Re-run the Sign-Off agent with an uploaded rate card and the levers.
  const rerunningSignoff = Boolean(activeRun('signoff', dealId));
  const rerunSignoff = () => {
    const running = activeRun('signoff', dealId);
    if (running) return bringToFront(running.id);
    if (!window.confirm('Re-running replaces this Sign-Off package, including edits and recorded approvals, with a new one built on the uploaded rate card. Continue?')) {
      return;
    }
    const current = getDeal(dealId) ?? stored;
    const triage = current?.triage ?? null;
    const strategyView = current?.strategyView ?? (current?.strategy ? buildStrategyView(current.strategy) : null);
    const { strategy, editedSections } = strategyView
      ? strategyForHandoff(strategyView, current.strategy, triage)
      : { strategy: null, editedSections: [] };
    const card = view.levers?.rateCard;
    startRun({
      kind: 'signoff',
      dealId,
      title: 'Rebuilding Solution Sign-Off Package',
      failTitle: 'Sign-off package could not be rebuilt',
      doneLabel: 'Sign-off package ready',
      subject: current?.client ?? dealName,
      detail: `Sending the strategy, the rate card ${card?.fileName ?? ''} and the team's lever settings to the Sign-Off agent.`,
      task: async (onEvent) => {
        const events = await startSignoff({
          deal: { id: dealId, client: current?.client ?? dealName, decision: current?.decision, score: current?.score },
          strategy,
          editedSections,
          triage,
          workbook: current?.workbook ?? null,
          rateCard: card
            ? {
                file_name: card.fileName,
                sheet: card.sheet,
                rate_unit_in_file: card.unit,
                loaded_annual_cost_per_fte_by_shore: card.rates,
                rows: card.rows.map((r) => ({ shore: r.shore, location: r.label, role: r.role || null, loaded_annual_cost_per_fte: r.annual })),
              }
            : null,
          levers: leverSummary(view.levers),
          onEvent,
        });
        const structured = extractStructuredOutput(events);
        if (!structured) throw new Error('The Sign-Off orchestration finished without returning a result.');
        const info = {
          sessionId: structured.sessionId,
          shapes: structured.shapes,
          failedNodes: structured.failedNodes,
          dataKeys: Object.keys(structured.data),
        };
        saveStageResult(dealId, 'signoff', structured.data, info);
        return { path: `/deal/${dealId}/signoff`, state: { signoff: structured.data, ...info } };
      },
    });
  };

  const downloadRun = () => {
    const payload = {
      deal: { id: dealId, name: dealName },
      exportedAt: new Date().toISOString(),
      sessionId: runInfo.sessionId ?? null,
      dataFoundIn: runInfo.shapes ?? [],
      failedNodes,
      missing,
      received: output,
      teamView: view,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dealId}-signoff-run.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Window 4 · Internal Approval Gate</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Solution Alignment &amp; Approval: {dealName}</h2>
          </div>
          {output && (
            <button
              type="button"
              onClick={downloadRun}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 print:hidden"
            >
              Download run data (JSON)
            </button>
          )}
        </div>
        <RunStatus dealId={dealId} hasRun={Boolean(output)} missing={missing} failedNodes={failedNodes} generatedAt={runInfo.generatedAt} />
        {output && stored?.strategyRun?.generatedAt > (runInfo.generatedAt ?? 0) && (
          <div role="alert" className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span className="font-semibold">The strategy was regenerated after this package was built.</span> These
            figures may not match it. Use <span className="font-semibold">Regenerate Sign-Off Package</span> on the{' '}
            <Link to={`/deal/${dealId}/strategy`} className="font-semibold underline">
              Strategy
            </Link>{' '}
            page to rebuild from the current strategy.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-900 px-6 py-4 text-white">
        <span className="text-sm font-medium text-brand-100">Delivery Model:</span>
        <span className="rounded-full bg-blue-500/20 px-3 py-1 text-sm font-semibold ring-1 ring-blue-300/50">{view.deliveryModel}</span>
        {view.sources.deliveryModel !== 'live' && <SourceChip source={view.sources.deliveryModel} />}
        {view.templates?.operatingHours && (
          <span className="text-sm text-brand-100">
            <span className="font-medium">Client operating hours:</span> {view.templates.operatingHours}
          </span>
        )}
        {view.templates?.hasWorkbook && (
          <span className="ml-auto text-xs text-brand-200">Client workbook: {view.templates.sourceFiles.join(', ')}</span>
        )}
      </div>

      {(view.summary || output) && (
        <section className={`${cardClass} border-l-4 border-l-brand-600`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-semibold text-slate-900">Solution Summary</h3>
            {view.sources.summary !== 'live' && <SourceChip source={view.sources.summary} />}
          </div>
          <EditableText
            multiline
            allowEmpty
            value={view.summary}
            onChange={update('summary', 'summary')}
            render={(t) => <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{linkify(t)}</p>}
            placeholder="No solution summary from this run. Click to write one."
            className="mt-3"
          />
        </section>
      )}

      <ReadinessCard readiness={detail?.readiness} />

      {leverBase && leverSettings && (
        <LeverPanel
          base={leverBase}
          settings={leverSettings}
          adjusted={Boolean(view.levers?.adjusted)}
          sizing={view.templates?.sizing}
          rateCard={view.levers?.rateCard ?? null}
          onChange={changeLevers}
          onReset={resetLevers}
          onRerun={rerunSignoff}
          rerunning={rerunningSignoff}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <SectionCard label="Section A · People" title="Proposed Resource Structure" source={view.sources.staffing}>
          <ResourcePyramid staffing={view.staffing} onChange={update('staffing', 'staffing')} />
        </SectionCard>
        <SectionCard label="Section B · Timeline" title="Implementation Plan" source={view.sources.milestones}>
          <MilestoneTracker milestones={view.milestones} onChange={update('milestones', 'milestones')} />
        </SectionCard>
        <SectionCard label="Section C · ROI Model" title="Commercials & Cost Takeout" source={view.sources.commercials}>
          <CostTakeout commercials={view.commercials} onChange={update('commercials', 'commercials')} roi={detail?.roi} />
        </SectionCard>
      </div>

      {view.templates && output && (
        <VolumeSizingCard
          templates={view.templates}
          approvedFte={totalFte(view.staffing)}
          source={view.templates.sources.sizing}
          onChange={updateTemplate('sizing')}
        />
      )}

      <ClientTemplateCard
        label="Section C2 · Client Pricing Template"
        title="Pricing Lines (as the client laid them out)"
        template={view.templates?.pricing}
        source={view.templates?.sources.pricing}
        onChange={updateTemplate('pricing')}
        emptyNote="The Sign-Off agent did not fill the client's pricing lines yet. Enter prices here, or regenerate once the orchestration returns client_pricing_lines."
      />

      <PricingCard pricing={detail?.pricing} />

      {view.templates?.pricing || view.templates?.hasWorkbook || output ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 print:hidden">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-emerald-900">Client Pricing Workbook</p>
            <p className="text-sm text-emerald-800">
              {view.templates?.pricing?.fromClient
                ? "GEP's prices, SLA answers and transition plan written into the client's own workbook, plus a summary sheet."
                : 'Pricing, SLA, transition, staffing and commercials as a workbook.'}{' '}
              Dollar figures go here, not in the deck.
              {pending.length > 0 && ` Marked DRAFT until all ${approvals.length} approvals are recorded.`}
            </p>
            {workbookState?.note && <p className="mt-1 text-xs text-emerald-700">{workbookState.note}</p>}
            {workbookState?.error && <p className="mt-1 text-xs text-rose-700">{workbookState.error}</p>}
          </div>
          <button
            type="button"
            onClick={downloadWorkbook}
            disabled={workbookState?.busy}
            className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
          >
            {workbookState?.busy ? 'Building workbook…' : 'Download Pricing Workbook (.xlsx)'}
          </button>
        </div>
      ) : null}

      <ClientTemplateCard
        label="Client SLA Template"
        title="Service Levels (client's columns)"
        template={view.templates?.sla}
        source={view.templates?.sources.sla}
        onChange={updateTemplate('sla')}
        emptyNote="Not yet answered by the Sign-Off agent. Fill GEP's responses here."
      />

      <ClientTemplateCard
        label="Client Transition Template"
        title="Transition Plan (client's rows)"
        template={view.templates?.transition}
        source={view.templates?.sources.transition}
        onChange={updateTemplate('transition')}
        emptyNote="Not yet answered by the Sign-Off agent. Fill GEP's plan here."
      />

      {(detail?.resource || detail?.transition) && (
        <DetailSection title="Staffing &amp; Transition Approach">
          <DeliveryDetail resource={detail.resource} transition={detail.transition} />
        </DetailSection>
      )}

      {(detail?.towers.length > 0 || detail?.baseline) && (
        <DetailSection title="Solution Scope" count={detail.towers.length ? `${detail.towers.length} service towers` : undefined}>
          <ScopeDetail towers={detail.towers} coverage={detail.coverage} baseline={detail.baseline} />
        </DetailSection>
      )}

      {detail?.sla.length > 0 && (
        <DetailSection title="SLAs &amp; KPIs" count={detail.sla.length}>
          <DataTable
            rows={detail.sla}
            columns={[
              { key: 'kpi', label: 'KPI' },
              { key: 'target', label: 'Target' },
              { key: 'measurement', label: 'Measurement' },
              { key: 'frequency', label: 'Frequency' },
              { key: 'service_credit', label: 'Service credit' },
            ]}
          />
        </DetailSection>
      )}

      {detail?.governance.length > 0 && (
        <DetailSection title="Governance" count={detail.governance.length}>
          <DataTable
            rows={detail.governance}
            columns={[
              { key: 'forum', label: 'Forum' },
              { key: 'cadence', label: 'Cadence' },
              { key: 'attendees', label: 'Attendees' },
              { key: 'purpose', label: 'Purpose' },
            ]}
          />
        </DetailSection>
      )}

      {detail?.riskRegister.length > 0 ? (
        <DetailSection title="Risk Register" count={detail.riskRegister.length} open>
          <DataTable
            rows={detail.riskRegister}
            columns={[
              { key: 'risk', label: 'Risk' },
              { key: 'category', label: 'Category' },
              { key: 'likelihood', label: 'Likelihood', render: levelChip },
              { key: 'impact', label: 'Impact', render: levelChip },
              { key: 'mitigation', label: 'Mitigation' },
              { key: 'owner', label: 'Owner' },
            ]}
          />
        </DetailSection>
      ) : (
        <ListCard
          title="Delivery Risks"
          items={view.risks}
          source={view.sources.risks}
          onChange={update('risks', 'risks')}
          bullet="!"
          bulletClass="font-bold text-rose-600"
          addLabel="+ Add risk"
          empty="No risks from this run."
        />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <ListCard
          title="Key Assumptions"
          items={view.assumptions}
          source={view.sources.assumptions}
          onChange={update('assumptions', 'assumptions')}
          bullet="•"
          bulletClass="text-brand-600"
          addLabel="+ Add assumption"
          empty="No assumptions from this run."
        />
        <ListCard
          title="Client Dependencies"
          items={view.dependencies ?? []}
          source={view.sources.dependencies ?? 'sample'}
          onChange={update('dependencies', 'dependencies')}
          bullet="→"
          bulletClass="text-amber-600"
          addLabel="+ Add dependency"
          empty="No client dependencies from this run."
        />
        <ListCard
          title="Clarification Questions"
          items={view.questions ?? []}
          source={view.sources.questions ?? 'sample'}
          onChange={update('questions', 'questions')}
          bullet="?"
          bulletClass="font-bold text-brand-600"
          addLabel="+ Add question"
          empty="No clarification questions from this run."
        />
      </div>

      {detail?.compliance.length > 0 && (
        <DetailSection title="RFP Compliance Matrix" count={detail.compliance.length}>
          <DataTable
            rows={detail.compliance}
            columns={[
              { key: 'requirement', label: 'Requirement' },
              {
                key: 'coverage',
                label: 'Coverage',
                render: (v) => (
                  <span
                    className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold ${
                      /fully/i.test(v) ? 'bg-emerald-100 text-emerald-800' : /partial/i.test(v) ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {v}
                  </span>
                ),
              },
              { key: 'how_met', label: 'How it is met' },
            ]}
          />
        </DetailSection>
      )}

      {detail?.rates.length > 0 && (
        <DetailSection title="Benchmark Sources" count={detail.rates.length}>
          <BenchmarkSources rates={detail.rates} />
        </DetailSection>
      )}

      <ApprovalPanel dealId={dealId} approvals={approvals} adjusted={Boolean(view.levers?.adjusted)} />

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-6 sm:flex-row sm:justify-end print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          Export Sign-Off (PDF)
        </button>
        <button
          type="button"
          onClick={() => navigate(`/deal/${dealId}/strategy`)}
          className="rounded-lg border-2 border-rose-600 bg-white px-5 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2"
        >
          ↩ Reject &amp; Adjust Strategy
        </button>
        {hasStoryboard && (
          <button
            type="button"
            onClick={generateStoryboard}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Regenerate Storyboard
          </button>
        )}
        <button
          type="button"
          onClick={hasStoryboard || !output ? () => navigate(`/deal/${dealId}/storyboard`) : generateStoryboard}
          className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
        >
          {hasStoryboard ? 'Open Storyboard' : '✓ Approve & Proceed to Storyboarding'}
        </button>
      </div>
    </div>
  );
}
