// Background orchestration runs, shared across the whole app.
//
// A run lives here rather than in the page that started it, so it keeps going
// when the user navigates elsewhere. While a run is in the foreground it shows
// a loading window; "Continue working" sends it to the run tray (bottom
// right), which shows progress and, when it finishes, an Open button that
// goes to the result. A run still in the foreground opens its result itself.
//
// Runs survive navigation inside the app, but not a refresh or closing the
// tab: the agent's stream is read by this page, so reloading it ends the run.

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { describeEvent } from '../services/orchestrationAPI.js';

const RunsContext = createContext(null);

/**
 * @typedef {object} RunSpec
 * @property {string} kind       'triage' | 'strategy' | 'signoff' | ...
 * @property {string} [dealId]   deal the run belongs to (null for a new intake)
 * @property {string} title      e.g. "Generating Strategy Dossier"
 * @property {string} failTitle  e.g. "Strategy dossier could not be generated"
 * @property {string} [subject]  e.g. the client name, shown in the tray
 * @property {string} [detail]   one line under the title
 * @property {string} [doneLabel] e.g. "Strategy dossier ready"
 * @property {(onEvent: Function) => Promise<{ path: string, state?: object, subject?: string }>} task
 *   does the work and saves the result; resolves with where to open it
 */

let nextId = 1;

