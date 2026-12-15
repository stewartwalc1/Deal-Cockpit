import { describe, expect, it } from 'vitest';
import { gapSource, isEmptyValue, listGaps, mergeTriage, pathLabel } from '../src/data/triageMerge.js';

describe('isEmptyValue', () => {
  it.each([null, undefined, '', '   ', 'Not found', 'Not Found (no data)', 'Unknown', 'N/A', 'TBD', 'Not stated', [], {}, ['Not found']])(
    '%j is empty',
    (v) => expect(isEmptyValue(v)).toBe(true)
  );

  it.each(['Acme', 'Unknownia Corp', 0, false, ['a'], { a: 'x' }])('%j is a finding', (v) => {
    expect(isEmptyValue(v)).toBe(false);
  });
});

describe('mergeTriage', () => {
  const first = {
    client_name: 'Acme',
    triage_decision: 'BID',
    deal_viability_score: 80,
    company_and_business: { revenue: 'Not found', employees: '12,000' },
    risk_factors: ['Tight timeline'],
    stated_timeline: { start_date: 'Not Found' },
  };
  const second = {
    client_name: 'Acme Corp (different)',
    triage_decision: 'NO-BID',
    deal_viability_score: 40,
    company_and_business: { revenue: '$4.2B', employees: '11,500' },
    risk_factors: ['Tight timeline', 'Legacy ERP'],
    stated_timeline: { start_date: 'Not found' },
  };

  it("fills gaps but keeps the first run's findings", () => {
    const { merged, filled } = mergeTriage(first, second);
    expect(merged.company_and_business).toEqual({ revenue: '$4.2B', employees: '12,000' });
    expect(merged.client_name).toBe('Acme');
    expect(filled).toEqual(['company_and_business.revenue']);
  });

  it('keeps the decision and score from the first run', () => {
    const { merged } = mergeTriage(first, second);
    expect(merged.triage_decision).toBe('BID');
    expect(merged.deal_viability_score).toBe(80);
  });

  it('adds new list items without duplicates', () => {
    const { merged, added } = mergeTriage(first, second);
    expect(merged.risk_factors).toEqual(['Tight timeline', 'Legacy ERP']);
    expect(added).toEqual(['risk_factors']);
  });

  it('leaves a gap empty when the second run did not find it either', () => {
    expect(mergeTriage(first, second).merged.stated_timeline.start_date).toBe('Not Found');
  });

  it('never touches a field the team edited, even an empty one', () => {
    const { merged, filled } = mergeTriage(first, second, ['company_and_business.revenue']);
    expect(merged.company_and_business.revenue).toBe('Not found');
    expect(filled).toEqual([]);
  });

  it('protects a team edit inside an otherwise empty section', () => {
    const a = { section: { a: 'Not found', b: '' } };
    const b = { section: { a: 'found A', b: 'found B' } };
    const { merged } = mergeTriage(a, b, ['section.b']);
    expect(merged.section).toEqual({ a: 'found A', b: '' });
  });
});

describe('listGaps', () => {
  const triage = {
    deal_id: 'Not Found',
    decline_email_draft: '',
    internal_decline_summary: '',
    market_intel_gaps: [],
    supply_chain_gaps: [],
    gap_count: 0,
    scoring_points: { strategic_alignment: { not_counted: [] } },
    deal_vitals: { estimated_value: 'Not Found' },
    commercial_hints: { estimated_value: 'Not Found', pricing_model: 'Per FTE' },
    stated_timeline: { start_date: 'Not Found' },
    competitive_and_vendor_landscape: { current_service_providers: 'Unknown (not stated)' },
  };

  it('counts only real missing findings', () => {
    expect(listGaps(triage)).toEqual([
      'commercial_hints.estimated_value',
      'stated_timeline.start_date',
      'competitive_and_vendor_landscape.current_service_providers',
    ]);
  });

  it('skips fields the team edited', () => {
    expect(listGaps(triage, ['stated_timeline'])).not.toContain('stated_timeline.start_date');
  });
});

describe('gapSource and pathLabel', () => {
  it('separates RFP-document fields from research fields', () => {
    expect(gapSource('stated_timeline.start_date')).toBe('documents');
    expect(gapSource('commercial_hints.estimated_value')).toBe('documents');
    expect(gapSource('competitive_and_vendor_landscape.current_service_providers')).toBe('research');
  });

  it('labels a path for people', () => {
    expect(pathLabel('company_and_business.revenue_and_employees')).toBe('Company and business › Revenue and employees');
  });
});
