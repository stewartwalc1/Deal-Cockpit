// Client service for the Qi Studio / LEO agentic runtime.
//
// Holds no credentials: the runtime token is a bearer token and stays on the
// server (see server/qistudio.js). This calls the local proxy at /api, which
// Vite forwards to the dev API server.

import { collectStructuredData, findMessages, findSnapshotVariables } from '../../shared/orchestrationOutput.js';

const API_BASE = `${import.meta.env.BASE_URL}api`;

const API_DOWN_HINT =
  'The API server is not responding. Start it in a second terminal with "npm run dev:api" ' +
  '(it runs alongside "npm run dev" and holds the runtime token).';

/**
 * Turn a failed response into something actionable.
 *
 * Vite's proxy answers with a non-JSON 500 when the API server is down, which
 * is by far the most common cause, so name it rather than echoing an empty body.
 */
async function describeFailure(response, path) {
  const body = await response.text().catch(() => '');

  try {
    const parsed = JSON.parse(body);
    const detail = parsed.detail ? `${parsed.error}: ${parsed.detail}` : parsed.error;
    if (detail) return `Orchestration error ${response.status} - ${detail}`;
  } catch {
    // Not JSON - fall through to the heuristics below.
  }

  if (/ECONNREFUSED|proxy error|ECONNRESET/i.test(body) || (!body.trim() && response.status >= 500)) {
    return API_DOWN_HINT;
  }

  return `Orchestration error ${response.status} on ${path} - ${body.slice(0, 300) || 'no response body'}`;
}

/**
 * Parse one SSE frame. The runtime sends an "event:" name, an "id:", then
 * "data:" lines - only the data lines carry JSON, and folding the others in
 * corrupts the payload. Multi-line data rejoins with newlines, per spec.
 */
function parseSseFrame(chunk) {
  let eventName = null;
  const dataLines = [];
  let bare = '';

  for (const line of chunk.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) eventName = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
    else if (line.startsWith('id:') || line.startsWith('retry:')) continue;
    else bare += line;
  }

  const payload = (dataLines.length > 0 ? dataLines.join('\n') : bare).trim();
  if (!payload || payload === '[DONE]') return null;

  try {
    const parsed = JSON.parse(payload);
    return eventName && !parsed.type ? { ...parsed, sseEvent: eventName } : parsed;
  } catch {
    return { raw: payload, ...(eventName ? { sseEvent: eventName } : {}) };
  }
}

/**
 * Lift the agent's structured output out of a RUN_FINISHED event.
 *
 * Reads flow variables, per-node structured output AND the prose messages,
 * because which of those the runtime populates varies - see
 * shared/orchestrationOutput.js. `sources` records which one each key came
 * from, and `failedNodes` carries agents that died inside a run the runtime
 * still reports as completed.
 */
export function extractStructuredOutput(events) {
  const finished = [...events].reverse().find((e) => e.type === 'RUN_FINISHED');
  if (!finished) return null;

  const fromFinish = collectStructuredData(finished);
  const messages = findMessages(finished);

  // The finish event has only messages; node outputs and node failures live in
  // the state snapshots streamed during the run. Snapshot data fills keys the
  // finish event lacks, and its failures are what surface a crashed agent.
  const snapshotVars = findSnapshotVariables(events);
  const fromSnapshot = snapshotVars
    ? collectStructuredData({ variables: snapshotVars })
    : { data: {}, sources: {}, shapes: [], failedNodes: [] };

  const data = { ...fromSnapshot.data, ...fromFinish.data };
  const sources = { ...fromSnapshot.sources, ...fromFinish.sources };
  const shapes = [...new Set([...fromFinish.shapes, ...fromSnapshot.shapes.map((s) => `snapshot:${s}`)])];
  const failedNodes = [...fromFinish.failedNodes];
  for (const f of fromSnapshot.failedNodes) {
    if (!failedNodes.some((existing) => existing.node === f.node)) failedNodes.push(f);
  }

  // Nothing usable anywhere in the event: a caller that cannot tell this from
  // "ran fine, returned little" would show seed data instead of an error.
  if (Object.keys(data).length === 0) return null;

  return {
    data,
    messages,
    sessionId: finished.threadId,
    outcome: finished.outcome,
    sources,
    shapes,
    failedNodes,
  };
}

