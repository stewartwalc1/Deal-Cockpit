// Company intel cards for the Triage window.
//
// Two modes:
//   - No orchestration data: the full sample set renders, as it always has,
//     so the demo path is unchanged.
//   - Live orchestration data: every value comes from the run. Sample text is
//     NOT used to fill gaps, because the sample describes a fictional
//     industrial manufacturer - showing "HQ in Chicago, IL" on a Hormel deal
//     is worse than showing nothing. Gaps render as an explicit empty state.
//
// `theme` holds full Tailwind class strings so the classes are not purged.

const THEMES = {
  company: { bar: 'border-t-sky-500', badge: 'bg-sky-600', text: 'text-sky-700', soft: 'bg-sky-50' },
  drivers: { bar: 'border-t-emerald-500', badge: 'bg-emerald-600', text: 'text-emerald-700', soft: 'bg-emerald-50' },
  procurement: { bar: 'border-t-amber-500', badge: 'bg-amber-500', text: 'text-amber-700', soft: 'bg-amber-50' },
  technology: { bar: 'border-t-violet-500', badge: 'bg-violet-600', text: 'text-violet-700', soft: 'bg-violet-50' },
  competitive: { bar: 'border-t-rose-500', badge: 'bg-rose-600', text: 'text-rose-700', soft: 'bg-rose-50' },
  leadership: { bar: 'border-t-teal-500', badge: 'bg-teal-600', text: 'text-teal-700', soft: 'bg-teal-50' },
  opportunities: { bar: 'border-t-indigo-500', badge: 'bg-indigo-600', text: 'text-indigo-700', soft: 'bg-indigo-50' },
};

// Which agent owns each top-level payload key. Resolved per box from its path
// rather than per card, because a card can draw on more than one agent (e.g.
// Business Drivers mixes Market Intelligence with Strategic Advisory). Getting
// this per box is what makes "this agent returned nothing at all" accurate.
const AGENT_BY_ROOT = {
  company_and_business: 'Market Intelligence',
  growth_objectives: 'Market Intelligence',
  stated_strategic_priorities: 'Market Intelligence',
  sustainability_and_esg: 'Market Intelligence',
  competitive_and_vendor_landscape: 'Market Intelligence',
  leadership_and_strategic_priorities: 'Market Intelligence',
  technology_landscape: 'Supply Chain & Procurement',
  procurement_and_supply_chain: 'Supply Chain & Procurement',
  potential_opportunity_areas: 'Strategic Advisory',
  cost_reduction_overview: 'Strategic Advisory',
  operational_improvement: 'Strategic Advisory',
};

/** The agent behind a box, from the payload key it reads. */
function agentForPath(path) {
  if (!path) return null;
  return AGENT_BY_ROOT[path.split('.')[0]] ?? null;
}

// What the agents emit when a search turned up nothing. Rendering these
// verbatim dresses "we did not find out" up as intelligence, so they become an
// empty state instead. The runtime also uses -1 as a numeric "not found".
// Each agent words a miss differently, and the wording changes run to run:
// a web-search pass says "Not explicitly found in search results", while a
// document-only pass says "Unknown. The provided document does not contain...".
// Both are non-answers. Anchored to the start, and the "unknown" form requires
// trailing punctuation, so prose like "Unknown vendor relationships exist..."
// is left alone.
const NOT_FOUND_PATTERNS = [
  /^not found$/i,
  /^not explicitly (found|mentioned|stated|available)/i,
  /^(not|none) (found|available|specified|provided)/i,
  /^unknown$/i,
  // Punctuation, deliberately not whitespace: "Unknown. The document..." is a
  // miss, "Unknown vendor relationships exist with..." is a finding.
  /^unknown[.:;,)\-—]/i,
  /^(the )?(provided|attached|supplied|given) documents?,? +(do(es)? not|don'?t|did not|lacks?|contains? no)/i,
  /^no (information|data|details?|mention|evidence|record)\b/i,
  /^n\/?a$/i,
];

/**
 * Normalise one agent value: real text, or null when it carries no content.
 * @returns {string|null}
 */
export function clean(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value < 0 ? null : String(value);
  if (Array.isArray(value)) {
    const kept = value.map(clean).filter(Boolean);
    return kept.length ? kept.join(' · ') : null;
  }
  const text = String(value).trim();
  if (!text) return null;
  if (!NOT_FOUND_PATTERNS.some((p) => p.test(text))) return text;

  // "Unknown—no public evidence of a BPO provider, but an in-house team of
  // ~60 FTE is deployed" opens like a miss but carries a finding after the
  // contrast word, so it is kept. "Unknown. The document does not say." has
  // no such clause and stays a miss.
  return HEDGED_FINDING.test(text) ? text : null;
}

