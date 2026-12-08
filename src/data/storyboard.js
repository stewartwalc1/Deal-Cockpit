// Map the StoryboardScreen orchestration's output onto the kanban Storyboard.
//
// The agent's real output has not been seen yet. The old-order Sign-Off run
// echoed a storyboard as { deck_title, golden_thread, slides[] }, and the
// Sign-Off brief describes slides as { suggested_title, suggested_section,
// purpose, visual, data_points, notes }, so both shapes (and common
// alternatives) are read. Slides are grouped into columns by their section.

import { clean } from './companyIntel.js';

export const STORYBOARD_SCHEMA_KEYS = ['deck_title', 'golden_thread', 'slides'];

const SAMPLE_CARDS = [
  ['Executive Context & Need', 'Our Understanding of the Core Problem', 'Restate the client’s procurement challenges in their own language to show we listened.', 'Icon Grid'],
  ['Executive Context & Need', 'Why Change, Why Now', 'Quantify the cost of inaction and the market pressures driving transformation.', 'Bar Chart'],
  ['GEP’s Solution & Operating Model', 'Target Operating Model', 'Show how GEP platform, people and process combine into one managed service.', 'Org Chart'],
  ['GEP’s Solution & Operating Model', 'Platform Capabilities Mapped to Requirements', 'Map each key requirement to the GEP module and capability that addresses it.', 'Table'],
  ['Transition, Timelines & Governance', 'Phased Transition Roadmap', 'A low-risk, wave-based rollout across regions with clear go-live milestones.', 'Timeline Graphic'],
  ['Transition, Timelines & Governance', 'Governance Framework', 'Steering committee cadence, KPIs and escalation paths for joint accountability.', 'Process Flow'],
  ['Commercials & Value Commitment', 'Commercial Summary', 'Transparent pricing structure with options aligned to the client’s budget cycle.', 'Table'],
  ['Commercials & Value Commitment', 'Value Commitment', 'Guaranteed savings targets and outcome-based incentives backed by GEP.', 'Quote Callout'],
].map(([section, title, description, visual]) => ({ section, title, description, visual }));

const first = (obj, keys) => {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  return undefined;
};

const text = (v) => (Array.isArray(v) ? clean(v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(' · ')) : clean(v));

const objRows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** One slide in the agent's shape -> a card. */
function readSlide(s, section) {
  if (typeof s === 'string') return { section: section ?? 'Slides', title: clean(s), description: '', visual: '', dataPoints: [], notes: '' };
  return {
    section: text(first(s, ['section', 'suggested_section', 'section_title', 'column', 'chapter'])) ?? section ?? 'Slides',
    title: text(first(s, ['title', 'slide_title', 'headline', 'card_title', 'suggested_title', 'action_title'])) ?? '',
    description:
      text(first(s, ['core_message', 'key_message', 'message', 'description', 'purpose', 'body', 'so_what'])) ?? '',
    visual: text(first(s, ['visual', 'suggested_visual', 'visual_type', 'layout'])) ?? '',
    dataPoints: objRows(first(s, ['data_points', 'key_data', 'facts']))
      .map((d) => ({ label: text(first(d, ['label', 'name'])), value: text(first(d, ['value', 'amount'])) }))
      .filter((d) => d.label && d.value),
    notes: text(first(s, ['speaker_notes', 'notes', 'talking_points', 'guidance'])) ?? '',
    keyPoints: list(first(s, ['key_points', 'bullets', 'supporting_points'])),
    visualSpec: text(first(s, ['visual_spec', 'visual_description'])) ?? '',
    rainStage: text(first(s, ['rain_stage', 'rain'])) ?? '',
    winTheme: text(first(s, ['win_theme'])) ?? '',
    requirements: list(first(s, ['rfp_requirements', 'requirement_ids'])),
    evidence: objRows(first(s, ['evidence'])).map((e) => ({
      statement: text(first(e, ['statement', 'text'])),
      url: text(first(e, ['source_url', 'url'])),
    })).filter((e) => e.statement),
    dataSource: text(first(s, ['data_source', 'source'])) ?? '',
  };
}

const list = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? text(first(x, ['text', 'point', 'id'])) : clean(x))).filter(Boolean) : []);

