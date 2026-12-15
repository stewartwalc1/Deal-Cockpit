import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { buildCompanyIntel, hasCompanyIntel, diagnoseCompanyIntel, INTEL_SECTION_KEYS } from '../data/companyIntel.js';
import { VERTICAL_LEADS } from '../data/verticalLeads.js';
import { applyTriageRerun, getDeal, setTriageField, saveStrategy } from '../data/dealStore.js';
import { startIntake, startStrategy, extractStructuredOutput } from '../services/orchestrationAPI.js';
import { useRuns } from '../runs/RunsProvider.jsx';
import { getDealUploads } from '../data/fileStore.js';
import { gapSource, listGaps, mergeTriage, pathLabel } from '../data/triageMerge.js';
import EditableText from '../components/EditableText.jsx';
import RoadmapView from '../components/Roadmap.jsx';
import { clean } from '../data/companyIntel.js';
import { linkify } from '../utils/formatters.jsx';

const PLACEHOLDER_VITALS = {
  estimatedValue: '$4.2M (3-year TCV)',
  timelines: 'Q&A due Oct 20 · Submission due Nov 14 · Orals early Dec',
  scope:
    'End-to-end Source-to-Pay platform covering sourcing, contract management, supplier management and P2P across 14 countries, with ERP integration (SAP S/4HANA).',
};

const PLACEHOLDER_RISKS = [
  'Submission window (12 days) is below our 21-day minimum for an RFP of this scope.',
  'Incumbent vendor has a 6-year relationship and authored portions of the requirements.',
  'Mandatory on-premise hosting conflicts with our SaaS-only delivery model.',
  'Uncapped liability and penalty clauses exceed standard commercial thresholds.',
];

// How each empty state reads on a card. Three distinct causes, three distinct
// fixes: a crashed agent, an agent that searched and found nothing, and a box
// the schema never fed. Full Tailwind strings so nothing is purged.
const EMPTY_STYLES = {
  absent: {
    tag: 'No key',
    box: 'border-rose-300 bg-rose-50/60',
    chip: 'bg-rose-200 text-rose-900',
  },
  empty: {
    tag: 'Not found',
    box: 'border-amber-300 bg-amber-50/60',
    chip: 'bg-amber-200 text-amber-900',
  },
  unmapped: {
    tag: 'Unmapped',
    box: 'border-slate-300 bg-slate-50',
    chip: 'bg-slate-200 text-slate-600',
  },
};

const cardClass = 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm';
const primaryBtn =
  'rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function ScoreGauge({ score, color }) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);

  return (
    <div className="relative h-48 w-48">
      <svg className="h-full w-full -rotate-90" viewBox="0 0 160 160">
        <circle cx="80" cy="80" r={radius} fill="none" strokeWidth="12" className="stroke-slate-100" />
        <circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`${color} transition-[stroke-dashoffset] duration-700`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-bold text-slate-900">{score}</span>
        <span className="text-sm text-slate-500">out of 100</span>
      </div>
    </div>
  );
}

// The triage agent's rubric. Maxima are the rubric's own weights, so a bar
// reads as "how much of the available points this area earned".
const SCORE_AREAS = [
  { key: 'strategic_alignment', label: 'Strategic Alignment', max: 40 },
  { key: 'market_position', label: 'Market Position', max: 30 },
  { key: 'gep_advantage', label: 'GEP Advantage', max: 30 },
];

