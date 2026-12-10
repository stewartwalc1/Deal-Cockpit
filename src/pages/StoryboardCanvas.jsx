import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { getDeal, saveStageView, saveStageResult } from '../data/dealStore.js';
import { buildStoryboardView, missingStoryboardKeys, readBrief, readStoryboardQuality, storyboardForHandoff } from '../data/storyboard.js';
import { buildSignoffView, signoffForHandoff } from '../data/signoff.js';
import { buildClientTemplates } from '../data/clientTemplates.js';
import { buildStrategyView, strategyForHandoff } from '../data/strategy.js';
import { extractStructuredOutput } from '../services/orchestrationAPI.js';
import { startDelivery } from '../services/deliveryAPI.js';
import { useRuns } from '../runs/RunsProvider.jsx';
import EditableText from '../components/EditableText.jsx';
import { linkify } from '../utils/formatters.jsx';

const VISUAL_OPTIONS = ['Timeline Graphic', 'Org Chart', 'Table', 'Process Flow', 'Bar Chart', 'Icon Grid', 'Quote Callout'];

function VisualPicker({ value, onChange, inputClass }) {
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const query = value.trim().toLowerCase();
  const options = filtering && query ? VISUAL_OPTIONS.filter((o) => o.toLowerCase().includes(query)) : VISUAL_OPTIONS;

  const openList = () => {
    setOpen(true);
    setFiltering(false);
    setHighlight(Math.max(VISUAL_OPTIONS.indexOf(value), 0));
  };

  const choose = (option) => {
    onChange(option);
    setOpen(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openList();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setHighlight((h) => (h + step + options.length) % Math.max(options.length, 1));
    } else if (e.key === 'Enter' && open && options[highlight]) {
      e.preventDefault();
      choose(options[highlight]);
    } else if (e.key === 'Escape' && open) {
      // Keep Escape from also closing the modal
      e.nativeEvent.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-label="Suggested Visual"
        aria-expanded={open}
        aria-controls="visual-options"
        aria-autocomplete="list"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setFiltering(true);
          setHighlight(0);
        }}
        onFocus={openList}
        onClick={() => !open && openList()}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        placeholder="Choose or type a visual"
        className={`${inputClass} pr-9`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show visual options"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? setOpen(false) : openList())}
        className="absolute inset-y-0 right-0 mt-1 flex items-center px-2.5 text-slate-400 hover:text-slate-600"
      >
        <svg className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && options.length > 0 && (
        <ul
          id="visual-options"
          role="listbox"
          className="absolute left-0 right-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {options.map((option, i) => (
            <li
              key={option}
              role="option"
              aria-selected={option === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(option)}
              onMouseEnter={() => setHighlight(i)}
              className={`flex cursor-pointer items-center justify-between px-3 py-2 text-sm font-normal ${
                i === highlight ? 'bg-brand-50 text-brand-900' : 'text-slate-700'
              }`}
            >
              {option}
              {option === value && <span className="text-brand-600">✓</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EditCardModal({ card, onSave, onClose }) {
  const [form, setForm] = useState(card);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({ ...form, title: form.title.trim() || 'Untitled Slide', visual: form.visual.trim() });
  };

  const inputClass =
    'mt-1 block w-full rounded-lg border border-slate-300 p-2.5 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={onClose}>
      <form
        onSubmit={handleSubmit}
        style={{ maxHeight: 'calc(100vh - 2rem)', overflowY: 'auto' }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-slide-title"
        className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl"
      >
        <h3 id="edit-slide-title" className="text-lg font-semibold text-slate-900">Edit Slide Card</h3>

        <div className="mt-5 space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            Slide Title
            <input autoFocus value={form.title} onChange={update('title')} className={inputClass} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Core Message
            <textarea rows={4} value={form.description} onChange={update('description')} className={inputClass} />
          </label>
          <div className="block text-sm font-medium text-slate-700">
            Suggested Visual
            <VisualPicker
              value={form.visual}
              onChange={(visual) => setForm((f) => ({ ...f, visual }))}
              inputClass={inputClass}
            />
          </div>
          <label className="block text-sm font-medium text-slate-700">
            Notes for the slide writer
            <textarea rows={3} value={form.notes ?? ''} onChange={update('notes')} className={inputClass} />
          </label>
          {(form.keyPoints?.length > 0 || form.visualSpec || form.evidence?.length > 0 || form.requirements?.length > 0) && (
            <div className="space-y-3 rounded-lg bg-slate-50 p-3 text-sm">
              {form.keyPoints?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Key points</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-700">
                    {form.keyPoints.map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                </div>
              )}
              {form.visualSpec && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Visual brief</p>
                  <p className="mt-1 text-slate-700">{form.visualSpec}</p>
                </div>
              )}
              {form.evidence?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Evidence</p>
                  <ul className="mt-1 space-y-1 text-slate-700">
                    {form.evidence.map((e, i) => (
                      <li key={i}>
                        {e.statement}
                        {e.url && (
                          <a href={e.url} target="_blank" rel="noreferrer" className="ml-1 text-brand-700 hover:underline">
                            source
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(form.requirements?.length > 0 || form.dataSource) && (
                <p className="text-xs text-slate-500">
                  {form.requirements?.length > 0 && <>RFP requirements: {form.requirements.join(', ')}. </>}
                  {form.dataSource && <>Built from: {form.dataSource}.</>}
                </p>
              )}
            </div>
          )}
          {form.dataPoints?.length > 0 && (
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Data points on this slide</p>
              <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                {form.dataPoints.map((d) => (
                  <div key={d.label} className="contents">
                    <dt className="text-slate-500">{d.label}</dt>
                    <dd className="text-right font-medium text-slate-800">{d.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
          <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

function SectionTitle({ value, onChange }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const commit = () => {
    setEditing(false);
    if (draft.trim()) onChange(draft.trim());
    else setDraft(value);
  };

  if (editing) {
    return (
      <input
        autoFocus
        aria-label="Section title"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="block w-full rounded-md border border-brand-500 bg-white px-2 py-1 text-sm font-semibold text-slate-800 ring-2 ring-brand-500/30 focus:outline-none"
      />
    );
  }

  return (
    <h3
      role="button"
      tabIndex={0}
      title="Click to rename"
      onClick={() => { setDraft(value); setEditing(true); }}
      onKeyDown={(e) => e.key === 'Enter' && (setDraft(value), setEditing(true))}
      className="-mx-2 -my-1 cursor-text rounded-md px-2 py-1 text-sm font-semibold text-slate-800 hover:bg-white/70"
    >
      {value}
    </h3>
  );
}

function DeleteSectionModal({ section, left, right, onChoose, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const count = section.cardIds.length;
  const plural = count === 1 ? '' : 's';
  const optionClass = 'flex w-full flex-col rounded-lg border px-4 py-3 text-left text-sm transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-section-title"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
      >
        <h3 id="delete-section-title" className="text-lg font-semibold text-slate-900">
          Remove “{section.title}”?
        </h3>
        <p className="mt-2 text-sm text-slate-600">
          This section contains {count} slide card{plural}. What would you like to do with {count === 1 ? 'it' : 'them'}?
        </p>

        <div className="mt-5 space-y-3">
          {left && (
            <button type="button" onClick={() => onChoose('left')} className={`${optionClass} border-slate-300 hover:border-brand-500 hover:bg-brand-50`}>
              <span className="font-semibold text-slate-900">← Move cards to the left section</span>
              <span className="mt-0.5 text-slate-500">{left.title}</span>
            </button>
          )}
          {right && (
            <button type="button" onClick={() => onChoose('right')} className={`${optionClass} border-slate-300 hover:border-brand-500 hover:bg-brand-50`}>
              <span className="font-semibold text-slate-900">Move cards to the right section →</span>
              <span className="mt-0.5 text-slate-500">{right.title}</span>
            </button>
          )}
          <button type="button" onClick={() => onChoose('delete')} className={`${optionClass} border-rose-200 hover:border-rose-400 hover:bg-rose-50`}>
            <span className="font-semibold text-rose-700">Delete section and its cards</span>
            <span className="mt-0.5 text-slate-500">The {count} card{plural} will be permanently removed.</span>
          </button>
        </div>

        <div className="mt-5 flex justify-end">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function SlideCard({ card, index, onOpen }) {
  return (
    <Draggable draggableId={card.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => onOpen(card.id)}
          onKeyDown={(e) => {
            provided.dragHandleProps?.onKeyDown?.(e);
            if (e.key === 'Enter' && !e.defaultPrevented) onOpen(card.id);
          }}
          className={`mb-3 flex w-full cursor-grab flex-col rounded-lg border border-slate-200 bg-white p-3 transition-shadow ${
            snapshot.isDragging ? 'cursor-grabbing shadow-lg' : 'shadow-sm hover:shadow-md'
          }`}
        >
          <h4 className="text-sm font-semibold leading-snug text-slate-900">{card.title}</h4>
          {card.description && <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{card.description}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {card.visual && (
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">[{card.visual}]</span>
            )}
            {card.dataPoints?.length > 0 && (
              <span className="rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                {card.dataPoints.length} data point{card.dataPoints.length === 1 ? '' : 's'}
              </span>
            )}
            {card.rainStage && (
              <span className="rounded bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">{card.rainStage}</span>
            )}
            {card.source === 'brief' && (
              <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">Required by Sign-Off</span>
            )}
          </div>
        </div>
      )}
    </Draggable>
  );
}

export default function StoryboardCanvas() {
  const { dealId } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const stored = getDeal(dealId);
  const deal = stored ?? { name: 'Untitled Deal' };

  const output = stored?.storyboard ?? state?.storyboard ?? null;
  const runInfo = stored?.storyboardRun ?? state ?? {};
  const signoffPkg = stored?.signoff?.solution_package ?? stored?.signoff ?? null;
  const brief = signoffPkg?.storyboard_brief ?? stored?.signoff?.storyboard_brief ?? null;
  const briefView = readBrief(brief);
  const quality = readStoryboardQuality(output);
  const missing = output ? missingStoryboardKeys(output) : [];
  const failedNodes = runInfo.failedNodes ?? [];

  // The team's edited board wins; otherwise build it from the run (or the brief).
  const [initial] = useState(() => stored?.storyboardView ?? buildStoryboardView(output, brief));
  const [cards, setCards] = useState(initial.cards);
  const [columns, setColumns] = useState(initial.columns);
  const [deckTitle, setDeckTitle] = useState(initial.deckTitle ?? '');
  const [goldenThread, setGoldenThread] = useState(initial.goldenThread ?? '');
  const source = initial.source;
  const [editingId, setEditingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  // Persist once the team changes something. An untouched board is rebuilt from
  // the run on each visit, so a later schema fix still shows up. (Compared by
  // reference, because React runs this effect twice on mount in dev.)
  useEffect(() => {
    const untouched =
      cards === initial.cards &&
      columns === initial.columns &&
      deckTitle === (initial.deckTitle ?? '') &&
      goldenThread === (initial.goldenThread ?? '');
    if (!untouched && stored) saveStageView(dealId, 'storyboard', { cards, columns, deckTitle, goldenThread, source: 'edited' });
  }, [cards, columns, deckTitle, goldenThread]); // eslint-disable-line react-hooks/exhaustive-deps

  const downloadRun = () => {
    const payload = {
      deal: { id: dealId, name: deal.name },
      exportedAt: new Date().toISOString(),
      sessionId: runInfo.sessionId ?? null,
      dataFoundIn: runInfo.shapes ?? [],
      failedNodes,
      missing,
      received: output,
      teamView: { deckTitle, goldenThread, columns, cards },
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dealId}-storyboard-run.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const signoffNewer = output && stored?.signoffRun?.generatedAt > (runInfo.generatedAt ?? 0);

  // --- Delivery generation: lock the board and hand everything to the last agent.
  const { startRun, activeRun, bringToFront } = useRuns();
  const hasDelivery = Boolean(stored?.delivery);

  const generateDelivery = () => {
    const running = activeRun('delivery', dealId);
    if (running) return bringToFront(running.id);
    const current = getDeal(dealId) ?? stored;
    if (current?.deliveryView && !window.confirm('Regenerating replaces the current deliverables, including edits made there. Continue?')) {
      return;
    }

    const board = { cards, columns, deckTitle, goldenThread };
    const { storyboard, slides } = storyboardForHandoff(board, output);
    const edited = Boolean(current?.storyboardView);

    const triage = current?.triage ?? null;
    const strategyView = current?.strategyView ?? (current?.strategy ? buildStrategyView(current.strategy) : null);
    const strategy = strategyView ? strategyForHandoff(strategyView, current.strategy, triage).strategy : null;
    let solutionPackage = null;
    let storyboardBrief = brief;
    if (current?.signoff) {
      const base = current.signoffView ?? buildSignoffView(current.signoff);
      const sv = base.templates ? base : { ...base, templates: buildClientTemplates(current.signoff, current.workbook ?? null) };
      const handoff = signoffForHandoff(sv, current.signoff);
      solutionPackage = handoff.solutionPackage;
      storyboardBrief = handoff.storyboardBrief ?? brief;
    }

    startRun({
      kind: 'delivery',
      dealId,
      title: 'Generating Proposal Deliverables',
      failTitle: 'Deliverables could not be generated',
      doneLabel: 'Deliverables ready',
      subject: current?.client ?? deal.name,
      detail: `Sending the locked storyboard (${slides.length} slides${edited ? ', edited by the team' : ''}) to the Delivery agent.`,
      task: async (onEvent) => {
        const events = await startDelivery({
          deal: { id: dealId, client: current?.client ?? deal.name, decision: current?.decision, score: current?.score },
          storyboard,
          slides,
          storyboardEdited: edited,
          solutionPackage,
          storyboardBrief,
          strategy,
          triage,
          onEvent,
        });
        const structured = extractStructuredOutput(events);
        if (!structured) throw new Error('The Delivery orchestration finished without returning a result.');
        const info = {
          sessionId: structured.sessionId,
          shapes: structured.shapes,
          failedNodes: structured.failedNodes,
          dataKeys: Object.keys(structured.data),
        };
        saveStageResult(dealId, 'delivery', structured.data, info);
        return { path: `/deal/${dealId}/delivery`, state: { delivery: structured.data, ...info } };
      },
    });
  };

  const handleDragEnd = ({ source, destination, draggableId }) => {
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    setColumns((prev) => {
      const next = prev.map((col) => ({ ...col, cardIds: [...col.cardIds] }));
      const from = next.find((c) => c.id === source.droppableId);
      const to = next.find((c) => c.id === destination.droppableId);
      from.cardIds.splice(source.index, 1);
      to.cardIds.splice(destination.index, 0, draggableId);
      return next;
    });
  };

  const addCard = (columnId) => {
    const id = `c-${crypto.randomUUID()}`;
    setCards((prev) => ({ ...prev, [id]: { id, title: 'New Slide', description: '', visual: '' } }));
    setColumns((prev) => prev.map((col) => (col.id === columnId ? { ...col, cardIds: [...col.cardIds, id] } : col)));
    setEditingId(id);
  };

  const addColumn = () =>
    setColumns((prev) => [...prev, { id: `col-${crypto.randomUUID()}`, title: 'New Section', cardIds: [] }]);

  const renameColumn = (columnId, title) =>
    setColumns((prev) => prev.map((col) => (col.id === columnId ? { ...col, title } : col)));

  const removeColumn = (columnId, action = 'delete') => {
    const index = columns.findIndex((c) => c.id === columnId);
    const removed = columns[index];
    if (!removed) return;

    if (action === 'delete') {
      setCards((prev) => {
        const next = { ...prev };
        removed.cardIds.forEach((id) => delete next[id]);
        return next;
      });
    }

    setColumns((prev) => {
      const next = prev.filter((c) => c.id !== columnId);
      if (action === 'left' && index > 0) {
        next[index - 1] = { ...next[index - 1], cardIds: [...next[index - 1].cardIds, ...removed.cardIds] };
      } else if (action === 'right' && next[index]) {
        next[index] = { ...next[index], cardIds: [...removed.cardIds, ...next[index].cardIds] };
      }
      return next;
    });
    setDeletingId(null);
  };

  const requestRemoveColumn = (col) => (col.cardIds.length === 0 ? removeColumn(col.id) : setDeletingId(col.id));

  const deletingIndex = columns.findIndex((c) => c.id === deletingId);

  const saveCard = (updated) => {
    setCards((prev) => ({ ...prev, [updated.id]: updated }));
    setEditingId(null);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Window 5 · Kanban Storyboard</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Proposal Storyboard: {deal.name}</h2>
            <p className="mt-1 text-sm text-slate-600">
              Drag slides to reorder or move between sections. Click a card to edit, or a section title to rename it.
            </p>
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

        {!output && source === 'brief' && (
          <div className="rounded-xl border border-dashed border-indigo-300 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
            <span className="font-semibold">Draft from the Sign-Off package.</span> These are the slides Sign-Off requires.
            Generate the full storyboard from{' '}
            <Link to={`/deal/${dealId}/signoff`} className="font-semibold underline">
              Solution Sign-Off
            </Link>{' '}
            with <span className="font-semibold">Approve &amp; Proceed to Storyboarding</span>.
          </div>
        )}
        {!output && source === 'sample' && (
          <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="font-semibold">No storyboard has been generated for this deal yet</span>, so these are sample
            cards. Generate one from{' '}
            <Link to={`/deal/${dealId}/signoff`} className="font-semibold underline">
              Solution Sign-Off
            </Link>
            .
          </div>
        )}
        {output && (missing.length > 0 || failedNodes.length > 0) && (
          <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">The Storyboard agent&apos;s output did not fill everything</p>
            {missing.length > 0 && (
              <p className="mt-1">
                Missing or empty: <span className="font-mono text-xs">{missing.join(', ')}</span> (see
                docs/storyboard-agent-schema.md).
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
        {output && missing.length === 0 && failedNodes.length === 0 && (
          <p className="text-xs text-slate-500">
            Generated by the Storyboard agent
            {runInfo.generatedAt ? ` on ${new Date(runInfo.generatedAt).toLocaleString()}` : ''}. Changes are saved.
          </p>
        )}
        {signoffNewer && (
          <div role="alert" className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span className="font-semibold">The sign-off package was regenerated after this storyboard was built.</span>{' '}
            Slide numbers may not match it. Use <span className="font-semibold">Regenerate Storyboard</span> on{' '}
            <Link to={`/deal/${dealId}/signoff`} className="font-semibold underline">
              Solution Sign-Off
            </Link>
            .
          </div>
        )}

        {(output || deckTitle || goldenThread) && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Deck title</p>
            <EditableText
              value={deckTitle}
              allowEmpty
              onChange={setDeckTitle}
              placeholder="Click to add a deck title"
              className="mt-1 text-lg font-semibold text-slate-900"
            />
            <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">Golden thread</p>
            <EditableText
              value={goldenThread}
              allowEmpty
              multiline
              onChange={setGoldenThread}
              render={(t) => <p className="text-sm leading-relaxed text-slate-700">{linkify(t)}</p>}
              placeholder="Click to add the one idea every slide should support"
              className="mt-1"
            />
          </section>
        )}

        {quality?.missingInputs.includes('signoff') && (
          <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <p className="font-semibold">The Storyboard agent did not receive the Sign-Off package</p>
            <p className="mt-1">
              It reported its Sign-Off input as missing, so these slides were written without the approved staffing,
              timeline and commercial figures. Check every number against the Sign-Off page, or use{' '}
              <span className="font-semibold">Regenerate Storyboard</span> on{' '}
              <Link to={`/deal/${dealId}/signoff`} className="font-semibold underline">
                Solution Sign-Off
              </Link>
              .
            </p>
          </div>
        )}

        {quality && (quality.issues.length > 0 || quality.gaps.length > 0) && (
          <details className="rounded-xl border border-amber-200 bg-amber-50/60 shadow-sm">
            <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-amber-900">
              {quality.issues.length > 0 && `The storyboard editor flagged ${quality.issues.length} issue${quality.issues.length === 1 ? '' : 's'}`}
              {quality.issues.length > 0 && quality.gaps.length > 0 && ' · '}
              {quality.gaps.length > 0 && `${quality.gaps.length} evidence gap${quality.gaps.length === 1 ? '' : 's'}`}
            </summary>
            <div className="space-y-4 border-t border-amber-200 px-5 py-4 text-sm text-slate-700">
              {quality.issues.length > 0 && (
                <ul className="list-disc space-y-1 pl-5">
                  {quality.issues.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              )}
              {quality.gaps.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Evidence still needed</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {quality.gaps.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>
        )}

        {quality?.trace.length > 0 && (
          <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-slate-800">
              RFP requirement coverage: {quality.trace.filter((t) => /fully/i.test(t.coverage)).length} of {quality.trace.length} fully met
            </summary>
            <div className="overflow-x-auto border-t border-slate-100 px-5 py-4">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="py-2 pr-4 font-semibold">Req</th>
                    <th className="py-2 pr-4 font-semibold">Requirement</th>
                    <th className="py-2 pr-4 font-semibold">Coverage</th>
                    <th className="py-2 font-semibold">Slides</th>
                  </tr>
                </thead>
                <tbody>
                  {quality.trace.map((t) => (
                    <tr key={t.id + t.requirement} className="border-b border-slate-100 align-top">
                      <td className="py-2 pr-4 font-mono text-xs text-slate-500">{t.id}</td>
                      <td className="py-2 pr-4 text-slate-700">{t.requirement}</td>
                      <td className="py-2 pr-4">
                        <span
                          className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold ${
                            /fully/i.test(t.coverage) ? 'bg-emerald-100 text-emerald-800' : /partial/i.test(t.coverage) ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {t.coverage || '—'}
                        </span>
                      </td>
                      <td className="py-2 text-xs text-slate-500">
                        {t.cards.map((id) => cards[id]?.title ?? id).join('; ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}

        {briefView && (
          <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-slate-800">
              Sign-Off brief: {briefView.facts.length} approved facts · {briefView.guardrails.length} messaging guardrails
              {briefView.required.length ? ` · ${briefView.required.length} required slides` : ''}
            </summary>
            <div className="grid gap-6 border-t border-slate-100 px-5 py-4 lg:grid-cols-2">
              {briefView.guardrails.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Messaging guardrails</p>
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                    {briefView.guardrails.map((g, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="shrink-0 font-bold text-amber-600">!</span>
                        <span>{g}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {briefView.facts.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Approved facts</p>
                  <dl className="mt-2 space-y-1.5 text-sm">
                    {briefView.facts.map((f) => (
                      <div key={f.label} className="flex justify-between gap-4">
                        <dt className="text-slate-500">{f.label}</dt>
                        <dd className="text-right font-medium text-slate-800">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          </details>
        )}
      </div>

      <DragDropContext onDragEnd={handleDragEnd}>
        <div className="mt-6 flex shrink-0 items-start gap-4 overflow-x-auto pb-4">
          {columns.map((col, colIndex) => (
            <div key={col.id} className="flex w-80 shrink-0 flex-col rounded-xl bg-slate-200/70 p-3">
              <div className="flex items-start justify-between gap-2 px-1 pb-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Section {colIndex + 1}</p>
                  <div className="mt-1">
                    <SectionTitle value={col.title} onChange={(title) => renameColumn(col.id, title)} />
                  </div>
                  {col.purpose && <p className="mt-1 text-xs leading-snug text-slate-500">{col.purpose}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-500">{col.cardIds.length}</span>
                  <button
                    type="button"
                    onClick={() => requestRemoveColumn(col)}
                    disabled={columns.length === 1}
                    aria-label={`Remove section ${col.title}`}
                    title={columns.length === 1 ? 'At least one section is required' : 'Remove section'}
                    className="rounded p-1 text-slate-400 hover:bg-white hover:text-rose-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                  >
                    ×
                  </button>
                </div>
              </div>

              <Droppable droppableId={col.id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`min-h-24 rounded-lg transition-colors ${snapshot.isDraggingOver ? 'bg-brand-100/70' : ''}`}
                  >
                    {col.cardIds.map((id, index) => (
                      <SlideCard
                        key={id}
                        card={cards[id]}
                        index={index}
                        onOpen={setEditingId}
                      />
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>

              <button
                type="button"
                onClick={() => addCard(col.id)}
                className="mt-1 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-600 hover:bg-white/70 hover:text-slate-900"
              >
                + Add Slide Card
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={addColumn}
            className="flex h-24 w-80 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-sm font-semibold text-slate-500 hover:border-brand-500 hover:bg-brand-50 hover:text-brand-700"
          >
            + Add Section
          </button>
        </div>
      </DragDropContext>

      <div className="mt-4 flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-6">
        {hasDelivery && (
          <button
            type="button"
            onClick={generateDelivery}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Regenerate Deliverables
          </button>
        )}
        <button
          type="button"
          onClick={hasDelivery || !stored ? () => navigate(`/deal/${dealId}/delivery`) : generateDelivery}
          className="rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
        >
          {hasDelivery ? 'Open Deliverables' : 'Lock Storyboard & Generate Slide Deck'}
        </button>
      </div>

      {deletingId && deletingIndex !== -1 && (
        <DeleteSectionModal
          section={columns[deletingIndex]}
          left={columns[deletingIndex - 1]}
          right={columns[deletingIndex + 1]}
          onChoose={(action) => removeColumn(deletingId, action)}
          onClose={() => setDeletingId(null)}
        />
      )}

      {editingId && (
        <EditCardModal card={cards[editingId]} onSave={saveCard} onClose={() => setEditingId(null)} />
      )}
    </div>
  );
}
