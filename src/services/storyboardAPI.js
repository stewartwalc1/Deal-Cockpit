// Client call for the StoryboardScreen orchestration.
//
// Kept apart from orchestrationAPI.js on purpose: that module is imported by
// the run manager, and editing it would reload the app mid-run.

import { ORCHESTRATIONS, startOrchestration } from './orchestrationAPI.js';

/**
 * Start the StoryboardScreen orchestration from an approved Sign-Off.
 *
 * @param {object} args
 * @param {object} args.deal              stored deal (id, client, decision, score)
 * @param {object} args.approvedSolution  the Sign-Off window as the team left it
 * @param {object} [args.solutionPackage] the same, in the Sign-Off agent's solution_package shape
 * @param {object} [args.storyboardBrief] Sign-Off's storyboard_brief
 * @param {object[]} [args.slideDataPack] Sign-Off's per-slide data, when present
 * @param {string[]} [args.editedSections] Sign-Off sections the team changed
 * @param {object} [args.strategy]        the reviewed strategy, in agent key names
 * @param {object} [args.triage]          the reviewed triage
 * @param {(event: object) => void} [args.onEvent]
 */
export async function startStoryboard({
  deal,
  approvedSolution,
  solutionPackage,
  storyboardBrief,
  slideDataPack,
  editedSections = [],
  strategy,
  triage,
  onEvent,
}) {
  const payload = {
    request:
      'Build the proposal storyboard (deck title, golden thread, and sectioned slides with core message, visual and data points) for this opportunity from the approved solution below.',
    deal_id: deal.id,
    client_name: deal.client,
    triage_decision: deal.decision,
    deal_viability_score: deal.score,
    signoff_team_edited_sections: editedSections,
    // Dollar figures (prices, run-rates, savings in $) go in the client pricing
    // workbook, built from the approved Sign-Off. Slides use %, FTE and timelines.
    pricing_policy:
      'Do not put dollar amounts on slides. Prices, run-rates, savings and transition costs in dollars belong in the client pricing workbook. On slides, use percentages, FTE counts, timelines and SLAs, and refer to "the pricing workbook" for figures.',
    // Sent in the Sign-Off agent's own shape (what the Storyboard orchestration
    // reads) and as a flat summary.
    solution_package: solutionPackage ?? null,
    approved_solution: approvedSolution,
    storyboard_brief: storyboardBrief ?? null,
    slide_data_pack: slideDataPack ?? null,
    strategy: strategy ?? null,
    team_intel: triage?.team_intel ?? null,
    triage: triage ?? null,
  };

  return startOrchestration(JSON.stringify(payload, null, 2), {
    agent: ORCHESTRATIONS.STORYBOARD,
    onEvent,
  });
}
