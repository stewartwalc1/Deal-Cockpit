// Map the StrategyScreen orchestration's output onto the Strategy window.
//
// The expected output keys are listed in STRATEGY_SCHEMA_KEYS (and documented
// for Qi Studio in docs/strategy-agent-schema.md). Reading is tolerant: common
// alternative key names are accepted, and every section reports whether it
// came from the run or fell back to sample copy, so a gap in the agent's
// schema shows on screen instead of quietly displaying placeholders.

import { clean } from './companyIntel.js';

export const DELIVERY_MODELS = ['Managed Services', 'Consulting', 'Hybrid'];

/** Top-level keys the Strategy window needs, reported when a run lacks them. */
export const STRATEGY_SCHEMA_KEYS = ['delivery_model', 'rain_framework', 'competitive_landscape', 'win_themes'];

/** The six RAIN cards. `keys` are accepted names for each in rain_framework. */
export const RAIN_SLOTS = [
  {
    key: 'rapport',
    keys: ['rapport', 'why_we_are_the_right_partner'],
    letter: 'R',
    tag: 'Rapport',
    title: 'Why We Are the Right Partner',
    sample:
      'Placeholder: Summarize the relationships, shared history and credibility that make GEP a trusted partner for this buyer. Balance advocacy (our ideas) with inquiry (questions we want answered).',
    theme: { badge: 'bg-sky-600', bar: 'border-t-sky-500', text: 'text-sky-700', soft: 'bg-sky-50' },
  },
  {
    key: 'aspirations_and_afflictions',
    keys: ['aspirations_and_afflictions', 'aspirations_afflictions', 'current_reality', 'afflictions', 'aspirations'],
    letter: 'A',
    tag: 'Aspirations & Afflictions',
    title: 'Current Reality',
    sample:
      'Placeholder: Describe where the client is today: the problems, pains and obstacles holding them back, and what they aspire to achieve.',
    theme: { badge: 'bg-amber-500', bar: 'border-t-amber-500', text: 'text-amber-700', soft: 'bg-amber-50' },
  },
  {
    key: 'impact',
    keys: ['impact', 'impact_of_acting_vs_doing_nothing'],
    letter: 'I',
    tag: 'Impact',
    title: 'Impact of Acting vs. Doing Nothing',
    sample:
      'Placeholder: Quantify the business and emotional consequences of both taking action and doing nothing (cost, risk, lost savings, stakeholder pressure).',
    theme: { badge: 'bg-rose-600', bar: 'border-t-rose-500', text: 'text-rose-700', soft: 'bg-rose-50' },
  },
  {
    key: 'future_reality',
    keys: ['future_reality', 'new_reality'],
    letter: 'N',
    tag: 'New Reality',
    title: 'Future Reality',
    sample:
      'Placeholder: Paint a clear, compelling picture of the improved future state and what success looks like for the client.',
    theme: { badge: 'bg-emerald-600', bar: 'border-t-emerald-500', text: 'text-emerald-700', soft: 'bg-emerald-50' },
  },
  {
    key: 'solution_approach',
    keys: ['solution_approach', 'ways_we_can_solve_this', 'solution'],
    letter: 'N',
    tag: 'New Reality',
    title: 'Ways We Can Solve This',
    sample:
      'Placeholder: Outline the solution approach, capabilities and delivery model that move the client from current reality to future reality.',
    theme: { badge: 'bg-teal-600', bar: 'border-t-teal-500', text: 'text-teal-700', soft: 'bg-teal-50' },
  },
  {
    key: 'reasons_to_believe',
    keys: ['reasons_to_believe', 'influence', 'proof_points'],
    letter: 'IN',
    tag: 'Influence',
    title: 'Reasons to Believe',
    sample:
      'Placeholder: List the proof points (case studies, metrics, references, awards, analyst recognition) that give the buyer confidence we can deliver.',
    theme: { badge: 'bg-violet-600', bar: 'border-t-violet-500', text: 'text-violet-700', soft: 'bg-violet-50' },
  },
];

