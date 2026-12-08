import { useParams } from 'react-router-dom';

export default function PagePlaceholder({ window, title, description }) {
  const { dealId } = useParams();

  return (
    <div className="mx-auto max-w-5xl">
      <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">
        Window {window}{dealId && ` · Deal ${dealId}`}
      </p>
      <h2 className="mt-1 text-2xl font-bold text-slate-900">{title}</h2>
      <p className="mt-2 text-slate-600">{description}</p>
      <div className="mt-8 flex h-72 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white text-slate-400">
        Coming soon
      </div>
    </div>
  );
}
