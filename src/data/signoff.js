// Map the SignOffScreen orchestration's output onto the Solution Sign-Off window.
//
// The agent's real output shape has not been seen yet, so reading is tolerant:
// several likely key names are accepted per section, arrays or objects both
// work, and every section reports whether it came from the run or fell back to
// sample copy. See docs/signoff-agent-schema.md for the shape it asks for.

import { clean } from './companyIntel.js';
import { templatesForHandoff } from './clientTemplates.js';

export const SIGNOFF_SCHEMA_KEYS = ['delivery_model', 'extended.executive_summary', 'staffing', 'milestones', 'commercials'];




export const DEFAULT_APPROVERS = ['BD/Delivery Lead Approval', 'Finance Department Approval', 'Vertical Lead Approval'];

const first = (obj, keys) => {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  return undefined;
};

/** Text for a value that may be a string, number, array or { value, ... }. */
function text(value) {
  if (Array.isArray(value)) return clean(value.map(text).filter(Boolean).join(', '));
  if (value && typeof value === 'object') return text(first(value, ['value', 'amount', 'text', 'label', 'name']));
  return clean(value);
}

/** An array of rows from a section that may be an array or { items/phases/... }. */
function rowsOf(value, nestedKeys) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    const nested = first(value, nestedKeys);
    if (Array.isArray(nested)) return nested;
  }
  return [];
}

function toList(value) {
  if (Array.isArray(value)) return value.map((v) => (typeof v === 'object' ? text(first(v, ['text', 'description', 'risk', 'assumption', 'name', 'role'])) : clean(v))).filter(Boolean);
  const t = clean(value);
  return t ? t.split(/\n+|(?:^|\s)[•·]\s+/).map((x) => x.trim()).filter(Boolean) : [];
}

const ACRONYMS = /\b(gep|roi|fte|ftes|tcv|acv|sla|ebitda|bpo|it|ai|usd)\b/gi;
const humanize = (key) =>
  key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(ACRONYMS, (m) => (m.toLowerCase() === 'ftes' ? 'FTEs' : m.toUpperCase()));

