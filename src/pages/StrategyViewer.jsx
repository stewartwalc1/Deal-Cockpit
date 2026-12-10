import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { getDeal, saveStrategyView, saveStageResult } from '../data/dealStore.js';
import { clean } from '../data/companyIntel.js';
import {
  DELIVERY_MODELS,
  RAIN_SLOTS,
  buildStrategyView,
  missingStrategyKeys,
  readEditorReview,
  readProofPoints,
  strategyForHandoff,
  withoutSamples,
} from '../data/strategy.js';
import { startSignoff, extractStructuredOutput } from '../services/orchestrationAPI.js';
import { useRuns } from '../runs/RunsProvider.jsx';
import EditableText from '../components/EditableText.jsx';
import RoadmapView from '../components/Roadmap.jsx';
import { linkify } from '../utils/formatters.jsx';

const MODEL_STYLES = {
  'Managed Services': 'bg-blue-100 text-blue-800 ring-blue-300',
  Consulting: 'bg-emerald-100 text-emerald-800 ring-emerald-300',
  Hybrid: 'bg-violet-100 text-violet-800 ring-violet-300',
};

const cardClass = 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm';

const THREAT_STYLES = {
  high: 'bg-rose-50 text-rose-700 ring-rose-200',
  medium: 'bg-amber-50 text-amber-800 ring-amber-200',
  low: 'bg-slate-50 text-slate-600 ring-slate-200',
};

