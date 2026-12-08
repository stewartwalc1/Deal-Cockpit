// Read-only detail sections for the Solution Sign-Off window, fed by
// readSignoffDetail() in src/data/signoff.js. Each renders nothing when the
// run did not include its data.

import { linkify } from '../utils/formatters.jsx';

const cardClass = 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm';

const RECOMMENDATION_TONE = [
  [/reject|do not|decline/i, 'bg-rose-100 text-rose-800 ring-rose-300'],
  [/condition/i, 'bg-amber-100 text-amber-800 ring-amber-300'],
  [/approve|ready|proceed/i, 'bg-emerald-100 text-emerald-800 ring-emerald-300'],
];

const LEVEL_TONE = {
  high: 'bg-rose-100 text-rose-800',
  medium: 'bg-amber-100 text-amber-800',
  low: 'bg-slate-100 text-slate-600',
};

function Bullets({ items, bullet = '•', bulletClass = 'text-brand-600' }) {
  if (!items?.length) return null;
  return (
    <ul className="space-y-1.5 text-sm text-slate-700">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2">
          <span className={`shrink-0 ${bulletClass}`}>{bullet}</span>
          <span>{linkify(item)}</span>
        </li>
      ))}
    </ul>
  );
}

function Label({ children }) {
  return <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{children}</p>;
}

