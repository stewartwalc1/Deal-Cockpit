// Commercial levers for the Sign-Off window.
//
// The Sign-Off agent quotes one answer. The levers let the team refine it:
// shore mix, throughput (automation, coverage and client volumes), span of
// control, all-in cost per FTE by shore (with a rate adjustment or a position
// in the rate card's range) and the transition length.
// Sections A (staffing), B (timeline) and C (commercials) are recalculated
// from them, using the agent's own ROI method (roi_model.method):
//
//   steady-state FTE = delivery FTE x (1 - automation %) + leadership FTE
//   GEP run-rate     = sum(FTE x all-in cost per FTE by shore) x (1 + rate adjustment %) + technology
//
// GEP rate cards are all-in, so there is no separate overhead: the agent's
// overhead % is folded into its starting rates, which keeps its quote exact.
//   18-month takeout = monthly savings x (18 - transition months) - transition cost
//
// Every lever starts at the agent's figure, so an untouched panel reproduces
// the agent's quote exactly. Adjusted figures are what goes forward.

import { buildSignoffView, extendedOf, packageOf } from './signoff.js';
import { sizedTotal } from './clientTemplates.js';

export const SHORES = ['onshore', 'nearshore', 'offshore'];
export const SHORE_LABEL = { onshore: 'Onshore', nearshore: 'Nearshore', offshore: 'Offshore' };

/** Editable starting rates (loaded annual cost per FTE, USD) when the run has no rate card. */
export const DEFAULT_RATES = { onshore: 84000, nearshore: 48000, offshore: 21000 };

const NEARSHORE = /near\s*-?shore|costa rica|mexico|colombia|brazil|argentina|chile|guatemala|poland|romania|hungary|czech|portugal|bulgaria|jamaica/i;
const OFFSHORE = /off\s*-?shore|india|philippines|manila|hyderabad|bangalore|bengaluru|pune|chennai|mumbai|noida|gurgaon|malaysia|vietnam|sri lanka|egypt|china/i;
const ONSHORE = /on\s*-?shore|\bus\b|usa|united states|client site|canada|\buk\b|united kingdom|germany|france|onsite|on-site|local/i;

/** Which shore a tier, location or rate-card row belongs to. */
export function shoreOf(...texts) {
  const t = texts.filter(Boolean).join(' ');
  // The tier name wins over the location ("Onshore (US)").
  if (/near\s*-?shore/i.test(t)) return 'nearshore';
  if (/off\s*-?shore/i.test(t)) return 'offshore';
  if (/on\s*-?shore/i.test(t)) return 'onshore';
  if (NEARSHORE.test(t)) return 'nearshore';
  if (OFFSHORE.test(t)) return 'offshore';
  if (ONSHORE.test(t)) return 'onshore';
  return null;
}

