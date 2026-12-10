// Client call for the DeliveryScreen orchestration.
//
// Kept apart from orchestrationAPI.js on purpose: that module is imported by
// the run manager, and editing it would reload the app mid-run.

import { ORCHESTRATIONS, startOrchestration } from './orchestrationAPI.js';

/**
 * Start the DeliveryScreen orchestration from a locked storyboard.
 *
 * Every upstream stage is sent in the shape its own agent produced (storyboard,
 * solution_package), with the team's edits written back in, so each agent
 * reads what it already knows how to read.
 *
 * @param {object} args
 * @param {object} args.deal              stored deal (id, client, decision, score)
 * @param {object} args.storyboard        the locked board, Storyboard agent shape
 * @param {object[]} args.slides          the same board as a flat, ordered list
 * @param {string[]} [args.storyboardEdited] true when the team edited the board
 * @param {object} [args.solutionPackage] approved Sign-Off package, Sign-Off agent shape
 * @param {object} [args.storyboardBrief] Sign-Off's storyboard_brief (approved facts, guardrails)
 * @param {object} [args.strategy]        the reviewed strategy
 * @param {object} [args.triage]          the reviewed triage
 * @param {(event: object) => void} [args.onEvent]
 */
export async function startDelivery({
  deal,
  storyboard,
  slides,
  storyboardEdited = false,
  solutionPackage,
  storyboardBrief,
  strategy,
  triage,
  onEvent,
}) {
  const payload = {
    request:
      'Produce the client-ready executive deck and the internal response blueprint for this opportunity from the locked storyboard and approved solution below.',
    deal_id: deal.id,
    client_name: deal.client,
    triage_decision: deal.decision,
    deal_viability_score: deal.score,
    storyboard_edited_by_team: storyboardEdited,
    // Dollar figures (prices, run-rates, savings in $) go in the client pricing
    // workbook, built from the approved Sign-Off. Slides use %, FTE and timelines.
    pricing_policy:
      'Do not put dollar amounts on slides. Prices, run-rates, savings and transition costs in dollars belong in the client pricing workbook. On slides, use percentages, FTE counts, timelines and SLAs, and refer to "the pricing workbook" for figures.',
    storyboard,
    slides,
    solution_package: solutionPackage ?? null,
    storyboard_brief: storyboardBrief ?? null,
    strategy: strategy ?? null,
    team_intel: triage?.team_intel ?? null,
    triage: triage ?? null,
  };

  return startOrchestration(JSON.stringify(payload, null, 2), {
    agent: ORCHESTRATIONS.DELIVERY,
    onEvent,
  });
}