/** A not-found opener followed by "but/however/although ..." and real detail. */
const HEDGED_FINDING = /\b(but|however|although|though|whereas|except)\b[\s,]+\S+(\s+\S+){3,}/i;

/**
 * Build one card item from a live run.
 *
 * `source` is a troubleshooting signal, not just styling. The four states
 * answer different questions, so they are kept distinct rather than collapsed
 * into one "empty":
 *
 *   live     - the agent answered
 *   empty    - the agent ran and emitted a not-found sentinel. `raw` holds what
 *              it actually said, so you can tell "searched, found nothing" from
 *              "returned an empty string"
 *   absent   - the key never appeared in the payload at all, which usually
 *              means that agent crashed or never ran
 *   unmapped - no field in this orchestration's schema feeds this box; the gap
 *              is in the schema, not the run
 *
 * @param {string} label  the box as it reads on the card
 * @param {string} path   dotted path into the payload, shown for troubleshooting
 * @param {unknown} rawValue
 */
function liveItem(label, path, rawValue) {
  const value = clean(rawValue);
  if (value) return { label, path, value, source: 'live' };

  if (rawValue === undefined || rawValue === null) {
    return { label, path, source: 'absent', value: 'Key not present in the run', raw: null };
  }

  return {
    label,
    path,
    source: 'empty',
    value: 'Agent returned a not-found value',
    raw: String(rawValue).trim() || '(empty string)',
  };
}

/**
 * First candidate location whose key is actually present, as [path, value].
 *
 * For a field that can legitimately sit in more than one place across schema
 * revisions. Picking on key presence rather than on a usable value keeps the
 * empty/absent distinction intact: a not-found sentinel still reports as
 * 'empty' at the path that produced it, instead of being skipped in favour of
 * a later candidate.
 */
function pickPath(candidates) {
  return candidates.find(([, value]) => value !== undefined && value !== null) ?? candidates[0];
}

/**
 * A box no agent field feeds. The gap is in the schema, not this run.
 *
 * Currently unused: every box maps to a field across the three agent schemas.
 * Kept deliberately, with the 'unmapped' rendering and diagnostics that go
 * with it, so a box added ahead of its agent field has somewhere to land
 * instead of silently vanishing from the card.
 */
// eslint-disable-next-line no-unused-vars
function unmappedItem(label) {
  return { label, path: null, source: 'unmapped', value: 'No agent field maps to this box' };
}

function sampleItem(label, value) {
  return { label, value, source: 'sample' };
}