/**
 * Named orchestrations. The server maps these to agent ids, so no GUID
 * appears in client code and the browser cannot choose an arbitrary agent.
 * Each name has its own agent: QISTUDIO_AGENT_<NAME> in .env.local.
 */
export const ORCHESTRATIONS = {
  TRIAGE: 'triage',
  STRATEGY: 'strategy',
  STORYBOARD: 'storyboard',
  SIGNOFF: 'signoff',
  DELIVERY: 'delivery',
};

/**
 * Read an event stream from the proxy, invoking onEvent as each arrives.
 * Tolerates SSE and newline-delimited JSON, matching the server-side parser.
 *
 * @returns {Promise<object[]>} every event received, in order
 */
async function readStream(path, body, onEvent) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
    });
  } catch (networkError) {
    throw new Error(`${API_DOWN_HINT} (${networkError.message})`);
  }

  // Failures before the stream opens still come back as JSON.
  if (!response.ok) {
    throw new Error(await describeFailure(response, path));
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events = [];
  let buffer = '';

  const emit = (frame) => {
    const event = parseSseFrame(frame);
    if (!event) return;
    // The server reports mid-stream failures as an event, not an HTTP status.
    if (event.error) throw new Error(event.error);
    events.push(event);
    onEvent?.(event);
  };

  // Framing is decided once from the first bytes; switching per chunk would
  // split SSE frames down their internal newlines and corrupt every event.
  let isSse = null;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    if (isSse === null && buffer.length > 0) {
      isSse = /^(event|data|id|retry):/m.test(buffer);
    }

    if (isSse) {
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        emit(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary).replace(/^(\r?\n){2}/, '');
      }
    } else {
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        emit(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) emit(buffer);

  return events;
}

/**
 * Start an orchestration run over the streaming endpoint.
 *
 * @param {string} userInputText the user's query, sent as interface.inputs.message
 * @param {object} [options]
 * @param {string} [options.agent] which orchestration, see ORCHESTRATIONS
 * @param {(event: object) => void} [options.onEvent] called per streamed event
 * @param {string} [options.sessionId] omit to let the runtime generate one
 * @param {string} [options.eventCode] route to a Trigger node instead of Start
 * @param {Record<string, unknown>} [options.inputs] extra interface inputs
 * @returns {Promise<object[]>} every event received, in order
 */
/** Read a File into the base64 payload the server expects. */
export function fileToPayload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onload = () =>
      resolve({
        name: file.name,
        type: file.type,
        // Strip the "data:...;base64," prefix.
        data: String(reader.result).split(',')[1] ?? '',
      });
    reader.readAsDataURL(file);
  });
}

/**
 * Start a triage run from the intake form: notes, documents, or both.
 *
 * @param {object} args
 * @param {string} [args.notes] conversational notes
 * @param {File[]} [args.files] PDF/DOCX/TXT documents
 * @param {(event: object) => void} [args.onEvent]
 * @param {string} [args.agent]
 */
export async function startIntake({ notes = '', files = [], onEvent, agent } = {}) {
  const payload = await Promise.all(Array.from(files).map(fileToPayload));
  return readStream(
    '/orchestrate/stream',
    {
      notes,
      files: payload,
      agent: agent ?? ORCHESTRATIONS.TRIAGE,
      includeIntermediateParts: true,
    },
    onEvent
  );
}

/**
 * Start the StrategyScreen orchestration from a reviewed triage.
 *
 * The message is the saved triage JSON as the team left it, wrapped with the
 * decision context. `team_edited_fields` lists every path the team wrote or
 * corrected, so the agent can treat those as ground truth over its own
 * research.
 *
 * @param {object} args
 * @param {object} args.deal        stored deal (id, client, decision, score)
 * @param {object} args.triage      triage payload including team edits
 * @param {string[]} [args.editedFields]
 * @param {string} [args.overrideRationale] set when a NO_BID is overridden
 * @param {(event: object) => void} [args.onEvent]
 */