/** Money-looking numbers become "$1.92M"; everything else is left as written. */
function formatAmount(key, value) {
  if (typeof value !== 'number') return text(value);
  if (/percent|pct|_rate$|ratio/i.test(key)) return `${value}%`;
  if (/cost|saving|price|value|fee|revenue|spend|budget|tcv|acv/i.test(key)) {
    const abs = Math.abs(value);
    if (abs >= 1e6) return `$${(value / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
    if (abs >= 1e3) return `$${(value / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return `$${value}`;
  }
  return String(value);
}

/** Commercials as [{ label, value, note }], from a list or a flat/nested object. */
function readCommercials(raw) {
  if (Array.isArray(raw)) {
    return raw
      .map((c) =>
        typeof c === 'object'
          ? {
              label: clean(first(c, ['label', 'name', 'metric', 'item'])),
              value: text(first(c, ['value', 'amount', 'figure'])),
              note: text(first(c, ['note', 'detail', 'percent', 'basis'])) ?? '',
            }
          : { label: clean(c), value: '', note: '' }
      )
      .filter((c) => c.label && c.value);
  }
  if (!raw || typeof raw !== 'object') return [];
  const rows = [];
  for (const [key, value] of Object.entries(raw)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      // One level of nesting: { savings: { amount: 480000, percent: 20 } }
      const amount = first(value, ['value', 'amount', 'total']);
      if (amount !== undefined) {
        rows.push({ label: humanize(key), value: formatAmount(key, amount), note: text(first(value, ['note', 'percent', 'basis'])) ?? '' });
      } else {
        for (const [k, v] of Object.entries(value)) {
          const formatted = formatAmount(k, v);
          if (formatted) rows.push({ label: `${humanize(key)} · ${humanize(k)}`, value: formatted, note: '' });
        }
      }
      continue;
    }
    const formatted = formatAmount(key, value);
    if (formatted) rows.push({ label: humanize(key), value: formatted, note: '' });
  }
  return rows;
}

const MODELS = ['Managed Services', 'Consulting', 'Hybrid'];
function normaliseModel(value) {
  const t = text(value && typeof value === 'object' ? first(value, ['classification', 'model', 'delivery_model']) : value);
  if (!t) return null;
  return (
    MODELS.find((m) => m.toLowerCase() === t.toLowerCase()) ??
    (/hybrid|blend/i.test(t) ? 'Hybrid' : /managed|bpo|outsourc|msp/i.test(t) ? 'Managed Services' : /consult|advisory/i.test(t) ? 'Consulting' : t)
  );
}

/**
 * The UI-ready package when the run has one (`solution_package`), else the raw
 * output. The orchestration duplicates staffing, milestones and commercials at
 * the top level, but the package is its final, revised version.
 */
export function packageOf(output) {
  const pkg = output?.solution_package;
  return pkg && typeof pkg === 'object' ? pkg : output ?? {};
}

/** `solution_package.extended`: the detail behind the headline package. */
export function extendedOf(output) {
  const ext = packageOf(output)?.extended;
  return ext && typeof ext === 'object' ? ext : output ?? {};
}

const objRows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/**
 * Build the Sign-Off window from a run's output.
 *
 * @param {object|null} output   structured data from the Sign-Off orchestration
 * @param {string} [strategyModel] delivery model the Strategy window settled on
 */
/** A saved view from before sample figures were removed: empty those sections. */
export function withoutSamples(view) {
  if (!view?.sources) return view;
  const s = view.sources;
  return {
    ...view,
    staffing: s.staffing === 'sample' ? [] : view.staffing,
    milestones: s.milestones === 'sample' ? [] : view.milestones,
    commercials: s.commercials === 'sample' ? [] : view.commercials,
  };
}

export function buildSignoffView(output, strategyModel) {
  const sources = {};
  const pkg = packageOf(output);
  const ext = extendedOf(output);

  // The agent's own wording ("Consulting (Procurement Transformation & ...)")
  // is kept; it says more than the three-way classification.
  const modelRaw = first(pkg, ['delivery_model', 'proposed_delivery_model', 'delivery_model_assessment']) ??
    first(ext, ['delivery_model_classification']);
  const modelText = modelRaw && typeof modelRaw === 'object' ? normaliseModel(modelRaw) : text(modelRaw);
  sources.deliveryModel = modelText ? 'live' : strategyModel ? 'strategy' : 'sample';
  const deliveryModel = modelText ?? strategyModel ?? 'Managed Services';

  const summary =
    text(first(ext, ['executive_summary'])) ??
    text(output?.approval_package?.executive_summary) ??
    text(first(pkg, ['solution_summary', 'solution_overview', 'executive_summary', 'summary']));
  sources.summary = summary ? 'live' : 'sample';

  const staffRaw = first(pkg, ['staffing', 'resource_structure', 'proposed_resource_structure', 'staffing_model', 'resource_plan', 'team_structure']);
  const staffing = rowsOf(staffRaw, ['tiers', 'resources', 'roles', 'locations', 'teams'])
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      tier: text(first(r, ['tier', 'shore', 'delivery_location_type', 'location_type', 'name'])) ?? '',
      location: text(first(r, ['location', 'country', 'site', 'city'])) ?? '',
      fte: text(first(r, ['fte', 'ftes', 'headcount', 'count', 'fte_count'])) ?? '',
      roles: text(first(r, ['roles', 'role', 'key_roles', 'positions'])) ?? '',
      roleDetail: objRows(first(r, ['role_detail', 'role_breakdown'])).map((d) => ({
        role: text(d.role) ?? '',
        fte: text(d.fte) ?? '',
        responsibilities: text(first(d, ['responsibilities', 'description'])) ?? '',
      })),
    }))
    .filter((r) => r.tier || r.location || r.roles);
  sources.staffing = staffing.length ? 'live' : 'sample';

  const planRaw = first(pkg, ['milestones', 'implementation_plan', 'transition_plan', 'implementation_timeline', 'timeline']);
  const milestones = rowsOf(planRaw, ['milestones', 'phases', 'steps', 'stages'])
    .map((m) =>
      typeof m === 'string'
        ? { when: '', label: clean(m) }
        : {
            when: text(first(m, ['days', 'timeframe', 'period', 'duration', 'timing', 'when', 'window', 'dates'])) ?? '',
            label: text(first(m, ['label', 'milestone', 'title', 'name', 'description', 'phase'])) ?? '',
            activities: toList(first(m, ['key_activities', 'activities'])),
            exitCriteria: toList(first(m, ['exit_criteria', 'exit'])),
            dependencies: toList(first(m, ['client_dependencies', 'dependencies'])),
          }
    )
    .filter((m) => m.label);
  sources.milestones = milestones.length ? 'live' : 'sample';

  const commercials = readCommercials(first(pkg, ['commercials', 'cost_takeout', 'roi_model', 'commercial_model', 'financials', 'pricing']));
  sources.commercials = commercials.length ? 'live' : 'sample';

  const assumptions = toList(first(ext, ['assumptions', 'key_assumptions', 'commercial_assumptions']));
  const risks = toList(first(ext, ['risks', 'key_risks', 'delivery_risks', 'open_risks', 'risk_register']));
  const dependencies = toList(first(ext, ['client_dependencies', 'dependencies']));
  const questions = toList(first(ext, ['clarification_questions', 'open_questions']));
  sources.assumptions = assumptions.length ? 'live' : 'sample';
  sources.risks = risks.length ? 'live' : 'sample';
  sources.dependencies = dependencies.length ? 'live' : 'sample';
  sources.questions = questions.length ? 'live' : 'sample';

  // Approvals are the team's to record. The agent may name who must approve,
  // and brief each approver; it never gets to mark anything approved.
  const briefs = objRows(output?.approval_package?.approvers);
  const approvalRows = Array.isArray(pkg.approvals) ? pkg.approvals : first(pkg, ['required_approvals', 'approvers']) ?? first(output, ['required_approvals', 'approvers']);
  const approvers = (Array.isArray(approvalRows) ? approvalRows : [])
    .map((a) => (typeof a === 'string' ? { role: clean(a) } : { role: text(first(a, ['role', 'name', 'approver'])), brief: a.brief }))
    .filter((a) => a.role)
    .map((a) => ({ ...a, brief: a.brief ?? briefs.find((b) => b.role === a.role) ?? null }));
  const approvals = (approvers.length ? approvers : DEFAULT_APPROVERS.map((role) => ({ role, brief: null }))).map((a) => ({
    role: a.role,
    brief: readBrief(a.brief),
    status: 'pending',
    by: '',
    at: null,
  }));

  return {
    deliveryModel,
    summary: summary ?? '',
    staffing,
    milestones,
    commercials,
    assumptions,
    risks,
    dependencies,
    questions,
    approvals,
    sources,
  };
}

