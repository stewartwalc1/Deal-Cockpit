import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getDeal, saveStageView } from '../data/dealStore.js';
import { buildDeliveryView, DELIVERY_VIEW_VERSION, missingDeliveryKeys, readFiles } from '../data/delivery.js';
import { downloadBlueprintDocx, downloadDeckPptx } from '../data/deliveryExport.js';
import { buildStoryboardView } from '../data/storyboard.js';
import { buildSignoffView, signoffDetailFor } from '../data/signoff.js';
import { buildClientTemplates } from '../data/clientTemplates.js';
import { downloadPricingWorkbook } from '../data/pricingWorkbook.js';
import EditableText from '../components/EditableText.jsx';
import { linkify } from '../utils/formatters.jsx';

const primaryBtn =
  'inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2';
const secondaryBtn =
  'inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50';

function DownloadIcon() {
  return (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
    </svg>
  );
}

function SourceChip({ source }) {
  const styles = {
    live: ['From this run', 'bg-emerald-50 text-emerald-700 ring-emerald-200'],
    storyboard: ['Preview from Storyboard', 'bg-indigo-50 text-indigo-700 ring-indigo-200'],
    fallback: ['Rebuilt from Storyboard', 'bg-orange-50 text-orange-800 ring-orange-300'],
    edited: ['Edited by team', 'bg-brand-50 text-brand-800 ring-brand-200'],
    sample: ['Not in this run', 'bg-slate-100 text-slate-600 ring-slate-300'],
  };
  const [label, tone] = styles[source] ?? styles.sample;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tone}`}>{label}</span>;
}

/** Save a string or base64 payload as a file. */
function saveFile(name, content, mime, base64 = false) {
  const blob = base64
    ? new Blob([Uint8Array.from(atob(content), (c) => c.charCodeAt(0))], { type: mime })
    : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The slide's visual, drawn from its data where the agent gave some. */
function SlideVisual({ slide }) {
  const v = slide.visualData;
  const d = v?.data;
  const tile = 'rounded-md bg-white/10 ring-1 ring-white/25';
  if (d?.table) {
    return (
      <table className="w-full overflow-hidden rounded-md bg-white text-left text-[11px] text-slate-800">
        <thead className="bg-slate-100">
          <tr>{d.table.headers.map((h, i) => <th key={i} className="px-2 py-1 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody>
          {d.table.rows.slice(0, 8).map((r, ri) => (
            <tr key={ri} className="border-t border-slate-100">{r.map((c, i) => <td key={i} className="px-2 py-1">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (d?.categories?.length && d.series?.length) {
    const max = Math.max(1, ...d.series.flatMap((s) => s.values));
    return (
      <div className="flex h-full items-end gap-3 px-2">
        {d.categories.map((c, i) => (
          <div key={i} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex w-full items-end justify-center gap-1" style={{ height: '9rem' }}>
              {d.series.map((s, si) => (
                <div key={si} className={`w-full rounded-t ${si ? 'bg-white/50' : 'bg-white/90'}`} style={{ height: `${(100 * (s.values[i] ?? 0)) / max}%` }} title={`${s.values[i]}${d.unit}`} />
              ))}
            </div>
            <span className="text-center text-[10px] leading-tight text-white/85">
              {c}
              <span className="block font-semibold text-white">{d.series.map((s) => `${s.values[i] ?? ''}${d.unit ? ` ${d.unit}` : ''}`).join(' / ')}</span>
            </span>
          </div>
        ))}
      </div>
    );
  }
  if (d?.steps?.length) {
    return (
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(d.steps.length, 5)}, minmax(0, 1fr))` }}>
        {d.steps.map((s, i) => (
          <div key={i} className={`${tile} p-2 text-[11px]`}>
            <p className="font-semibold text-white">{s.when || i + 1}</p>
            <p className="font-medium text-white/90">{s.label}</p>
            {s.text && <p className="mt-0.5 line-clamp-3 text-white/70">{s.text}</p>}
          </div>
        ))}
      </div>
    );
  }
  if (d?.nodes?.length || d?.items?.length) {
    const cells = d.nodes?.length ? d.nodes.map((n) => ({ label: n.label, text: n.detail })) : d.items;
    return (
      <div className="grid grid-cols-2 gap-2">
        {cells.slice(0, 8).map((it, i) => (
          <div key={i} className={`${tile} p-2 text-[11px]`}>
            <p className="font-semibold text-white">{it.icon ? `${it.icon} ` : ''}{it.label}</p>
            {it.text && <p className="mt-0.5 line-clamp-2 text-white/75">{it.text}</p>}
          </div>
        ))}
      </div>
    );
  }
  if (d?.quote) {
    return (
      <blockquote className="text-lg italic text-white/90">
        “{d.quote}”{d.attribution && <footer className="mt-2 text-xs not-italic text-white/70">— {d.attribution}</footer>}
      </blockquote>
    );
  }
  if (!slide.visual) return null;
  return (
    <div className="flex h-full flex-col justify-center rounded-md border border-dashed border-white/40 p-3 text-[11px] text-white/80">
      <p className="font-semibold uppercase tracking-wider text-white/90">{v?.type || 'Visual'}</p>
      <p className="mt-1 line-clamp-5">{slide.visual}</p>
    </div>
  );
}