/**
 * The agent's own board: { columns: [{ id, title, cardIds }], cards: { id: card } }.
 * Its ids and column order are kept; a card no column lists goes in the last one.
 */
function readBoard(root) {
  const rawCards = root?.cards;
  const rawColumns = objRows(root?.columns);
  if (!rawCards || typeof rawCards !== 'object' || !rawColumns.some((c) => Array.isArray(c.cardIds ?? c.card_ids))) return null;

  const cardList = Array.isArray(rawCards) ? rawCards : Object.values(rawCards);
  const byId = {};
  cardList.forEach((c, i) => {
    const id = String(c.id ?? `c-${i + 1}`);
    const card = readSlide(c);
    if (card.title) byId[id] = { id, ...card, source: 'live' };
  });

  const placed = new Set();
  const columns = rawColumns.map((col, i) => {
    const cardIds = (col.cardIds ?? col.card_ids ?? []).map(String).filter((id) => byId[id] && !placed.has(id));
    cardIds.forEach((id) => placed.add(id));
    return {
      id: String(col.id ?? `col-${i + 1}`),
      title: text(first(col, ['title', 'name'])) ?? `Section ${i + 1}`,
      purpose: text(col.purpose) ?? '',
      cardIds,
    };
  });
  const orphans = Object.keys(byId).filter((id) => !placed.has(id));
  if (orphans.length && columns.length) columns[columns.length - 1].cardIds.push(...orphans);
  return Object.keys(byId).length ? { cards: byId, columns } : null;
}

/** Slides from whichever shape the run used: flat slides[], or sections[] of slides. */
function readSlides(output) {
  const root = first(output, ['storyboard', 'storyboard_package', 'deck', 'storyline']) ?? output;
  const flat = first(root, ['slides', 'cards', 'slide_cards']);
  if (Array.isArray(flat) && flat.length) return flat.map((s) => readSlide(s));
  const sections = first(root, ['sections', 'columns', 'chapters']);
  if (Array.isArray(sections)) {
    return sections.flatMap((sec) => {
      const name = text(first(sec, ['title', 'name', 'section']));
      return (first(sec, ['slides', 'cards']) ?? []).map((s) => readSlide(s, name));
    });
  }
  return [];
}

/** Group cards by section, keeping the order sections first appear in. */
function toBoard(cards, source) {
  const byId = {};
  const columns = [];
  cards.forEach((card, i) => {
    const id = `c-${i + 1}`;
    byId[id] = { id, ...card, source };
    let col = columns.find((c) => c.title === card.section);
    if (!col) {
      col = { id: `col-${columns.length + 1}`, title: card.section, cardIds: [] };
      columns.push(col);
    }
    col.cardIds.push(id);
  });
  return { cards: byId, columns };
}

/**
 * Build the Storyboard from a run's output. With no run yet, the slides the
 * Sign-Off package requires (storyboard_brief.must_include_slides) make a
 * better first draft than the generic sample.
 *
 * @param {object|null} output Storyboard agent output
 * @param {object|null} brief  Sign-Off storyboard_brief
 */
export function buildStoryboardView(output, brief) {
  const root = first(output, ['storyboard', 'storyboard_package', 'deck', 'storyline']) ?? output;
  const agentBoard = output ? readBoard(root) : null;
  const slides = output && !agentBoard ? readSlides(output).filter((s) => s.title) : [];
  const briefSlides = objRows(brief?.must_include_slides).map((s) => readSlide(s)).filter((s) => s.title);

  const source = agentBoard || slides.length ? 'live' : briefSlides.length ? 'brief' : 'sample';
  const board = agentBoard ?? toBoard(slides.length ? slides : briefSlides.length ? briefSlides : SAMPLE_CARDS, source);

  return {
    deckTitle: text(first(root, ['deck_title', 'title', 'proposal_title'])) ?? '',
    goldenThread: text(first(root, ['golden_thread', 'storyline', 'narrative', 'big_idea', 'win_theme_thread'])) ?? '',
    ...board,
    source,
  };
}

/** What the run did not fill. */
export function missingStoryboardKeys(output) {
  if (!output) return STORYBOARD_SCHEMA_KEYS;
  const v = buildStoryboardView(output, null);
  const missing = [];
  if (!v.deckTitle) missing.push('deck_title');
  if (!v.goldenThread) missing.push('golden_thread');
  if (v.source !== 'live') missing.push('slides');
  return missing;
}

