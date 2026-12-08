// Lift an orchestration's structured output out of a RUN_FINISHED event.
//
// Shared by the browser client (src/services/orchestrationAPI.js) and the
// server probe (server/qistudio.js) so both read a run the same way.
//
// WHY THIS IS NOT JUST messages.map(JSON.parse):
// The runtime exposes the same data in three places, and which ones are
// populated varies by runtime version and by how the orchestration is built:
//
//   1. variables.flow.fv_*              - named flow variables, one per agent
//   2. variables.nodes.*.structuredOutput - per-node structured output
//   3. output.messages                  - "Returning structured response: {json}"
//
// Reading only (3) means a run whose messages are not all carried on the
// finish event silently loses every key except the last node's - the page
// then falls back to seed data with no error anywhere. So all three are read
// and merged, strongest last.

/** Flow variables wrap each agent's output under an `fv_`-prefixed key. */
const FLOW_PREFIX = /^fv_/;

/**
 * Copy an object's own keys onto `target`, recording where each came from.
 * Non-objects (a flow variable left as "" by a failed agent) are skipped.
 */
function mergeFlat(target, value, label, sources) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;

  let merged = 0;
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    target[key] = entry;
    sources[key] = label;
    merged += 1;
  }
  return merged;
}

/** Containers the finish event has been seen to use, outermost first. */
function candidateRoots(event) {
  return [event, event?.result, event?.result?.output, event?.output, event?.result?.variables].filter(
    (root) => root && typeof root === 'object'
  );
}

function firstMatch(roots, pick) {
  for (const root of roots) {
    const found = pick(root);
    if (found && typeof found === 'object') return found;
  }
  return null;
}

/**
 * @param {object} event a RUN_FINISHED event
 * @returns {{
 *   data: object,
 *   sources: Record<string, string>,
 *   shapes: string[],
 *   failedNodes: {node: string, error: string}[]
 * }}
 */
export function collectStructuredData(event) {
  const roots = candidateRoots(event);
  const data = {};
  const sources = {};
  const shapes = [];

  // 1. Prose messages - weakest, since the JSON is scraped out of free text.
  const messages = firstMatch(roots, (r) => r.output?.messages ?? r.messages);
  if (Array.isArray(messages)) {
    let merged = 0;
    for (const message of messages) {
      if (message?.role !== 'assistant' || typeof message.content !== 'string') continue;
      const start = message.content.indexOf('{');
      if (start === -1) continue; // Prose-only reply, e.g. an agent that failed.
      try {
        merged += mergeFlat(data, JSON.parse(message.content.slice(start)), 'messages', sources);
      } catch {
        // Truncated or non-JSON payload; the structured sources below cover it.
      }
    }
    if (merged > 0) shapes.push('messages');
  }

  // 2. Per-node structured output.
  const nodes = firstMatch(roots, (r) => r.variables?.nodes ?? r.nodes);
  if (nodes) {
    let merged = 0;
    for (const [name, node] of Object.entries(nodes)) {
      merged += mergeFlat(data, node?.structuredOutput, `node:${name}`, sources);
    }
    if (merged > 0) shapes.push('nodes');
  }

  // 3. Flow variables - the orchestration's own named outputs, so these win.
  const flow = firstMatch(roots, (r) => r.variables?.flow ?? r.flow);
  if (flow) {
    let merged = 0;
    for (const [name, value] of Object.entries(flow)) {
      merged += mergeFlat(data, value, `flow:${name.replace(FLOW_PREFIX, '')}`, sources);
    }
    if (merged > 0) shapes.push('flow');
  }

  // A node can fail while the run still reports "completed", so the failure
  // only shows up here. Without this a crashed agent looks like an empty one.
  const failedNodes = [];
  if (nodes) {
    for (const [name, node] of Object.entries(nodes)) {
      if (node && node.success === false) {
        failedNodes.push({ node: node.name ?? name, error: describeNodeError(node.error) });
      }
    }
  }

  return { data, sources, shapes, failedNodes };
}

/**
 * One readable line from a node's error. Model-provider errors arrive as
 * "Google request failed with status code 400: [{ "error": { "message": ... } }]",
 * whose first line alone hides the actual reason, so the inner message is
 * pulled out when present.
 */
function describeNodeError(error) {
  const raw = String(error?.message ?? '').trim();
  if (!raw) return 'Node reported failure';

  const inner = raw.match(/"message"\s*:\s*"((?:[^"\\]|\\.)+)"/)?.[1]?.replace(/\\(.)/g, '$1');
  const head = raw.split('\n')[0].replace(/[:\s[{]+$/, '');
  return inner ? `${head}: ${inner}` : head;
}

/**
 * Node variables from the most recent STATE_SNAPSHOT in a run.
 *
 * The RUN_FINISHED event carries only output.messages, so an agent that
 * crashed (success: false) is invisible there - its error only exists in the
 * snapshots streamed during the run. Each snapshot frame is keyed by step
 * name; the step whose `variables.nodes` lists the most nodes is the latest.
 *
 * @param {object[]} events every streamed event, in order
 * @returns {object|null} a `variables` object ({nodes, flow, ...})
 */
export function findSnapshotVariables(events) {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event?.type !== 'STATE_SNAPSHOT' || !event.snapshot) continue;

    const frames = Array.isArray(event.snapshot) ? event.snapshot : [event.snapshot];
    let best = null;
    for (const frame of frames) {
      if (!frame || typeof frame !== 'object') continue;
      for (const step of Object.values(frame)) {
        const vars = step?.variables ?? step?.after_agent?.variables ?? step?.before_agent?.variables;
        const count = vars?.nodes && typeof vars.nodes === 'object' ? Object.keys(vars.nodes).length : 0;
        if (count > 0 && (!best || count > Object.keys(best.nodes).length)) best = vars;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Messages array from whichever container carries it. */
export function findMessages(event) {
  const messages = firstMatch(candidateRoots(event), (r) => r.output?.messages ?? r.messages);
  return Array.isArray(messages) ? messages : [];
}
