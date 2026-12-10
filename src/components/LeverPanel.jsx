// The Sign-Off levers: shore mix, throughput, span of control, cost per FTE
// by shore (all-in, with a rate adjustment or range) and transition length. Every change recalculates
// Sections A, B and C (see src/data/levers.js); the agent's quote stays
// beside the adjusted figures for comparison.

import { useRef, useState } from 'react';
import { SHORES, SHORE_LABEL, computeLevers, defaultSettings, money, ratesAt, setShare } from '../data/levers.js';
import { readRateCard } from '../data/rateCard.js';
import { sizedTotal } from '../data/clientTemplates.js';

const SHORE_TONE = { onshore: 'accent-brand-700', nearshore: 'accent-sky-500', offshore: 'accent-emerald-600' };
const SHORE_DOT = { onshore: 'bg-brand-700', nearshore: 'bg-sky-500', offshore: 'bg-emerald-600' };

const fmt1 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : (Math.round(n * 10) / 10).toLocaleString());
const pct = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${Math.round(n * 10) / 10}%`);

function Slider({ label, value, min, max, step = 1, onChange, suffix = '', hint, tone = 'accent-brand-600', display }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2 text-xs font-medium text-slate-600">
        <span>{label}</span>
        <span className="font-semibold tabular-nums text-slate-900">{display ?? `${fmt1(value)}${suffix}`}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : min}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`mt-1 w-full ${tone}`}
        aria-label={label}
      />
      {hint && <span className="block text-[11px] leading-snug text-slate-400">{hint}</span>}
    </label>
  );
}

function MoneyInput({ label, value, onChange, hint }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (value ? Math.round(value).toLocaleString() : '');
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(/[^\d.]/g, ''));
    setDraft(null);
    if (Number.isFinite(n) && n > 0) onChange(n);
  };
  return (
    <label className="block">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      <span className="mt-1 flex items-center rounded-md border border-slate-300 bg-white px-2 focus-within:border-brand-500 focus-within:ring-1 focus-within:ring-brand-500">
        <span className="text-sm text-slate-400">$</span>
        <input
          type="text"
          inputMode="numeric"
          value={shown}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="w-full bg-transparent px-1 py-1.5 text-sm tabular-nums outline-none"
          aria-label={label}
          placeholder="Enter amount"
        />
      </span>
      {hint && <span className="block truncate text-[11px] text-slate-400" title={hint}>{hint}</span>}
    </label>
  );
}

function Compare({ base, settings, sizing }) {
  const agent = computeLevers(base, defaultSettings(base), sizing);
  const now = computeLevers(base, settings, sizing);
  const rows = [
    ['Steady-state FTE', fmt1(agent.steadyFte), fmt1(now.steadyFte)],
    ...SHORES.map((s) => [`  ${SHORE_LABEL[s]}`, fmt1(agent.byShore[s].fte), fmt1(now.byShore[s].fte)]),
    ['GEP run-rate (annual)', money(agent.runRate), money(now.runRate)],
    ['Annual savings', `${money(agent.savings)} (${pct(agent.savingsPct)})`, `${money(now.savings)} (${pct(now.savingsPct)})`],
    ['One-time transition cost', money(agent.transitionCost), money(now.transitionCost)],
    ['Net 18-month takeout', money(agent.takeout), money(now.takeout)],
    ['Payback', agent.payback ? `${fmt1(agent.payback)} mo` : '—', now.payback ? `${fmt1(now.payback)} mo` : '—'],
  ];
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
          <th className="py-1 font-semibold" />
          <th className="py-1 text-right font-semibold">Agent quote</th>
          <th className="py-1 text-right font-semibold text-violet-700">Adjusted</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, a, b]) => {
          const changed = a !== b;
          return (
            <tr key={label} className="border-t border-slate-100">
              <td className={`py-1.5 ${label.startsWith('  ') ? 'pl-4 text-xs text-slate-500' : 'text-slate-700'}`}>{label.trim()}</td>
              <td className="py-1.5 text-right tabular-nums text-slate-500">{a}</td>
              <td className={`py-1.5 text-right tabular-nums font-semibold ${changed ? 'text-violet-700' : 'text-slate-900'}`}>{b}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * @param {object}   base       buildLeverBase(output)
 * @param {object}   settings   current lever settings
 * @param {boolean}  adjusted   true when any lever moved from the agent's figure
 * @param {object}   [sizing]   A2 volume sizing, for the volume-based option
 * @param {object}   [rateCard] the last uploaded rate card
 * @param {Function} onChange   (settings, rateCard?) => void
 * @param {Function} onReset
 * @param {Function} [onRerun]  re-run the Sign-Off agent with the rate card
 * @param {boolean}  [rerunning]
 */
export default function LeverPanel({ base, settings, adjusted, sizing, rateCard, onChange, onReset, onRerun, rerunning }) {
  const fileRef = useRef(null);
  const [upload, setUpload] = useState(null);
  const set = (patch) => onChange({ ...settings, ...patch });
  const result = computeLevers(base, settings, sizing);
  const volumes = sizedTotal(sizing);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUpload({ busy: true });
    try {
      const card = await readRateCard(file);
      const rateSources = { ...(settings.rateSources ?? {}) };
      for (const s of Object.keys(card.rates)) rateSources[s] = card.sheet ? `${card.fileName} (${card.sheet})` : card.fileName;
      // A card with low/high columns starts at the middle of each range.
      const rateRanges = card.ranges ? { ...(settings.rateRanges ?? {}), ...card.ranges } : settings.rateRanges ?? null;
      const ratePosition = card.ranges ? 50 : settings.ratePosition ?? 50;
      const rates = card.ranges ? ratesAt(card.ranges, 50, { ...settings.rates, ...card.rates }) : { ...settings.rates, ...card.rates };
      onChange({ ...settings, rates, rateSources, rateRanges, ratePosition }, { ...card, appliedAt: new Date().toISOString() });
      setUpload(null);
    } catch (err) {
      setUpload({ error: err.message });
    }
  };

  return (
    <section className="rounded-2xl border border-violet-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-violet-700">Commercial Levers</p>
          <h3 className="text-lg font-semibold text-slate-900">Refine the agent&apos;s quote</h3>
          <p className="mt-0.5 max-w-2xl text-sm text-slate-500">
            Every control starts at the Sign-Off agent&apos;s figure. Moving one recalculates Sections A, B and C below, and
            the adjusted figures are what Storyboard, Delivery and the pricing workbook receive.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
              adjusted ? 'bg-violet-100 text-violet-800 ring-violet-300' : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
            }`}
          >
            {adjusted ? 'Adjusted by team' : 'Agent quote'}
          </span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={upload?.busy}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
          >
            {upload?.busy ? 'Reading…' : 'Upload rate card'}
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv" className="hidden" onChange={onFile} />
          <button
            type="button"
            onClick={onReset}
            disabled={!adjusted}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-40"
          >
            Reset to agent quote
          </button>
        </div>
      </div>

      {upload?.error && (
        <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {upload.error}
        </p>
      )}

      {rateCard && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <div className="min-w-0 flex-1">
            <p>
              <span className="font-semibold">Rate card applied:</span> {rateCard.fileName}{rateCard.sheet ? ` · ${rateCard.sheet}` : ''} ·{' '}
              {rateCard.rows.length} rate{rateCard.rows.length === 1 ? '' : 's'}
              {rateCard.unit !== 'year' && ` (${rateCard.unit}ly rates converted to annual)`}
              {rateCard.skipped > 0 && ` · ${rateCard.skipped} row${rateCard.skipped === 1 ? '' : 's'} not matched to a shore`}
            </p>
            <p className="text-xs text-violet-700">
              {SHORES.filter((s) => rateCard.rates[s])
                .map((s) => `${SHORE_LABEL[s]} ${money(rateCard.rates[s])}/FTE`)
                .join(' · ')}
              {SHORES.some((s) => !rateCard.rates[s]) &&
                ` · no rate for ${SHORES.filter((s) => !rateCard.rates[s]).map((s) => SHORE_LABEL[s]).join(', ')} (kept as before)`}
            </p>
          </div>
          {onRerun && (
            <button
              type="button"
              onClick={onRerun}
              disabled={rerunning}
              className="rounded-lg bg-violet-700 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-violet-800 disabled:opacity-60 print:hidden"
              title="Send the rate card and these lever settings to the Sign-Off agent and rebuild the package"
            >
              {rerunning ? 'Sign-Off re-running…' : 'Re-run Sign-Off with this rate card'}
            </button>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-6 md:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0">
        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-semibold text-slate-800">Shore mix</legend>
          {SHORES.map((s) => (
            <Slider
              key={s}
              label={
                <span className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${SHORE_DOT[s]}`} />
                  {SHORE_LABEL[s]} delivery
                </span>
              }
              value={settings.mix[s]}
              min={0}
              max={100}
              step={1}
              display={`${Math.round(settings.mix[s])}% · ${fmt1(result.byShore[s].fte)} FTE`}
              tone={SHORE_TONE[s]}
              onChange={(v) => set({ mix: setShare(settings.mix, s, v) })}
            />
          ))}
          <p className="text-[11px] leading-snug text-slate-400">
            Shares of delivery FTE; the other two shores rebalance to keep 100%. Leaders follow the span of control.
          </p>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-semibold text-slate-800">Throughput</legend>
          {volumes ? (
            <div className="flex rounded-md bg-slate-100 p-0.5 text-xs font-semibold">
              {[
                ['agent', "Agent's baseline"],
                ['volumes', `Client volumes (${fmt1(volumes)} FTE)`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => set({ sizing: key })}
                  className={`flex-1 rounded px-2 py-1 ${settings.sizing === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] leading-snug text-slate-400">
              No client volumes for this deal: sized from the agent&apos;s FTE baseline.
            </p>
          )}
          <Slider
            label="Automation / productivity gain"
            value={settings.automation}
            min={0}
            max={60}
            onChange={(v) => set({ automation: v })}
            suffix="%"
            hint="Reduces delivery FTE; leaders are not automated."
          />
          <Slider
            label="Coverage uplift"
            value={settings.coverage}
            min={0}
            max={50}
            onChange={(v) => set({ coverage: v })}
            suffix="%"
            hint="Extra shifts, extended hours, holiday and attrition cover."
          />
          {settings.span ? (
            <Slider
              label="Span of control"
              value={settings.span}
              min={3}
              max={20}
              step={0.5}
              onChange={(v) => set({ span: v })}
              display={`1 lead : ${fmt1(settings.span)} FTE`}
              hint="Delivery FTE per team lead."
            />
          ) : null}
          <p className="rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-600">
            Delivery {fmt1(result.delivery)} FTE + leadership {fmt1(result.steadyFte - result.delivery)} FTE ={' '}
            <span className="font-semibold text-slate-900">{fmt1(result.steadyFte)} FTE</span>
          </p>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-semibold text-slate-800">Cost</legend>
          {SHORES.map((s) => (
            <MoneyInput
              key={s}
              label={`${SHORE_LABEL[s]} all-in cost / FTE / year`}
              value={settings.rates[s]}
              hint={settings.rateSources?.[s] ?? (base.rateSource[s] ? `${base.rateSource[s]}${base.overhead ? ` + agent's ${base.overhead}% overhead` : ''}` : base.overhead ? `Editable default + agent's ${base.overhead}% overhead` : 'Editable default')}
              onChange={(v) =>
                set({ rates: { ...settings.rates, [s]: v }, rateSources: { ...(settings.rateSources ?? {}), [s]: 'Team input' } })
              }
            />
          ))}
          {settings.rateRanges && (
            <Slider
              label="Position in rate card range"
              value={settings.ratePosition ?? 50}
              min={0}
              max={100}
              step={5}
              onChange={(v) => set({ ratePosition: v, rates: ratesAt(settings.rateRanges, v, settings.rates) })}
              display={`${Math.round(settings.ratePosition ?? 50)}% (${(settings.ratePosition ?? 50) <= 10 ? 'low' : (settings.ratePosition ?? 50) >= 90 ? 'high' : 'mid'})`}
              hint={`Low to high across the card's ranges: ${SHORES.filter((s) => settings.rateRanges[s])
                .map((s) => `${SHORE_LABEL[s]} ${money(settings.rateRanges[s].low)}–${money(settings.rateRanges[s].high)}`)
                .join(' · ')}`}
            />
          )}
          <Slider
            label="Rate adjustment"
            value={settings.rateAdjust ?? 0}
            min={-30}
            max={30}
            onChange={(v) => set({ rateAdjust: v })}
            display={`${(settings.rateAdjust ?? 0) > 0 ? '+' : ''}${Math.round(settings.rateAdjust ?? 0)}%`}
            hint="Rates are all-in. Move within your negotiating range (e.g. -10% for a strategic discount)."
          />
        </fieldset>

        <div className="space-y-3">
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold text-slate-800">Baseline &amp; transition</legend>
            <MoneyInput
              label="Client's current run-rate (annual)"
              value={settings.currentRunRate}
              hint={base.currentRunRateBasis ? `${base.currentRunRateBasis} by the agent` : 'Not in this run: enter it'}
              onChange={(v) => set({ currentRunRate: v })}
            />
            <Slider
              label="Transition length"
              value={settings.transitionMonths}
              min={1}
              max={12}
              step={0.5}
              onChange={(v) => set({ transitionMonths: v })}
              suffix=" months"
              hint="Stretches the Section B timeline and scales the transition cost."
            />
          </fieldset>
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <Compare base={base} settings={settings} sizing={sizing} />
          </div>
        </div>
      </div>
    </section>
  );
}