function SlideFace({ slide, index, total, dealName, small = false }) {
  if (small) {
    return (
      <div className={`relative flex aspect-video w-full flex-col justify-end overflow-hidden bg-gradient-to-br ${slide.bg} p-2 text-white`}>
        <span className="absolute left-0 top-0 p-1.5 text-[8px] font-bold tracking-widest text-white/70">GEP</span>
        <h4 className="line-clamp-3 text-[9px] font-bold leading-tight">{slide.title}</h4>
      </div>
    );
  }
  const hasVisual = !!(slide.visualData?.data || slide.visual);
  return (
    <div className={`relative flex aspect-video w-full flex-col overflow-hidden bg-gradient-to-br ${slide.bg} px-8 pb-10 pt-10 text-white sm:px-10`}>
      <span className="absolute left-0 top-0 p-4 text-xs font-bold tracking-widest text-white/70">GEP</span>
      <span className="absolute right-0 top-0 p-4 text-xs text-white/70">{slide.section || dealName}</span>
      <h4 className="text-xl font-bold leading-tight sm:text-2xl">{slide.title}</h4>
      <div className={`mt-3 grid min-h-0 flex-1 gap-6 ${hasVisual ? 'grid-cols-2' : ''}`}>
        <div className="min-h-0 overflow-hidden">
          {slide.subtitle && <p className="line-clamp-3 text-sm text-white/85">{slide.subtitle}</p>}
          {slide.callout?.value && (
            <div className="mt-3 inline-block rounded-lg bg-white/15 px-4 py-2 ring-1 ring-white/30">
              <p className="text-2xl font-bold">{slide.callout.value}</p>
              {slide.callout.label && <p className="text-xs text-white/80">{slide.callout.label}</p>}
            </div>
          )}
          {slide.bullets?.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-white/85 sm:text-sm">
              {slide.bullets.slice(0, 5).map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          )}
        </div>
        {hasVisual && (
          <div className="min-h-0 overflow-hidden">
            <SlideVisual slide={slide} />
          </div>
        )}
      </div>
      {slide.sources?.length > 0 && (
        <p className="absolute bottom-0 left-0 max-w-[80%] truncate p-4 text-[10px] text-white/60">Sources: {slide.sources.join('; ')}</p>
      )}
      <span className="absolute bottom-0 right-0 p-4 text-xs text-white/70">{index + 1} / {total}</span>
    </div>
  );
}

