// Shows a stage window only once its agent has produced something for the
// deal. Until then the page says what generates it, instead of showing
// sample content that could pass for a real result.

import { Fragment } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getDeal } from '../data/dealStore.js';
import { STAGE_SOURCE, stageLabel, stageReady } from '../data/deals.js';
import { useRuns } from '../runs/RunsProvider.jsx';

export default function StageGate({ stage, children }) {
  const { dealId } = useParams();
  // useRuns re-renders this when a run finishes and saves its result.
  const { activeRun, bringToFront } = useRuns();
  const deal = getDeal(dealId);

  if (!deal) {
    return (
      <Empty title="Deal not found">
        This deal doesn&apos;t exist, or you don&apos;t have access to it: only its owner and the approvers they assign can open it. Go back to the{' '}
        <Link to="/" className="font-semibold text-brand-700 underline">Deals Dashboard</Link>.
      </Empty>
    );
  }
  // Keyed by deal, so moving straight from one deal to another starts fresh
  // instead of keeping the previous deal's page state.
  if (stageReady(deal, stage)) return <Fragment key={dealId}>{children}</Fragment>;

  const src = STAGE_SOURCE[stage];
  const running = activeRun(stage, dealId);
  return (
    <Empty title={`${stageLabel(stage)} hasn't been generated yet`}>
      {running ? (
        <>
          The {stageLabel(stage)} agent is running now.{' '}
          <button type="button" onClick={() => bringToFront(running.id)} className="font-semibold text-brand-700 underline">
            Show progress
          </button>
        </>
      ) : (
        <>
          Generate it from the{' '}
          <Link to={src.path ?? `/deal/${dealId}/${src.stage}`} className="font-semibold text-brand-700 underline">
            {src.from}
          </Link>{' '}
          page with <span className="font-semibold">{src.button}</span>.
        </>
      )}
    </Empty>
  );
}

function Empty({ title, children }) {
  return (
    <div className="mx-auto mt-10 max-w-xl rounded-xl border border-dashed border-slate-300 bg-white px-8 py-10 text-center shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  );
}
