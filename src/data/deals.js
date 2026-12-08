// Stage order mirrors the deal workflow windows (2-6).
export const STAGES = [
  { key: 'triage', label: 'Triage' },
  { key: 'strategy', label: 'Strategy' },
  { key: 'signoff', label: 'Solution Sign-Off' },
  { key: 'storyboard', label: 'Storyboard' },
  { key: 'delivery', label: 'Delivery' },
];

export const stageLabel = (key) => STAGES.find((s) => s.key === key)?.label ?? key;