function SlideCarousel({ slides, dealName, onEdit }) {
  const [current, setCurrent] = useState(0);
  const total = slides.length;
  const go = (i) => setCurrent((i + total) % total);
  const slide = slides[Math.min(current, total - 1)];

  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'ArrowRight') setCurrent((c) => (c + 1) % total);
      if (e.key === 'ArrowLeft') setCurrent((c) => (c - 1 + total) % total);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);

  if (!slide) return null;
  const navBtn =
    'absolute top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-slate-800 shadow-md hover:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500';

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl shadow-lg ring-1 ring-slate-200">
        <SlideFace slide={slide} index={current} total={total} dealName={dealName} />
        <button type="button" onClick={() => go(current - 1)} className={`${navBtn} left-3`} aria-label="Previous slide">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
        </button>
        <button type="button" onClick={() => go(current + 1)} className={`${navBtn} right-3`} aria-label="Next slide">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>

      {/* The current slide's text, editable, with its notes and visual. */}
      <div className="mt-4 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Slide {current + 1} title</p>
          <EditableText value={slide.title} onChange={(v) => onEdit(current, 'title', v)} className="mt-1 font-semibold text-slate-900" />
          <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Message</p>
          <EditableText
            multiline
            allowEmpty
            value={slide.subtitle}
            onChange={(v) => onEdit(current, 'subtitle', v)}
            className="mt-1 text-sm text-slate-700"
          />
          <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Key points (one per line)</p>
          <EditableText
            multiline
            allowEmpty
            value={(slide.bullets ?? []).join('\n')}
            onChange={(v) => onEdit(current, 'bullets', v.split('\n').map((x) => x.trim()).filter(Boolean))}
            render={(t) => (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-slate-700">
                {t.split('\n').filter(Boolean).map((b, i) => <li key={i}>{b}</li>)}
              </ul>
            )}
            placeholder="Click to add key points"
            className="mt-1"
          />
          {slide.visual && (
            <p className="mt-3 text-xs text-slate-500">
              <span className="font-semibold">Visual{slide.visualData?.type ? ` (${slide.visualData.type})` : ''}: </span>
              {slide.visual}
            </p>
          )}
          {(slide.winTheme || slide.layout) && (
            <p className="mt-1 text-xs text-slate-500">
              {slide.layout && <><span className="font-semibold">Layout:</span> {slide.layout}. </>}
              {slide.winTheme && <><span className="font-semibold">Win theme:</span> {slide.winTheme}</>}
            </p>
          )}
          {slide.issues?.length > 0 && (
            <div className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
              <p className="font-semibold">Agent quality check on this slide</p>
              <ul className="mt-1 list-disc pl-4">
                {slide.issues.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Speaker notes</p>
          <EditableText
            multiline
            allowEmpty
            value={slide.notes ?? ''}
            onChange={(v) => onEdit(current, 'notes', v)}
            render={(t) => <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{linkify(t)}</p>}
            placeholder="Click to add speaker notes"
            className="mt-1"
          />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6 sm:gap-3 lg:grid-cols-8">
        {slides.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setCurrent(i)}
            aria-label={`Go to slide ${i + 1}`}
            aria-current={i === current}
            className={`overflow-hidden rounded-md ring-2 transition ${i === current ? 'ring-brand-500' : 'opacity-60 ring-transparent hover:opacity-100'}`}
          >
            <SlideFace slide={s} index={i} total={total} small />
          </button>
        ))}
      </div>
    </div>
  );
}