/**
 * Quality detail from the run: RFP requirement coverage, the editor's
 * remaining issues and the evidence it could not find.
 */
export function readStoryboardQuality(output) {
  if (!output) return null;
  const root = first(output, ['storyboard', 'storyboard_package']) ?? output;
  const trace = objRows(first(root, ['requirement_trace']) ?? output.requirements_map?.requirements).map((t) => ({
    id: text(first(t, ['req_id', 'id'])) ?? '',
    requirement: text(t.requirement) ?? '',
    coverage: text(t.coverage) ?? '',
    cards: list(first(t, ['card_ids', 'cards'])),
  })).filter((t) => t.requirement);
  const issues = list(root.quality?.remaining_issues ?? output.issues);
  const gaps = list(output.evidence_gaps ?? root.evidence_gaps);
  const inputs = root.inputs_status && typeof root.inputs_status === 'object' ? root.inputs_status : null;
  const missingInputs = inputs ? Object.entries(inputs).filter(([, v]) => !/success/i.test(String(v))).map(([k]) => k) : [];
  const passed = root.quality?.passed ?? output.passed;
  return { trace, issues: passed === true ? [] : issues, gaps, missingInputs };
}

/** The Sign-Off brief's rules for the deck, shown beside the board. */
export function readBrief(brief) {
  if (!brief) return null;
  const facts = objRows(brief.approved_facts)
    .map((f) => ({ label: text(f.label), value: text(f.value), source: text(f.source) }))
    .filter((f) => f.label && f.value);
  const guardrails = (Array.isArray(brief.messaging_guardrails) ? brief.messaging_guardrails : []).map(text).filter(Boolean);
  const required = objRows(brief.must_include_slides).map((s) => text(first(s, ['suggested_title', 'title']))).filter(Boolean);
  return facts.length || guardrails.length || required.length ? { facts, guardrails, required } : null;
}

/**
 * The board as the team left it, for the Delivery step: in the Storyboard
 * agent's own `storyboard` shape (columns + cards, with anything else the run
 * returned kept), plus a flat slide list in deck order.
 *
 * @param {object} view    the Storyboard window's (possibly edited) view
 * @param {object} [output] the Storyboard agent's raw output
 */
export function storyboardForHandoff(view, output) {
  // Keep what the run returned (requirement_trace, slide_data_pack, approved
  // facts, guardrails) but not its run diagnostics: inputs_status and quality
  // describe that run, not the board being handed on.
  const { inputs_status: _inputs, quality: _quality, ...root } = first(output, ['storyboard', 'storyboard_package']) ?? {};
  const cardOut = (c, sectionId) => ({
    id: c.id,
    section_id: sectionId,
    title: c.title,
    description: c.description || '',
    visual: c.visual || '',
    visual_spec: c.visualSpec || '',
    key_points: c.keyPoints ?? [],
    speaker_notes: c.notes || '',
    rain_stage: c.rainStage || '',
    win_theme: c.winTheme || '',
    rfp_requirements: c.requirements ?? [],
    evidence: (c.evidence ?? []).map((e) => ({ statement: e.statement, source_url: e.url ?? null })),
    data_points: c.dataPoints ?? [],
    data_source: c.dataSource || '',
  });

  const cards = {};
  const columns = view.columns.map((col) => {
    col.cardIds.forEach((id) => {
      if (view.cards[id]) cards[id] = cardOut(view.cards[id], col.id);
    });
    return { id: col.id, title: col.title, purpose: col.purpose ?? '', cardIds: col.cardIds.filter((id) => cards[id]) };
  });
  const slideOrder = columns.flatMap((c) => c.cardIds);

  return {
    storyboard: {
      ...root,
      deck_title: view.deckTitle || null,
      golden_thread: view.goldenThread || null,
      columns,
      cards,
      slide_order: slideOrder,
      slide_count: slideOrder.length,
    },
    slides: slideOrder.map((id, i) => {
      const c = cards[id];
      const col = columns.find((x) => x.id === c.section_id);
      return { order: i + 1, section: col?.title ?? '', ...c };
    }),
  };
}
