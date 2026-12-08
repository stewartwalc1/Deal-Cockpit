import { Link, useNavigate } from 'react-router-dom';
import { stageLabel } from '../data/deals.js';
import { getDeals } from '../data/dealStore.js';
import { useRuns } from '../runs/RunsProvider.jsx';

const stageColors = {
  triage: 'bg-amber-100 text-amber-800',
  strategy: 'bg-sky-100 text-sky-800',
  storyboard: 'bg-violet-100 text-violet-800',
  signoff: 'bg-rose-100 text-rose-800',
  delivery: 'bg-emerald-100 text-emerald-800',
};

function StageBadge({ stage }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${stageColors[stage]}`}>
      {stageLabel(stage)}
    </span>
  );
}

export default function DealsDashboard() {
  const navigate = useNavigate();

  // Subscribing to runs re-renders this page when a background run saves a
  // deal, so a finished triage appears without a refresh.
  const { runs, bringToFront } = useRuns();
  const intakes = runs.filter((r) => r.kind === 'triage' && r.status === 'running');

  // Deals created this session, newest first.
  const deals = getDeals();

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Deals Pipeline</h2>
          <p className="text-sm text-slate-600">All active RFP responses in flight.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/new')}
          className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
        >
          + New Proposal Kick-off
        </button>
      </div>

      {intakes.length > 0 && (
        <ul className="mt-6 space-y-2">
          {intakes.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => bringToFront(r.id)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-left text-sm hover:bg-brand-100"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-brand-500" />
                  <span className="truncate font-medium text-brand-900">Triage running · {r.subject}</span>
                </span>
                <span className="shrink-0 text-xs text-brand-700">{r.elapsed}s · show progress</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {deals.length === 0 && intakes.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="font-semibold text-slate-800">No deals yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Start with <span className="font-medium">New Proposal Kick-off</span>: upload the RFP and the Triage agents
            will assess it.
          </p>
        </div>
      )}

      {/* Table on md+ */}
      <div
        className={`mt-6 hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${deals.length ? 'md:block' : ''}`}
      >
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50">
            <tr>
              {['Deal Name', 'Client', 'Current Stage', 'Last Updated'].map((h) => (
                <th key={h} className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {deals.map((deal) => (
              <tr
                key={deal.id}
                onClick={() => navigate(`/deal/${deal.id}/${deal.stage}`)}
                className="cursor-pointer hover:bg-brand-50"
              >
                <td className="px-6 py-4 font-medium text-slate-900">
                  {deal.name}
                  {deal.triage && (
                    <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                      {deal.decision === 'NO_BID' ? 'No-Bid' : 'Bid'} · {deal.score}
                    </span>
                  )}
                </td>
                <td className="px-6 py-4 text-slate-600">{deal.client}</td>
                <td className="px-6 py-4"><StageBadge stage={deal.stage} /></td>
                <td className="px-6 py-4 text-slate-600">{deal.lastUpdated}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Cards on small screens */}
      <div className="mt-6 grid gap-4 md:hidden">
        {deals.map((deal) => (
          <Link
            key={deal.id}
            to={`/deal/${deal.id}/${deal.stage}`}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-500"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-semibold text-slate-900">{deal.name}</h3>
              <StageBadge stage={deal.stage} />
            </div>
            <p className="mt-1 text-sm text-slate-600">{deal.client}</p>
            <p className="mt-3 text-xs text-slate-400">Last updated {deal.lastUpdated}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
