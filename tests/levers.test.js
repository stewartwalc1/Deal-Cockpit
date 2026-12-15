import { describe, expect, it } from 'vitest';
import {
  adjustedRoi,
  applyLevers,
  buildLeverBase,
  computeLevers,
  defaultSettings,
  isAdjusted,
  normalizeSettings,
  ratesAt,
  setShare,
  shoreOf,
} from '../src/data/levers.js';
import { buildSignoffView } from '../src/data/signoff.js';
import { signoffOutput } from './fixtures/signoffOutput.js';

const base = buildLeverBase(signoffOutput);
const agent = () => defaultSettings(base);

describe('buildLeverBase', () => {
  it('splits FTE by shore into delivery and leadership', () => {
    expect(base.shores.onshore).toMatchObject({ delivery: 0, lead: 0.9 });
    expect(base.shores.nearshore.delivery).toBeCloseTo(2.3);
    expect(base.shores.nearshore.lead).toBeCloseTo(1);
    expect(base.shores.offshore.delivery).toBeCloseTo(36.5);
    expect(base.shores.offshore.lead).toBeCloseTo(4);
  });

  it("reads the agent's rates, overhead and ROI inputs", () => {
    expect(base.rates).toEqual({ onshore: 84000, nearshore: 48000, offshore: 21000 });
    expect(base.overhead).toBe(23);
    expect(base.automation).toBe(30);
    expect(base.currentRunRate).toBe(1764000);
  });

  it('returns null when the run has no staffing', () => {
    expect(buildLeverBase(null)).toBeNull();
    expect(buildLeverBase({ solution_package: { staffing: [] } })).toBeNull();
  });
});

describe("default settings reproduce the agent's quote", () => {
  const r = computeLevers(base, agent());

  it('folds the overhead into all-in rates', () => {
    expect(agent().rates).toEqual({ onshore: 103320, nearshore: 59040, offshore: 25830 });
  });

  it('gives the same FTE, run-rate and savings', () => {
    expect(r.steadyFte).toBe(44.7);
    expect(Math.round(r.runRate)).toBe(1333935);
    expect(Math.round(r.savings)).toBe(430065);
    expect(Math.round(r.savingsPct * 10) / 10).toBe(24.4);
    expect(Math.round(r.payback * 10) / 10).toBe(11.4);
  });

  it('is not marked as adjusted', () => {
    expect(isAdjusted(base, agent())).toBe(false);
  });
});

describe('moving the levers', () => {
  it('shore mix, automation and transition give the known adjusted figures', () => {
    const s = { ...agent(), mix: setShare(agent().mix, 'nearshore', 20), automation: 35, transitionMonths: 6 };
    const r = computeLevers(base, s);
    expect(r.steadyFte).toBe(41.1);
    expect(Math.round(r.runRate / 1000)).toBe(1399); // shown as $1.4M
    expect(Math.round(r.savingsPct * 10) / 10).toBe(20.7);
    expect(isAdjusted(base, s)).toBe(true);
  });

  it('more automation means fewer FTE', () => {
    const r = computeLevers(base, { ...agent(), automation: 45 });
    expect(r.steadyFte).toBeLessThan(44.7);
  });

  it('a -10% rate adjustment cuts the run-rate by 10%', () => {
    const r = computeLevers(base, { ...agent(), rateAdjust: -10 });
    expect(Math.round(r.runRate)).toBe(Math.round(1333935 * 0.9));
  });

  it('a longer transition scales the transition cost', () => {
    const r = computeLevers(base, { ...agent(), transitionMonths: 10 });
    expect(r.transitionCost).toBe(456000);
  });

  it('volume sizing replaces the agent baseline', () => {
    const sizing = { rows: [{ fte: 10 }, { fte: 20 }] };
    const r = computeLevers(base, { ...agent(), sizing: 'volumes', automation: 0 }, sizing);
    expect(r.volumes).toBe(30);
    expect(r.delivery).toBeCloseTo(30);
  });
});

