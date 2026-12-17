// Make one real call to the Qi Studio agent and capture the response, so the
// UI can be wired against the actual shape rather than a guess.
//
//   npm run probe
//   npm run probe -- "Your own prompt here"
//
// Writes the full JSON to probe-output.json (gitignored) and prints a
// structural outline. Never prints the runtime token.

import { writeFileSync } from 'node:fs';
import { streamAgent, readEvents, extractStructuredOutput, QISTUDIO_CONFIG } from '../server/qistudio.js';

const OUT_FILE = 'probe-output.json';

const prompt =
  process.argv.slice(2).join(' ') ||
  'Acme Manufacturing has issued an RFP for an end-to-end Source-to-Pay platform ' +
    'covering sourcing, contracts, supplier management and P2P across 14 countries, ' +
    'with SAP S/4HANA integration. Submission is due in 12 days. Assess this opportunity.';

/** Compact outline of a JSON value: keys, types, array lengths - not the content. */
function outline(value, depth = 0, maxDepth = 5) {
  const pad = '  '.repeat(depth);
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'array (empty)';
    if (depth >= maxDepth) return `array[${value.length}]`;
    return `array[${value.length}] of:\n${pad}  ${outline(value[0], depth + 1, maxDepth)}`;
  }
  if (typeof value === 'object') {
    if (depth >= maxDepth) return '{...}';
    const lines = Object.entries(value).map(
      ([k, v]) => `${pad}  ${k}: ${outline(v, depth + 1, maxDepth)}`
    );
    return `{\n${lines.join('\n')}\n${pad}}`;
  }
  if (typeof value === 'string') {
    const preview = value.replace(/\s+/g, ' ').slice(0, 70);
    return `string(${value.length}) "${preview}${value.length > 70 ? '…' : ''}"`;
  }
  return `${typeof value} (${value})`;
}

console.log(`Agent       : ${QISTUDIO_CONFIG.agents.triage || '(not set)'}`);
console.log(`Base URL    : ${QISTUDIO_CONFIG.baseUrl}/${QISTUDIO_CONFIG.apiVersion}`);
console.log(`Environment : ${QISTUDIO_CONFIG.environment}`);
console.log(`BPC         : ${QISTUDIO_CONFIG.bpcConfigured ? 'set' : 'NOT SET'}`);
console.log(`Token       : ${QISTUDIO_CONFIG.tokenSource}`);
console.log(`Prompt      : ${prompt.slice(0, 80)}…\n`);

const started = Date.now();
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
const events = [];

try {
  const response = await streamAgent({ message: prompt, agent: 'triage' });
  console.log(`Stream opened in ${elapsed()} (content-type: ${response.headers.get('content-type')})\n`);

  for await (const event of readEvents(response)) {
    events.push(event);
    // A one-line trace of each event as it arrives, to show the sequence.
    const kind = event.type ?? event.event ?? event.status ?? (event.raw ? 'raw' : 'event');
    const name = event.name ?? event.nodeName ?? event.stepName ?? '';
    console.log(`  [${String(events.length).padStart(3)}] ${elapsed().padStart(6)}  ${kind}${name ? ` · ${name}` : ''}`);
  }

  writeFileSync(OUT_FILE, JSON.stringify(events, null, 2));

  console.log(`\nStream closed after ${elapsed()}, ${events.length} events.`);
  console.log(`All events written to ${OUT_FILE}\n`);

  if (events.length > 0) {
    console.log('Distinct event shapes:');
    const seen = new Map();
    for (const event of events) {
      const key = Object.keys(event).sort().join(',');
      if (!seen.has(key)) seen.set(key, event);
    }
    for (const [key, example] of seen) {
      console.log(`\n--- keys: ${key} ---`);
      console.log(outline(example));
    }

    const finished = [...events].reverse().find((e) => e.type === 'RUN_FINISHED');
    const structured = finished ? extractStructuredOutput(finished) : null;

    if (structured) {
      console.log(`\n--- structured output (outcome: ${finished.outcome}) ---`);
      console.log(JSON.stringify(structured.data, null, 2));
      console.log(`\nsessionId: ${finished.threadId}`);
    } else {
      console.log('\n--- no RUN_FINISHED with structured output; final event ---');
      console.log(outline(events[events.length - 1]));
    }
  }
} catch (err) {
  console.error(`\nFAILED after ${elapsed()}`);
  console.error(err.message);
  if (err.detail) console.error(`\nResponse body:\n${err.detail}`);
  if (events.length > 0) {
    writeFileSync(OUT_FILE, JSON.stringify(events, null, 2));
    console.error(`\n${events.length} events received before the failure, saved to ${OUT_FILE}`);
  }
  process.exitCode = 1;
}