/** The agent's recommendation, the conditions on it, and anything blocking. */
export function ReadinessCard({ readiness }) {
  if (!readiness) return null;
  const tone = RECOMMENDATION_TONE.find(([re]) => re.test(readiness.recommendation ?? ''))?.[1] ?? RECOMMENDATION_TONE[1][1];
  const blocked = readiness.blocking.length > 0;

  return (
    <section className={`${cardClass} border-l-4 ${blocked ? 'border-l-rose-500' : 'border-l-amber-500'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-semibold text-slate-900">Approval Readiness</h3>
        {blocked && (
          <span className="rounded-full bg-rose-600 px-3 py-1 text-sm font-bold text-white">
            {readiness.blocking.length} blocking issue{readiness.blocking.length === 1 ? '' : 's'}
          </span>
        )}
        {readiness.recommendation && (
          <span className={`rounded-full px-3 py-1 text-sm font-bold ring-1 ${tone}`}>{readiness.recommendation}</span>
        )}
      </div>
      {readiness.rationale && <p className="mt-3 text-sm leading-relaxed text-slate-700">{linkify(readiness.rationale)}</p>}

      {readiness.blocking.length > 0 && (
        <div className="mt-4 rounded-lg bg-rose-50 p-3">
          <Label>Blocking issues</Label>
          <div className="mt-2">
            <Bullets items={readiness.blocking} bullet="✕" bulletClass="font-bold text-rose-600" />
          </div>
        </div>
      )}
      {readiness.conditions.length > 0 && (
        <div className="mt-4">
          <Label>Conditions of approval</Label>
          <div className="mt-2">
            <Bullets items={readiness.conditions} bullet="◆" bulletClass="text-amber-500" />
          </div>
        </div>
      )}
      {readiness.warnings.length > 0 && (
        <div className="mt-4">
          <Label>Warnings</Label>
          <div className="mt-2">
            <Bullets items={readiness.warnings} bullet="!" bulletClass="font-bold text-amber-600" />
          </div>
        </div>
      )}
    </section>
  );
}

/** Collapsible section; detail-heavy parts start closed to keep the page scannable. */
export function DetailSection({ title, count, open = false, children }) {
  return (
    <details open={open} className={`${cardClass} group p-0`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <span className="text-lg font-semibold text-slate-900">{title}</span>
          {count !== undefined && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{count}</span>
          )}
        </span>
        <span className="text-slate-400 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="border-t border-slate-100 px-6 py-5">{children}</div>
    </details>
  );
}

/** A plain table. `columns` is [{ key, label, render? }]. */
export function DataTable({ rows, columns }) {
  if (!rows?.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-slate-500">
          <tr className="border-b border-slate-200">
            {columns.map((c) => (
              <th key={c.key} className="py-2 pr-4 font-semibold">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-slate-100 align-top">
              {columns.map((c) => (
                <td key={c.key} className="py-2.5 pr-4 text-slate-700">
                  {c.render ? c.render(row[c.key], row) : linkify(row[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const levelChip = (value) =>
  value ? (
    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${LEVEL_TONE[value.toLowerCase()] ?? LEVEL_TONE.low}`}>
      {value}
    </span>
  ) : null;

/** How the cost takeout was worked out: each figure, its basis, and transition costs. */
export function RoiWorkings({ roi }) {
  if (!roi) return null;
  return (
    <details className="mt-4 rounded-lg border border-slate-200 bg-white text-sm print:block">
      <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-brand-700">How these numbers were worked out</summary>
      <div className="space-y-3 border-t border-slate-100 px-3 py-3">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {roi.rows.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-slate-500">
                {r.label}
                {r.basis && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold uppercase text-amber-800">{r.basis}</span>}
              </dt>
              <dd className="text-right font-medium text-slate-800">{r.value}</dd>
            </div>
          ))}
        </dl>
        {roi.derivation && (
          <p className="text-xs leading-relaxed text-slate-500">
            <span className="font-semibold">Current run-rate basis: </span>
            {roi.derivation}
          </p>
        )}
        {roi.transitionItems.length > 0 && (
          <div>
            <Label>Transition cost items</Label>
            <ul className="mt-1 space-y-1 text-xs text-slate-600">
              {roi.transitionItems.map((t, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{t.item}</span>
                  <span className="shrink-0 font-medium text-slate-800">{t.amount}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {roi.method && <p className="text-xs italic leading-relaxed text-slate-500">{roi.method}</p>}
      </div>
    </details>
  );
}

export function PricingCard({ pricing }) {
  if (!pricing) return null;
  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-semibold text-slate-900">Pricing Recommendation</h3>
        {pricing.model && <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800">{pricing.model}</span>}
      </div>
      {pricing.rationale && <p className="mt-3 text-sm leading-relaxed text-slate-700">{linkify(pricing.rationale)}</p>}
      {pricing.assumptions.length > 0 && (
        <div className="mt-4">
          <Label>Pricing assumptions</Label>
          <div className="mt-2">
            <Bullets items={pricing.assumptions} />
          </div>
        </div>
      )}
    </section>
  );
}

/** Service towers, coverage requirements and the client's current state. */
export function ScopeDetail({ towers, coverage, baseline }) {
  return (
    <div className="space-y-6">
      {baseline && (
        <div className="grid gap-4 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Current FTEs', baseline.fte, baseline.fteBasis],
            ['Current provider', baseline.provider],
            ['Locations', baseline.locations],
            ['Current run-rate', baseline.runRate ?? 'Not provided', baseline.runRateBasis],
          ].map(([label, value, basis]) =>
            value ? (
              <div key={label}>
                <Label>{label}</Label>
                <p className="mt-1 font-medium text-slate-800">{value}</p>
                {basis && <p className="mt-1 text-xs text-slate-500">{basis}</p>}
              </div>
            ) : null
          )}
        </div>
      )}
      {towers.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {towers.map((t) => (
            <div key={t.tower} className="rounded-lg border border-slate-200 p-4">
              <h4 className="font-semibold text-slate-900">{t.tower}</h4>
              <div className="mt-2">
                <Bullets items={t.activities} />
              </div>
              {t.currentState && (
                <p className="mt-3 text-xs text-slate-500">
                  <span className="font-semibold">Today: </span>
                  {t.currentState}
                </p>
              )}
              {t.approach && (
                <p className="mt-1 text-xs text-slate-600">
                  <span className="font-semibold">GEP approach: </span>
                  {t.approach}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {coverage.length > 0 && (
        <div>
          <Label>Coverage requirements</Label>
          <div className="mt-2">
            <Bullets items={coverage} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Resource rationale, ramp and productivity, plus transition approach. */
export function DeliveryDetail({ resource, transition }) {
  if (!resource && !transition) return null;
  const para = (label, value) =>
    value ? (
      <div>
        <Label>{label}</Label>
        <p className="mt-1 text-sm leading-relaxed text-slate-700">{linkify(value)}</p>
      </div>
    ) : null;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        {para('Staffing rationale', resource?.rationale)}
        {para('Coverage plan', resource?.coveragePlan)}
        {para('Ramp plan', resource?.rampPlan)}
        {resource?.productivity.length > 0 && (
          <div>
            <Label>Productivity assumptions</Label>
            <div className="mt-1">
              <Bullets items={resource.productivity} />
            </div>
          </div>
        )}
      </div>
      <div className="space-y-4">
        {transition?.days && para('Total transition', `${transition.days} days`)}
        {para('Knowledge transfer', transition?.knowledgeTransfer)}
        {para('Hypercare', transition?.hypercare)}
      </div>
    </div>
  );
}

/** One approver's brief, shown under their approval card. */
export function ApproverBrief({ brief }) {
  if (!brief) return null;
  return (
    <details className="mt-3 rounded-md bg-white/70 text-xs">
      <summary className="cursor-pointer px-2 py-1.5 font-semibold text-brand-700">Approver brief</summary>
      <div className="space-y-3 px-2 pb-2 pt-1">
        {brief.keyNumbers.length > 0 && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            {brief.keyNumbers.map((n) => (
              <div key={n.label} className="contents">
                <dt className="text-slate-500">{n.label}</dt>
                <dd className="text-right font-semibold text-slate-800">{n.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {[
          ['Focus areas', brief.focusAreas, '•', 'text-brand-600'],
          ['Concerns', brief.concerns, '!', 'font-bold text-amber-600'],
          ['Questions to resolve', brief.questions, '?', 'font-bold text-brand-600'],
        ].map(([label, items, bullet, cls]) =>
          items.length ? (
            <div key={label}>
              <Label>{label}</Label>
              <ul className="mt-1 space-y-1 text-slate-700">
                {items.map((x, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className={`shrink-0 ${cls}`}>{bullet}</span>
                    <span>{x}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null
        )}
      </div>
    </details>
  );
}

/** Market rates and sources behind the commercial assumptions. */
export function BenchmarkSources({ rates }) {
  return (
    <DataTable
      rows={rates}
      columns={[
        { key: 'tier', label: 'Tier' },
        { key: 'location', label: 'Location' },
        { key: 'role', label: 'Role type' },
        { key: 'cost', label: 'Loaded annual cost' },
        {
          key: 'source',
          label: 'Source',
          render: (v, row) =>
            row.url ? (
              <a href={row.url} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
                {v || 'Source'}
              </a>
            ) : (
              v
            ),
        },
        { key: 'note', label: 'Note', render: (v) => <span className="text-xs text-slate-500">{v}</span> },
      ]}
    />
  );
}
