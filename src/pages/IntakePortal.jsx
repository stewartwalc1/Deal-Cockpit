import { useRef, useState } from 'react';
import { startIntake, extractStructuredOutput } from '../services/orchestrationAPI.js';
import { useRuns } from '../runs/RunsProvider.jsx';
import { saveDealFromTriage } from '../data/dealStore.js';
import { saveDealFiles } from '../data/fileStore.js';

/**
 * The app always generates the deal id. The agent's deal_id is model-invented
 * ("placeholder_uuid", the textbook "550e8400-e29b-41d4-a716-446655440000",
 * "f7d8e9c0-1a2b-3c4d-..."), so trusting it made separate runs share an id and
 * each one silently overwrote the last in the deal store. Switch back to the
 * agent's value only once the orchestration issues a genuine, unique id.
 */
function makeDealId() {
  return `deal-${crypto.randomUUID().slice(0, 8)}`;
}

export default function IntakePortal() {
  const [files, setFiles] = useState([]);
  const [notes, setNotes] = useState('');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const { startRun } = useRuns();

  const addFiles = (fileList) => setFiles((prev) => [...prev, ...Array.from(fileList)]);

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    if (!notes.trim() && files.length === 0) {
      setError('Add some notes or attach a document before submitting.');
      return;
    }
    setError(null);

    // The run gets its own copies, so the form can be cleared for the next deal.
    const runNotes = notes;
    const runFiles = [...files];
    const names = runFiles.map((f) => f.name);
    const dealId = makeDealId();
    // The client's own workbook is kept so the pricing response can be written
    // back into it later (see data/pricingWorkbook.js).
    saveDealFiles(dealId, runFiles);

    startRun({
      kind: 'triage',
      title: 'Running Triage',
      failTitle: 'Triage could not be completed',
      doneLabel: 'Triage assessment ready',
      subject: names.length ? names.join(', ') : 'New opportunity',
      detail: `Evaluating ${names.length ? `${names.length} document${names.length === 1 ? '' : 's'}` : 'your notes'} with the Triage agents.`,
      task: async (onEvent) => {
        const fileIssues = [];
        let workbook = null;
        const events = await startIntake({
          notes: runNotes,
          files: runFiles,
          onEvent: (event) => {
            if (event.type === 'FILES_EXTRACTED') {
              fileIssues.push(...event.files.filter((f) => f.error));
              workbook = event.workbook ?? null;
            }
            onEvent(event);
          },
        });

        const structured = extractStructuredOutput(events);
        if (!structured) throw new Error('The orchestration finished without returning a result.');

        // shapes/failedNodes travel with the deal so the Triage window can say
        // why a field is empty instead of quietly falling back to seed data.
        const runInfo = {
          sessionId: structured.sessionId,
          fileIssues,
          shapes: structured.shapes,
          failedNodes: structured.failedNodes,
          dataKeys: Object.keys(structured.data),
          // Structured fields from the client's workbook, if one was uploaded.
          workbook,
          // Kept so Triage can be re-run with the same input.
          intakeNotes: runNotes,
          intakeFiles: names,
        };
        // Saved before anything opens it, so the deal reaches the dashboard and
        // survives a refresh of the Triage window.
        const deal = saveDealFromTriage(dealId, structured.data, runInfo);

        return {
          path: `/deal/${dealId}/triage`,
          state: { triage: structured.data, ...runInfo, receivedAt: Date.now() },
          subject: deal?.client,
        };
      },
    });

    setFiles([]);
    setNotes('');
  };

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Window 1</p>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">Intake Portal</h2>
        <p className="mt-2 text-slate-600">Upload RFP documents and capture context to kick off a new proposal.</p>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex min-h-64 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
          dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-white hover:border-brand-500'
        }`}
      >
        <svg className="h-12 w-12 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
        </svg>
        <p className="mt-4 font-medium text-slate-700">Drag &amp; drop RFP files here</p>
        <p className="text-sm text-slate-500">or click to browse (PDF, DOCX, XLSX, CSV)</p>
        <p className="mt-1 text-xs text-slate-400">
          Include the client&apos;s pricing or volume workbook if there is one: its sheets, volumes, SLA and transition templates are read too.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.xlsx,.xlsm,.csv,.txt,.md"
          className="hidden"
          onChange={(e) => addFiles(e.target.files)}
        />
      </div>

      {files.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between px-4 py-2">
              <span className="truncate">{f.name}</span>
              <button
                type="button"
                onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                className="text-slate-400 hover:text-rose-600 disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <label htmlFor="notes" className="block text-sm font-medium text-slate-700">Conversational Notes</label>
        <textarea
          id="notes"
          rows={8}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Capture client conversations, known pain points, decision makers, competitive intel..."
          className="mt-2 block w-full rounded-lg border border-slate-300 bg-white p-3 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 disabled:bg-slate-50 disabled:text-slate-500"
        />
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <p className="font-semibold">Nothing to evaluate yet</p>
          <p className="mt-1 break-words">{error}</p>
        </div>
      )}

      <div className="flex items-center justify-end gap-3">
        <button
          type="submit"
          className="rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          Ingest &amp; Evaluate Opportunity
        </button>
      </div>
    </form>
  );
}