/** One approver's brief: what to look at, the numbers, concerns, open questions. */
function readBrief(brief) {
  if (!brief || typeof brief !== 'object') return null;
  const out = {
    focusAreas: toList(brief.focus_areas),
    keyNumbers: objRows(brief.key_numbers)
      .map((n) => ({ label: text(n.label), value: text(n.value) }))
      .filter((n) => n.label && n.value),
    concerns: toList(brief.concerns),
    questions: toList(first(brief, ['questions_to_resolve', 'questions'])),
  };
  return out.focusAreas.length || out.keyNumbers.length || out.concerns.length || out.questions.length ? out : null;
}

/**
 * Read-only detail behind the package: readiness, pricing, ROI workings, SLAs,
 * governance, risk register, compliance, scope and benchmark sources. Each
 * part is null or empty when the run did not include it.
 */
/**
 * The detail as the team left it: when the levers moved the numbers, the ROI
 * workings show the adjusted model instead of the agent's.
 */
export function signoffDetailFor(view, output) {
  const roi = view?.levers?.roi;
  if (!output || !roi) return readSignoffDetail(output);
  const pkg = packageOf(output);
  return readSignoffDetail({ ...output, solution_package: { ...pkg, extended: { ...extendedOf(output), roi_model: roi } } });
}

