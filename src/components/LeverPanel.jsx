// The Sign-Off levers, kept quiet: one line with the quote, and "Adjust" opens
// shore mix, one rate control and the rate card upload. Throughput, per-shore
// rates and transition sit under "More settings". Every change recalculates
// Sections A, B and C (see src/data/levers.js).

import { useRef, useState } from 'react';
import { SHORES, SHORE_LABEL, computeLevers, defaultSettings, money, ratesAt, setShare } from '../data/levers.js';
import { readRateCard } from '../data/rateCard.js';
import { sizedTotal } from '../data/clientTemplates.js';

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

/** The headline figures, agent quote and (when moved) adjusted. */
function Headline({ agent, now, adjusted }) {
  const items = [
    ["FTE", fmt1(agent.steadyFte), fmt1(now.steadyFte)],
    ["Run-rate", `${money(agent.runRate)}/yr`, `${money(now.runRate)}/yr`],
    ["Savings", pct(agent.savingsPct), pct(now.savingsPct)],
    ["Payback", agent.payback ? `${fmt1(agent.payback)} mo` : "—", now.payback ? `${fmt1(now.payback)} mo` : "—"],
  ];
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {items.map(([label, a, b]) => (
        <div key={label} className="flex items-baseline gap-1.5">
          <dt className="text-xs text-slate-500">{label}</dt>
          <dd className="tabular-nums">
            {adjusted && a !== b ? (
              <>
                <span className="text-slate-400 line-through decoration-slate-300">{a}</span>
                <span className="mx-1 text-slate-400">→</span>
                <span className="font-semibold text-violet-700">{b}</span>
              </>
            ) : (
              <span className="font-semibold text-slate-900">{b}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One bar for the shore split, with a % box per shore under it. */
function ShoreMix({ settings, result, onChange }) {
  return (
    <div>
      <p className="text-sm font-semibold text-slate-800">Shore mix</p>
      <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        {SHORES.map((s) => (
          <div key={s} className={`${SHORE_DOT[s]} transition-all`} style={{ width: `${settings.mix[s]}%` }} />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        {SHORES.map((s) => (
          <label key={s} className="block">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <span className={`h-2 w-2 rounded-full ${SHORE_DOT[s]}`} />
              {SHORE_LABEL[s]}
            </span>
            <span className="mt-1 flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={100}
                value={Math.round(settings.mix[s])}
                onChange={(e) => onChange(setShare(settings.mix, s, Math.max(0, Math.min(100, Number(e.target.value) || 0))))}
                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm tabular-nums"
                aria-label={`${SHORE_LABEL[s]} share`}
              />
              <span className="text-xs text-slate-500">% · {fmt1(result.byShore[s].fte)} FTE</span>
            </span>
          </label>
        ))}
      </div>
    </div>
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
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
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

  const agent = computeLevers(base, defaultSettings(base), sizing);
  const position = settings.ratePosition ?? 50;
  const rateLine = SHORES.map((s) => `${SHORE_LABEL[s]} ${money(settings.rates[s])}`).join(" · ");

  return (
    <section className="rounded-2xl border border-violet-200 bg-white px-6 py-4 shadow-sm">
      {/* Always visible: one line with the figures that flow forward. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            {adjusted ? "Adjusted quote" : "Agent quote"}
            {adjusted && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-300">
                Adjusted by team
              </span>
            )}
          </h3>
          <div className="mt-1">
            <Headline agent={agent} now={result} adjusted={adjusted} />
          </div>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {adjusted && (
            <button type="button" onClick={onReset} className="text-sm font-medium text-slate-500 hover:text-slate-800 hover:underline">
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-sm font-semibold text-violet-800 hover:bg-violet-100"
          >
            {open ? "Done" : "Adjust ▸"}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-4 border-t border-slate-100 pt-4 print:hidden">
          <div className="grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
            <ShoreMix settings={settings} result={result} onChange={(mix) => set({ mix })} />

            <div className="space-y-3">
              {settings.rateRanges ? (
                <Slider
                  label="Rates: low ↔ high in rate card range"
                  value={position}
                  min={0}
                  max={100}
                  step={5}
                  onChange={(v) => set({ ratePosition: v, rates: ratesAt(settings.rateRanges, v, settings.rates) })}
                  display={position <= 10 ? "Low" : position >= 90 ? "High" : `${Math.round(position)}%`}
                  hint={rateLine}
                />
              ) : (
                <Slider
                  label="Rate adjustment"
                  value={settings.rateAdjust ?? 0}
                  min={-30}
                  max={30}
                  onChange={(v) => set({ rateAdjust: v })}
                  display={`${(settings.rateAdjust ?? 0) > 0 ? "+" : ""}${Math.round(settings.rateAdjust ?? 0)}%`}
                  hint={`All-in rates: ${rateLine}`}
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={upload?.busy}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
                >
                  {upload?.busy ? "Reading…" : rateCard ? "Replace rate card" : "Upload rate card"}
                </button>
                <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv" className="hidden" onChange={onFile} />
                {rateCard && onRerun && (
                  <button
                    type="button"
                    onClick={onRerun}
                    disabled={rerunning}
                    className="rounded-lg bg-violet-700 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-violet-800 disabled:opacity-60"
                    title="Send the rate card and these settings to the Sign-Off agent and rebuild the package"
                  >
                    {rerunning ? "Sign-Off re-running…" : "Re-run Sign-Off"}
                  </button>
                )}
              </div>
              {rateCard && (
                <p className="text-xs text-slate-500">
                  Using {rateCard.fileName}
                  {rateCard.sheet ? ` · ${rateCard.sheet}` : ""}
                  {rateCard.unit !== "year" && ` (${rateCard.unit}ly rates converted to annual)`}
                  {SHORES.some((s) => !rateCard.rates[s]) &&
                    ` · no rate for ${SHORES.filter((s) => !rateCard.rates[s]).map((s) => SHORE_LABEL[s]).join(", ")}`}
                </p>
              )}
              {upload?.error && (
                <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {upload.error}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMore((m) => !m)}
            aria-expanded={more}
            className="mt-4 text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            {more ? "▾ Fewer settings" : "▸ More settings"}
          </button>

          {more && (
            <div className="mt-3 grid gap-6 rounded-lg bg-slate-50 p-4 md:grid-cols-3 [&>*]:min-w-0">
              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Throughput</legend>
                {volumes ? (
                  <div className="flex rounded-md bg-slate-200/70 p-0.5 text-xs font-semibold">
                    {[
                      ["agent", "Agent's baseline"],
                      ["volumes", `Client volumes (${fmt1(volumes)} FTE)`],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => set({ sizing: key })}
                        className={`flex-1 rounded px-2 py-1 ${settings.sizing === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : null}
                <Slider
                  label="Automation / productivity gain"
                  value={settings.automation}
                  min={0}
                  max={60}
                  onChange={(v) => set({ automation: v })}
                  suffix="%"
                />
                <Slider label="Coverage uplift" value={settings.coverage} min={0} max={50} onChange={(v) => set({ coverage: v })} suffix="%" />
                {settings.span ? (
                  <Slider
                    label="Span of control"
                    value={settings.span}
                    min={3}
                    max={20}
                    step={0.5}
                    onChange={(v) => set({ span: v })}
                    display={`1 lead : ${fmt1(settings.span)} FTE`}
                  />
                ) : null}
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">All-in cost / FTE / year</legend>
                {SHORES.map((s) => (
                  <MoneyInput
                    key={s}
                    label={SHORE_LABEL[s]}
                    value={settings.rates[s]}
                    hint={settings.rateSources?.[s] ?? (base.rateSource[s] ? `${base.rateSource[s]}${base.overhead ? ` + agent's ${base.overhead}% overhead` : ""}` : "Editable default")}
                    onChange={(v) => set({ rates: { ...settings.rates, [s]: v }, rateSources: { ...(settings.rateSources ?? {}), [s]: "Team input" } })}
                  />
                ))}
                {settings.rateRanges && (
                  <Slider
                    label="Rate adjustment"
                    value={settings.rateAdjust ?? 0}
                    min={-30}
                    max={30}
                    onChange={(v) => set({ rateAdjust: v })}
                    display={`${(settings.rateAdjust ?? 0) > 0 ? "+" : ""}${Math.round(settings.rateAdjust ?? 0)}%`}
                  />
                )}
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Baseline &amp; transition</legend>
                <MoneyInput
                  label="Client's current run-rate (annual)"
                  value={settings.currentRunRate}
                  hint={base.currentRunRateBasis ? `${base.currentRunRateBasis} by the agent` : "Not in this run: enter it"}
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
                />
                <p className="text-xs text-slate-500">
                  Transition cost {money(result.transitionCost)} · 18-month takeout {money(result.takeout)}
                </p>
              </fieldset>
            </div>
          )}

          <p className="mt-3 text-[11px] text-slate-400">
            Changes recalculate Sections A, B and C below and are what Storyboard, Delivery and the pricing workbook receive.
          </p>
        </div>
      )}
    </section>
  );
}