/** Per-area scores and the triage agent's reasoning for each. */
function ScoreBreakdown({ breakdown, rationale, barColor }) {
  const rows = SCORE_AREAS.map((area) => ({
    ...area,
    score: Number(breakdown?.[`${area.key}_score`]),
    why: clean(rationale?.[area.key]),
  })).filter((row) => breakdown?.[`${row.key}_score`] !== undefined && Number.isFinite(row.score));

  if (rows.length === 0) return null;

  return (
    <div className="w-full space-y-4 border-t border-slate-100 pt-5">
      {rows.map((row) => (
        <div key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium text-slate-700">{row.label}</span>
            <span className="text-slate-500">
              <span className="font-semibold text-slate-900">{row.score}</span> / {row.max}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${barColor}`}
              style={{ width: `${Math.max(0, Math.min(100, (row.score / row.max) * 100))}%` }}
            />
          </div>
          {row.why && <p className="mt-2 text-xs leading-relaxed text-slate-500">{linkify(row.why)}</p>}
        </div>
      ))}
    </div>
  );
}

/** Small "Edited" marker for a box the team changed. */
function EditedChip() {
  return (
    <span className="shrink-0 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-800">
      Edited
    </span>
  );
}

const SUMMARY_PATH = 'executive_summary';
const COEXISTENCE_PATH = 'implementation_considerations.oracle_coexistence_strategy';
const ROADMAP_PATH = 'implementation_considerations.ai_and_digital_transformation_roadmap';

/**
 * Strategic Advisory's executive summary and implementation considerations.
 * When `onEdit` is given every block is click-to-edit, and shows even when
 * empty so the team can write it themselves.
 */
function StrategicAdvisorySection({ summary, considerations, onEdit, edits = [] }) {
  const coexistence = clean(considerations?.oracle_coexistence_strategy);
  const roadmapText = clean(considerations?.ai_and_digital_transformation_roadmap);
  const editable = Boolean(onEdit);

  if (!editable && !summary && !coexistence && !roadmapText) return null;

  const edited = (path) => edits.includes(path) && <EditedChip />;
  const para = (t) => <p className="text-sm leading-relaxed text-slate-700">{linkify(t)}</p>;

  return (
    <div className="space-y-6">
      {(summary || editable) && (
        <section className={`${cardClass} border-l-4 border-l-indigo-500`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold text-slate-900">Executive Summary</h3>
            <div className="flex items-center gap-2">
              {edited(SUMMARY_PATH)}
              <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                Strategic Advisory
              </span>
            </div>
          </div>
          <EditableText
            multiline
            allowEmpty
            disabled={!editable}
            value={summary ?? ''}
            onChange={(v) => onEdit(SUMMARY_PATH, v)}
            render={para}
            placeholder="No executive summary from this run. Click to write one."
            className="mt-3"
          />
        </section>
      )}

      {(coexistence || roadmapText || editable) && (
        <section className={cardClass}>
          <h3 className="text-lg font-semibold text-slate-900">Implementation Considerations</h3>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            {(coexistence || editable) && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Oracle Coexistence Strategy
                  </h4>
                  {edited(COEXISTENCE_PATH)}
                </div>
                <EditableText
                  multiline
                  allowEmpty
                  disabled={!editable}
                  value={coexistence ?? ''}
                  onChange={(v) => onEdit(COEXISTENCE_PATH, v)}
                  render={para}
                  className="mt-2"
                />
              </div>
            )}
            {(roadmapText || editable) && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    AI &amp; Digital Transformation Roadmap
                  </h4>
                  {edited(ROADMAP_PATH)}
                </div>
                <EditableText
                  multiline
                  allowEmpty
                  disabled={!editable}
                  value={roadmapText ?? ''}
                  onChange={(v) => onEdit(ROADMAP_PATH, v)}
                  render={(t) => <RoadmapView text={t} />}
                  placeholder="Click to add. Phases written as “0-6 months: …” show as a timeline."
                  className="mt-2"
                />
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function Vital({ label, children, path, onEdit, edits = [], rawValue }) {
  const header = (
    <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
      {label}
      {path && edits.includes(path) && <EditedChip />}
    </dt>
  );

  // Editable vitals edit the stored value, not the display fallback, so a
  // "Not stated" placeholder never gets saved as if it were a finding.
  if (path && onEdit) {
    return (
      <div>
        {header}
        <dd className="mt-1 text-slate-800">
          <EditableText
            allowEmpty
            value={rawValue ?? ''}
            onChange={(v) => onEdit(path, v)}
            render={(t) => linkify(t)}
            placeholder={typeof children === 'string' ? `${children} · click to add` : 'Click to add'}
          />
        </dd>
      </div>
    );
  }

  return (
    <div>
      {header}
      <dd className="mt-1 text-slate-800">{linkify(children)}</dd>
    </div>
  );
}

/** Per-run field report: what filled, what did not, and whose fault it is. */
function IntelDiagnostics({ categories, editedCount = 0 }) {
  const [open, setOpen] = useState(false);
  const report = diagnoseCompanyIntel(categories);
  const problems = [...report.absent, ...report.empty, ...report.unmapped];

  const Count = ({ n, label, tone }) => (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
      {n} {label}
    </span>
  );

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">Field coverage</span>
          <Count n={report.live.length} label="filled" tone="bg-emerald-100 text-emerald-800" />
          <Count n={report.absent.length} label="no key" tone="bg-rose-100 text-rose-800" />
          <Count n={report.empty.length} label="not found" tone="bg-amber-100 text-amber-800" />
          <Count n={report.unmapped.length} label="unmapped" tone="bg-slate-100 text-slate-600" />
          <span className="text-xs text-slate-400">of {report.total} boxes</span>
          {editedCount > 0 && <Count n={editedCount} label="edited by team" tone="bg-brand-100 text-brand-800" />}
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {open ? 'Hide detail' : `Show ${problems.length} unfilled`}
        </button>
      </div>

      {report.silentAgents.length > 0 && (
        <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-900">
          <span className="font-semibold">Returned nothing at all:</span>{' '}
          {report.silentAgents.join(', ')}. Every box it owns is empty — check that agent before anything else.
        </p>
      )}

      {open && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-xs">
            <thead className="text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-3 font-semibold">Box</th>
                <th className="py-2 pr-3 font-semibold">Card</th>
                <th className="py-2 pr-3 font-semibold">Agent</th>
                <th className="py-2 pr-3 font-semibold">Payload key</th>
                <th className="py-2 font-semibold">What came back</th>
              </tr>
            </thead>
            <tbody>
              {problems.map((row) => (
                <tr key={`${row.card}-${row.label}`} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 font-medium text-slate-800">{row.label}</td>
                  <td className="py-2 pr-3 text-slate-500">{row.card}</td>
                  <td className="py-2 pr-3 text-slate-500">{row.agent ?? '—'}</td>
                  <td className="py-2 pr-3 font-mono text-[10px] text-slate-500">{row.path ?? '—'}</td>
                  <td className="py-2 text-slate-500">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${EMPTY_STYLES[row.source].chip}`}>
                      {EMPTY_STYLES[row.source].tag}
                    </span>
                    {row.raw && <span className="ml-2 font-mono text-[10px]">{linkify(row.raw)}</span>}
                  </td>
                </tr>
              ))}
              {problems.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-3 text-slate-500">Every box filled from this run.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * Shown when a run reached this page but carried no intel sections at all.
 * That is the failure that used to look like "the cards just show seed data":
 * the client name resolves from the triage node while every intel key is
 * missing, so the sample set renders with the real company name spliced in.
 */
function NoIntelDiagnostic({ live, shapes = [], failedNodes = [] }) {
  const keys = Object.keys(live ?? {});

  return (
    <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-4">
      <p className="text-sm font-semibold text-rose-900">
        This run returned no company intel — the cards below are seed data
      </p>
      <p className="mt-1 text-sm text-rose-800">
        The run reached this page (the client name came from it), but none of the intel sections arrived, so every
        card fell back to the fictional sample set.
      </p>

      <dl className="mt-3 space-y-2 text-xs text-rose-900">
        <div>
          <dt className="font-semibold uppercase tracking-wider text-rose-700">Where data was found</dt>
          <dd className="mt-0.5 font-mono">
            {shapes.length ? shapes.join(', ') : 'messages only'}
            {shapes.length === 1 && shapes[0] === 'messages' && (
              <span className="ml-2 font-sans italic">
                — no flow variables or node outputs on the finish event
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="font-semibold uppercase tracking-wider text-rose-700">
            Top-level keys that did arrive ({keys.length})
          </dt>
          <dd className="mt-0.5 break-words font-mono">{keys.length ? keys.join(', ') : '(none)'}</dd>
        </div>
        <div>
          <dt className="font-semibold uppercase tracking-wider text-rose-700">Expected but missing</dt>
          <dd className="mt-0.5 break-words font-mono">
            {INTEL_SECTION_KEYS.filter((k) => !keys.includes(k)).join(', ') || '(none)'}
          </dd>
        </div>
      </dl>

      {failedNodes.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-white/70 px-3 py-2 text-xs text-rose-900">
          {failedNodes.map((f) => (
            <li key={f.node}>
              <span className="font-mono font-semibold">{f.node}</span> — {f.error}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-xs text-rose-800">
        If only <span className="font-mono">messages</span> is listed above, the orchestration&apos;s Output node is
        forwarding just the last agent&apos;s reply. Have it emit every agent&apos;s structured output, or expose them
        as flow variables — both are now read.
      </p>
    </div>
  );
}

function CompanyIntelSection({ client, live, shapes, failedNodes, onEdit, edits = [] }) {
  const isLive = hasCompanyIntel(live);
  // No intel in the run means no cards: never the fictional sample set.
  const categories = isLive ? buildCompanyIntel(client, live) : [];

  return (
    <section>
      <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-brand-700 p-6 text-white shadow-md">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-xl font-semibold">Company Intel: {client}</h3>
            <p className="mt-1 text-sm text-slate-300">General intelligence to inform the bid decision and shape strategy.</p>
          </div>
          <span
            className={`w-fit rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider ring-1 ${
              isLive ? 'bg-emerald-500/20 text-emerald-100 ring-emerald-300/40' : 'bg-white/15 ring-white/30'
            }`}
          >
            {isLive ? 'From this run' : 'Not in this run'}
          </span>
        </div>
      </div>

      {isLive && <IntelDiagnostics categories={categories} editedCount={edits.length} />}
      {isLive && onEdit && (
        <p className="mt-2 text-right text-xs text-slate-400 print:hidden">
          Click any box to correct it, or fill an empty one with what the team knows. Edits are saved and sent to
          the Strategy agent.
        </p>
      )}

      {/* A run arrived but carried no intel: say exactly what was and was not
          in the payload. Without this the cards silently show seed data. */}
      {!isLive && live && <NoIntelDiagnostic live={live} shapes={shapes} failedNodes={failedNodes} />}

      {!isLive && !live && (
        <p className="mt-4 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">Every card below is seed data</span> about a fictional company — no
          orchestration output reached this deal. Run an intake, or open a deal created by one, to see live fields.
        </p>
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {categories.map((cat) => {
          // The badge counts answers, not rows, so a card of empty states
          // cannot read as six findings at a glance.
          const answered = cat.items.filter((i) => i.source === 'live' || i.source === 'sample').length;

          return (
            <article key={cat.key} className={`${cardClass} border-t-4 ${cat.theme.bar}`}>
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white ${
                    answered === 0 ? 'bg-slate-300' : cat.theme.badge
                  }`}
                >
                  {answered}
                </span>
                <h4 className="text-base font-semibold text-slate-900">{cat.title}</h4>
              </div>

              {answered === 0 && (
                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  No agent in this run produced these fields.
                </p>
              )}

              <dl className="mt-4 space-y-3">
                {cat.items.map((item) => {
                  const style = EMPTY_STYLES[item.source];

                  const editable = Boolean(onEdit && isLive && item.path);
                  const edited = item.path && edits.includes(item.path);

                  // Filled box (live or sample): the value, click-to-edit on a live run.
                  if (!style) {
                    return (
                      <div key={item.label} className={`rounded-lg ${cat.theme.soft} px-3 py-2`}>
                        <dt
                          className={`flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider ${cat.theme.text}`}
                        >
                          {item.label}
                          {edited && <EditedChip />}
                        </dt>
                        <dd className="mt-0.5 text-sm text-slate-700">
                          <EditableText
                            multiline
                            allowEmpty
                            disabled={!editable}
                            value={item.value}
                            onChange={(v) => onEdit(item.path, v)}
                            render={(t) => linkify(t)}
                          />
                        </dd>
                      </div>
                    );
                  }

                  // Empty box: say which state it is, which payload key feeds
                  // it, and what the agent actually returned. On a live run
                  // the team can fill it in.
                  return (
                    <div key={item.label} className={`rounded-lg border border-dashed px-3 py-2 ${style.box}`}>
                      <div className="flex items-start justify-between gap-2">
                        <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          {item.label}
                        </dt>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${style.chip}`}>
                          {style.tag}
                        </span>
                      </div>
                      <dd className="mt-1 text-xs italic text-slate-500">{linkify(item.value)}</dd>
                      {item.raw && (
                        <p className="mt-1 break-words rounded bg-white/70 px-1.5 py-1 font-mono text-[10px] text-slate-500">
                          {linkify(item.raw)}
                        </p>
                      )}
                      {item.path && (
                        <p className="mt-1 break-all font-mono text-[10px] text-slate-400">{item.path}</p>
                      )}
                      {editable && (
                        <div className="mt-2 text-sm print:hidden">
                          <EditableText
                            multiline
                            value=""
                            onChange={(v) => onEdit(item.path, v)}
                            placeholder="+ Add team intel"
                            className="not-italic text-brand-700"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </dl>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function LeadershipEmailSection({ deal, reasons }) {
  const [recipients, setRecipients] = useState([]);
  const [open, setOpen] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customError, setCustomError] = useState('');
  const [notes, setNotes] = useState('');
  const [copied, setCopied] = useState(false);
  const [editedSubject, setEditedSubject] = useState(null);
  const [editedBody, setEditedBody] = useState(null);
  const pickerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => !pickerRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const hasEmail = (email) => recipients.some((r) => r.email.toLowerCase() === email.toLowerCase());

  const toggleLead = (lead) =>
    setRecipients((prev) =>
      prev.some((r) => r.email.toLowerCase() === lead.email.toLowerCase())
        ? prev.filter((r) => r.email.toLowerCase() !== lead.email.toLowerCase())
        : [...prev, { name: lead.name, email: lead.email, detail: lead.vertical }],
    );

  const addCustom = () => {
    const email = customEmail.trim();
    if (!EMAIL_PATTERN.test(email)) return setCustomError('Enter a valid email address.');
    if (hasEmail(email)) return setCustomError('That recipient has already been added.');
    setRecipients((prev) => [...prev, { name: email, email, detail: 'Custom' }]);
    setCustomEmail('');
    setCustomError('');
  };

  const removeRecipient = (email) => setRecipients((prev) => prev.filter((r) => r.email !== email));

  const greetingNames = recipients.filter((r) => r.detail !== 'Custom').map((r) => r.name.split(' ')[0]);
  const greeting = greetingNames.length ? `Hi ${greetingNames.join(', ')},` : 'Hi team,';

  const generatedSubject = `No-Bid Decision: ${deal.name} (${deal.client})`;
  const generatedBody = `${greeting}

We recently received the ${deal.name} RFP from ${deal.client}. Our automated triage assessment recommended that GEP not pursue this opportunity (viability score: ${deal.score}/100), and after review we agree with that recommendation.

Summary of reasons:
${reasons.map((r) => `- ${r}`).join('\n')}
${notes.trim() ? `\nAdditional context:\n${notes.trim()}\n` : ''}
We will send a courteous decline to ${deal.client} and keep the relationship open for future opportunities. Please let me know if you have any questions or would like to discuss.

Kind regards,
GEP Business Development`;

  const subject = editedSubject ?? generatedSubject;
  const body = editedBody ?? generatedBody;
  const isEdited = editedSubject !== null || editedBody !== null;
  const resetEdits = () => {
    setEditedSubject(null);
    setEditedBody(null);
  };

  const to = recipients.map((r) => r.email).join(', ');
  const mailto = `mailto:${recipients.map((r) => r.email).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;

  const copyEmail = async () => {
    await navigator.clipboard.writeText(`To: ${to}\nSubject: ${subject}\n\n${body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section className={cardClass}>
      <h3 className="text-lg font-semibold text-slate-900">Leadership Notification Email</h3>
      <p className="mt-1 text-sm text-slate-600">
        Let leadership know we agree with the automated recommendation not to pursue, and why.
      </p>

      <div className="mt-5">
        <span className="block text-sm font-medium text-slate-700">Recipients</span>

          <div className="mt-2 flex flex-col gap-3 sm:flex-row print:hidden">
            <div ref={pickerRef} className="relative sm:w-72">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-700 shadow-sm hover:bg-slate-50 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              >
                Select vertical leads
                <span className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
              </button>
              {open && (
                <ul
                  role="listbox"
                  aria-multiselectable="true"
                  className="absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
                >
                  {VERTICAL_LEADS.map((lead) => {
                    const selected = hasEmail(lead.email);
                    return (
                      <li key={lead.id} role="option" aria-selected={selected}>
                        <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm hover:bg-brand-50">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleLead(lead)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                          />
                          <span>
                            <span className="block font-medium text-slate-900">{lead.name}</span>
                            <span className="block text-xs text-slate-500">{lead.vertical}</span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex-1">
              <div className="flex gap-2">
                <input
                  type="email"
                  value={customEmail}
                  onChange={(e) => { setCustomEmail(e.target.value); setCustomError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustom())}
                  placeholder="Not in the list? Add an email address"
                  aria-label="Add another email address"
                  aria-invalid={Boolean(customError)}
                  className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
                <button
                  type="button"
                  onClick={addCustom}
                  disabled={!customEmail.trim()}
                  className="shrink-0 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Add
                </button>
              </div>
              {customError && <p className="mt-1 text-xs text-rose-600">{customError}</p>}
            </div>
          </div>

          <div className="mt-3 flex min-h-8 flex-wrap gap-2">
            {recipients.length === 0 && <span className="text-sm text-slate-400">No recipients selected yet.</span>}
            {recipients.map((r) => (
              <span key={r.email} className="inline-flex items-center gap-2 rounded-full bg-brand-50 py-1 pl-3 pr-1.5 text-sm text-brand-900">
                <span title={r.email}>{r.name}</span>
                {r.detail !== 'Custom' && <span className="text-xs text-brand-700/70">{r.detail}</span>}
                <button
                  type="button"
                  onClick={() => removeRecipient(r.email)}
                  aria-label={`Remove ${r.name}`}
                  className="flex h-5 w-5 items-center justify-center rounded-full text-brand-700 hover:bg-brand-100"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>

      <label htmlFor="leadership-notes" className="mt-5 block text-sm font-medium text-slate-700">
        Additional context <span className="font-normal text-slate-400">(optional)</span>
      </label>
      <textarea
        id="leadership-notes"
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="e.g. Revisit if the client extends the submission window..."
        className="mt-2 block w-full rounded-lg border border-slate-300 p-3 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 print:hidden"
      />
      <p className="mt-2 hidden whitespace-pre-wrap break-words text-sm print:block">{notes || 'None'}</p>

      <div className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Email draft <span className="font-normal normal-case tracking-normal text-slate-400">· click to edit</span>
          </span>
          {isEdited && (
            <button type="button" onClick={resetEdits} className="text-xs font-medium text-brand-700 hover:underline">
              Reset to generated text
            </button>
          )}
        </div>
        <p><span className="font-semibold text-slate-500">To:</span> {to || <span className="text-slate-400">No recipients</span>}</p>
        <label className="mt-2 flex items-center gap-2">
          <span className="font-semibold text-slate-500">Subject:</span>
          <input
            value={subject}
            onChange={(e) => setEditedSubject(e.target.value)}
            className="block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 print:hidden"
          />
          <span className="hidden break-words print:inline">{subject}</span>
        </label>
        <textarea
          aria-label="Email body"
          value={body}
          onChange={(e) => setEditedBody(e.target.value)}
          rows={Math.max(10, body.split('\n').length + 1)}
          className="mt-3 block w-full rounded-md border border-slate-300 bg-white p-3 font-sans text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 print:hidden"
        />
        <p className="mt-3 hidden whitespace-pre-wrap break-words print:block">{body}</p>
        {editedBody !== null && (
          <p className="mt-2 text-xs text-amber-600">
            Body edited manually: changing recipients or additional context will no longer update it. Reset to regenerate.
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={copyEmail}
          disabled={recipients.length === 0}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {copied ? 'Copied!' : 'Copy Email'}
        </button>
        <a
          href={recipients.length ? mailto : undefined}
          aria-disabled={recipients.length === 0}
          className={`${primaryBtn} inline-block bg-brand-600 hover:bg-brand-700 focus:ring-brand-500 print:hidden ${
            recipients.length === 0 ? 'pointer-events-none opacity-50' : ''
          }`}
        >
          Open in Email App
        </a>
      </div>
    </section>
  );
}

function NoBidPanel({ deal, risks = PLACEHOLDER_RISKS, declineDraft, onProceed, hasStrategy, onOpenStrategy }) {
  const [rationale, setRationale] = useState('');
  const [copied, setCopied] = useState(false);

  // The agent drafts its own decline email; use it when present. Its first
  // line is a "Subject: ..." header, so split that off for the subject field.
  const draftMatch = declineDraft?.match(/^\s*Subject:\s*(.+?)\n+([\s\S]*)$/);

  const subject = draftMatch ? draftMatch[1].trim() : `${deal.name} — Response to RFP`;
  const body = draftMatch
    ? draftMatch[2].trim()
    : declineDraft?.trim() ||
      `Dear ${deal.client} Procurement Team,

Thank you for inviting GEP to participate in the ${deal.name} RFP. We appreciate the opportunity and the time your team invested in preparing the requirements.

After careful review, we have decided not to submit a proposal for this particular engagement, as we do not believe we can deliver the level of value you deserve within the current scope and timeline.

We value our relationship with ${deal.client} and would welcome the opportunity to support future initiatives.

Kind regards,
GEP Business Development`;

  const email = `Subject: ${subject}\n\n${body}`;
  const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;

  const copyEmail = async () => {
    await navigator.clipboard.writeText(email);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-rose-600 px-6 py-4 text-lg font-semibold text-white shadow-sm">
        Automated Recommendation: Do Not Pursue.
      </div>

      <section className={cardClass}>
        <h3 className="text-lg font-semibold text-slate-900">Reasoning</h3>
        {risks.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm italic text-slate-500">
            The run returned no risk factors (<span className="font-mono text-xs not-italic">risk_factors</span> was
            empty), so there is nothing to show here.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {risks.map((risk) => (
              <li key={risk} className="flex gap-3 text-sm text-slate-700">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                <span>{linkify(risk)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-lg font-semibold text-slate-900">Decline Email Generator</h3>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={copyEmail}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? 'Copied!' : 'Copy Email'}
            </button>
            <a
              href={mailto}
              className={`${primaryBtn} inline-block bg-brand-600 hover:bg-brand-700 focus:ring-brand-500 print:hidden`}
            >
              Open in Email App
            </a>
          </div>
        </div>
        <pre className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-4 font-sans text-sm text-slate-700">
          {linkify(email)}
        </pre>
      </section>

      <LeadershipEmailSection deal={deal} reasons={risks} />

      <section className={`${cardClass} border-amber-300`}>
        <h3 className="text-lg font-semibold text-slate-900">Executive Override</h3>
        <p className="mt-1 text-sm text-slate-600">
          Provide a business rationale to proceed despite the automated recommendation.
        </p>
        <label htmlFor="rationale" className="mt-4 block text-sm font-medium text-slate-700">
          Business Rationale
        </label>
        <textarea
          id="rationale"
          rows={3}
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          placeholder="e.g. Strategic logo for the region; executive sponsor relationship..."
          className="mt-2 block w-full rounded-lg border border-slate-300 p-3 text-sm shadow-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 print:hidden"
        />
        <p className="mt-2 hidden whitespace-pre-wrap break-words text-sm print:block">{rationale || 'None'}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          {hasStrategy && (
            <button
              type="button"
              onClick={onOpenStrategy}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Strategy Dossier
            </button>
          )}
          <button
            type="button"
            disabled={!rationale.trim()}
            onClick={() => onProceed(rationale.trim())}
            className={`${primaryBtn} bg-amber-600 hover:bg-amber-700 focus:ring-amber-500`}
          >
            {hasStrategy ? 'Override & Regenerate Strategy' : 'Override & Proceed to Strategy'}
          </button>
        </div>
      </section>
    </div>
  );
}

function BidPanel({ onProceed, hasStrategy, onOpenStrategy }) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-emerald-600 px-6 py-4 text-lg font-semibold text-white shadow-sm">
        Deal Qualified. Strategic Fit Aligned.
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 print:hidden">
        {hasStrategy ? (
          <>
            <button
              type="button"
              onClick={() => onProceed()}
              className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              Regenerate Strategy Dossier
            </button>
            <button
              type="button"
              onClick={onOpenStrategy}
              className={`${primaryBtn} bg-brand-600 hover:bg-brand-700 focus:ring-brand-500`}
            >
              Open Strategy Dossier
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onProceed()}
            className={`${primaryBtn} bg-brand-600 hover:bg-brand-700 focus:ring-brand-500`}
          >
            Accept &amp; Generate Strategy Dossier
          </button>
        )}
      </div>
    </div>
  );
}

/** Free-text intel from the deal team, sent to the Strategy agent as team_intel. */
function TeamIntelSection({ value, onSave }) {
  const [draft, setDraft] = useState(value ?? '');
  const [saved, setSaved] = useState(false);
  const dirty = draft.trim() !== (value ?? '').trim();

  const save = () => {
    if (!dirty) return;
    onSave(draft.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <section className={`${cardClass} border-l-4 border-l-brand-500`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">Team Intel</h3>
        <span className="text-xs text-slate-400">
          {saved ? 'Saved' : dirty ? 'Unsaved changes' : 'Sent to the Strategy agent with the triage'}
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Anything the team knows that the agents could not find: relationships, conversations, incumbent pain points,
        pricing signals.
      </p>
      <textarea
        rows={4}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        placeholder="e.g. The CPO told us the current BPO partner misses SLAs on PO changes..."
        className="mt-3 block w-full rounded-lg border border-slate-300 p-3 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 print:hidden"
      />
      <p className="mt-2 hidden whitespace-pre-wrap break-words text-sm print:block">{value || 'None'}</p>
    </section>
  );
}

/** What the last re-run filled, and how its own verdict compared. */
function RerunNote({ rerun, first, count }) {
  const n = rerun.filled.length;
  const verdictDiffers =
    (rerun.secondDecision && rerun.secondDecision !== first.decision) ||
    (rerun.secondScore !== null && rerun.secondScore !== undefined && Number(rerun.secondScore) !== Number(first.score));
  return (
    <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
      <p>
        <span className="font-semibold">
          Re-run{count > 1 ? ` #${count}` : ''} filled {n} of {rerun.gapsBefore} empty field{rerun.gapsBefore === 1 ? '' : 's'}
        </span>
        {rerun.added.length > 0 && ` and added items to ${rerun.added.length} list${rerun.added.length === 1 ? '' : 's'}`}
        {' '}({new Date(rerun.at).toLocaleString()}). Everything the first run found, and every team edit, was kept.
      </p>
      {verdictDiffers && (
        <p className="mt-1 text-xs">
          The second run on its own scored {rerun.secondScore ?? '?'} ({rerun.secondDecision === 'NO_BID' ? 'No-Bid' : 'Bid'}). This
          assessment keeps the first run&apos;s {first.score} ({first.decision === 'NO_BID' ? 'No-Bid' : 'Bid'}); edit the score if the
          new findings change it.
        </p>
      )}
      {n + rerun.added.length > 0 && (
        <details className="mt-1.5 text-xs">
          <summary className="cursor-pointer font-semibold text-brand-700">What was filled</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {rerun.filled.map((p) => (
              <li key={p}>{pathLabel(p)}</li>
            ))}
            {rerun.added.map((p) => (
              <li key={`+${p}`}>{pathLabel(p)} (new items added)</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function TriageDashboard({ decision: decisionProp }) {
  const { dealId } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();

  // Triage output arrives via router state from the Intake Portal. On a
  // refresh or a direct link that state is gone, so fall back to the session
  // store before falling back to sample data.
  // The store copy wins over router state: it carries the team's edits, while
  // router state is frozen at the moment the intake finished.
  const [stored, setStored] = useState(() => getDeal(dealId));
  useEffect(() => {
    setStored(getDeal(dealId));
  }, [dealId]);
  const live = stored?.triage ?? state?.triage ?? null;
  const edits = stored?.triageEdits ?? [];
  const fieldEdits = edits.filter((p) => p !== 'team_intel');
  const hasStrategy = Boolean(stored?.strategy);
  const fileIssues = state?.fileIssues ?? stored?.fileIssues ?? [];
  const shapes = state?.shapes ?? stored?.shapes ?? [];
  const failedNodes = state?.failedNodes ?? stored?.failedNodes ?? [];

  // Shown only when no run reached this deal (sample data).
  const mock = {
    id: dealId,
    name: 'Untitled Deal',
    client: 'Unknown Client',
    decision: 'BID',
    score: 0,
  };

  const vitals = live?.deal_vitals ?? {};
  const client = vitals.client_name ?? live?.client_name ?? mock.client;

  const deal = live
    ? {
        id: dealId,
        name: vitals.scope_summary ? `${client} RFP` : mock.name,
        client,
        decision: live.triage_decision === 'NO_BID' ? 'NO_BID' : 'BID',
        score: Number(live.deal_viability_score) || 0,
      }
    : mock;

  // Once a run is live, the fictional sample copy would be actively misleading
  // (it describes a different company), so gaps say so instead.
  const fallback = (sampleText) => (live ? 'Not stated in the documents' : sampleText);

  // The ingestion node carries commercial and timeline detail that the triage
  // node flattens away, so it is preferred where both answer.
  // For a money amount or a duration, the agents emit 0 as well as -1 to mean
  // "not found", so a non-positive number is treated as missing here.
  const amount = (v) => (typeof v === 'number' && v <= 0 ? null : clean(v));

  const estimatedValue =
    amount(live?.commercial_hints?.estimated_value) ??
    clean(vitals.estimated_value) ??
    fallback(PLACEHOLDER_VITALS.estimatedValue);

  const pricingModel = clean(live?.commercial_hints?.pricing_model_preference) ?? fallback('Not stated');

  const timeline = live?.stated_timeline ?? {};
  const timelineParts = [
    amount(timeline.duration_months) && `${amount(timeline.duration_months)} months`,
    clean(timeline.start_date) && `Start: ${clean(timeline.start_date)}`,
    clean(timeline.go_live_target) && `Go-live: ${clean(timeline.go_live_target)}`,
  ].filter(Boolean);
  const statedTimeline = timelineParts.length
    ? timelineParts.join(' · ')
    : clean(vitals.timeline_summary) ?? fallback(PLACEHOLDER_VITALS.timelines);

  const scopeItems = Array.isArray(live?.scope_and_requirements)
    ? live.scope_and_requirements.map(clean).filter(Boolean)
    : [];
  const scopeSummary = clean(vitals.scope_summary) ?? fallback(PLACEHOLDER_VITALS.scope);
  const sourceSummary = clean(live?.source_summary);
  const proposalDue = clean(live?.stated_timeline?.proposal_due_date);
  const contractTerms = clean(live?.commercial_hints?.contract_term);
  const executiveSummary = clean(live?.executive_summary);

  // A node that dies (recursion limit, timeout) still lets the run "succeed":
  // the triage agent scores the gap as zero and the deal reads as a confident
  // NO_BID. Surface that, or the number gets taken at face value.
  const incompleteSignals = (live?.risk_factors ?? []).filter((r) =>
    /incomplete analysis|missing intelligence|unable to (assess|identify)|null inputs?/i.test(String(r))
  );

  // Seed risks are about a fictional deal, so they are only ever shown when no
  // run reached this page at all. A live run with no risk_factors shows an
  // empty state instead of borrowing someone else's reasoning.
  const risks = live ? (live.risk_factors ?? []).map(clean).filter(Boolean) : PLACEHOLDER_RISKS;
  const decision = decisionProp ?? deal.decision;
  const isBid = decision === 'BID';
  const goToStrategy = () => navigate(`/deal/${dealId}/strategy`);

  // Edits are only possible on a stored live run; sample data is not editable.
  const onEdit = live && stored ? (path, value) => setStored(setTriageField(dealId, path, value) ?? stored) : null;

  // --- Strategy generation ---------------------------------------------------
  const { startRun, activeRun, bringToFront } = useRuns();

  const generateStrategy = (overrideRationale) => {
    const running = activeRun('strategy', dealId);
    if (running) return bringToFront(running.id);
    if (
      hasStrategy &&
      stored?.strategyView &&
      !window.confirm('Regenerating replaces the current Strategy dossier, including any edits made there. Continue?')
    ) {
      return;
    }

    const editNote = fieldEdits.length
      ? ` with ${fieldEdits.length} team edit${fieldEdits.length === 1 ? '' : 's'}`
      : '';

    startRun({
      kind: 'strategy',
      dealId,
      title: 'Generating Strategy Dossier',
      failTitle: 'Strategy dossier could not be generated',
      doneLabel: 'Strategy dossier ready',
      subject: deal.client,
      detail: `Sending the reviewed triage${editNote} to the Strategy agent.`,
      task: async (onEvent) => {
        const current = getDeal(dealId) ?? stored;
        const events = await startStrategy({
          deal: { id: dealId, client: deal.client, decision: deal.decision, score: deal.score },
          triage: current?.triage ?? live,
          editedFields: (current?.triageEdits ?? edits).filter((p) => p !== 'team_intel'),
          overrideRationale,
          workbook: current?.workbook ?? null,
          onEvent,
        });

        const structured = extractStructuredOutput(events);
        if (!structured) throw new Error('The Strategy orchestration finished without returning a result.');

        const runInfo = {
          sessionId: structured.sessionId,
          shapes: structured.shapes,
          failedNodes: structured.failedNodes,
          dataKeys: Object.keys(structured.data),
          ...(overrideRationale ? { overrideRationale } : {}),
        };
        const saved = saveStrategy(dealId, structured.data, runInfo);
        if (saved) setStored(saved);
        return { path: `/deal/${dealId}/strategy`, state: { strategy: structured.data, ...runInfo } };
      },
    });
  };

  // --- Re-run Triage to fill gaps --------------------------------------------
  // The research agents often find on a second pass what the first missed.
  // The re-run sends the same documents and notes, plus the list of empty
  // fields, and only fills those: first-run findings and team edits are kept.
  const reuploadRef = useRef(null);
  const triageRunning = activeRun('triage', dealId);
  const gaps = live ? listGaps(live, edits) : [];
  // Only research gaps can be filled by running again: a field the RFP does
  // not state stays empty however many times the same documents are read.
  const researchGaps = gaps.filter((g) => gapSource(g) === 'research');
  const lastRerun = stored?.triageReruns?.at(-1) ?? null;

  const rerunTriage = async (pickedFiles) => {
    if (triageRunning) return bringToFront(triageRunning.id);
    const current = getDeal(dealId) ?? stored;
    const files = pickedFiles ?? (await getDealUploads(dealId));
    const notes = current?.intakeNotes ?? '';
    if (!files.length && !notes.trim()) {
      // A deal from before documents were kept: ask for them once.
      reuploadRef.current?.click();
      return;
    }
    if (hasStrategy && !window.confirm('The Strategy dossier was built from the current triage. Re-running only fills empty fields, but you may want to regenerate Strategy afterwards. Continue?')) {
      return;
    }
    const gapList = listGaps(current.triage, current.triageEdits ?? []);
    const searchList = gapList.filter((g) => gapSource(g) === 'research');
    const secondPass = [
      notes,
      '## Second pass',
      'This is a second Triage run on the same opportunity. The first run could not find the fields below.',
      'Fields the RFP documents do not state (timeline, contract value, term) should stay "Not found": do not estimate them.',
      'Search harder for these specifically (company filings, press releases, annual reports, the RFP documents). Leave a field as "Not found" only if it is truly unavailable.',
      ...searchList.slice(0, 60).map((p) => `- ${pathLabel(p)} (${p})`),
    ]
      .filter(Boolean)
      .join('\n');

    startRun({
      kind: 'triage',
      dealId,
      title: 'Re-running Triage',
      failTitle: 'Triage re-run could not be completed',
      doneLabel: 'Triage gaps filled',
      subject: deal.client,
      detail: searchList.length
        ? `Searching again for ${searchList.length} field${searchList.length === 1 ? '' : 's'} the first run could not find. Findings you already have are kept.`
        : 'Running Triage again. Findings you already have are kept.',
      task: async (onEvent) => {
        let workbook = null;
        const events = await startIntake({
          notes: secondPass,
          files,
          onEvent: (event) => {
            if (event.type === 'FILES_EXTRACTED') workbook = event.workbook ?? null;
            onEvent(event);
          },
        });
        const structured = extractStructuredOutput(events);
        if (!structured) throw new Error('The Triage orchestration finished without returning a result.');
        // Merge into the triage as it is now, edits made during the run included.
        const latest = getDeal(dealId) ?? current;
        const { merged, filled, added } = mergeTriage(latest.triage, structured.data, latest.triageEdits ?? []);
        const saved = applyTriageRerun(dealId, merged, {
          at: Date.now(),
          sessionId: structured.sessionId,
          gapsBefore: gapList.length,
          filled,
          added,
          secondDecision: structured.data?.triage_decision ?? null,
          secondScore: structured.data?.deal_viability_score ?? null,
          failedNodes: structured.failedNodes,
          workbook,
        });
        if (saved) setStored(saved);
        return { path: `/deal/${dealId}/triage` };
      },
    });
  };

  // Export what this run returned and which boxes it left empty, so a run can
  // be inspected outside the browser (the deal only lives in sessionStorage).
  const downloadRun = () => {
    const report = diagnoseCompanyIntel(buildCompanyIntel(deal.client, live));
    const rows = (list) =>
      list.map((r) => ({ box: r.label, card: r.card, agent: r.agent, key: r.path, ...(r.raw ? { returned: r.raw } : {}) }));
    const payload = {
      deal: { id: dealId, client: deal.client, decision: deal.decision, score: deal.score },
      exportedAt: new Date().toISOString(),
      sessionId: state?.sessionId ?? stored?.sessionId ?? null,
      dataFoundIn: shapes,
      failedNodes,
      missing: {
        noKey: rows(report.absent),
        notFound: rows(report.empty),
      },
      teamEdits: edits,
      received: live,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dealId}-run.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="triage-report mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Window 2 · Bid / No-Bid</p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">Triage Assessment: {deal.name}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!live && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-300">
              Sample data · run an intake for live results
            </span>
          )}
          {live && stored && (
            <>
              <button
                type="button"
                onClick={() => rerunTriage()}
                className="rounded-lg border border-brand-300 bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800 shadow-sm hover:bg-brand-100 print:hidden"
                title="Run Triage again and fill only the fields the first run could not find"
              >
                {triageRunning ? 'Re-running Triage…' : researchGaps.length ? `Re-run to fill ${researchGaps.length} gap${researchGaps.length === 1 ? '' : 's'}` : 'Re-run Triage'}
              </button>
              {gaps.length > 0 && <GapList gaps={gaps} />}
              <input
                ref={reuploadRef}
                type="file"
                multiple
                accept=".pdf,.docx,.xlsx,.xlsm,.csv,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (picked.length) rerunTriage(picked);
                }}
              />
            </>
          )}
          {live && (
            <button
              type="button"
              onClick={downloadRun}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 print:hidden"
            >
              Download run data (JSON)
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 print:hidden"
          >
            Export Triage (PDF)
          </button>
        </div>
      </div>

      {lastRerun && <RerunNote rerun={lastRerun} first={{ decision: deal.decision, score: deal.score }} count={stored.triageReruns.length} />}

      {/ail/i.test(String(live?.ingestion_status ?? '')) && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">The ingestion agent reported that it could not read the RFP</p>
          <p className="mt-1">
            {clean(live.source_summary) ?? 'No detail given.'} Scope, timeline and commercial fields below may come from
            your notes or from other agents' research rather than the document itself, so check them against the RFP.
          </p>
        </div>
      )}

      {fileIssues.length > 0 && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">Some documents could not be read</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {fileIssues.map((f) => (
              <li key={f.name}>
                <span className="font-medium">{f.name}</span> — {f.error}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs">The assessment below was made without them.</p>
        </div>
      )}

      {(incompleteSignals.length > 0 || failedNodes.length > 0) && (
        <div role="alert" className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <p className="font-semibold">This score is based on an incomplete run</p>
          <p className="mt-1">
            One or more intelligence agents returned nothing, and the triage agent scored those sections as zero.
            The {deal.score}/100 below reflects missing input as much as deal quality — re-run before treating it as a
            recommendation.
          </p>

          {/* The runtime still reports such a run as "completed", so the node's
              own error is the only place the real cause appears. */}
          {failedNodes.length > 0 && (
            <ul className="mt-2 space-y-1 rounded-lg bg-white/70 px-3 py-2 text-xs">
              {failedNodes.map((f) => (
                <li key={f.node}>
                  <span className="font-mono font-semibold">{f.node}</span> — {f.error}
                </li>
              ))}
            </ul>
          )}

          {incompleteSignals.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
              {incompleteSignals.map((signal) => (
                <li key={signal}>{linkify(signal)}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={cardClass}>
          <h3 className="text-lg font-semibold text-slate-900">Deal Vitals</h3>
          <dl className="mt-4 space-y-4">
            <Vital label="Client Name">{deal.client}</Vital>
            <Vital
              label="Estimated Value"
              path="commercial_hints.estimated_value"
              rawValue={amount(live?.commercial_hints?.estimated_value) ?? clean(vitals.estimated_value)}
              onEdit={onEdit}
              edits={edits}
            >
              {estimatedValue}
            </Vital>
            <Vital
              label="Pricing Model"
              path="commercial_hints.pricing_model_preference"
              rawValue={clean(live?.commercial_hints?.pricing_model_preference)}
              onEdit={onEdit}
              edits={edits}
            >
              {pricingModel}
            </Vital>
            {(contractTerms || onEdit) && (
              <Vital label="Contract Terms" path="commercial_hints.contract_term" rawValue={contractTerms} onEdit={onEdit} edits={edits}>
                {contractTerms ?? 'Not stated'}
              </Vital>
            )}
            {(proposalDue || onEdit) && (
              <Vital label="Proposal Due" path="stated_timeline.proposal_due_date" rawValue={proposalDue} onEdit={onEdit} edits={edits}>
                {proposalDue ?? 'Not stated'}
              </Vital>
            )}
            <Vital label="Stated Timelines">{statedTimeline}</Vital>
            <Vital label="Extracted Scope">
              {/* The ingestion node returns the RFP's own line items, which are
                  far more specific than the triage node's one-line summary, so
                  they win when present. */}
              {scopeItems.length > 0 ? (
                <ul className="mt-1 space-y-1.5">
                  {scopeItems.map((line) => (
                    <li key={line} className="flex gap-2 text-sm">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                      <span>{linkify(line)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                scopeSummary
              )}
            </Vital>
            {sourceSummary && <Vital label="Source">{sourceSummary}</Vital>}
          </dl>
        </section>

        <section className={`${cardClass} flex flex-col items-center`}>
          <h3 className="self-start text-lg font-semibold text-slate-900">Triage Scorecard</h3>
          <div className="flex flex-1 flex-col items-center justify-center py-6">
            <ScoreGauge score={deal.score} color={isBid ? 'stroke-emerald-500' : 'stroke-rose-500'} />
            <p className="mt-4 text-sm font-medium text-slate-600">Deal Viability Score</p>
          </div>
          <ScoreBreakdown
            breakdown={live?.scoring_breakdown}
            rationale={live?.scoring_rationale}
            barColor={isBid ? 'bg-emerald-500' : 'bg-rose-500'}
          />
        </section>
      </div>

      <StrategicAdvisorySection
        summary={executiveSummary}
        considerations={live?.implementation_considerations}
        onEdit={onEdit}
        edits={edits}
      />

      <CompanyIntelSection
        client={deal.client}
        live={live}
        shapes={shapes}
        failedNodes={failedNodes}
        onEdit={onEdit}
        edits={fieldEdits}
      />

      {onEdit && <TeamIntelSection value={live?.team_intel ?? ''} onSave={(v) => onEdit('team_intel', v)} />}

      {isBid ? (
        <BidPanel
          onProceed={live ? generateStrategy : goToStrategy}
          hasStrategy={hasStrategy}
          onOpenStrategy={goToStrategy}
        />
      ) : (
        <NoBidPanel
          deal={deal}
          risks={risks}
          declineDraft={live?.decline_email_draft}
          onProceed={live ? generateStrategy : goToStrategy}
          hasStrategy={hasStrategy}
          onOpenStrategy={goToStrategy}
        />
      )}

    </div>
  );
}

/** Which fields the re-run would try to fill, split by where they come from. */
function GapList({ gaps }) {
  const [open, setOpen] = useState(false);
  const docs = gaps.filter((g) => gapSource(g) === 'documents');
  const research = gaps.filter((g) => gapSource(g) === 'research');
  const group = (title, note, list) =>
    list.length > 0 && (
      <div className="mt-2 first:mt-0">
        <p className="font-semibold text-slate-800">{title}</p>
        <p className="text-slate-500">{note}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
          {list.map((g) => (
            <li key={g}>{pathLabel(g)}</li>
          ))}
        </ul>
      </div>
    );
  return (
    <div className="relative print:hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} className="text-xs font-medium text-brand-700 hover:underline" aria-expanded={open}>
        {open ? 'Hide' : research.length ? 'Which gaps?' : `${docs.length} not stated in the RFP`}
      </button>
      {open && (
        <div className="absolute left-0 z-20 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg">
          {group('From web research', 'A second pass often finds these.', research)}
          {group('Not stated in the RFP', 'A re-run will not find these. Ask the client, or add them to the clarification questions.', docs)}
        </div>
      )}
    </div>
  );
}