describe('setShare', () => {
  it('keeps the mix at 100% and rebalances the others in proportion', () => {
    const mix = setShare({ onshore: 0, nearshore: 25, offshore: 75 }, 'nearshore', 50);
    expect(mix.nearshore).toBe(50);
    expect(mix.offshore).toBeCloseTo(50);
    expect(mix.onshore + mix.nearshore + mix.offshore).toBeCloseTo(100);
  });

  it('clamps to 0-100', () => {
    expect(setShare({ onshore: 10, nearshore: 10, offshore: 80 }, 'onshore', 150).onshore).toBe(100);
  });
});

describe('rate ranges', () => {
  const ranges = { offshore: { low: 22000, high: 30000 }, onshore: { low: 95000, high: 120000 } };

  it('picks low, mid and high points', () => {
    expect(ratesAt(ranges, 0, {}).offshore).toBe(22000);
    expect(ratesAt(ranges, 50, {}).offshore).toBe(26000);
    expect(ratesAt(ranges, 100, {}).onshore).toBe(120000);
  });

  it('leaves shores without a range alone', () => {
    expect(ratesAt(ranges, 50, { nearshore: 58000 }).nearshore).toBe(58000);
  });
});

describe('normalizeSettings (lever settings saved before rates were all-in)', () => {
  it('folds the old overhead into the rates and keeps the run-rate', () => {
    const old = { ...agent(), rates: { ...base.rates }, overhead: 23, allIn: undefined, rateAdjust: undefined };
    const s = normalizeSettings(base, old);
    expect(s.allIn).toBe(true);
    expect(s.overhead).toBeUndefined();
    expect(s.rates).toEqual(agent().rates);
    expect(Math.round(computeLevers(base, s).runRate)).toBe(1333935);
  });

  it('leaves current settings untouched', () => {
    const s = agent();
    expect(normalizeSettings(base, s)).toBe(s);
  });
});

describe('applyLevers', () => {
  const view = buildSignoffView(signoffOutput);

  it("at the agent's figures, restores the agent's quote", () => {
    const out = applyLevers(view, base, agent());
    expect(out.levers.adjusted).toBe(false);
    expect(out.levers.roi).toBeNull();
    expect(out.staffing).toEqual(base.agent.staffing);
  });

  it('when adjusted, marks the sections and sends an adjusted roi_model forward', () => {
    const s = { ...agent(), automation: 35 };
    const out = applyLevers(view, base, s);
    expect(out.levers.adjusted).toBe(true);
    expect(out.sources.staffing).toBe('adjusted');
    expect(out.levers.roi).toMatchObject({ rates_all_in: true, gep_overhead_pct: null, adjusted_by_team: true });
    expect(out.levers.roi.steady_state_fte).toBe(computeLevers(base, s).steadyFte);
  });

  it('reopens recorded approvals when a lever changes', () => {
    const approved = { ...view, approvals: [{ role: 'CFO', status: 'approved', by: 'A', at: '2026-01-01' }] };
    const out = applyLevers(approved, base, { ...agent(), automation: 40 });
    expect(out.approvals[0]).toMatchObject({ status: 'pending', reopened: true, by: '' });
  });

  it('scales the timeline with the transition length', () => {
    const out = applyLevers(view, base, { ...agent(), transitionMonths: 10 });
    expect(out.milestones[0].when).toBe('Day 2-60');
  });
});

describe('adjustedRoi', () => {
  it('records the range position only when the rate card has ranges', () => {
    const s = agent();
    expect(adjustedRoi(base, s, computeLevers(base, s)).rate_range_position_pct).toBeNull();
    const ranged = { ...s, rateRanges: { offshore: { low: 1, high: 2 } }, ratePosition: 25 };
    const roi = adjustedRoi(base, ranged, computeLevers(base, ranged));
    expect(roi.rate_range_position_pct).toBe(25);
    expect(roi.rate_card.find((r) => r.tier === 'Offshore')).toMatchObject({ range_low: 1, range_high: 2 });
  });
});

describe('shoreOf', () => {
  it.each([
    ['Offshore', 'offshore'],
    ['India (Hyderabad)', 'offshore'],
    ['Costa Rica', 'nearshore'],
    ['US / Client site', 'onshore'],
  ])('%s -> %s', (text, shore) => {
    expect(shoreOf(text)).toBe(shore);
  });
});