const num = (v) => {
  const n = Number(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const round1 = (n) => Math.round(n * 10) / 10;
const isLead = (d) => /lead|manag|head|director|supervis/i.test(`${d.role_type ?? ''}`) || /^leadership$/i.test(d.roleType ?? '');

/** Loaded annual cost as "$1.33M" / "$430K". */
export function money(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return `${sign}$${Math.round(a)}`;
}

/**
 * What the agent quoted, split by shore into delivery and leadership FTE,
 * with its rates and ROI inputs. Null when the run has no staffing.
 */
export function buildLeverBase(output) {
  if (!output) return null;
  const agent = buildSignoffView(output);
  if (!agent.staffing.length) return null;
  const pkg = packageOf(output);
  const roi = extendedOf(output).roi_model ?? output.roi_model ?? {};
  const rawTiers = Array.isArray(pkg.staffing) ? pkg.staffing : [];

  const shores = Object.fromEntries(SHORES.map((s) => [s, { delivery: 0, lead: 0, tiers: [] }]));
  agent.staffing.forEach((tier, i) => {
    const shore = shoreOf(tier.tier, tier.location) ?? 'offshore';
    const detail = rawTiers[i]?.role_detail ?? rawTiers[i]?.role_breakdown ?? [];
    let lead = 0;
    let delivery = 0;
    if (Array.isArray(detail) && detail.length && detail.some((d) => d.role_type)) {
      for (const d of detail) (isLead(d) ? (lead += num(d.fte)) : (delivery += num(d.fte)));
    } else {
      delivery = num(tier.fte);
    }
    shores[shore].delivery += delivery;
    shores[shore].lead += lead;
    shores[shore].tiers.push(i);
  });

  const deliveryTotal = SHORES.reduce((n, s) => n + shores[s].delivery, 0);
  const leadTotal = SHORES.reduce((n, s) => n + shores[s].lead, 0);

  // Rates: the run's rate card, else editable defaults.
  const rates = { ...DEFAULT_RATES };
  const rateSource = {};
  for (const r of Array.isArray(roi.rate_card) ? roi.rate_card : []) {
    const shore = shoreOf(r.tier, r.location);
    const rate = num(r.loaded_annual_cost_per_fte ?? r.annual_cost ?? r.rate);
    if (shore && rate > 0) {
      rates[shore] = rate;
      rateSource[shore] = r.source ?? 'Sign-Off agent';
    }
  }

  return {
    agent, // the agent's view: staffing, milestones and commercials as quoted
    shores,
    deliveryTotal,
    leadTotal,
    span: leadTotal > 0 ? deliveryTotal / leadTotal : null,
    automation: num(roi.productivity_pct_applied),
    overhead: roi.gep_overhead_pct !== undefined ? num(roi.gep_overhead_pct) : 20,
    technology: num(roi.technology_annual_cost),
    currentRunRate: roi.current_run_rate_annual ? num(roi.current_run_rate_annual) : null,
    currentRunRateBasis: roi.current_run_rate_basis ?? null,
    transitionCost: roi.one_time_transition_cost !== undefined ? num(roi.one_time_transition_cost) : null,
    transitionMonths: roi.transition_months ? num(roi.transition_months) : null,
    rates,
    rateSource,
    roi,
  };
}

/** The agent's rates with its overhead folded in: all-in cost per FTE. */
export const allInRates = (base) =>
  Object.fromEntries(SHORES.map((s) => [s, Math.round(base.rates[s] * (1 + (base.overhead || 0) / 100))]));

/** Settings saved before rates were all-in (they had a separate overhead). */
export function normalizeSettings(base, s) {
  if (!s || s.allIn) return s;
  const o = s.overhead !== undefined ? Number(s.overhead) || 0 : base.overhead || 0;
  const { overhead: _o, ...rest } = s;
  return {
    ...rest,
    rates: Object.fromEntries(SHORES.map((sh) => [sh, Math.round((Number(s.rates?.[sh]) || 0) * (1 + o / 100))])),
    rateAdjust: 0,
    allIn: true,
  };
}

/** Rates at a position (0 = low, 100 = high) in the rate card's ranges. */
export function ratesAt(ranges, position, rates) {
  const out = { ...rates };
  for (const [s, r] of Object.entries(ranges ?? {})) {
    if (r && Number.isFinite(r.low) && Number.isFinite(r.high)) out[s] = Math.round(r.low + ((r.high - r.low) * position) / 100);
  }
  return out;
}

/** Lever settings that reproduce the agent's quote. */
export function defaultSettings(base) {
  const total = base.deliveryTotal || 1;
  return {
    mix: Object.fromEntries(SHORES.map((s) => [s, (base.shores[s].delivery / total) * 100])),
    automation: base.automation,
    coverage: 0,
    span: base.span,
    rates: allInRates(base),
    rateAdjust: 0,
    allIn: true,
    currentRunRate: base.currentRunRate,
    transitionMonths: base.transitionMonths ?? 4,
    sizing: 'agent',
  };
}

/** Move one shore's share; the other two absorb the change in proportion. */
export function setShare(mix, shore, value) {
  const v = Math.max(0, Math.min(100, value));
  const others = SHORES.filter((s) => s !== shore);
  const rest = others.reduce((n, s) => n + mix[s], 0);
  const left = 100 - v;
  return {
    ...Object.fromEntries(others.map((s) => [s, rest > 0 ? (mix[s] / rest) * left : left / others.length])),
    [shore]: v,
  };
}

/**
 * Recalculate the package from the levers.
 * @param {object} base      buildLeverBase(output)
 * @param {object} s         lever settings
 * @param {object} [sizing]  the A2 volume sizing (used when s.sizing === 'volumes')
 */
export function computeLevers(base, s, sizing) {
  const a0 = base.automation / 100;
  const a = (Number(s.automation) || 0) / 100;
  const cover = 1 + (Number(s.coverage) || 0) / 100;
  const volumes = s.sizing === 'volumes' ? sizedTotal(sizing) : null;

  // Delivery FTE after automation and coverage.
  const delivery = volumes
    ? volumes * (1 - a) * cover
    : base.deliveryTotal * ((1 - a) / (1 - a0 || 1)) * cover;

  const spanFactor = base.span && s.span ? base.span / s.span : 1;
  const growth = base.deliveryTotal ? delivery / base.deliveryTotal : 1;

  const byShore = {};
  for (const shore of SHORES) {
    const b = base.shores[shore];
    const del = (delivery * (s.mix[shore] ?? 0)) / 100;
    // Leaders follow span of control: the site's own ratio, never looser than
    // the deal-wide one, and at least one lead (or the agent's part-time lead)
    // while the site has a team.
    let lead;
    if (b.delivery > 0 && b.lead > 0) {
      const siteSpan = Math.max(b.delivery / b.lead, base.span ?? 0) / spanFactor;
      lead = del > 0 ? Math.max(Math.min(b.lead, 1), del / siteSpan) : 0;
    } else if (b.delivery > 0) lead = 0; // the agent gave this site no leaders
    else if (b.lead > 0) lead = b.lead * growth * spanFactor; // oversight with no delivery team (e.g. onshore lead)
    else lead = s.span && del > 0 ? Math.max(1, del / s.span) : 0; // a shore the agent did not use
    const fte = round1(del + lead);
    byShore[shore] = { delivery: del, lead, fte, rate: Number(s.rates[shore]) || 0 };
  }

  const steadyFte = round1(SHORES.reduce((n, sh) => n + byShore[sh].fte, 0));
  const labor = SHORES.reduce((n, sh) => n + byShore[sh].fte * byShore[sh].rate, 0);
  const runRate = labor * (1 + (Number(s.rateAdjust) || 0) / 100) + base.technology;
  const current = s.currentRunRate ? Number(s.currentRunRate) : null;
  const savings = current !== null ? current - runRate : null;
  const savingsPct = current ? (savings / current) * 100 : null;
  const months = Number(s.transitionMonths) || 0;
  const transitionCost =
    base.transitionCost === null ? null : base.transitionMonths ? base.transitionCost * (months / base.transitionMonths) : base.transitionCost;
  const steadyMonths = Math.max(0, 18 - months);
  const takeout = savings !== null ? (savings / 12) * steadyMonths - (transitionCost ?? 0) : null;
  const payback = savings > 0 ? months + (transitionCost ?? 0) / (savings / 12) : null;

  return {
    byShore,
    delivery,
    steadyFte,
    labor,
    runRate,
    current,
    savings,
    savingsPct,
    months,
    transitionCost,
    steadyMonths,
    takeout,
    payback,
    volumes,
  };
}

/** Did the team move anything from the agent's figures? */
export function isAdjusted(base, s) {
  const d = defaultSettings(base);
  const same = (x, y) => Math.abs((Number(x) || 0) - (Number(y) || 0)) < 0.05;
  return !(
    SHORES.every((sh) => same(d.mix[sh], s.mix[sh]) && same(d.rates[sh], s.rates[sh])) &&
    same(d.automation, s.automation) &&
    same(d.coverage, s.coverage) &&
    same(d.span, s.span) &&
    same(d.rateAdjust, s.rateAdjust) &&
    same(d.currentRunRate, s.currentRunRate) &&
    same(d.transitionMonths, s.transitionMonths) &&
    d.sizing === s.sizing
  );
}

/** Scale "Day 1-30" / "Weeks 5-9" / "Month 2" timeframes to a new transition length. */
function scaleWhen(when, factor) {
  if (!when || factor === 1 || !/day|week|month/i.test(when)) return when;
  return when.replace(/\d+(\.\d+)?/g, (n) => String(Math.max(1, Math.round(Number(n) * factor))));
}

/** Section A rows from the recalculated FTE per shore. */
function staffingFrom(base, r) {
  const rows = base.agent.staffing.map((t) => ({ ...t, roleDetail: (t.roleDetail ?? []).map((d) => ({ ...d })) }));
  for (const shore of SHORES) {
    const b = base.shores[shore];
    const x = r.byShore[shore];
    if (!b.tiers.length) {
      if (x.fte > 0) {
        rows.push({
          tier: SHORE_LABEL[shore],
          location: 'Location to be confirmed',
          fte: String(x.fte),
          roles: 'Delivery analysts (added by shore-mix adjustment)',
          roleDetail: [],
        });
      }
      continue;
    }
    // Spread the shore's FTE across its tiers in the agent's proportions.
    const agentFte = b.tiers.reduce((n, i) => n + num(base.agent.staffing[i].fte), 0) || 1;
    const leadRatio = b.lead ? x.lead / b.lead : 0;
    const delRatio = b.delivery ? x.delivery / b.delivery : 0;
    for (const i of b.tiers) {
      const share = num(base.agent.staffing[i].fte) / agentFte;
      rows[i].fte = String(round1(x.fte * share));
      rows[i].roleDetail = rows[i].roleDetail.map((d) => {
        const lead = /lead|manag|head|director|supervis/i.test(d.role);
        return { ...d, fte: d.fte === '' ? '' : String(round1(num(d.fte) * (lead ? leadRatio : delRatio))) };
      });
    }
  }
  return rows;
}

/** Section C figures, keeping the agent's labels where it gave them. */
function commercialsFrom(base, r) {
  const figures = [
    [/current|baseline|today/i, 'Current Client Run-rate Cost', money(r.current), ''],
    [/gep.*run|target.*run|run.?rate.*gep|proposed/i, 'GEP Target Run-rate Cost', money(r.runRate), ''],
    [/saving/i, 'Committed EBITDA Cost Savings', money(r.savings), r.savingsPct !== null ? `${Math.round(r.savingsPct)}%` : ''],
    [/transition|one.?time/i, 'One-Time Transition Cost', money(r.transitionCost), ''],
    [/18|takeout|net/i, 'Net 18-Month Cost Takeout', money(r.takeout), ''],
  ];
  const used = new Set();
  const rows = base.agent.commercials.map((c) => {
    const hit = figures.findIndex(([re], k) => !used.has(k) && re.test(c.label));
    if (hit < 0) return c;
    used.add(hit);
    const [, , value, note] = figures[hit];
    return { ...c, value, note: note || (hit === 2 ? '' : c.note) };
  });
  figures.forEach(([, label, value, note], k) => {
    if (!used.has(k) && value !== '—') rows.push({ label, value, note });
  });
  return rows;
}

/** The agent's roi_model with the adjusted figures, for hand-off and the workbook. */
export function adjustedRoi(base, s, r) {
  return {
    ...base.roi,
    current_run_rate_annual: r.current,
    productivity_pct_applied: Number(s.automation) || 0,
    coverage_uplift_pct: Number(s.coverage) || 0,
    steady_state_fte: r.steadyFte,
    labor_cost_annual: Math.round(r.labor),
    // Rates are all-in (GEP rate cards include overhead); the adjustment is the team's range move.
    gep_overhead_pct: null,
    rates_all_in: true,
    rate_adjustment_pct: Number(s.rateAdjust) || 0,
    rate_range_position_pct: s.rateRanges ? Number(s.ratePosition ?? 50) : null,
    gep_run_rate_annual: Math.round(r.runRate),
    annual_savings: r.savings === null ? null : Math.round(r.savings),
    savings_pct: r.savingsPct === null ? null : round1(r.savingsPct),
    one_time_transition_cost: r.transitionCost === null ? null : Math.round(r.transitionCost),
    transition_months: r.months,
    steady_state_months_in_18: r.steadyMonths,
    net_18_month_takeout: r.takeout === null ? null : Math.round(r.takeout),
    payback_months: r.payback === null ? null : round1(r.payback),
    rate_card: SHORES.map((sh) => ({
      tier: SHORE_LABEL[sh],
      loaded_annual_cost_per_fte: Number(s.rates[sh]) || 0,
      all_in: true,
      ...(s.rateRanges?.[sh] ? { range_low: s.rateRanges[sh].low, range_high: s.rateRanges[sh].high } : {}),
      source: s.rateSources?.[sh] ?? base.rateSource[sh] ?? 'Team default',
    })),
    shore_mix_pct: Object.fromEntries(SHORES.map((sh) => [sh, round1(s.mix[sh])])),
    fte_by_shore: Object.fromEntries(SHORES.map((sh) => [sh, r.byShore[sh].fte])),
    adjusted_by_team: true,
  };
}

/**
 * The Sign-Off view with A, B and C recalculated from the levers.
 * With the levers back at the agent's figures, the agent's quote is restored.
 */
export function applyLevers(view, base, rawSettings) {
  const settings = normalizeSettings(base, rawSettings);
  const adjusted = isAdjusted(base, settings);
  const r = computeLevers(base, settings, view.templates?.sizing);
  const factor = base.transitionMonths && settings.transitionMonths ? settings.transitionMonths / base.transitionMonths : 1;
  const was = view.levers?.adjusted ? 'adjusted' : null;
  const tag = (key) => (adjusted ? 'adjusted' : view.sources[key] === was ? base.agent.sources[key] : base.agent.sources[key]);

  // A change to the numbers after an approval sends that approval back.
  const changed = JSON.stringify(view.levers?.settings ?? null) !== JSON.stringify(settings);
  const approvals = changed
    ? view.approvals.map((a) => (a.status === 'approved' ? { ...a, status: 'pending', by: '', at: null, reopened: true } : a))
    : view.approvals;

  return {
    ...view,
    staffing: adjusted ? staffingFrom(base, r) : base.agent.staffing,
    milestones: adjusted ? base.agent.milestones.map((m) => ({ ...m, when: scaleWhen(m.when, factor) })) : base.agent.milestones,
    commercials: adjusted ? commercialsFrom(base, r) : base.agent.commercials,
    sources: { ...view.sources, staffing: tag('staffing'), milestones: tag('milestones'), commercials: tag('commercials') },
    approvals,
    levers: {
      ...view.levers,
      settings,
      adjusted,
      roi: adjusted ? adjustedRoi(base, settings, r) : null,
    },
  };
}
