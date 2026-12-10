// Sign-Off sections built on the client's workbook: staffing sized from their
// volumes, and their own pricing, SLA and transition templates with GEP's
// answers in the columns the client left blank.

import { useState } from 'react';
import { calcColumns, recalc, resize, sizedTotal } from '../data/clientTemplates.js';

const card = 'rounded-xl border border-slate-200 bg-white p-5 shadow-sm';
const cellInput =
  'w-full min-w-24 rounded border border-transparent bg-transparent px-1.5 py-1 text-sm text-slate-900 hover:border-slate-300 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-500';

const fmtNum = (v) => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v ?? '');
const isMoneyCol = (c) => /price|rate|cost|fee|amount|\$|usd|charge|total/i.test(c);
const fmtCell = (c, v) => {
  if (v === null || v === undefined || v === '') return '';
  const n = typeof v === 'number' ? v : null;
  if (n !== null && isMoneyCol(c)) return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
  return fmtNum(v);
};

function Chip({ tone, children }) {
  const tones = {
    live: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    edited: 'bg-brand-50 text-brand-800 ring-brand-200',
    workbook: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
    template: 'bg-amber-100 text-amber-800 ring-amber-300',
    estimate: 'bg-orange-50 text-orange-800 ring-orange-300',
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tones[tone] ?? tones.template}`}>{children}</span>;
}

/** Staffing per service line: annual volume ÷ productivity per FTE. */
export function VolumeSizingCard({ templates, approvedFte, source, onChange }) {
  const sizing = templates.sizing;
  const total = sizedTotal(sizing);
  const delta = total !== null && approvedFte !== null ? Math.round((approvedFte - total) * 10) / 10 : null;
  const edit = (i, field) => (e) =>
    onChange({ ...sizing, rows: sizing.rows.map((r, j) => (j === i ? resize(r, field, e.target.value) : r)) });

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Section A2 · Sizing</p>
          <h3 className="mt-1 text-lg font-semibold text-slate-900">Staffing Sized from Volumes</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {sizing.basis === 'client_volumes' ? <Chip tone="workbook">Client volumes</Chip> : <Chip tone="estimate">Estimate: no client volumes</Chip>}
          {source === 'live' && <Chip tone="live">From this run</Chip>}
          {source === 'workbook' && <Chip tone="template">Sized here from the workbook</Chip>}
          {source === 'edited' && <Chip tone="edited">Edited by team</Chip>}
        </div>
      </div>

      {sizing.rows.length === 0 ? (
        <p className="mt-3 rounded-lg bg-orange-50 px-4 py-3 text-sm text-orange-900">
          The RFP came without volumes, so the resource structure above is an estimate. Ask the client for annual volumes per
          service line (see Clarification Questions) to size it properly.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-600">
            FTE = annual volume ÷ annual units per FTE. Edit a volume or productivity figure to resize that line.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Service line</th>
                  <th className="py-2 pr-3 text-right">Annual volume</th>
                  <th className="py-2 pr-3 text-right">Units / FTE / year</th>
                  <th className="py-2 pr-3 text-right">FTE</th>
                  <th className="py-2">Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sizing.rows.map((r, i) => (
                  <tr key={`${r.serviceLine}-${i}`}>
                    <td className="py-1.5 pr-3 font-medium text-slate-800">{r.serviceLine}</td>
                    <td className="py-1.5 pr-3 text-right">
                      <input aria-label={`${r.serviceLine} annual volume`} className={`${cellInput} text-right`} defaultValue={r.annualVolume ?? ''} onBlur={edit(i, 'annualVolume')} />
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      <input aria-label={`${r.serviceLine} productivity`} className={`${cellInput} text-right`} defaultValue={r.productivity ?? ''} onBlur={edit(i, 'productivity')} />
                    </td>
                    <td className="py-1.5 pr-3 text-right font-semibold text-slate-900">{r.fte ?? '—'}</td>
                    <td className="py-1.5 text-xs text-slate-500">
                      {r.basis === 'estimate' ? 'Estimate' : 'Client volume'}
                      {r.productivitySource === 'benchmark' && ' · benchmark productivity'}
                      {r.productivitySource === 'team' && ' · team productivity'}
                      {r.source && <span className="block truncate text-slate-400" title={r.source}>{r.source}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 font-semibold">
                <tr>
                  <td className="py-2 pr-3">Total delivery FTE</td>
                  <td />
                  <td />
                  <td className="py-2 pr-3 text-right">{total ?? '—'}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          {delta !== null && Math.abs(delta) >= 1 && (
            <p className="mt-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">
              The resource structure has <span className="font-semibold">{approvedFte} FTE</span>, {Math.abs(delta)} {delta > 0 ? 'more' : 'fewer'} than
              the {total} FTE these volumes need. Leadership, transition and coverage roles can explain some of the gap; check the rest
              before approval.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** One of the client's templates, with GEP's answers in the columns they left blank. */
export function ClientTemplateCard({ label, title, template: saved, source, onChange, emptyNote }) {
  if (!saved) return null;
  // Totals are worked out on every render, so views saved before a change still show them.
  const template = recalc(saved);
  // Totals the app works out (quantity x unit price); never typed, never a gap.
  const calc = new Map(calcColumns(template).map((d) => [d.col, d]));
  const answer = new Set(template.responseColumns.filter((c) => !calc.has(c)));
  const unanswered = template.rows.filter((r) => !r.isTotal && [...answer].some((c) => (r.cells[c] ?? '') === '')).length;
  const formulaCols = new Set(template.formulaColumns ?? []);
  const setCell = (key, col) => (e) => {
    const raw = e.target.value;
    const n = Number(raw.replace(/[$,\s]/g, ''));
    const value = raw.trim() === '' ? null : Number.isFinite(n) && /^[\s$\d,.-]+$/.test(raw) ? n : raw;
    onChange(recalc({
      ...template,
      rows: template.rows.map((r) => {
        if (r.key !== key) return r;
        const cells = { ...r.cells, [col]: value };
        // A row the team added is named by its first filled column.
        const label = r.added ? String(template.columns.map((c) => cells[c]).find((v) => v !== null && v !== undefined && v !== '') ?? '') : r.label;
        return { ...r, cells, label };
      }),
    }));
  };
  // Rows the team adds: every column is theirs to fill, and they can be removed.
  const addRow = () =>
    onChange({ ...template, rows: [...template.rows, { row: null, key: `n${Date.now()}`, label: '', cells: {}, added: true }] });
  const removeRow = (key) => onChange(recalc({ ...template, rows: template.rows.filter((r) => r.key !== key) }));
  const hasAdded = template.rows.some((r) => r.added);

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <h3 className="mt-1 text-lg font-semibold text-slate-900">{title}</h3>
          {template.fromClient && (
            <p className="text-xs text-slate-500">
              Mirrors {template.file} → {template.sheet}. Shaded columns are the client&apos;s; the others are GEP&apos;s answers.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {source === 'live' && <Chip tone="live">Filled by this run</Chip>}
          {source === 'template' && <Chip tone="template">Client template, not yet filled</Chip>}
          {source === 'edited' && <Chip tone="edited">Edited by team</Chip>}
          {unanswered > 0 && <Chip tone="estimate">{unanswered} row{unanswered === 1 ? '' : 's'} to complete</Chip>}
        </div>
      </div>
      {source === 'template' && emptyNote && template.rows.length > 0 && <p className="mt-2 text-sm text-amber-800">{emptyNote}</p>}
      {template.rows.length === 0 && (
        <p className="mt-2 text-sm text-amber-800">
          {template.fromClient ? "The client's template has its columns but no rows yet." : 'No rows yet.'} Use{' '}
          <span className="font-semibold">+ Add row</span> for each line GEP is responding with.
        </p>
      )}
      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
            <tr>
              {template.fromClient && <th className="px-2 py-2 text-slate-400">Row</th>}
              {template.columns.map((c) => (
                <th
                  key={c}
                  className={`px-2 py-2 ${calc.has(c) ? 'text-emerald-700' : answer.has(c) ? 'text-brand-700' : ''}`}
                  title={calc.has(c) ? `Calculated: ${calc.get(c).qty} × ${calc.get(c).unit}` : undefined}
                >
                  {c}
                  {calc.has(c) && (
                    <span className="block text-[10px] font-normal normal-case text-emerald-600">
                      = {calc.get(c).qty} × {calc.get(c).unit}
                      {formulaCols.has(c) ? ' (client formula)' : ''}
                    </span>
                  )}
                </th>
              ))}
              {hasAdded && <th className="w-8" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {template.rows.map((r) => (
              <tr key={r.key} className={r.isTotal ? 'bg-slate-50 font-semibold' : ''}>
                {template.fromClient && <td className="px-2 py-1 text-xs text-slate-400">{r.added ? 'new' : r.row}</td>}
                {template.columns.map((c) =>
                  calc.has(c) ? (
                    <td key={c} className="bg-emerald-50/50 px-2 py-1 text-right font-medium tabular-nums text-emerald-800">
                      {fmtCell(c, r.cells[c])}
                    </td>
                  ) : (answer.has(c) || r.added) && !r.isTotal ? (
                    <td key={c} className="px-1 py-0.5">
                      <input
                        aria-label={`${r.label} ${c}`}
                        className={`${cellInput} ${(r.cells[c] ?? '') === '' ? 'bg-amber-50' : ''}`}
                        defaultValue={fmtCell(c, r.cells[c])}
                        onBlur={setCell(r.key, c)}
                        placeholder="—"
                      />
                    </td>
                  ) : (
                    <td key={c} className="bg-slate-50/60 px-2 py-1 text-slate-600">{fmtCell(c, r.cells[c])}</td>
                  )
                )}
                {hasAdded && (
                  <td className="px-1 text-center">
                    {r.added && (
                      <button
                        type="button"
                        onClick={() => removeRow(r.key)}
                        className="rounded p-1 text-xs text-slate-300 hover:bg-rose-50 hover:text-rose-600 print:hidden"
                        aria-label="Remove row"
                        title="Remove row"
                      >
                        ✕
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {template.columns.length > 0 && (
        <div className="mt-3 flex flex-wrap items-start gap-x-5 gap-y-2 print:hidden">
          <button type="button" onClick={addRow} className="text-xs font-medium text-brand-700 hover:underline">
            + Add row
          </button>
          <TotalSetup template={template} calc={[...calc.values()]} onChange={(t) => onChange(recalc(t))} />
        </div>
      )}
    </section>
  );
}

/**
 * Choose which column is a calculated total (quantity x unit price), for
 * headers the app does not recognise on its own, or to switch it off.
 */
function TotalSetup({ template, calc, onChange }) {
  const [open, setOpen] = useState(false);
  const cols = template.columns;
  const first = calc[0];
  const [pick, setPick] = useState({ col: first?.col ?? "", qty: first?.qty ?? "", unit: first?.unit ?? "" });
  if (cols.length < 3) return null;
  const ready = pick.col && pick.qty && pick.unit && new Set([pick.col, pick.qty, pick.unit]).size === 3;
  const select = (key, label) => (
    <label className="flex items-center gap-1">
      <span className="sr-only">{label}</span>
      <select
        value={pick[key]}
        onChange={(e) => setPick((p) => ({ ...p, [key]: e.target.value }))}
        className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
        aria-label={label}
      >
        <option value="">{label}</option>
        {cols.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-emerald-700 hover:underline">
        {calc.length ? `Totals: ${calc.map((d) => d.col).join(", ")} calculated · change` : "Set up a calculated total"}
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1.5 text-xs text-emerald-900">
      {select("col", "Total column")}
      <span>=</span>
      {select("qty", "Quantity column")}
      <span>×</span>
      {select("unit", "Price column")}
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          onChange({ ...template, calcOverride: [{ col: pick.col, qty: pick.qty, unit: pick.unit }] });
          setOpen(false);
        }}
        className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white disabled:opacity-40"
      >
        Apply
      </button>
      {calc.length > 0 && (
        <button
          type="button"
          onClick={() => {
            onChange({ ...template, calcOverride: [] });
            setOpen(false);
          }}
          className="rounded px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          Turn off
        </button>
      )}
      <button type="button" onClick={() => setOpen(false)} className="px-1 text-emerald-700 hover:underline">
        Cancel
      </button>
    </div>
  );
}