export const SAMPLE_COMPETITORS = [
  {
    name: 'Accenture',
    strengths: ['Global delivery scale and brand recognition', 'Deep ERP integration practice', 'Existing C-suite relationships'],
    counters: [
      'Unified AI-native platform vs. stitched-together partner tools',
      'Faster time-to-value with pre-built ERP connectors',
      'Procurement-specialist team, not generalist consultants',
    ],
  },
  {
    name: 'WNS',
    strengths: ['Low-cost offshore BPO model', 'Strong analytics workforce', 'Flexible commercial terms'],
    counters: [
      'Technology-led automation lowers total cost beyond labor arbitrage',
      'Single platform of record for spend, contracts and suppliers',
      'Outcome-based pricing tied to realized savings',
    ],
  },
  {
    name: 'Coupa',
    strengths: ['Strong P2P brand in the market', 'Large community benchmark dataset', 'Intuitive end-user UX'],
    counters: [
      'End-to-end S2P depth including complex direct sourcing',
      'Software plus managed services under one accountable partner',
      'Configurable workflows without costly customizations',
    ],
  },
];

export const SAMPLE_THEMES = [
  {
    title: 'Seamless Operational Transition',
    body: 'A proven, phased transition methodology that protects business continuity, with dedicated change management and parallel-run safeguards ensuring zero disruption to ongoing procurement operations.',
  },
  {
    title: 'AI-Driven Savings at Scale',
    body: 'GEP’s unified AI platform surfaces savings opportunities across every category, turning spend visibility into realized, auditable value from the first quarter of go-live.',
  },
  {
    title: 'One Accountable Partner',
    body: 'Technology, managed services and category expertise delivered by a single partner, eliminating integration risk and providing one point of accountability for outcomes.',
  },
];

const first = (obj, keys) => {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  return undefined;
};

/** A list field that may arrive as an array, or as one string of bullets. */
function toList(value) {
  if (Array.isArray(value)) return value.map((v) => clean(typeof v === 'object' ? first(v, ['text', 'point', 'value']) : v)).filter(Boolean);
  const text = clean(value);
  if (!text) return [];
  return text
    .split(/\n+|(?:^|\s)[•·]\s+|^-\s+/m)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Text of one RAIN entry, which may be a string or { title, body }. */
function rainEntry(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      title: clean(first(value, ['title', 'headline', 'heading'])),
      body: clean(first(value, ['body', 'description', 'narrative', 'content', 'text', 'summary'])),
    };
  }
  return { title: null, body: clean(value) };
}

function normaliseModel(value) {
  const text = clean(value);
  if (!text) return null;
  const match = DELIVERY_MODELS.find((m) => m.toLowerCase() === text.toLowerCase());
  if (match) return match;
  if (/hybrid|both|blend/i.test(text)) return 'Hybrid';
  if (/managed|bpo|outsourc/i.test(text)) return 'Managed Services';
  if (/consult|advisory/i.test(text)) return 'Consulting';
  return null;
}

/**
 * Build the Strategy window from a run's output.
 *
 * @param {object|null} output structured data from the Strategy orchestration
 * @returns the editable view plus `sources` (live | sample per section)
 */
