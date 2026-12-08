// Map the DeliveryScreen orchestration's output onto the Deliverables window.
//
// The agent returns { delivery_package: { deck, carousel_slides, blueprint,
// extended } } (see docs/delivery-agent-schema.md). Reading stays tolerant:
// older or alternative key names are still accepted, and any file the agent
// returns (a URL, or base64 content) becomes a download.

import { clean } from './companyIntel.js';

/** Bump when the view's shape changes, so saved views are rebuilt. */
export const DELIVERY_VIEW_VERSION = 2;

export const DELIVERY_SCHEMA_KEYS = ['delivery_package.deck.slides', 'delivery_package.blueprint'];

const DECK_COLORS = [
  'from-brand-900 to-brand-600',
  'from-slate-800 to-slate-600',
  'from-brand-700 to-sky-500',
  'from-indigo-800 to-violet-500',
  'from-emerald-800 to-emerald-500',
  'from-sky-900 to-cyan-600',
];

/** Hex pairs for the same gradients, for the .pptx. */
const DEFAULT_PALETTE = {
  brand_deep: { bg: 'from-brand-900 to-brand-600', hex: ['#0F1F45', '#1F57D1'], accent: '#2F6FED' },
  slate: { bg: 'from-slate-800 to-slate-600', hex: ['#1E293B', '#475569'], accent: '#2F6FED' },
  brand_bright: { bg: 'from-brand-700 to-sky-500', hex: ['#1A46A8', '#0EA5E9'], accent: '#0EA5E9' },
  indigo: { bg: 'from-indigo-800 to-violet-500', hex: ['#3730A3', '#8B5CF6'], accent: '#8B5CF6' },
  emerald: { bg: 'from-emerald-800 to-emerald-500', hex: ['#065F46', '#10B981'], accent: '#10B981' },
  sky: { bg: 'from-sky-900 to-cyan-600', hex: ['#0C4A6E', '#0891B2'], accent: '#06B6D4' },
};
const PALETTE_ORDER = ['brand_deep', 'slate', 'brand_bright', 'indigo', 'emerald', 'sky'];

export const SAMPLE_DECK = [
  { title: 'Executive Summary', subtitle: 'Transforming Source-to-Pay into a Strategic Advantage', bullets: [] },
  { title: 'Our Understanding', subtitle: 'Fragmented processes, limited spend visibility, rising costs', bullets: [] },
  { title: 'The GEP Solution', subtitle: 'Unified AI platform + Managed Services operating model', bullets: [] },
  { title: 'Transition Roadmap', subtitle: '90-day path from mobilization to steady state', bullets: [] },
  { title: 'Value Commitment', subtitle: 'Committed annual savings and cost takeout', bullets: [] },
];

export const SAMPLE_BLUEPRINT = [
  {
    title: 'Current-State Procurement Landscape',
    body: 'Describe the client’s current procurement function, systems and key metrics against benchmark.',
    table: { headers: ['Metric', 'Current State', 'Industry Benchmark'], rows: [['Spend Under Management', '—', '—']] },
    visual: 'Side-by-side benchmark bar chart.',
  },
  { title: 'GEP Managed Services Operating Model', body: 'Explain the delivery tiers and how they combine.', visual: '3-tier support diagram.' },
  { title: 'Transition Plan', body: 'Phases from mobilization to steady state.', visual: 'Horizontal timeline.' },
  { title: 'Commercial Proposal & ROI', body: 'Run-rate reduction, savings and transition investment.', visual: 'Waterfall chart.' },
];

const first = (obj, keys) => {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  return undefined;
};
const text = (v) => (Array.isArray(v) ? clean(v.filter((x) => typeof x !== 'object').join(' · ')) : typeof v === 'object' ? undefined : clean(v));
const objRows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const list = (v) =>
  Array.isArray(v)
    ? v.map((x) => (x && typeof x === 'object' ? text(first(x, ['text', 'point', 'bullet', 'label', 'title', 'name'])) : clean(x))).filter(Boolean)
    : clean(v)
      ? String(v).split(/\n+/).map((x) => x.replace(/^\s*[-•·]\s*/, '').trim()).filter(Boolean)
      : [];
const snake = (s) => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** The agent wraps everything in delivery_package; older shapes did not. */
const rootOf = (output) => (output && typeof output === 'object' ? output.delivery_package ?? output : null);