/** The demo set, used only when no orchestration data is present. */
function sampleCategories(client) {
  return [
    {
      key: 'company',
      title: 'Company & Business',
      theme: THEMES.company,
      items: [
        sampleItem('Company overview', `${client} is a global manufacturer of industrial components serving automotive, aerospace and energy customers.`),
        sampleItem('Industry / vertical', 'Industrial manufacturing'),
        sampleItem('Revenue & employees', '$6.8B annual revenue · ~21,000 employees'),
        sampleItem('Geographic footprint', '14 countries · 48 plants · HQ in Chicago, IL'),
        sampleItem('Recent business changes', 'Acquired a European sensor business (2025); divesting a non-core coatings unit (2026).'),
        sampleItem('Stated strategic priorities', 'Margin expansion, footprint consolidation and faster innovation cycles.'),
      ],
    },
    {
      key: 'drivers',
      title: 'Business Drivers',
      theme: THEMES.drivers,
      items: [
        sampleItem('Growth objectives', 'Targeting 6% CAGR through 2028, led by electrification and aerospace aftermarket.'),
        sampleItem('Cost reduction', '$250M enterprise cost-out program; indirect spend named as a primary lever.'),
        sampleItem('Operational improvement', 'Shared-services consolidation and standardized global processes.'),
        sampleItem('Digital transformation', 'Multi-year ERP modernization to SAP S/4HANA.'),
        sampleItem('AI / automation', 'Pilots in demand forecasting and invoice automation; seeking enterprise-scale use cases.'),
        sampleItem('Sustainability / ESG', 'Net-zero by 2040; supplier emissions reporting required from 2027.'),
      ],
    },
    {
      key: 'procurement',
      title: 'Procurement & Supply Chain',
      theme: THEMES.procurement,
      items: [
        sampleItem('Procurement operating model', 'Hybrid: central strategic sourcing with decentralized plant-level buying.'),
        sampleItem('Supply chain footprint', '~9,500 suppliers across 40 countries; high direct-materials complexity.'),
        sampleItem('Procurement challenges', 'Limited spend visibility, maverick buying and manual contract compliance.'),
        sampleItem('Supply chain challenges', 'Single-source exposure on key components and volatile lead times.'),
        sampleItem('Procurement maturity', 'Developing: category management in place, limited analytics and automation.'),
        sampleItem('Procurement systems', 'Established planning processes; low supplier-risk visibility.'),
      ],
    },
    {
      key: 'technology',
      title: 'Technology Landscape',
      theme: THEMES.technology,
      items: [
        sampleItem('ERP platforms', 'SAP ECC (legacy) migrating to S/4HANA; one Oracle instance post-acquisition.'),
        sampleItem('Procurement platforms', 'Ariba (P2P, partial rollout) and in-house sourcing tools.'),
        sampleItem('Supply chain platforms', 'SAP IBP and regional TMS tools.'),
        sampleItem('Analytics platforms', 'Power BI and a spend cube refreshed quarterly.'),
        sampleItem('Cloud strategy', 'Cloud-first for new workloads; some plants require on-premise hosting.'),
        sampleItem('Digital transformation programs', 'S/4HANA program (2025–2028) and a data-platform consolidation.'),
      ],
    },
    {
      key: 'competitive',
      title: 'Competitive & Vendor Landscape',
      theme: THEMES.competitive,
      items: [
        sampleItem('Main competitors', 'Three global component makers and a fast-growing regional specialist.'),
        sampleItem('Current service providers', 'Regional BPO providers handle AP and procurement help-desk services.'),
        sampleItem('Consulting partners', 'Large global consultancy leads the S/4HANA program.'),
        sampleItem('Outsourcing partners', 'Offshore analytics team under a contract expiring in 2027.'),
        sampleItem('Known vendor relationships', 'Long-standing SAP and Ariba relationships; a prior GEP pilot in 2023.'),
        sampleItem('Potential incumbents', 'Ariba-aligned integrators and the existing BPO provider.'),
      ],
    },
    {
      key: 'leadership',
      title: 'Leadership & Strategic Priorities',
      theme: THEMES.leadership,
      items: [
        sampleItem('CEO priorities', 'Profitable growth and a simpler operating model.'),
        sampleItem('CFO priorities', 'Working-capital release and delivery of the cost-out target.'),
        sampleItem('CPO priorities', 'Spend visibility, supplier consolidation and risk resilience.'),
        sampleItem('CIO priorities', 'Complete the S/4HANA migration and reduce application sprawl.'),
        sampleItem('Public transformation statements', '“Procurement will be a strategic engine for margin” (FY25 investor day).'),
      ],
    },
    {
      key: 'opportunities',
      title: 'Potential Opportunity Areas',
      theme: THEMES.opportunities,
      items: [
        sampleItem('Cost reduction', 'Indirect spend, logistics and MRO consolidation: est. 6–9% addressable savings.'),
        sampleItem('Process improvement', 'Touchless P2P, contract compliance and supplier onboarding.'),
        sampleItem('Managed services', 'Sourcing execution and procurement operations for tail spend.'),
        sampleItem('Consulting', 'Operating-model design and category strategy refresh.'),
        sampleItem('Software', 'Source-to-Pay suite integrated with S/4HANA.'),
        sampleItem('AI enablement', 'Spend classification, supplier risk monitoring and negotiation insights.'),
      ],
    },
  ];
}

/**
 * Map a live orchestration payload onto the cards.
 *
 * `live` is the flat merge of every node's structured output that
 * extractStructuredOutput() produces, so the nested objects below are the
 * market-intelligence and supply-chain agents' own response shapes.
 */