/** Where a section's content came from. Sample copy is flagged so it never passes as a finding. */
function SourceChip({ source }) {
  const styles = {
    live: ['From this run', 'bg-emerald-50 text-emerald-700 ring-emerald-200'],
    partial: ['Partly from this run', 'bg-amber-50 text-amber-800 ring-amber-200'],
    edited: ['Edited by team', 'bg-brand-50 text-brand-800 ring-brand-200'],
    sample: ['Not in this run', 'bg-slate-100 text-slate-600 ring-slate-300'],
  };
  const [label, tone] = styles[source] ?? styles.sample;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tone}`}>{label}</span>;
}

function Toggle({ checked, onChange, label }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-600">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full transition-colors ${checked ? 'bg-amber-500' : 'bg-slate-300'}`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : ''
          }`}
        />
      </button>
      {label}
    </label>
  );
}

function DeliveryModelSection({ value, source, onChange }) {
  const model = value.override ? value.manual : value.ai;

  return (
    <section className={`${cardClass} border-l-4 border-l-brand-600`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-sm font-semibold uppercase tracking-wider text-slate-500">Classified Delivery Model</span>
          <span className={`rounded-full px-5 py-2 text-lg font-bold ring-1 ${MODEL_STYLES[model]}`}>{model}</span>
          {value.override ? (
            <span className="text-xs font-medium text-amber-600">Manually overridden</span>
          ) : (
            <SourceChip source={source} />
          )}
        </div>
        <div className="flex items-center gap-3 print:hidden">
          <Toggle checked={value.override} onChange={(override) => onChange({ ...value, override })} label="Override" />
          {value.override && (
            <select
              value={value.manual}
              onChange={(e) => onChange({ ...value, manual: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none"
            >
              {DELIVERY_MODELS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      {(value.confidence || value.runnerUp) && (
        <p className="mt-3 text-xs text-slate-500">
          {value.confidence && (
            <>
              Confidence: <span className="font-semibold text-slate-700">{value.confidence}</span>
            </>
          )}
          {value.confidence && value.runnerUp && ' · '}
          {value.runnerUp && (
            <>
              Runner-up: <span className="font-semibold text-slate-700">{value.runnerUp}</span>
            </>
          )}
        </p>
      )}
      {value.rationale && <p className="mt-3 text-sm leading-relaxed text-slate-600">{linkify(value.rationale)}</p>}
    </section>
  );
}

/** Executive summary, implementation considerations and team intel carried over from Triage. */
function FromTriageSection({ dealId, summary, summarySource, considerations, teamIntel }) {
  const coexistence = clean(considerations?.oracle_coexistence_strategy);
  const roadmap = clean(considerations?.ai_and_digital_transformation_roadmap);
  if (!summary && !coexistence && !roadmap && !teamIntel) return null;

  return (
    <section className="space-y-6">
      {summary && (
        <div className={`${cardClass} border-l-4 border-l-indigo-500`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold text-slate-900">Executive Summary</h3>
            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
              {summarySource}
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">{linkify(summary)}</p>
        </div>
      )}

      {(coexistence || roadmap) && (
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold text-slate-900">Implementation Considerations</h3>
            <Link to={`/deal/${dealId}/triage`} className="text-xs font-medium text-brand-700 hover:underline print:hidden">
              From Triage · edit there
            </Link>
          </div>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            {coexistence && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Oracle Coexistence Strategy</h4>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">{linkify(coexistence)}</p>
              </div>
            )}
            {roadmap && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  AI &amp; Digital Transformation Roadmap
                </h4>
                <div className="mt-2">
                  <RoadmapView text={roadmap} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {teamIntel && (
        <div className={`${cardClass} border-l-4 border-l-brand-500`}>
          <h3 className="text-lg font-semibold text-slate-900">Team Intel</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{linkify(teamIntel)}</p>
        </div>
      )}
    </section>
  );
}

/** An editable bullet list. Clearing a bullet removes it. */
function EditableList({ items, onChange, bullet, bulletClass, addLabel }) {
  const setItem = (i, v) => onChange(v ? items.map((x, j) => (j === i ? v : x)) : items.filter((_, j) => j !== i));
  return (
    <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2">
          <span className={bulletClass}>{bullet}</span>
          <EditableText multiline allowEmpty value={item} onChange={(v) => setItem(i, v)} render={linkify} className="flex-1" />
        </li>
      ))}
      <li className="print:hidden">
        <EditableText
          multiline
          value=""
          onChange={(v) => onChange([...items, v])}
          placeholder={addLabel}
          className="text-xs text-slate-400"
        />
      </li>
    </ul>
  );
}

function Battlecard({ competitor, onChange, onDelete }) {
  return (
    <article className={`${cardClass} flex flex-col`}>
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-lg font-bold text-white">
          {competitor.name[0]}
        </div>
        <EditableText
          value={competitor.name}
          onChange={(name) => onChange({ ...competitor, name })}
          className="flex-1 text-lg font-semibold text-slate-900"
        />
        {competitor.threatLevel && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
              THREAT_STYLES[competitor.threatLevel.toLowerCase()] ?? THREAT_STYLES.medium
            }`}
          >
            {competitor.threatLevel} threat
          </span>
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remove ${competitor.name}`}
          title="Remove competitor"
          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 print:hidden"
        >
          🗑
        </button>
      </div>

      <div className="mt-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">Likely Strengths</p>
        <EditableList
          items={competitor.strengths}
          onChange={(strengths) => onChange({ ...competitor, strengths })}
          bullet="▲"
          bulletClass="text-rose-500"
          addLabel="+ Add strength"
        />
      </div>

      <div className="mt-5 rounded-lg bg-brand-50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">GEP Counter-Narratives</p>
        <EditableList
          items={competitor.counters}
          onChange={(counters) => onChange({ ...competitor, counters })}
          bullet="✓"
          bulletClass="text-brand-600"
          addLabel="+ Add counter-narrative"
        />
      </div>

      {(competitor.landmines?.length ?? 0) > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">Landmine Questions</p>
          <p className="mt-0.5 text-xs text-slate-400">Questions to plant with the buyer that expose this competitor.</p>
          <EditableList
            items={competitor.landmines}
            onChange={(landmines) => onChange({ ...competitor, landmines })}
            bullet="?"
            bulletClass="font-bold text-amber-600"
            addLabel="+ Add question"
          />
        </div>
      )}
    </article>
  );
}

/** Status of the Strategy run: not generated, generated with gaps, or crashed agents. */
function EditorReview({ review }) {
  if (!review || review.passed || review.issues.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
      <p className="font-semibold text-slate-800">
        The strategy editor flagged {review.issues.length} issue{review.issues.length === 1 ? '' : 's'} with this draft
      </p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
        {review.issues.map((issue) => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs text-slate-400">Fix them below, or regenerate from the Triage window.</p>
    </div>
  );
}

function RunStatus({ dealId, hasRun, missing, failedNodes, generatedAt }) {
  if (!hasRun) {
    return (
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span className="font-semibold">No strategy dossier has been generated for this deal yet</span>, so every
        section below is empty. Go back to{' '}
        <Link to={`/deal/${dealId}/triage`} className="font-semibold underline">
          Triage
        </Link>{' '}
        and click <span className="font-semibold">Accept &amp; Generate Strategy Dossier</span>.
      </div>
    );
  }

  if (missing.length === 0 && failedNodes.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        Generated by the Strategy agent{generatedAt ? ` on ${new Date(generatedAt).toLocaleString()}` : ''}. Click any
        text to edit; changes are saved.
      </p>
    );
  }

  return (
    <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">The Strategy agent&apos;s output did not fill every section</p>
      {missing.length > 0 && (
        <p className="mt-1">
          Missing or empty: <span className="font-mono text-xs">{missing.join(', ')}</span>. Those sections are left
          empty, marked <span className="font-semibold">Not in this run</span>. Add these keys to the StrategyScreen output schema
          (see docs/strategy-agent-schema.md).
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

/** A titled, editable list of questions or risks. */
function ListSection({ title, hint, items, source, onChange, bullet, bulletClass, addLabel }) {
  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
        {source !== 'live' && <SourceChip source={source} />}
      </div>
      {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}
      <EditableList items={items} onChange={onChange} bullet={bullet} bulletClass={bulletClass} addLabel={addLabel} />
    </section>
  );
}

function ProofPointsSection({ proof }) {
  if (!proof) return null;
  const link = (url, text) =>
    url ? (
      <a href={url} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
        {text}
      </a>
    ) : (
      text
    );

  return (
    <section>
      <h3 className="text-xl font-semibold text-slate-900">GEP Proof Points</h3>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        {proof.caseStudies.length > 0 && (
          <div className={cardClass}>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Case Studies</h4>
            <ul className="mt-3 space-y-4">
              {proof.caseStudies.map((c) => (
                <li key={c.title} className="text-sm">
                  <p className="font-semibold text-slate-900">{link(c.url, c.title)}</p>
                  {c.metric && <p className="mt-0.5 font-medium text-emerald-700">{c.metric}</p>}
                  {c.relevance && <p className="mt-1 text-slate-600">{c.relevance}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-6">
          {proof.recognition.length > 0 && (
            <div className={cardClass}>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Analyst Recognition</h4>
              <ul className="mt-3 space-y-2 text-sm">
                {proof.recognition.map((r) => (
                  <li key={r.label} className="flex gap-2">
                    <span className="text-amber-500">★</span>
                    <span>
                      {link(r.url, r.label)}
                      {r.year && <span className="text-slate-400"> · {r.year}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {proof.integration && (
            <div className={cardClass}>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">ERP Integration Evidence</h4>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{linkify(proof.integration)}</p>
            </div>
          )}
        </div>
      </div>
      {proof.differentiators.length > 0 && (
        <div className={`${cardClass} mt-6`}>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Differentiators vs. Client Needs</h4>
          <div className="mt-3 divide-y divide-slate-100">
            {proof.differentiators.map((d) => (
              <div key={d.answer} className="grid gap-2 py-3 text-sm md:grid-cols-2 md:gap-6">
                <p className="text-slate-500">{d.need}</p>
                <p className="text-slate-800">{d.answer}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function StrategyViewer() {
  const { dealId } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();

  const stored = getDeal(dealId);
  const output = stored?.strategy ?? state?.strategy ?? null;
  const runInfo = stored?.strategyRun ?? state ?? {};
  const triage = stored?.triage ?? null;
  const dealName = stored?.name ?? 'Untitled Deal';

  // The team's edited view wins; otherwise build it fresh from the run.
  const [view, setView] = useState(() => (stored?.strategyView ? withoutSamples(stored.strategyView) : buildStrategyView(output)));
  const nextThemeId = useRef(Math.max(0, ...view.themes.map((t) => t.id + 1)));

  // Persist every edit, but not the initial render: an untouched view is
  // rebuilt from the run, so a later schema fix still shows up on reload.
  const touched = useRef(false);
  useEffect(() => {
    if (touched.current && stored) saveStrategyView(dealId, view);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (change, section) => {
    touched.current = true;
    setView((prev) => {
      const next = change(prev);
      return section ? { ...next, sources: { ...next.sources, [section]: 'edited' } } : next;
    });
  };

  const missing = output ? missingStrategyKeys(output) : [];
  const proof = readProofPoints(output);
  const review = readEditorReview(output);
  const failedNodes = runInfo.failedNodes ?? [];

  // Executive summary: the Strategy agent's own when it writes one, else Triage's.
  const strategySummary = clean(output?.executive_summary);
  const summary = strategySummary ?? clean(triage?.executive_summary);
  const summarySource = strategySummary ? 'Strategy agent' : 'From Triage';

  const updateRain = (index, field, value) =>
    update((v) => ({
      ...v,
      rain: v.rain.map((s, i) => (i === index ? { ...s, [field]: value, source: 'edited' } : s)),
    }));

  const updateTheme = (index, field, value) =>
    update((v) => ({ ...v, themes: v.themes.map((t, i) => (i === index ? { ...t, [field]: value } : t)) }), 'themes');

  const addTheme = () =>
    update(
      (v) => ({
        ...v,
        themes: [
          ...v.themes,
          { id: nextThemeId.current++, title: 'New Win Theme', body: 'Describe the win theme and the proof that supports it.' },
        ],
      }),
      'themes'
    );

  const deleteTheme = (index) => update((v) => ({ ...v, themes: v.themes.filter((_, i) => i !== index) }), 'themes');

  const moveTheme = (index, delta) =>
    update((v) => {
      const target = index + delta;
      if (target < 0 || target >= v.themes.length) return v;
      const themes = [...v.themes];
      [themes[index], themes[target]] = [themes[target], themes[index]];
      return { ...v, themes };
    }, 'themes');

  const updateCompetitor = (index, competitor) =>
    update((v) => ({ ...v, competitors: v.competitors.map((c, i) => (i === index ? competitor : c)) }), 'competitors');
  const deleteCompetitor = (index) =>
    update((v) => ({ ...v, competitors: v.competitors.filter((_, i) => i !== index) }), 'competitors');
  const addCompetitor = () =>
    update(
      (v) => ({ ...v, competitors: [...v.competitors, { name: 'New Competitor', strengths: [], counters: [] }] }),
      'competitors'
    );

  // --- Sign-Off generation: hand the Strategy window, as edited, to the next agent.
  const { startRun, activeRun, bringToFront } = useRuns();
  const hasSignoff = Boolean(stored?.signoff);

  const generateSignoff = () => {
    const running = activeRun('signoff', dealId);
    if (running) return bringToFront(running.id);
    const current = getDeal(dealId) ?? stored;
    if (
      current?.signoffView &&
      !window.confirm('Regenerating replaces the current Sign-Off package, including edits and approvals. Continue?')
    ) {
      return;
    }
    const { strategy, editedSections } = strategyForHandoff(view, output, triage);
    const editNote = editedSections.length
      ? ` with ${editedSections.length} section${editedSections.length === 1 ? '' : 's'} edited by the team`
      : '';

    startRun({
      kind: 'signoff',
      dealId,
      title: 'Building Solution Sign-Off Package',
      failTitle: 'Sign-off package could not be generated',
      doneLabel: 'Sign-off package ready',
      subject: current?.client ?? dealName,
      detail: `Sending the reviewed strategy${editNote} to the Sign-Off agent.`,
      task: async (onEvent) => {
        const events = await startSignoff({
          deal: { id: dealId, client: current?.client ?? dealName, decision: current?.decision, score: current?.score },
          strategy,
          editedSections,
          triage,
          workbook: current?.workbook ?? null,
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
    a.download = `${dealId}-strategy-run.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Window 3 · Proposal Strategy Agent</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Strategy &amp; Win Themes: {dealName}</h2>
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
        <RunStatus
          dealId={dealId}
          hasRun={Boolean(output)}
          missing={missing}
          failedNodes={failedNodes}
          generatedAt={runInfo.generatedAt}
        />
        <EditorReview review={review} />
      </div>

      <DeliveryModelSection
        value={view.deliveryModel}
        source={view.sources.deliveryModel}
        onChange={(deliveryModel) => update((v) => ({ ...v, deliveryModel }))}
      />

      <FromTriageSection
        dealId={dealId}
        summary={summary}
        summarySource={summarySource}
        considerations={triage?.implementation_considerations}
        teamIntel={clean(triage?.team_intel)}
      />

      <section>
        <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-brand-700 p-6 text-white shadow-md">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="text-xl font-semibold">RAIN Selling Framework</h3>
              <p className="mt-1 text-sm text-slate-300">Balance advocacy and inquiry to guide the buyer from today's reality to a new one.</p>
            </div>
            <div className="flex items-center gap-2" aria-hidden="true">
              {['R', 'A', 'I', 'N'].map((l, i) => (
                <div key={l} className="flex items-center gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-lg font-bold ring-1 ring-white/30">{l}</span>
                  {i < 3 && <span className="text-white/40">→</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
        <p className="mt-3 text-right text-xs text-slate-400 print:hidden">Click any text to edit</p>
        <div className="mt-2 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {view.rain.map((section, i) => {
            const slot = RAIN_SLOTS[i];
            return (
              <article
                key={section.key}
                className={`${cardClass} border-t-4 ${slot.theme.bar} transition-shadow hover:shadow-md`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white shadow-sm ${slot.theme.badge}`}>
                      {slot.letter}
                    </span>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider ${slot.theme.soft} ${slot.theme.text}`}>
                      {slot.tag}
                    </span>
                  </div>
                  {section.source !== 'live' && <SourceChip source={section.source} />}
                </div>
                <EditableText
                  value={section.title}
                  onChange={(v) => updateRain(i, 'title', v)}
                  className="mt-5 text-lg font-semibold text-slate-900"
                />
                <EditableText
                  multiline
                  value={section.body}
                  onChange={(v) => updateRain(i, 'body', v)}
                  render={(t) => <span className="whitespace-pre-wrap">{linkify(t)}</span>}
                  className="mt-3 text-sm leading-relaxed text-slate-600"
                />
              </article>
            );
          })}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-semibold text-slate-900">Competitive Landscape</h3>
            <SourceChip source={view.sources.competitors} />
          </div>
          <button
            type="button"
            onClick={addCompetitor}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 print:hidden"
          >
            + Add Competitor
          </button>
        </div>
        <div className="mt-4 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {view.competitors.map((c, i) => (
            <Battlecard
              key={i}
              competitor={c}
              onChange={(next) => updateCompetitor(i, next)}
              onDelete={() => deleteCompetitor(i)}
            />
          ))}
          {view.competitors.length === 0 && (
            <p className="col-span-full rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              No competitors yet. Use “Add Competitor” to create a battlecard.
            </p>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <ListSection
          title="Discovery Questions"
          hint="Inquiry for the next client conversation."
          items={view.discoveryQuestions ?? []}
          source={view.sources.discovery ?? 'sample'}
          onChange={(discoveryQuestions) => update((v) => ({ ...v, discoveryQuestions }), 'discovery')}
          bullet="?"
          bulletClass="font-bold text-brand-600"
          addLabel="+ Add question"
        />
        <ListSection
          title="Open Risks"
          hint="Risks to the pursuit the team should plan for."
          items={view.openRisks ?? []}
          source={view.sources.risks ?? 'sample'}
          onChange={(openRisks) => update((v) => ({ ...v, openRisks }), 'risks')}
          bullet="!"
          bulletClass="font-bold text-rose-600"
          addLabel="+ Add risk"
        />
      </div>

      <section>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-semibold text-slate-900">Core Win Themes</h3>
            <SourceChip source={view.sources.themes} />
          </div>
          <button
            type="button"
            onClick={addTheme}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 print:hidden"
          >
            + Add Win Theme
          </button>
        </div>
        <div className="mt-4 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {view.themes.map((theme, i) => (
            <article key={theme.id} className={`${cardClass} flex flex-col border-t-4 border-t-brand-500`}>
              <div className="mb-3 flex items-center justify-between gap-1">
                <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
                  Theme {i + 1}
                </span>
                <div className="flex items-center gap-1 print:hidden">
                  <button
                    type="button"
                    onClick={() => moveTheme(i, -1)}
                    disabled={i === 0}
                    aria-label="Move theme earlier"
                    title="Move earlier"
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => moveTheme(i, 1)}
                    disabled={i === view.themes.length - 1}
                    aria-label="Move theme later"
                    title="Move later"
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent"
                  >
                    →
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTheme(i)}
                    aria-label="Delete theme"
                    title="Delete theme"
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    🗑
                  </button>
                </div>
              </div>
              <EditableText
                value={theme.title}
                onChange={(v) => updateTheme(i, 'title', v)}
                className="text-base font-semibold text-slate-900"
              />
              <EditableText
                multiline
                allowEmpty
                value={theme.body}
                onChange={(v) => updateTheme(i, 'body', v)}
                render={linkify}
                placeholder="Click to describe the theme."
                className="mt-4 text-sm leading-relaxed text-slate-600"
              />
              <div className="mt-4 rounded-lg bg-brand-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-700">Proof Point</p>
                <EditableText
                  multiline
                  allowEmpty
                  value={theme.proof ?? ''}
                  onChange={(v) => updateTheme(i, 'proof', v)}
                  render={linkify}
                  placeholder="Click to add the evidence behind this theme."
                  className="mt-0.5 text-xs leading-relaxed text-slate-700"
                />
              </div>
            </article>
          ))}
          {view.themes.length === 0 && (
            <p className="col-span-full rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              No win themes yet. Use “Add Win Theme” to create one.
            </p>
          )}
        </div>
      </section>

      <ProofPointsSection proof={proof} />

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-6 sm:flex-row sm:justify-end print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          Export Strategy Brief (PDF)
        </button>
        {hasSignoff && (
          <button
            type="button"
            onClick={generateSignoff}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Regenerate Sign-Off Package
          </button>
        )}
        <button
          type="button"
          onClick={hasSignoff || !output ? () => navigate(`/deal/${dealId}/signoff`) : generateSignoff}
          className="rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
        >
          {hasSignoff ? 'Open Sign-Off Package' : 'Proceed to Solution Sign-Off'}
        </button>
      </div>

    </div>
  );
}