/** A table as { headers, rows }, from { columns|headers, rows } or a list of objects. */
export function readTable(t) {
  if (!t) return null;
  if (Array.isArray(t)) {
    const rows = objRows(t);
    if (!rows.length) return null;
    const headers = Object.keys(rows[0]);
    return { headers, rows: rows.map((r) => headers.map((h) => text(r[h]) ?? '')) };
  }
  const headers = (first(t, ['headers', 'columns']) ?? []).map((h) => (typeof h === 'object' ? text(first(h, ['label', 'name', 'title'])) : text(h)) ?? '');
  const rows = (t.rows ?? []).map((r) => (Array.isArray(r) ? r.map((c) => text(c) ?? '') : headers.map((h) => text(r?.[h]) ?? '')));
  return headers.length && rows.length ? { headers, rows } : null;
}

/**
 * A slide visual as { type, kind, caption, data }. `kind` is the snake-case
 * type (icon_grid, bar_chart, org_chart, table, timeline, process_flow,
 * quote_callout, big_number). `data` holds whatever structure the agent gave,
 * looked for under visual[kind] and then on the visual itself.
 */
export function readVisual(v) {
  if (!v) return null;
  if (typeof v !== 'object') return { type: '', kind: '', caption: clean(v) ?? '', data: null };
  const type = text(first(v, ['type', 'kind', 'name'])) ?? '';
  let kind = snake(type).replace(/_graphic$|_diagram$/, '');
  if (kind === 'timeline_graphic') kind = 'timeline';
  const src = (kind && v[kind] && typeof v[kind] === 'object' ? v[kind] : null) ?? v;

  const items = objRows(first(src, ['items', 'icons', 'cards', 'tiles'])).map((i) => ({
    label: text(first(i, ['label', 'title', 'name', 'heading'])) ?? '',
    text: text(first(i, ['text', 'description', 'body', 'detail', 'value'])) ?? '',
    icon: text(first(i, ['icon', 'emoji'])) ?? '',
  }));
  const stringItems = Array.isArray(first(src, ['items', 'icons'])) ? list(first(src, ['items', 'icons'])) : [];
  const categories = list(first(src, ['categories', 'labels', 'x_labels']));
  const series = objRows(first(src, ['series', 'datasets'])).map((s) => ({
    name: text(first(s, ['name', 'label'])) ?? '',
    values: (first(s, ['values', 'data']) ?? []).map((n) => Number(String(n).replace(/[^0-9.-]/g, '')) || 0),
  }));
  const nodes = objRows(first(src, ['nodes', 'boxes'])).map((n, i) => ({
    id: text(first(n, ['id'])) ?? `n${i}`,
    label: text(first(n, ['label', 'title', 'name', 'role'])) ?? '',
    detail: text(first(n, ['detail', 'subtitle', 'fte', 'text'])) ?? '',
    parent: text(first(n, ['parent_id', 'parent'])) ?? '',
  }));
  const steps = objRows(first(src, ['phases', 'steps', 'stages', 'milestones'])).map((s) => ({
    label: text(first(s, ['label', 'title', 'name', 'phase', 'step'])) ?? '',
    when: text(first(s, ['days', 'when', 'timing', 'duration', 'period'])) ?? '',
    text: text(first(s, ['text', 'description', 'detail', 'activities'])) ?? '',
  }));
  const table = readTable(first(src, ['table']) ?? (src.headers || src.columns ? src : null));

  const data = {
    items: items.length ? items : stringItems.map((label) => ({ label, text: '', icon: '' })),
    categories,
    series,
    unit: text(first(src, ['unit', 'units', 'y_unit'])) ?? '',
    nodes,
    steps,
    table,
    quote: text(first(src, ['quote', 'text'])) ?? '',
    attribution: text(first(src, ['attribution', 'source', 'author'])) ?? '',
    value: text(first(src, ['value', 'number', 'big_number', 'figure'])) ?? '',
    label: text(first(src, ['label', 'caption_short'])) ?? '',
  };
  const hasData =
    data.items.length ||
    (data.categories.length && data.series.length) ||
    data.nodes.length ||
    data.steps.length ||
    data.table ||
    (kind === 'quote_callout' && data.quote) ||
    (kind === 'big_number' && data.value);

  return { type, kind, caption: text(first(v, ['caption', 'description', 'spec'])) ?? '', data: hasData ? data : null };
}

function paletteOf(root) {
  const p = first(first(root, ['deck']), ['theme_palette', 'palette']);
  return p && typeof p === 'object' ? { ...DEFAULT_PALETTE, ...p } : DEFAULT_PALETTE;
}