export function buildStrategyView(output) {
  const sources = {};

  // Delivery model: a plain string, or { classification, confidence, rationale, runner_up }.
  const modelRaw = first(output, ['delivery_model', 'classified_delivery_model', 'delivery_model_assessment']);
  const modelObj = modelRaw && typeof modelRaw === 'object' ? modelRaw : null;
  const aiModel = normaliseModel(modelObj ? first(modelObj, ['classification', 'model', 'delivery_model']) : modelRaw);
  sources.deliveryModel = aiModel ? 'live' : 'sample';
  const deliveryModel = {
    ai: aiModel ?? 'Managed Services',
    rationale:
      clean(modelObj?.rationale) ??
      clean(first(output, ['delivery_model_rationale', 'delivery_model_reasoning'])) ??
      '',
    confidence: clean(modelObj?.confidence) ?? '',
    runnerUp: normaliseModel(modelObj?.runner_up) ?? '',
    override: false,
    manual: aiModel ?? 'Managed Services',
  };

  // RAIN: object keyed by slot, or an array of entries in order.
  const rainRaw = first(output, ['rain_framework', 'rain', 'rain_selling_framework']);
  const rainArray = Array.isArray(rainRaw) ? rainRaw : null;
  let rainLive = 0;
  const rain = RAIN_SLOTS.map((slot, i) => {
    const raw = rainArray ? rainArray[i] : first(rainRaw, slot.keys);
    const entry = rainEntry(raw);
    if (entry.body) rainLive++;
    return {
      key: slot.key,
      title: entry.title ?? slot.title,
      body: entry.body ?? slot.sample,
      source: entry.body ? 'live' : 'sample',
    };
  });
  sources.rain = rainLive === 0 ? 'sample' : rainLive === RAIN_SLOTS.length ? 'live' : 'partial';

  // Competitor battlecards
  // competitive_landscape is the strategy editor's final list; battlecards is the
  // battlecard agent's draft, so the final one wins when both are present.
  const cardsRaw = first(output, ['competitive_landscape', 'competitor_battlecards', 'battlecards', 'competitors']);
  const competitors = (Array.isArray(cardsRaw) ? cardsRaw : [])
    .map((c) =>
      typeof c === 'string'
        ? { name: clean(c), strengths: [], counters: [] }
        : {
            name: clean(first(c, ['competitor', 'name', 'competitor_name'])),
            threatLevel: clean(first(c, ['threat_level', 'threat'])) ?? '',
            strengths: toList(first(c, ['likely_strengths', 'strengths'])),
            counters: toList(first(c, ['gep_counter_narratives', 'counter_narratives', 'counters', 'gep_counters'])),
            landmines: toList(first(c, ['landmine_questions', 'landmines', 'trap_questions'])),
          }
    )
    .filter((c) => c.name);
  sources.competitors = competitors.length ? 'live' : 'sample';

  // Win themes
  const themesRaw = first(output, ['win_themes', 'core_win_themes', 'themes']);
  const themes = (Array.isArray(themesRaw) ? themesRaw : [])
    .map((t) =>
      typeof t === 'string'
        ? { title: clean(t), body: '' }
        : {
            title: clean(first(t, ['title', 'theme', 'name', 'headline'])),
            body: clean(first(t, ['description', 'body', 'narrative'])) ?? '',
            proof: clean(first(t, ['proof_point', 'proof', 'supporting_proof', 'gep_proof'])) ?? '',
          }
    )
    .filter((t) => t.title);
  sources.themes = themes.length ? 'live' : 'sample';

  const discoveryQuestions = toList(first(output, ['discovery_questions', 'questions']));
  const openRisks = toList(first(output, ['open_risks', 'risks']));
  sources.discovery = discoveryQuestions.length ? 'live' : 'sample';
  sources.risks = openRisks.length ? 'live' : 'sample';

  return {
    deliveryModel,
    discoveryQuestions,
    openRisks,
    rain,
    competitors: competitors.length ? competitors : SAMPLE_COMPETITORS,
    themes: (themes.length ? themes : SAMPLE_THEMES).map((t, i) => ({ ...t, id: i })),
    sources,
  };
}

/**
 * GEP proof points, read-only: case studies, analyst recognition and
 * differentiators, each normalised to plain rows.
 */