function BlueprintEntry({ entry, open, onToggle, onEdit }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50"
      >
        <span className="flex items-center gap-3">
          <span className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md bg-brand-50 px-1.5 text-sm font-bold text-brand-700">
            {entry.number}
          </span>
          <span className="font-semibold text-slate-900">{entry.title}</span>
          {entry.owner && <span className="text-xs text-slate-400">Owner: {entry.owner}</span>}
        </span>
        <svg className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-100 px-5 py-4">
          <EditableText
            multiline
            allowEmpty
            value={entry.body}
            onChange={(v) => onEdit('body', v)}
            render={(t) => <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{linkify(t)}</p>}
            placeholder="Click to add the draft text for this section"
          />

          {entry.table && (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    {entry.table.headers.map((h) => (
                      <th key={h} className="px-4 py-2 text-left font-semibold text-slate-600">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entry.table.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, i) => (
                        <td key={i} className="px-4 py-2 text-slate-700">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {entry.visual && (
            <p className="rounded-md border-l-4 border-amber-400 bg-amber-50 px-4 py-2 text-sm text-amber-900">
              <span className="font-semibold">Visual Suggestion:</span> {entry.visual}
            </p>
          )}

          {(entry.guidance || entry.requirements?.length > 0 || entry.evidence?.length > 0) && (
            <div className="grid gap-3 rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700 sm:grid-cols-2">
              {entry.guidance && (
                <div className="sm:col-span-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Writer guidance</p>
                  <p className="mt-0.5">{entry.guidance}</p>
                </div>
              )}
              {entry.requirements?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">RFP requirements</p>
                  <ul className="mt-0.5 list-disc pl-4">{entry.requirements.map((r, i) => <li key={i}>{r}</li>)}</ul>
                </div>
              )}
              {entry.evidence?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Evidence to collect</p>
                  <ul className="mt-0.5 list-disc pl-4">{entry.evidence.map((r, i) => <li key={i}>{r}</li>)}</ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function DeliveryDashboard() {
  const { dealId } = useParams();
  const { state } = useLocation();
  const stored = getDeal(dealId);
  const dealName = stored?.name ?? 'Untitled Deal';

  const output = stored?.delivery ?? state?.delivery ?? null;
  const runInfo = stored?.deliveryRun ?? state ?? {};
  const failedNodes = runInfo.failedNodes ?? [];
  const missing = output ? missingDeliveryKeys(output) : [];
  const files = readFiles(output);

  // The team's edited view wins; otherwise build it from the run (or preview
  // the deck from the locked storyboard).
  const storyboardView = stored?.storyboardView ?? null;
  // A view saved by an older version of this page is rebuilt from the run.
  const [initial] = useState(() =>
    stored?.deliveryView?.v === DELIVERY_VIEW_VERSION
      ? stored.deliveryView
      : buildDeliveryView(output, storyboardView ?? boardFromStored(stored))
  );
  const [view, setView] = useState(initial);

  useEffect(() => {
    if (view !== initial && stored) saveStageView(dealId, 'delivery', view);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const editSlide = (i, field, value) =>
    setView((v) => ({
      ...v,
      slides: v.slides.map((s, j) => (j === i ? { ...s, [field]: value } : s)),
      sources: { ...v.sources, deck: 'edited' },
    }));
  const editEntry = (i, field, value) =>
    setView((v) => ({
      ...v,
      blueprint: v.blueprint.map((e, j) => (j === i ? { ...e, [field]: value } : e)),
      sources: { ...v.sources, blueprint: 'edited' },
    }));

  const [openEntries, setOpenEntries] = useState(() => new Set([0]));
  const allOpen = openEntries.size === view.blueprint.length;
  const toggleEntry = (i) =>
    setOpenEntries((prev) => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  const toggleAll = () => setOpenEntries(allOpen ? new Set() : new Set(view.blueprint.map((_, i) => i)));

  const storyboardNewer = output && stored?.storyboardRun?.generatedAt > (runInfo.generatedAt ?? 0);

  const downloadAsset = (f) => {
    if (f.url) {
      window.open(f.url, '_blank', 'noopener');
      return;
    }
    saveFile(f.name, f.data, f.mime, true);
  };
  // Matched on name/format/MIME. Word's and PowerPoint's MIME types both contain
  // "officedocument", so the patterns are specific to each.
  const deckFile = files.find((f) => /\.pptx?\b|presentationml|powerpoint|\bdeck\b/i.test(`${f.name} ${f.format} ${f.mime}`));
  const docFile = files.find(
    (f) => f !== deckFile && /\.docx?\b|wordprocessingml|msword|blueprint/i.test(`${f.name} ${f.format} ${f.mime}`)
  );

  // Without files from the agent, the .pptx and .docx are built here from the
  // page, edits included.
  const [building, setBuilding] = useState(null);
  const [buildError, setBuildError] = useState(null);
  const build = async (kind, fn) => {
    setBuilding(kind);
    setBuildError(null);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      setBuildError(`Could not build the ${kind}: ${e.message}`);
    } finally {
      setBuilding(null);
    }
  };
  const downloadDeck = () =>
    deckFile
      ? downloadAsset(deckFile)
      : build('deck', () => downloadDeckPptx({ fileName: `${dealId}-executive-deck.pptx`, dealName, view }));
  const downloadBlueprint = () =>
    docFile
      ? downloadAsset(docFile)
      : build('blueprint', () => downloadBlueprintDocx({ fileName: `${dealId}-response-blueprint.docx`, dealName, view }));
  const editView = (field, value) => setView((v) => ({ ...v, [field]: value }));
  const [copied, setCopied] = useState(false);
  const copyLetter = async () => {
    await navigator.clipboard.writeText(view.coverLetter ?? '');
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Dollar amounts on slides: they belong in the pricing workbook instead.
  const dollarSlides = view.slides
    .map((s, i) => {
      const t = [s.title, s.subtitle, ...(s.bullets ?? []), s.callout?.value, s.callout?.label].join(' ');
      return { n: i + 1, amounts: t.match(/\$\s?\d[\d,.]*\s?(?:[KMB]|million|billion)?/gi) ?? [] };
    })
    .filter((s) => s.amounts.length);

  const [workbookNote, setWorkbookNote] = useState(null);
  const downloadWorkbook = () =>
    build('workbook', async () => {
      const base = stored.signoffView ?? buildSignoffView(stored.signoff);
      const signoffView = base.templates ? base : { ...base, templates: buildClientTemplates(stored.signoff, stored.workbook ?? null) };
      const r = await downloadPricingWorkbook({ dealId, dealName, view: signoffView, detail: signoffDetailFor(signoffView, stored.signoff) });
      setWorkbookNote(r.mode === 'client-file' ? `Filled ${r.written} cells in the client's workbook.` : 'Built a new workbook (no client workbook was kept for this deal).');
    });

  const downloadRun = () =>
    saveFile(
      `${dealId}-delivery-run.json`,
      JSON.stringify(
        {
          deal: { id: dealId, name: dealName },
          exportedAt: new Date().toISOString(),
          sessionId: runInfo.sessionId ?? null,
          dataFoundIn: runInfo.shapes ?? [],
          failedNodes,
          missing,
          received: output,
          teamView: view,
        },
        null,
        2
      ),
      'application/json'
    );

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Window 6 · Deliverables</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Generated Proposal Assets: {dealName}</h2>
            {view.deckTitle && <p className="mt-1 text-sm text-slate-600">{view.deckTitle}</p>}
            {view.tagline && <p className="mt-0.5 text-xs italic text-slate-500">{view.tagline}</p>}
          </div>
          {output && (
            <button type="button" onClick={downloadRun} className={`${secondaryBtn} print:hidden`}>
              Download run data (JSON)
            </button>
          )}
        </div>

        {!output && (
          <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="font-semibold">No deliverables have been generated for this deal yet.</span>{' '}
            {view.sources.deck === 'storyboard' ? 'The deck below previews the storyboard. ' : ''}
            Generate them from the{' '}
            <Link to={`/deal/${dealId}/storyboard`} className="font-semibold underline">
              Storyboard
            </Link>{' '}
            with <span className="font-semibold">Lock Storyboard &amp; Generate Slide Deck</span>.
          </div>
        )}
        {output && (missing.length > 0 || failedNodes.length > 0) && (
          <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">The Delivery agent&apos;s output did not fill everything</p>
            {missing.length > 0 && (
              <p className="mt-1">
                Missing or empty: <span className="font-mono text-xs">{missing.join(', ')}</span> (see docs/delivery-agent-schema.md).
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
        )}
        {output && view.sources.deck === 'fallback' && (
          <div role="alert" className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span className="font-semibold">The slide builders did not produce slides.</span> Every slide was rebuilt from its
            storyboard card, so visuals have no chart, table or diagram data yet. The deck downloads with labelled placeholders
            where visuals go. Regenerate once the slide builders are fixed.
          </div>
        )}
        {buildError && (
          <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">{buildError}</div>
        )}
        {output && missing.length === 0 && failedNodes.length === 0 && (
          <p className="text-xs text-slate-500">
            Generated by the Delivery agent{runInfo.generatedAt ? ` on ${new Date(runInfo.generatedAt).toLocaleString()}` : ''}. Changes are saved.
          </p>
        )}
        {storyboardNewer && (
          <div role="alert" className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span className="font-semibold">The storyboard was regenerated after these deliverables were built.</span> Use{' '}
            <span className="font-semibold">Regenerate Deliverables</span> on the{' '}
            <Link to={`/deal/${dealId}/storyboard`} className="font-semibold underline">
              Storyboard
            </Link>
            .
          </div>
        )}
        {files.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <span className="text-sm font-semibold text-slate-800">Files from this run:</span>
            {files.map((f) => (
              <button key={f.name} type="button" onClick={() => downloadAsset(f)} className={secondaryBtn}>
                <DownloadIcon /> {f.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <section>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-xl font-semibold text-slate-900">Client-Ready Executive Deck</h3>
          <SourceChip source={view.sources.deck} />
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {view.slides.length} slides. Use the arrows, thumbnails or ← → keys to browse; click the text under the slide to edit it.
        </p>
        <div className="mt-4">
          <SlideCarousel slides={view.slides} dealName={dealName} onEdit={editSlide} />
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-3 print:hidden">
          <button type="button" onClick={downloadDeck} disabled={!!building} className={`${primaryBtn} px-6 py-3 text-base disabled:opacity-60`}>
            <DownloadIcon /> {building === 'deck' ? 'Building deck…' : 'Download Executive Deck (.pptx)'}
          </button>
        </div>
        {!deckFile && (
          <p className="mt-2 text-center text-xs text-slate-500">Built from the slides above, with your edits and the speaker notes.</p>
        )}
        {dollarSlides.length > 0 && (
          <div role="alert" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="font-semibold">Dollar figures belong in the pricing workbook, not the deck.</span> Slide
            {dollarSlides.length === 1 ? '' : 's'} {dollarSlides.map((s) => s.n).join(', ')} show{dollarSlides.length === 1 ? 's' : ''}{' '}
            {[...new Set(dollarSlides.flatMap((s) => s.amounts))].slice(0, 6).join(', ')}. Edit the text above, or regenerate once the
            orchestration follows the pricing policy.
          </div>
        )}
      </section>

      {stored?.signoff && (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 print:hidden">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-emerald-900">Client Pricing Workbook</h3>
            <p className="text-sm text-emerald-800">
              The prices, SLA answers, transition plan, staffing and commercials from the approved Sign-Off
              {stored.workbook?.pricing_template ? ", written into the client's own workbook" : ''}.
            </p>
            {workbookNote && <p className="mt-1 text-xs text-emerald-700">{workbookNote}</p>}
          </div>
          <button type="button" onClick={downloadWorkbook} disabled={!!building} className={`${primaryBtn} bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60`}>
            <DownloadIcon /> {building === 'workbook' ? 'Building workbook…' : 'Download Pricing Workbook (.xlsx)'}
          </button>
        </section>
      )}

      {(view.coverLetter || view.responsePlan?.workstreams?.length > 0 || view.openItems?.length > 0) && (
        <section className="grid gap-6 lg:grid-cols-2">
          {view.coverLetter && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:row-span-2">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-slate-900">Cover Letter (draft)</h3>
                <button type="button" onClick={copyLetter} className={secondaryBtn}>{copied ? 'Copied' : 'Copy'}</button>
              </div>
              <EditableText
                multiline
                allowEmpty
                value={view.coverLetter}
                onChange={(v) => editView('coverLetter', v)}
                render={(t) => <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{t}</p>}
                className="mt-3"
              />
            </div>
          )}
          {view.responsePlan?.workstreams?.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-lg font-semibold text-slate-900">Response Plan</h3>
              {view.responsePlan.submissionDue && <p className="text-sm text-slate-600">Submission due {view.responsePlan.submissionDue}</p>}
              <table className="mt-3 w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-slate-500">
                  <tr><th className="py-1 pr-2">Workstream</th><th className="py-1 pr-2">Owner</th><th className="py-1 pr-2">Slides</th><th className="py-1">Due</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {view.responsePlan.workstreams.map((w, i) => (
                    <tr key={i}><td className="py-1.5 pr-2 font-medium text-slate-800">{w.name}</td><td className="py-1.5 pr-2 text-slate-600">{w.owner}</td><td className="py-1.5 pr-2 text-slate-600">{w.slides}</td><td className="py-1.5 text-slate-600">{w.due}</td></tr>
                  ))}
                </tbody>
              </table>
              {view.responsePlan.reviews?.length > 0 && (
                <ul className="mt-4 space-y-2 text-sm">
                  {view.responsePlan.reviews.map((r, i) => (
                    <li key={i}>
                      <span className="font-semibold text-slate-800">{r.name}</span>
                      <span className="text-slate-500"> · {r.timing}</span>
                      <p className="text-slate-600">{r.focus}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {view.openItems?.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
              <h3 className="text-lg font-semibold text-amber-900">Open Items Before Submission</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
                {view.openItems.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
          )}
        </section>
      )}

      <section>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-xl font-semibold text-slate-900">Internal Response Blueprint &amp; Outline</h3>
              <SourceChip source={view.sources.blueprint} />
            </div>
            <p className="mt-1 text-sm text-slate-600">{view.blueprint.length} sections. Click a section&apos;s text to edit it.</p>
          </div>
          <button type="button" onClick={downloadBlueprint} disabled={!!building} className={`${primaryBtn} print:hidden disabled:opacity-60`}>
            <DownloadIcon /> {building === 'blueprint' ? 'Building document…' : 'Download Full Blueprint (.docx)'}
          </button>
        </div>

        <div className="mt-4 flex justify-end">
          <button type="button" onClick={toggleAll} className="text-sm font-medium text-brand-600 hover:text-brand-800">
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        </div>

        <div className="mt-2 space-y-3">
          {view.blueprint.map((entry, i) => (
            <BlueprintEntry
              key={i}
              entry={entry}
              open={openEntries.has(i)}
              onToggle={() => toggleEntry(i)}
              onEdit={(field, value) => editEntry(i, field, value)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * The Storyboard as the run left it, for a deal whose board the team never
 * edited (only edited boards are saved as storyboardView).
 */
function boardFromStored(stored) {
  if (!stored?.storyboard) return null;
  const brief = stored.signoff?.solution_package?.storyboard_brief ?? stored.signoff?.storyboard_brief ?? null;
  return buildStoryboardView(stored.storyboard, brief);
}