export function RunsProvider({ children }) {
  const navigate = useNavigate();
  const [runs, setRuns] = useState([]);
  const specs = useRef(new Map()); // id -> RunSpec, kept for retry
  // Latest runs for code outside render (a finishing task, a duplicate check).
  const runsRef = useRef(runs);
  useEffect(() => {
    runsRef.current = runs;
  }, [runs]);
  const anyRunning = runs.some((r) => r.status === 'running');

  const patch = useCallback((id, change) => {
    setRuns((list) => list.map((r) => (r.id === id ? { ...r, ...(typeof change === 'function' ? change(r) : change) } : r)));
  }, []);

  // One clock for every running run.
  useEffect(() => {
    if (!anyRunning) return undefined;
    const timer = setInterval(() => {
      const now = Date.now();
      setRuns((list) =>
        list.map((r) => (r.status === 'running' ? { ...r, elapsed: Math.round((now - r.startedAt) / 1000) } : r))
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [anyRunning]);

  // Show progress in the browser tab title, so it can be seen from other tabs.
  const baseTitle = useRef(document.title);
  useEffect(() => {
    const running = runs.filter((r) => r.status === 'running').length;
    const done = runs.filter((r) => r.status === 'done').length;
    document.title = running
      ? `(${running} running) ${baseTitle.current}`
      : done
        ? `✓ Ready · ${baseTitle.current}`
        : baseTitle.current;
  }, [runs]);

  const execute = useCallback(
    async (id) => {
      const spec = specs.current.get(id);
      const onEvent = (event) => {
        const label = describeEvent(event);
        if (event.type === 'STEP_FINISHED') patch(id, (r) => ({ steps: r.steps + 1 }));
        if (label) patch(id, (r) => ({ progress: [...r.progress.slice(-3), label] }));
      };

      try {
        const result = await spec.task(onEvent);
        const watching = runsRef.current.find((r) => r.id === id)?.foreground;
        if (watching) {
          // Still being watched: go straight to the result.
          specs.current.delete(id);
          setRuns((list) => list.filter((r) => r.id !== id));
          if (result?.path) navigate(result.path, { state: result.state });
        } else {
          patch(id, (r) => ({ status: 'done', result, subject: result?.subject ?? r.subject, finishedAt: Date.now() }));
        }
      } catch (err) {
        patch(id, { status: 'error', error: err?.message || 'Something went wrong.' });
      }
    },
    [navigate, patch]
  );

  /** Start a run in the foreground. Returns its id, or the id of a matching run already going. */
  const startRun = useCallback(
    (spec) => {
      // The same step already running for this deal: show it instead of starting another.
      const existing = spec.dealId
        ? runsRef.current.find((r) => r.status === 'running' && r.kind === spec.kind && r.dealId === spec.dealId)
        : null;
      if (existing) {
        setRuns((list) => list.map((r) => ({ ...r, foreground: r.id === existing.id })));
        return existing.id;
      }

      const id = `run-${nextId++}`;
      specs.current.set(id, spec);
      setRuns((list) => [
        ...list.map((r) => ({ ...r, foreground: false })),
        {
          id,
          kind: spec.kind,
          dealId: spec.dealId ?? null,
          title: spec.title,
          failTitle: spec.failTitle,
          doneLabel: spec.doneLabel ?? 'Ready',
          subject: spec.subject ?? '',
          detail: spec.detail ?? '',
          status: 'running',
          progress: [],
          steps: 0,
          startedAt: Date.now(),
          elapsed: 0,
          foreground: true,
          error: null,
          result: null,
        },
      ]);
      execute(id);
      return id;
    },
    [execute]
  );

  const retry = useCallback(
    (id) => {
      patch(id, { status: 'running', error: null, progress: [], steps: 0, startedAt: Date.now(), elapsed: 0 });
      execute(id);
    },
    [execute, patch]
  );

  const dismiss = useCallback((id) => {
    specs.current.delete(id);
    setRuns((list) => list.filter((r) => r.id !== id));
  }, []);

  const minimize = useCallback((id) => patch(id, { foreground: false }), [patch]);
  const bringToFront = useCallback(
    (id) => setRuns((list) => list.map((r) => ({ ...r, foreground: r.id === id }))),
    []
  );

  const open = useCallback(
    (id) => {
      const run = runs.find((r) => r.id === id);
      if (run?.result?.path) navigate(run.result.path, { state: run.result.state });
      dismiss(id);
    },
    [runs, navigate, dismiss]
  );

  /** The run of this kind going on for a deal, if any. */
  const activeRun = useCallback(
    (kind, dealId) => runs.find((r) => r.kind === kind && r.dealId === dealId && r.status === 'running') ?? null,
    [runs]
  );

  const value = { runs, startRun, activeRun, bringToFront };
  const foreground = runs.find((r) => r.foreground);

  return (
    <RunsContext.Provider value={value}>
      {children}
      <RunOverlay
        run={foreground}
        onMinimize={() => minimize(foreground.id)}
        onRetry={() => retry(foreground.id)}
        onClose={() => dismiss(foreground.id)}
      />
      <RunTray runs={runs.filter((r) => !r.foreground)} onOpen={open} onRetry={retry} onDismiss={dismiss} onExpand={bringToFront} />
    </RunsContext.Provider>
  );
}

export function useRuns() {
  const ctx = useContext(RunsContext);
  if (!ctx) throw new Error('useRuns must be used inside <RunsProvider>.');
  return ctx;
}

// --- UI ---------------------------------------------------------------------

const primaryBtn =
  'rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function Spinner({ className = 'h-6 w-6' }) {
  return (
    <svg className={`${className} animate-spin text-brand-600`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

const formatElapsed = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`);

/** An indeterminate bar: the agents do not report how many steps remain. */
function ProgressBar() {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-brand-100">
      <div className="h-full w-1/3 animate-[run-progress_1.4s_ease-in-out_infinite] rounded-full bg-brand-500" />
    </div>
  );
}

/** The loading window for the run in the foreground. */
function RunOverlay({ run, onMinimize, onRetry, onClose }) {
  if (!run) return null;
  const failed = run.status === 'error';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm print:hidden">
      <div role="dialog" aria-modal="true" aria-labelledby="run-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        {failed ? (
          <>
            <h3 id="run-title" className="text-lg font-semibold text-rose-700">
              {run.failTitle}
            </h3>
            <p className="mt-3 break-words rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900">{run.error}</p>
            <p className="mt-3 text-xs text-slate-500">Your edits are saved, so nothing is lost by retrying.</p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button type="button" onClick={onRetry} className={`${primaryBtn} bg-brand-600 hover:bg-brand-700 focus:ring-brand-500`}>
                Retry
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Spinner />
              <h3 id="run-title" className="text-lg font-semibold text-slate-900">
                {run.title}
              </h3>
            </div>
            {run.detail && <p className="mt-2 text-sm text-slate-600">{run.detail}</p>}
            <div className="mt-4">
              <ProgressBar />
            </div>
            <ul className="mt-3 space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600" aria-live="polite">
              {(run.progress.length ? run.progress : ['Waiting for the orchestration to start…']).map((label, i) => (
                <li key={`${label}-${i}`}>{label}</li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-400">
              <span>
                Elapsed {formatElapsed(run.elapsed)}
                {run.steps > 0 && ` · ${run.steps} step${run.steps === 1 ? '' : 's'} done`}
              </span>
              <span>Usually a minute or two</span>
            </div>
            <div className="mt-5 flex flex-col-reverse items-stretch gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                You can keep working in the app. Refreshing or closing this browser tab stops the run.
              </p>
              <button
                type="button"
                onClick={onMinimize}
                className="shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
              >
                Continue working
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Minimized runs, bottom right: progress while running, Open when done. */
function RunTray({ runs, onOpen, onRetry, onDismiss, onExpand }) {
  if (runs.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 print:hidden" aria-live="polite">
      {runs.map((run) => {
        const tone =
          run.status === 'done'
            ? 'border-emerald-300 ring-emerald-200'
            : run.status === 'error'
              ? 'border-rose-300 ring-rose-200'
              : 'border-slate-200 ring-transparent';
        return (
          <div key={run.id} className={`rounded-xl border bg-white p-4 shadow-lg ring-2 ${tone}`}>
            <div className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0">
                {run.status === 'running' && <Spinner className="h-5 w-5" />}
                {run.status === 'done' && (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
                )}
                {run.status === 'error' && (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-xs font-bold text-white">!</span>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {run.status === 'done' ? run.doneLabel : run.status === 'error' ? run.failTitle : run.title}
                </p>
                {run.subject && <p className="truncate text-xs text-slate-500">{run.subject}</p>}
                {run.status === 'running' && (
                  <>
                    <div className="mt-2">
                      <ProgressBar />
                    </div>
                    <p className="mt-1.5 truncate text-xs text-slate-500">
                      {formatElapsed(run.elapsed)} · {run.progress.at(-1) ?? 'Starting…'}
                    </p>
                  </>
                )}
                {run.status === 'error' && <p className="mt-1 line-clamp-2 text-xs text-rose-700">{run.error}</p>}
              </div>
              {run.status !== 'running' && (
                <button
                  type="button"
                  onClick={() => onDismiss(run.id)}
                  aria-label="Dismiss"
                  className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  ✕
                </button>
              )}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              {run.status === 'running' && (
                <button type="button" onClick={() => onExpand(run.id)} className="text-xs font-semibold text-brand-700 hover:underline">
                  Show details
                </button>
              )}
              {run.status === 'done' && (
                <button
                  type="button"
                  onClick={() => onOpen(run.id)}
                  className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Open
                </button>
              )}
              {run.status === 'error' && (
                <>
                  <button type="button" onClick={() => onExpand(run.id)} className="text-xs font-semibold text-slate-600 hover:underline">
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => onRetry(run.id)}
                    className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                  >
                    Retry
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
