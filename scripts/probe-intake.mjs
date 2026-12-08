import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { extractStructuredOutput, readEvents } from '../server/qistudio.js';

const OUTPUT_FILE = join(homedir(), 'Downloads', 'intake-probe-output.txt');
const API_URL = `http://localhost:${process.env.PORT ?? 5174}/api/orchestrate/stream`;

function usage() {
  console.log(
    'Usage:\n' +
      '  npm run probe:intake -- --notes "Your intake notes" [--file path\\to\\rfp.pdf ...]\n\n' +
      'Requires the local API server (npm run dev:api). Output is printed and saved to ' +
      `${OUTPUT_FILE}.`
  );
}

function parseArgs(args) {
  const parsed = { notes: '', files: [] };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--notes') {
      parsed.notes = args[++index] ?? '';
    } else if (args[index] === '--file') {
      const path = args[++index];
      if (!path) throw new Error('--file requires a path.');
      parsed.files.push(path);
    } else {
      throw new Error(`Unknown argument: ${args[index]}`);
    }
  }
  return parsed;
}

function mimeType(path) {
  switch (extname(path).toLowerCase()) {
    case '.pdf': return 'application/pdf';
    case '.docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.txt': return 'text/plain';
    case '.md': return 'text/markdown';
    case '.csv': return 'text/csv';
    default: return 'application/octet-stream';
  }
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  usage();
  process.exit(0);
}

try {
  const { notes, files: filePaths } = parseArgs(process.argv.slice(2));
  if (!notes.trim() && filePaths.length === 0) {
    throw new Error('Provide --notes, at least one --file, or both.');
  }

  const files = await Promise.all(filePaths.map(async (path) => ({
    name: basename(path),
    type: mimeType(path),
    data: (await readFile(path)).toString('base64'),
  })));

  console.log(`Posting intake to ${API_URL}`);
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({
      notes,
      files,
      agent: 'triage',
      includeIntermediateParts: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let detail = body;
    try {
      const parsed = JSON.parse(body);
      detail = parsed.detail ? `${parsed.error}: ${parsed.detail}` : parsed.error ?? body;
    } catch {
      // Keep the response body as-is when it is not JSON.
    }
    throw new Error(`Intake API returned ${response.status}: ${detail || response.statusText}`);
  }

  const events = [];
  for await (const event of readEvents(response)) {
    if (event.error) throw new Error(event.error);
    events.push(event);
    const name = event.stepName ?? event.name ?? event.nodeName ?? '';
    console.log(`  ${event.type ?? event.sseEvent ?? 'event'}${name ? `: ${name}` : ''}`);
  }

  const finishEvent = [...events].reverse().find((event) => event.type === 'RUN_FINISHED');
  const structured = finishEvent ? extractStructuredOutput(finishEvent) : null;
  const result = {
    request: { notes, files: files.map(({ name, type }) => ({ name, type })) },
    merged: structured?.data ?? null,
    sources: structured?.sources ?? {},
    shapes: structured?.shapes ?? [],
    failedNodes: structured?.failedNodes ?? [],
    messages: structured?.messages ?? [],
    sessionId: finishEvent?.threadId ?? null,
    outcome: finishEvent?.outcome ?? null,
    rawFinishEvent: finishEvent ?? null,
    events,
  };

  await mkdir(dirname(OUTPUT_FILE), { recursive: true });
  await writeFile(OUTPUT_FILE, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`\nFull probe result saved to ${OUTPUT_FILE}`);
  console.log('\nMerged triage payload:');
  console.log(JSON.stringify(result, null, 2));

  if (!structured) {
    throw new Error('The run finished without a merged structured triage payload. Raw events were saved.');
  }
} catch (error) {
  console.error(`\nProbe failed: ${error.message}`);
  if (/ECONNREFUSED|fetch failed/i.test(error.message)) {
    console.error('Start the local API server in another terminal with: npm run dev:api');
  }
  process.exitCode = 1;
}