function liveCategories(live) {
  const business = live.company_and_business ?? {};
  const chain = live.procurement_and_supply_chain ?? {};
  const tech = live.technology_landscape ?? {};
  const vendors = live.competitive_and_vendor_landscape ?? {};
  const leaders = live.leadership_and_strategic_priorities ?? {};

  // The Strategic Advisory agent emits two nested objects, per its output
  // schema: `potential_opportunity_areas` and `cost_reduction_overview`.
  // collectStructuredData flattens each node's top-level keys onto the payload
  // root, so both are read from there. There is no `strategic_advisory`
  // wrapper key - reading one made every box below report "no key" even on a
  // successful run.
  const opportunities = live.potential_opportunity_areas ?? {};
  const costReduction = live.cost_reduction_overview ?? {};

  // Every box keeps its row, including ones nothing feeds. A box that
  // disappears cannot be troubleshot - the whole point is to see the gap.
  return [
    {
      key: 'company',
      title: 'Company & Business',
      theme: THEMES.company,
      agent: 'Market Intelligence',
      items: [
        liveItem('Company overview', 'company_and_business.company_overview', business.company_overview),
        liveItem('Industry / vertical', 'company_and_business.industry_vertical', business.industry_vertical),
        liveItem('Revenue & employees', 'company_and_business.revenue_employees', business.revenue_employees),
        liveItem('Geographic footprint', 'company_and_business.geographic_footprint', business.geographic_footprint),
        liveItem('Recent business changes', 'company_and_business.recent_business_changes', business.recent_business_changes),
        // Top-level on the Market Intelligence payload, not nested under
        // company_and_business like the rest of this card.
        liveItem('Stated strategic priorities', 'stated_strategic_priorities', live.stated_strategic_priorities),
      ],
    },
    {
      key: 'drivers',
      title: 'Business Drivers',
      theme: THEMES.drivers,
      agent: 'Market Intelligence',
      items: [
        liveItem('Growth objectives', 'growth_objectives', live.growth_objectives),
        // These four come from Strategic Advisory's cost_reduction_overview,
        // not Market Intelligence - the card draws on two agents.
        liveItem('Cost reduction', 'cost_reduction_overview.cost_reduction_target', costReduction.cost_reduction_target),
        liveItem('Digital transformation', 'cost_reduction_overview.digital_transformation', costReduction.digital_transformation),
        liveItem('AI / automation', 'cost_reduction_overview.ai_automation_pilots', costReduction.ai_automation_pilots),
        liveItem('M&A plans', 'cost_reduction_overview.m_and_a_plans', costReduction.m_and_a_plans),
        // Strategic Advisory has placed this in three different spots across
        // schema revisions, so read whichever the run actually carries:
        //   1. cost_reduction_overview - where the property is declared
        //   2. potential_opportunity_areas - that object's `required` lists
        //      operational_improvement without declaring it as a property, so
        //      a decoder satisfying it may well emit the field there
        //   3. top level - an earlier revision required it at the root
        liveItem('Operational improvement', ...pickPath([
          ['cost_reduction_overview.operational_improvement', costReduction.operational_improvement],
          ['potential_opportunity_areas.operational_improvement', opportunities.operational_improvement],
          ['operational_improvement', live.operational_improvement],
        ])),
        // Top-level on Market Intelligence, not nested like the rest.
        liveItem('Sustainability / ESG', 'sustainability_and_esg', live.sustainability_and_esg),
      ],
    },
    {
      key: 'procurement',
      title: 'Procurement & Supply Chain',
      theme: THEMES.procurement,
      agent: 'Supply Chain & Procurement',
      items: [
        liveItem('Procurement operating model', 'procurement_and_supply_chain.procurement_operating_model', chain.procurement_operating_model),
        liveItem('Supply chain footprint', 'procurement_and_supply_chain.supply_chain_footprint', chain.supply_chain_footprint),
        liveItem('Procurement challenges', 'procurement_and_supply_chain.procurement_challenges', chain.procurement_challenges),
        liveItem('Supply chain challenges', 'procurement_and_supply_chain.supply_chain_challenges', chain.supply_chain_challenges),
        liveItem('Procurement maturity', 'procurement_and_supply_chain.procurement_maturity', chain.procurement_maturity),
        liveItem('Procurement systems', 'procurement_and_supply_chain.procurement_systems', chain.procurement_systems),
      ],
    },
    {
      key: 'technology',
      title: 'Technology Landscape',
      theme: THEMES.technology,
      agent: 'Supply Chain & Procurement',
      items: [
        liveItem('ERP platforms', 'technology_landscape.erp_platforms', tech.erp_platforms),
        liveItem('Procurement platforms', 'technology_landscape.procurement_platforms', tech.procurement_platforms),
        liveItem('Supply chain platforms', 'technology_landscape.supply_chain_platforms', tech.supply_chain_platforms),
        liveItem('Analytics platforms', 'technology_landscape.analytics_platforms', tech.analytics_platforms),
        liveItem('Cloud strategy', 'technology_landscape.cloud_strategy', tech.cloud_strategy),
        liveItem('Digital transformation programs', 'technology_landscape.digital_transformation_programs', tech.digital_transformation_programs),
      ],
    },
    {
      key: 'competitive',
      title: 'Competitive & Vendor Landscape',
      theme: THEMES.competitive,
      agent: 'Market Intelligence',
      items: [
        liveItem('Main competitors', 'competitive_and_vendor_landscape.main_competitors', vendors.main_competitors),
        liveItem('Current service providers', 'competitive_and_vendor_landscape.current_service_providers', vendors.current_service_providers),
        liveItem('Consulting partners', 'competitive_and_vendor_landscape.consulting_partners', vendors.consulting_partners),
        liveItem('Outsourcing partners', 'competitive_and_vendor_landscape.outsourcing_partners', vendors.outsourcing_partners),
        liveItem('Known vendor relationships', 'competitive_and_vendor_landscape.known_vendor_relationships', vendors.known_vendor_relationships),
        liveItem('Potential incumbents', 'competitive_and_vendor_landscape.potential_incumbents', vendors.potential_incumbents),
      ],
    },
    {
      key: 'leadership',
      title: 'Leadership & Strategic Priorities',
      theme: THEMES.leadership,
      agent: 'Market Intelligence',
      items: [
        liveItem('CEO priorities', 'leadership_and_strategic_priorities.ceo_priorities', leaders.ceo_priorities),
        liveItem('CFO priorities', 'leadership_and_strategic_priorities.cfo_priorities', leaders.cfo_priorities),
        liveItem('CPO priorities', 'leadership_and_strategic_priorities.cpo_priorities', leaders.cpo_priorities),
        liveItem('CIO priorities', 'leadership_and_strategic_priorities.cio_priorities', leaders.cio_priorities),
        liveItem('Public transformation statements', 'leadership_and_strategic_priorities.public_transformation_statements', leaders.public_transformation_statements),
      ],
    },
    {
      key: 'opportunities',
      title: 'Potential Opportunity Areas',
      theme: THEMES.opportunities,
      agent: 'Strategic Advisory',
      items: [
        liveItem('Cost reduction', 'potential_opportunity_areas.cost_reduction', opportunities.cost_reduction),
        liveItem('Process improvement', 'potential_opportunity_areas.process_improvement', opportunities.process_improvement),
        liveItem('Managed services', 'potential_opportunity_areas.managed_services', opportunities.managed_services),
        liveItem('Consulting', 'potential_opportunity_areas.consulting', opportunities.consulting),
        liveItem('Software', 'potential_opportunity_areas.software', opportunities.software),
        liveItem('AI enablement', 'potential_opportunity_areas.ai_enablement', opportunities.ai_enablement),
      ],
    },
  ];
}