export function readSignoffDetail(output) {
  if (!output) return null;
  const ext = extendedOf(output);
  const ap = output.approval_package ?? {};

  const readinessRaw = ext.readiness ?? null;
  const readiness = {
    recommendation: text(readinessRaw?.recommendation ?? ap.recommendation),
    rationale: text(readinessRaw?.rationale ?? ap.readiness_rationale),
    conditions: toList(readinessRaw?.conditions ?? ap.conditions),
    blocking: toList(readinessRaw?.blocking_issues),
    warnings: toList(readinessRaw?.warnings),
  };

  const pricingRaw = ext.pricing ?? output.commercial_inputs ?? null;
  const pricing = pricingRaw
    ? {
        model: text(first(pricingRaw, ['model', 'pricing_model'])),
        rationale: text(first(pricingRaw, ['rationale', 'pricing_rationale'])),
        assumptions: toList(first(pricingRaw, ['assumptions', 'commercial_assumptions'])),
      }
    : null;

  const roi = ext.roi_model ?? output.roi_model ?? null;
  const roiRows = roi
    ? [
        ['Current run-rate (annual)', roi.current_run_rate_annual, 'cost', roi.current_run_rate_basis],
        ['GEP labour cost (annual)', roi.labor_cost_annual, 'cost'],
        ['GEP overhead', roi.gep_overhead_pct, 'pct'],
        ['Rate adjustment (all-in rates)', roi.rate_adjustment_pct, 'pct'],
        ['Technology cost (annual)', roi.technology_annual_cost, 'cost'],
        ['GEP run-rate (annual)', roi.gep_run_rate_annual, 'cost'],
        ['Annual savings', roi.annual_savings, 'cost'],
        ['Savings', roi.savings_pct, 'pct'],
        ['One-time transition cost', roi.one_time_transition_cost, 'cost'],
        ['Transition months', roi.transition_months, 'num'],
        ['Steady-state months (of 18)', roi.steady_state_months_in_18, 'num'],
        ['Net 18-month takeout', roi.net_18_month_takeout, 'cost'],
        ['Payback', roi.payback_months, 'months'],
      ]
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([label, v, kind, basis]) => ({
          label,
          value:
            kind === 'cost' ? formatAmount('cost', v) : kind === 'pct' ? `${v}%` : kind === 'months' ? `${v} months` : String(v),
          basis: text(basis),
        }))
    : [];
  const roiDetail = roi
    ? {
        rows: roiRows,
        derivation: text(roi.current_run_rate_derivation),
        method: text(roi.method),
        transitionItems: objRows(roi.transition_cost_items).map((i) => ({ item: text(i.item), amount: formatAmount('cost', i.amount) })),
      }
    : null;

  const table = (rows, cols) =>
    objRows(rows).map((r) => Object.fromEntries(cols.map((c) => [c, text(r[c]) ?? ''])));

  const baselineRaw = ext.current_state_baseline ?? output.solution_scope?.current_state_baseline;
  const benchmarksRaw = ext.benchmark_sources ?? output.benchmarks;

  return {
    readiness: readiness.recommendation || readiness.conditions.length ? readiness : null,
    pricing: pricing && (pricing.model || pricing.rationale) ? pricing : null,
    roi: roiDetail,
    sla: table(ext.sla_kpis, ['kpi', 'target', 'measurement', 'frequency', 'service_credit']),
    governance: table(ext.governance, ['forum', 'cadence', 'attendees', 'purpose']),
    riskRegister: table(ext.risk_register, ['risk', 'category', 'likelihood', 'impact', 'mitigation', 'owner']),
    compliance: table(ext.compliance_matrix, ['requirement', 'coverage', 'how_met']),
    towers: objRows(ext.service_towers ?? output.solution_scope?.service_towers).map((t) => ({
      tower: text(t.tower) ?? '',
      activities: toList(t.in_scope_activities),
      currentState: text(t.current_state) ?? '',
      approach: text(t.gep_delivery_approach) ?? '',
      volumeDrivers: text(t.volume_drivers) ?? '',
    })),
    coverage: toList(ext.coverage_requirements ?? output.solution_scope?.coverage_requirements),
    baseline: baselineRaw
      ? {
          fte: text(baselineRaw.current_fte),
          fteBasis: text(baselineRaw.current_fte_basis),
          locations: text(baselineRaw.current_locations),
          provider: text(baselineRaw.current_provider),
          runRate: baselineRaw.current_run_rate_annual ? formatAmount('cost', baselineRaw.current_run_rate_annual) : null,
          runRateBasis: text(baselineRaw.current_run_rate_basis),
          volumes: toList(baselineRaw.known_volumes),
        }
      : null,
    transition: ext.transition_detail
      ? {
          days: text(ext.transition_detail.total_transition_days),
          knowledgeTransfer: text(ext.transition_detail.knowledge_transfer_approach),
          hypercare: text(ext.transition_detail.hypercare),
        }
      : null,
    resource: ext.resource_detail
      ? {
          coveragePlan: text(ext.resource_detail.coverage_plan),
          productivity: toList(ext.resource_detail.productivity_assumptions),
          rampPlan: text(ext.resource_detail.ramp_plan),
          rationale: text(ext.resource_detail.rationale),
        }
      : null,
    rates: objRows(benchmarksRaw?.rates).map((r) => ({
      tier: text(r.tier) ?? '',
      location: text(r.location) ?? '',
      role: text(r.role_type) ?? '',
      cost: formatAmount('cost', r.loaded_annual_cost_usd),
      source: text(r.source_name) ?? '',
      url: text(r.source_url),
      note: text(r.note) ?? '',
    })),
  };
}

