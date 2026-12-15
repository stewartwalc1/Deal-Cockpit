// A made-up Sign-Off output with the same shape as a real run. No client data:
// the company, sites and roles are invented. The numbers are chosen so the
// agent's quote is known exactly (44.7 FTE, $1,333,935 run-rate, 24.4% savings).

export const signoffOutput = {
  solution_package: {
    client_name: 'Acme Manufacturing',
    deal_name: 'Acme Procurement Shared Services',
    delivery_model: 'Hybrid',
    staffing: [
      {
        tier: 'Onshore',
        location: 'US / Client site',
        fte: 0.9,
        roles: 'Transition Lead',
        role_detail: [{ role: 'Transition Lead', role_type: 'Leadership', fte: 0.9 }],
      },
      {
        tier: 'Nearshore',
        location: 'Costa Rica',
        fte: 3.3,
        roles: 'Team Lead, Sourcing Analyst',
        role_detail: [
          { role: 'Team Lead', role_type: 'Leadership', fte: 1 },
          { role: 'Sourcing Analyst', role_type: 'Delivery', fte: 2.3 },
        ],
      },
      {
        tier: 'Offshore',
        location: 'India',
        fte: 40.5,
        roles: 'Team Lead, P2P Analyst, Helpdesk Analyst, Vendor Master Analyst, Catalog Analyst',
        role_detail: [
          { role: 'Team Lead', role_type: 'Leadership', fte: 4 },
          { role: 'P2P Analyst', role_type: 'Delivery', fte: 17.9 },
          { role: 'Helpdesk Analyst', role_type: 'Delivery', fte: 9.3 },
          { role: 'Vendor Master Analyst', role_type: 'Delivery', fte: 5.4 },
          { role: 'Catalog Analyst', role_type: 'Delivery', fte: 3.9 },
        ],
      },
    ],
    total_fte: 44.7,
    milestones: [
      { label: 'Mobilization', when: 'Day 1-30', description: 'Set up governance' },
      { label: 'Knowledge Transfer', when: 'Day 31-60', description: 'Shadowing' },
      { label: 'Go-Live', when: 'Day 61-150', description: 'Cutover and hypercare' },
    ],
    commercials: [
      { label: 'Current Client Run-rate Cost', value: '$1.76M', note: '' },
      { label: 'GEP Target Run-rate Cost', value: '$1.33M', note: '' },
      { label: 'Committed EBITDA Cost Savings', value: '$430K', note: '24%' },
      { label: 'One-Time Transition Cost', value: '$228K', note: '' },
      { label: 'Net 18-Month Cost Takeout', value: '$238K', note: '' },
    ],
    approvals: [],
    extended: {
      executive_summary: 'Invented summary for tests.',
      roi_model: {
        currency: 'USD',
        current_run_rate_annual: 1764000,
        current_run_rate_basis: 'Estimated',
        productivity_pct_applied: 30,
        gep_overhead_pct: 23,
        technology_annual_cost: 0,
        one_time_transition_cost: 228000,
        transition_months: 5,
        rate_card: [
          { tier: 'Offshore', location: 'India', loaded_annual_cost_per_fte: 21000, source: 'Test benchmark' },
          { tier: 'Nearshore', location: 'Costa Rica', loaded_annual_cost_per_fte: 48000, source: 'Test benchmark' },
          { tier: 'Onshore', location: 'US', loaded_annual_cost_per_fte: 84000, source: 'Test benchmark' },
        ],
      },
    },
  },
};