export function readProofPoints(output) {
  const proof = first(output, ['gep_proof_points', 'proof_points']);
  if (!proof || typeof proof !== 'object') return null;
  const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const caseStudies = rows(proof.case_studies).map((c) => ({
    title: clean(c.title),
    metric: clean(c.metric),
    relevance: clean(c.relevance),
    url: clean(c.source_url),
  })).filter((c) => c.title);
  const recognition = rows(proof.analyst_recognition).map((r) => ({
    label: clean(r.recognition),
    year: clean(r.year),
    url: clean(r.source_url),
  })).filter((r) => r.label);
  const differentiators = rows(proof.differentiators).map((d) => ({
    need: clean(d.client_need),
    answer: clean(d.differentiator),
  })).filter((d) => d.answer);
  if (!caseStudies.length && !recognition.length && !differentiators.length) return null;
  return { caseStudies, recognition, differentiators, integration: clean(proof.erp_integration_evidence) };
}

/** The strategy editor agent's quality check, when the run includes one. */
export function readEditorReview(output) {
  if (!output || output.passed === undefined) return null;
  return { passed: output.passed === true, issues: toList(output.issues) };
}

/** Expected top-level keys the run did not include. */
export function missingStrategyKeys(output) {
  if (!output) return STRATEGY_SCHEMA_KEYS;
  const view = buildStrategyView(output).sources;
  const missing = [];
  if (view.deliveryModel === 'sample') missing.push('delivery_model');
  if (view.rain !== 'live') missing.push('rain_framework');
  if (view.competitors === 'sample') missing.push('competitive_landscape');
  if (view.themes === 'sample') missing.push('win_themes');
  return missing;
}

/**
 * The Strategy window as the team left it, in the agent's own key names, for
 * handing on to the next stage (Solution Sign-Off). Sections still showing
 * sample copy are left out rather than passed on as if they were findings.
 *
 * @param {object} view   the Strategy window's (possibly edited) view
 * @param {object} output the Strategy agent's raw output, for read-only parts
 * @param {object} [triage] triage payload, for the summary fallback
 * @returns {{ strategy: object, editedSections: string[] }}
 */
export function strategyForHandoff(view, output, triage) {
  const real = (source) => source && source !== 'sample';
  const model = view.deliveryModel;
  const strategy = {
    delivery_model: {
      classification: model.override ? model.manual : model.ai,
      confidence: model.confidence || null,
      rationale: model.rationale || null,
      runner_up: model.runnerUp || null,
      overridden_by_team: Boolean(model.override),
    },
    executive_summary: clean(output?.executive_summary) ?? clean(triage?.executive_summary),
  };

  if (real(view.sources.rain)) {
    strategy.rain_framework = Object.fromEntries(
      view.rain.filter((s) => s.source !== 'sample').map((s) => [s.key, { title: s.title, body: s.body }])
    );
  }
  if (real(view.sources.competitors)) {
    strategy.competitive_landscape = view.competitors.map((c) => ({
      name: c.name,
      threat_level: c.threatLevel || null,
      strengths: c.strengths,
      counters: c.counters,
      landmine_questions: c.landmines ?? [],
    }));
  }
  if (real(view.sources.themes)) {
    strategy.win_themes = view.themes.map((t) => ({ title: t.title, body: t.body, proof_point: t.proof || null }));
  }
  if (real(view.sources.discovery)) strategy.discovery_questions = view.discoveryQuestions;
  if (real(view.sources.risks)) strategy.open_risks = view.openRisks;
  if (output?.gep_proof_points) strategy.gep_proof_points = output.gep_proof_points;

  const editedSections = Object.entries(view.sources)
    .filter(([, source]) => source === 'edited')
    .map(([key]) => key);
  if (view.rain.some((s) => s.source === 'edited') && !editedSections.includes('rain')) editedSections.push('rain');
  if (model.override) editedSections.push('deliveryModel');

  // Report them in the agent's key names, which is what the next agent sees.
  const AGENT_KEYS = {
    deliveryModel: 'delivery_model',
    rain: 'rain_framework',
    competitors: 'competitive_landscape',
    themes: 'win_themes',
    discovery: 'discovery_questions',
    risks: 'open_risks',
  };
  return { strategy, editedSections: [...new Set(editedSections.map((k) => AGENT_KEYS[k] ?? k))] };
}