/** Expected sections the run did not fill. */
export function missingSignoffKeys(output) {
  if (!output) return SIGNOFF_SCHEMA_KEYS;
  const s = buildSignoffView(output).sources;
  const missing = [];
  if (s.deliveryModel !== 'live') missing.push('delivery_model');
  if (s.summary === 'sample') missing.push('extended.executive_summary');
  if (s.staffing === 'sample') missing.push('staffing');
  if (s.milestones === 'sample') missing.push('milestones');
  if (s.commercials === 'sample') missing.push('commercials');
  return missing;
}

/** The lever settings in plain terms, for the next agent and the run export. */
export function leverSummary(levers) {
  const s = levers?.settings;
  if (!s) return null;
  const r1 = (n) => (n === null || n === undefined ? null : Math.round(Number(n) * 10) / 10);
  return {
    shore_mix_pct: Object.fromEntries(Object.entries(s.mix).map(([k, v]) => [k, r1(v)])),
    automation_pct: r1(s.automation),
    coverage_uplift_pct: r1(s.coverage),
    span_of_control: r1(s.span),
    loaded_cost_per_fte: s.rates,
    rate_sources: s.rateSources ?? null,
    rates_all_in: true,
    rate_adjustment_pct: r1(s.rateAdjust ?? 0),
    rate_range_position_pct: s.rateRanges ? r1(s.ratePosition ?? 50) : null,
    rate_ranges: s.rateRanges ?? null,
    current_run_rate_annual: s.currentRunRate,
    transition_months: r1(s.transitionMonths),
    sizing_basis: s.sizing === 'volumes' ? 'client_volumes' : 'agent_baseline',
    rate_card_file: levers.rateCard?.fileName ?? null,
  };
}

/** Sum of FTE column, when every row is a number. */
export function totalFte(staffing) {
  const nums = staffing.map((s) => Number(String(s.fte).replace(/[^\d.]/g, '')));
  return nums.every((n) => Number.isFinite(n)) ? Math.round(nums.reduce((a, b) => a + b, 0) * 10) / 10 : null;
}

/**
 * The Sign-Off window as the team left it, for the Storyboard step. Team
 * edits and recorded approvals override the agent's numbers: the
 * storyboard_brief's approved_facts were written before any edits, so the
 * edited sections are listed for the next agent to prefer.
 *
 * @param {object} view    the Sign-Off window's (possibly edited) view
 * @param {object} output  the Sign-Off agent's raw output
 */