export async function startStrategy({ deal, triage, editedFields = [], overrideRationale, workbook = null, onEvent }) {
  const payload = {
    request: 'Generate the strategy dossier for this opportunity from the reviewed triage below.',
    deal_id: deal.id,
    client_name: deal.client,
    triage_decision: deal.decision,
    deal_viability_score: deal.score,
    ...(overrideRationale ? { executive_override_rationale: overrideRationale } : {}),
    team_edited_fields: editedFields,
    team_intel: triage?.team_intel ?? null,
    // Structured fields from the client's workbook (null when the RFP had none).
    client_workbook: workbook,
    triage,
  };

  return startOrchestration(JSON.stringify(payload, null, 2), {
    agent: ORCHESTRATIONS.STRATEGY,
    onEvent,
  });
}

/**
 * Start the SignOffScreen orchestration from a reviewed strategy.
 *
 * @param {object} args
 * @param {object} args.deal           stored deal (id, client, decision, score)
 * @param {object} args.strategy       the Strategy window as the team left it, in agent key names
 * @param {string[]} [args.editedSections] strategy sections the team changed
 * @param {object} [args.triage]       the reviewed triage, for scope and commercial detail
 * @param {(event: object) => void} [args.onEvent]
 */
export async function startSignoff({ deal, strategy, editedSections = [], triage, workbook = null, rateCard = null, levers = null, onEvent }) {
  const payload = {
    request: 'Build the solution sign-off package (resource structure, implementation plan and commercials) for this opportunity from the reviewed strategy below.',
    deal_id: deal.id,
    client_name: deal.client,
    triage_decision: deal.decision,
    deal_viability_score: deal.score,
    team_edited_sections: editedSections,
    team_intel: triage?.team_intel ?? null,
    // The client's workbook profile, when the RFP had one: size staffing from
    // its volumes per service line, and mirror its pricing lines, SLA columns
    // and transition rows (see docs/workbook-and-pricing.md). Null means no
    // workbook: size from estimates and say so.
    client_workbook: workbook,
    staffing_basis: workbook?.volumes?.length ? 'client_volumes' : 'estimate',
    // A GEP rate card uploaded on the Sign-Off page: use these loaded annual
    // costs per FTE instead of researched rates, and cite the file as the source.
    rate_card: rateCard,
    // The team's lever settings from the previous package (shore mix,
    // automation, span of control, overhead, transition length): start from
    // them rather than re-deriving.
    team_levers: levers,
    strategy,
    triage: triage ?? null,
  };

  return startOrchestration(JSON.stringify(payload, null, 2), {
    agent: ORCHESTRATIONS.SIGNOFF,
    onEvent,
  });
}

/**
 * A readable label for the step currently running, from the agent's events.
 * Step names come through in several shapes depending on the node.
 */
export function describeEvent(event) {
  if (event.type === 'FILES_EXTRACTED') {
    const ok = event.files.filter((f) => !f.error);
    return `Read ${ok.length} document${ok.length === 1 ? '' : 's'}…`;
  }
  const name = event.stepName ?? event.name ?? event.nodeName ?? event.rawEvent?.nodeType;
  if (event.type === 'RUN_STARTED') return 'Starting…';
  if (event.type === 'STEP_STARTED') return name ? `Running ${name}…` : 'Working…';
  if (event.type === 'STEP_FINISHED') return name ? `Finished ${name}` : 'Step complete';
  if (event.type === 'RUN_FINISHED') return 'Finishing up…';
  return null;
}

export async function startOrchestration(userInputText, options = {}) {
  return readStream(
    '/orchestrate/stream',
    {
      message: userInputText,
      agent: options.agent ?? ORCHESTRATIONS.TRIAGE,
      sessionId: options.sessionId,
      eventCode: options.eventCode,
      inputs: options.inputs,
      includeIntermediateParts: options.includeIntermediateParts ?? true,
    },
    options.onEvent
  );
}

/**
 * Resume a run that paused for human input (HITL).
 *
 * @param {string} sessionId from the interrupted run
 * @param {object} userInputPayload sent as options.resume
 */
export async function resumeOrchestration(sessionId, userInputPayload, options = {}) {
  return readStream(
    '/orchestrate/stream',
    {
      sessionId,
      resume: userInputPayload,
      // Must match the orchestration that was interrupted.
      agent: options.agent ?? ORCHESTRATIONS.TRIAGE,
    },
    options.onEvent
  );
}