function readDeck(output) {
  const root = rootOf(output);
  const deck = first(root, ['executive_deck', 'deck', 'executive_summary_deck', 'presentation', 'slide_deck']);
  const slides = Array.isArray(deck) ? deck : first(deck, ['slides', 'pages']) ?? first(root, ['slides', 'deck_slides', 'carousel_slides']);
  const palette = paletteOf(root);
  return objRows(slides)
    .map((s, i) => {
      const themeName = text(s.theme) ?? PALETTE_ORDER[i % PALETTE_ORDER.length];
      const theme = palette[themeName] ?? DEFAULT_PALETTE[PALETTE_ORDER[i % PALETTE_ORDER.length]];
      const gradient = s.theme_colors?.gradient ?? theme.hex;
      const visual = readVisual(first(s, ['visual', 'visual_spec']));
      const callout = s.callout && typeof s.callout === 'object' ? s.callout : s.callout ? { value: s.callout } : null;
      return {
        cardId: text(s.card_id) ?? '',
        section: text(s.section) ?? '',
        title: text(first(s, ['title', 'headline', 'slide_title'])) ?? '',
        subtitle: text(first(s, ['subtitle', 'core_message', 'key_message', 'message', 'description'])) ?? '',
        bullets: list(first(s, ['bullets', 'key_points', 'body_points', 'content'])),
        notes: text(first(s, ['speaker_notes', 'notes'])) ?? '',
        visual: visual?.caption || visual?.type || '',
        visualData: visual,
        table: readTable(first(s, ['table'])),
        layout: text(s.layout) ?? '',
        theme: themeName,
        bg: text(s.bg) ?? theme.bg ?? DECK_COLORS[i % DECK_COLORS.length],
        hex: Array.isArray(gradient) ? gradient : theme.hex,
        accent: s.theme_colors?.accent ?? theme.accent ?? '#2F6FED',
        callout: callout
          ? { value: text(first(callout, ['value', 'number', 'figure', 'text'])) ?? '', label: text(first(callout, ['label', 'caption', 'context'])) ?? '' }
          : null,
        sources: list(s.sources),
        winTheme: text(s.win_theme) ?? '',
        rainStage: text(s.rain_stage) ?? '',
        fallback: /fallback/i.test(text(s.generation) ?? ''),
        issues: list(s.quality_issues),
      };
    })
    .filter((s) => s.title);
}

function readBlueprint(output) {
  const root = rootOf(output);
  const bp = first(root, ['response_blueprint', 'blueprint', 'internal_blueprint', 'outline', 'response_outline']);
  const entries = Array.isArray(bp) ? bp : first(bp, ['sections', 'entries', 'slides', 'items']);
  return objRows(entries)
    .map((e, i) => ({
      number: text(first(e, ['number', 'slide_number', 'section_number', 'order'])) ?? String(i + 1),
      title: text(first(e, ['title', 'heading', 'section_title', 'slide_title'])) ?? '',
      body: text(first(e, ['body', 'content', 'narrative', 'draft_text', 'description', 'guidance'])) ?? '',
      table: readTable(first(e, ['table', 'data_table'])),
      visual: text(first(e, ['visual', 'visual_suggestion', 'visual_spec'])) ?? text(e.visual?.caption) ?? '',
      owner: text(first(e, ['owner', 'sme_owner_role', 'author', 'sme'])) ?? '',
      guidance: text(first(e, ['writer_guidance', 'guidance_for_writer'])) ?? '',
      evidence: list(first(e, ['evidence_to_collect', 'evidence'])),
      requirements: list(first(e, ['rfp_requirements', 'requirements'])),
    }))
    .filter((e) => e.title);
}

/** Cover letter, response plan, open items and the agent's quality check. */
function readExtended(output) {
  const root = rootOf(output);
  const ext = first(root, ['extended']) ?? root ?? {};
  const plan = first(ext, ['response_plan']) ?? {};
  const quality = first(ext, ['quality']) ?? {};
  const meta = first(first(root, ['deck']), ['meta']) ?? {};
  return {
    deckSubtitle: text(first(meta, ['deck_subtitle', 'subtitle'])) ?? '',
    tagline: text(meta.tagline) ?? '',
    coverLetter: text(first(ext, ['cover_letter', 'transmittal_letter'])) ?? '',
    responsePlan: {
      submissionDue: text(first(plan, ['submission_due', 'due_date'])) ?? '',
      workstreams: objRows(plan.workstreams).map((w) => ({
        name: text(first(w, ['workstream', 'name', 'title'])) ?? '',
        owner: text(first(w, ['owner_role', 'owner'])) ?? '',
        slides: (Array.isArray(w.slide_numbers) ? [...w.slide_numbers].sort((a, b) => a - b) : []).join(', '),
        due: text(w.due) ?? '',
      })),
      reviews: objRows(first(plan, ['review_cycle', 'reviews'])).map((r) => ({
        name: text(first(r, ['review', 'name'])) ?? '',
        timing: text(first(r, ['timing', 'when'])) ?? '',
        focus: text(first(r, ['focus', 'purpose'])) ?? '',
      })),
    },
    openItems: list(first(ext, ['open_items', 'open_questions'])),
    quality: {
      oneToOne: quality.one_to_one ?? null,
      issueCount: Number(quality.remaining_issue_count ?? 0),
      issues: objRows(quality.remaining_issues).map((q) => ({ slide: q.slide_number, issues: list(q.issues) })),
      fallbackCount: Array.isArray(quality.fallback_card_ids) ? quality.fallback_card_ids.length : 0,
      revisionApplied: quality.revision_applied ?? null,
    },
  };
}