/**
 * Flatten the cards into a troubleshooting report: what filled, what did not,
 * and which agent owns each gap.
 */
export function diagnoseCompanyIntel(categories) {
  const rows = categories.flatMap((cat) =>
    cat.items.map((item) => ({
      ...item,
      card: cat.title,
      // Path wins over the card's label: one card can span two agents.
      agent: agentForPath(item.path) ?? cat.agent ?? null,
    }))
  );

  const by = (source) => rows.filter((r) => r.source === source);

  // An agent is silent when every mapped box it owns came back absent. Scoped
  // to mapped boxes so an unmapped row cannot mask a working agent, and
  // computed across cards so a two-agent card still reports correctly.
  const owners = [...new Set(rows.map((r) => r.agent).filter(Boolean))];
  const silentAgents = owners.filter((agent) => {
    const owned = rows.filter((r) => r.agent === agent && r.path);
    return owned.length > 0 && owned.every((r) => r.source === 'absent');
  });

  return {
    total: rows.length,
    live: by('live'),
    empty: by('empty'),
    absent: by('absent'),
    unmapped: by('unmapped'),
    silentAgents,
  };
}

/**
 * Top-level payload keys that carry company intel, across all three agents.
 * Exported so the "expected but missing" diagnostic stays in step with what
 * the cards actually read - keeping two copies of this list is how a newly
 * mapped field goes on reporting as missing.
 */
export const INTEL_SECTION_KEYS = [
  // Market Intelligence
  'company_and_business',
  'growth_objectives',
  'stated_strategic_priorities',
  'sustainability_and_esg',
  'leadership_and_strategic_priorities',
  'competitive_and_vendor_landscape',
  // Supply Chain & Procurement
  'technology_landscape',
  'procurement_and_supply_chain',
  // Strategic Advisory
  'potential_opportunity_areas',
  'cost_reduction_overview',
];

/** True when the payload carries at least one intel section worth rendering. */
export function hasCompanyIntel(live) {
  if (!live) return false;
  return INTEL_SECTION_KEYS.some((key) => {
    const section = live[key];
    if (!section) return false;
    return typeof section === 'object' ? Object.keys(section).length > 0 : Boolean(clean(section));
  });
}

/**
 * @param {string} client used only to personalise the sample copy
 * @param {object} [live] flat orchestration output; omit for the demo set
 */
export function buildCompanyIntel(client, live = null) {
  return hasCompanyIntel(live) ? liveCategories(live) : sampleCategories(client);
}