export function signoffForHandoff(view, output) {
  const pkg = packageOf(output);
  const ext = extendedOf(output);
  const real = (s) => s && s !== 'sample';

  const approved = {
    delivery_model: view.deliveryModel,
    solution_summary: view.summary || null,
    ...(real(view.sources.staffing)
      ? {
          staffing: view.staffing.map(({ tier, location, fte, roles }) => ({ tier, location, fte, roles })),
          total_fte: totalFte(view.staffing),
        }
      : {}),
    ...(real(view.sources.milestones) ? { milestones: view.milestones.map(({ when, label }) => ({ days: when, label })) } : {}),
    ...(real(view.sources.commercials) ? { commercials: view.commercials.map(({ label, value, note }) => ({ label, value, note })) } : {}),
    assumptions: view.assumptions,
    client_dependencies: view.dependencies ?? [],
    approvals: view.approvals.map(({ role, status, by, at }) => ({ role, status, approved_by: by || null, decided_at: at })),
  };
  // Staffing sized per service line, and the client's SLA and transition rows
  // as answered. Line pricing is left out on purpose: dollar figures go in the
  // client pricing workbook, not the storyboard or deck.
  const { client_pricing_lines: _pricing, ...templates } = templatesForHandoff(view.templates);
  Object.assign(approved, templates);
  // Figures recalculated by the team's levers replace the agent's ROI model.
  if (view.levers?.roi) {
    approved.roi_model = view.levers.roi;
    approved.lever_settings = leverSummary(view.levers);
  }
  if (ext.readiness) approved.readiness = ext.readiness;
  if (ext.sla_kpis) approved.sla_kpis = ext.sla_kpis;
  if (ext.governance) approved.governance = ext.governance;
  if (ext.risk_register) approved.risk_register = ext.risk_register;

  const editedSections = Object.entries(view.sources)
    .filter(([, s]) => s === 'edited' || s === 'adjusted')
    .map(([k]) => k);

  const storyboardBrief = pkg.storyboard_brief ?? output?.storyboard_brief ?? null;

  // The Sign-Off orchestration's own output shape, with the team's edits and
  // approvals written back into it. The Storyboard orchestration reads this
  // shape; on the first real run it did not recognise approved_solution alone
  // and reported signoff_status "Missing".
  const solutionPackage = output
    ? {
        ...pkg,
        delivery_model: view.deliveryModel,
        ...(real(view.sources.staffing)
          ? {
              staffing: view.staffing.map((s) => ({
                tier: s.tier,
                location: s.location,
                fte: s.fte,
                roles: s.roles,
                role_detail: (s.roleDetail ?? []).map((d) => ({ role: d.role, fte: d.fte, responsibilities: d.responsibilities })),
              })),
              total_fte: totalFte(view.staffing),
            }
          : {}),
        ...(real(view.sources.milestones)
          ? {
              milestones: view.milestones.map((m) => ({
                days: m.when,
                label: m.label,
                key_activities: m.activities ?? [],
                exit_criteria: m.exitCriteria ?? [],
                client_dependencies: m.dependencies ?? [],
              })),
            }
          : {}),
        ...(real(view.sources.commercials)
          ? { commercials: view.commercials.map(({ label, value, note }) => ({ label, value, ...(note ? { note } : {}) })) }
          : {}),
        approvals: view.approvals.map((a) => ({
          role: a.role,
          status: a.status,
          approved_by: a.by || null,
          decided_at: a.at,
        })),
        extended: {
          ...ext,
          executive_summary: view.summary || ext.executive_summary,
          assumptions: view.assumptions,
          client_dependencies: view.dependencies ?? ext.client_dependencies,
          clarification_questions: view.questions ?? ext.clarification_questions,
          ...(view.levers?.roi ? { roi_model: view.levers.roi } : {}),
        },
        ...(view.levers?.roi ? { team_levers: leverSummary(view.levers) } : {}),
        ...templates,
        storyboard_brief: storyboardBrief,
        team_edited_sections: editedSections,
      }
    : null;

  return {
    approvedSolution: approved,
    solutionPackage,
    storyboardBrief,
    slideDataPack: ext.slide_data_pack ?? null,
    editedSections,
  };
}