/** Files the agent produced: { name, url } or { name, data (base64), mime }. */
export function readFiles(output) {
  const root = rootOf(output);
  const raw = first(root, ['files', 'assets', 'downloads', 'deliverables', 'documents']) ?? first(output, ['files', 'assets', 'downloads']);
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.entries(raw).map(([k, v]) => (typeof v === 'string' ? { name: k, url: v } : { name: k, ...v })) : [];
  return objRows(rows)
    .map((f) => ({
      name: text(first(f, ['name', 'file_name', 'filename', 'title', 'label'])) ?? 'Download',
      url: text(first(f, ['url', 'download_url', 'href', 'link'])),
      data: typeof f.data === 'string' ? f.data : typeof f.content_base64 === 'string' ? f.content_base64 : null,
      mime: text(first(f, ['mime', 'mime_type', 'content_type'])) ?? 'application/octet-stream',
      format: text(first(f, ['format', 'type', 'extension'])) ?? '',
    }))
    .filter((f) => (f.url && /^https?:\/\//i.test(f.url)) || f.data);
}

/**
 * Build the Deliverables window. With no run yet, the locked storyboard gives
 * a better preview of the deck than the generic sample.
 *
 * @param {object|null} output      Delivery agent output
 * @param {object|null} storyboard  the Storyboard window's view, if any
 */
export function buildDeliveryView(output, storyboard) {
  const deck = output ? readDeck(output) : [];
  const blueprint = output ? readBlueprint(output) : [];

  const fromStoryboard = storyboard
    ? storyboard.columns.flatMap((col) =>
        col.cardIds.map((id) => storyboard.cards[id]).filter(Boolean).map((c) => ({
          title: c.title,
          section: col.title,
          subtitle: c.description ?? '',
          bullets: c.keyPoints ?? [],
          notes: c.notes ?? '',
          visual: c.visual ?? '',
          table: null,
        }))
      )
    : [];

  // Every slide marked as a fallback means the slide builders did not run.
  const deckSource = deck.length ? (deck.every((s) => s.fallback) ? 'fallback' : 'live') : fromStoryboard.length ? 'storyboard' : 'sample';
  const slides = (deck.length ? deck : fromStoryboard.length ? fromStoryboard : SAMPLE_DECK).map((s, i) => {
    const theme = DEFAULT_PALETTE[PALETTE_ORDER[i % PALETTE_ORDER.length]];
    return { bg: theme.bg, hex: theme.hex, accent: theme.accent, ...s };
  });

  const root = rootOf(output);
  const ext = output ? readExtended(output) : null;

  return {
    v: DELIVERY_VIEW_VERSION,
    deckTitle:
      text(first(first(first(root, ['deck']), ['meta']), ['deck_title'])) ??
      text(first(first(root, ['executive_deck', 'deck']), ['title', 'deck_title'])) ??
      text(output?.deck_title) ??
      '',
    deckSubtitle: ext?.deckSubtitle ?? '',
    tagline: ext?.tagline ?? '',
    slides,
    blueprint: (blueprint.length ? blueprint : SAMPLE_BLUEPRINT).map((e, i) => ({ number: e.number ?? String(i + 1), ...e })),
    coverLetter: ext?.coverLetter ?? '',
    responsePlan: ext?.responsePlan ?? null,
    openItems: ext?.openItems ?? [],
    quality: ext?.quality ?? null,
    sources: { deck: deckSource, blueprint: blueprint.length ? 'live' : 'sample' },
  };
}

export function missingDeliveryKeys(output) {
  if (!output) return DELIVERY_SCHEMA_KEYS;
  const v = buildDeliveryView(output, null);
  const missing = [];
  if (v.sources.deck === 'sample') missing.push(DELIVERY_SCHEMA_KEYS[0]);
  if (v.sources.blueprint !== 'live') missing.push(DELIVERY_SCHEMA_KEYS[1]);
  return missing;
}
