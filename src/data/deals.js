// Stage order mirrors the deal workflow windows (2-6).
export const STAGES = [
  { key: 'triage', label: 'Triage' },
  { key: 'strategy', label: 'Strategy' },
  { key: 'signoff', label: 'Solution Sign-Off' },
  { key: 'storyboard', label: 'Storyboard' },
  { key: 'delivery', label: 'Delivery' },
];

export const stageLabel = (key) => STAGES.find((s) => s.key === key)?.label ?? key;

/** What produces each stage, for the "not generated yet" message. */
export const STAGE_SOURCE = {
  triage: { from: 'New Proposal', path: '/new', button: 'Ingest & Evaluate Opportunity' },
  strategy: { from: 'Triage', stage: 'triage', button: 'Accept & Generate Strategy Dossier' },
  signoff: { from: 'Strategy', stage: 'strategy', button: 'Proceed to Solution Sign-Off' },
  storyboard: { from: 'Solution Sign-Off', stage: 'signoff', button: 'Approve & Proceed to Storyboarding' },
  delivery: { from: 'Storyboard', stage: 'storyboard', button: 'Lock Storyboard & Generate Slide Deck' },
};

/** True once a stage's agent has returned a result for this deal. */
export const stageReady = (deal, key) => Boolean(deal?.[key]);
