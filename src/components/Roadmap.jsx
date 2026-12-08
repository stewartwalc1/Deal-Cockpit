import { linkify } from '../utils/formatters.jsx';

/**
 * Split a roadmap written as "0-6 months: ... 6-12 months: ..." into phases.
 * Returns null when the text has no recognisable phase markers.
 */
export function splitRoadmap(text) {
  const parts = text.split(/(\d+\s*[-–]\s*\d+\+?\s*months?)\s*:\s*/i);
  if (parts.length < 3) return null;
  const phases = [];
  for (let i = 1; i < parts.length; i += 2) {
    const detail = parts[i + 1]?.trim();
    if (detail) phases.push({ when: parts[i].replace(/\s+/g, ' '), detail });
  }
  return phases.length ? phases : null;
}

/** A roadmap as a phased timeline, or as plain text when it has no phases. */
export default function RoadmapView({ text }) {
  const roadmap = splitRoadmap(text);
  if (!roadmap) return <p className="text-sm leading-relaxed text-slate-700">{linkify(text)}</p>;
  return (
    <ol className="space-y-3 border-l-2 border-indigo-100 pl-4">
      {roadmap.map((phase) => (
        <li key={phase.when} className="text-sm">
          <span className="font-semibold text-indigo-700">{phase.when}</span>
          <p className="mt-0.5 leading-relaxed text-slate-700">{linkify(phase.detail)}</p>
        </li>
      ))}
    </ol>
  );
}
