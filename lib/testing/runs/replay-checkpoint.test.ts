import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import {
  browserFailureSummary,
  readZipEntry,
  repeatedReplayProblem,
  replayStageNotice,
  retainedTestStages,
  traceStages,
} from './replay-checkpoint';
import { browserRunPaths } from './run-paths';
import { temporaryDirectory } from '../temporary-directory';

/** A minimal archive in the layout Playwright writes: local headers, central directory, end record. */
function zipOf(entries: { name: string; text: string; deflate: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const raw = Buffer.from(entry.text);
    const data = entry.deflate ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(entry.deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(entry.deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const lines = (events: object[]): string => events.map((event) => JSON.stringify(event)).join('\n');

// The shape of A5-07's trace in run 2026-10-05T014048890Z-b096ec: the first stage switched the
// apprentice default and completed, the second failed, and the replay met the switched default.
const A5_TRACE = lines([
  { version: 8, type: 'context-options', origin: 'testRunner' },
  { type: 'before', callId: 'hook@1', method: 'hook', title: 'Before Hooks' },
  {
    type: 'before',
    callId: 'fixture@2',
    parentId: 'hook@1',
    method: 'fixture',
    title: 'Fixture "adminPage"',
  },
  { type: 'after', callId: 'fixture@2' },
  { type: 'after', callId: 'hook@1' },
  { type: 'before', callId: 'test.step@3', method: 'test.step', title: 'Azubi-Standard aus' },
  { type: 'before', callId: 'expect@4', parentId: 'test.step@3', method: 'expect', title: 'retried check' },
  { type: 'after', callId: 'expect@4', error: { message: 'polled once' } },
  { type: 'after', callId: 'test.step@3' },
  { type: 'before', callId: 'test.step@5', method: 'test.step', title: 'Kalender-Drag prüfen' },
  { type: 'after', callId: 'test.step@5', error: { message: 'hit point is covered' } },
  { type: 'before', callId: 'hook@6', method: 'hook', title: 'After Hooks' },
  { type: 'after', callId: 'hook@6' },
]);

const TEST_ID = 'tests/audit/wave-1/a5.spec.ts › A5 @AUDIT-W1-A5 › A5-07: Abdeckung';

function resultsWith(traces: { directory: string; name?: string; text?: string }[]): string {
  const scratch = temporaryDirectory('replay-checkpoint-');
  for (const trace of traces) {
    const directory = join(scratch, trace.directory);
    mkdirSync(directory);
    writeFileSync(
      join(directory, 'trace.zip'),
      zipOf([{ name: 'test.trace', text: trace.text ?? A5_TRACE, deflate: true }]),
    );
    if (trace.name)
      writeFileSync(join(directory, 'error-context.md'), `# Test info\n\n- Name: ${trace.name}\n`);
  }
  return scratch;
}

const networkChange = 'net::ERR_NETWORK_CHANGED';
const failure = 'Timed out waiting for the form.\nFailed step: Save';
const resource = (response: object) => ({ type: 'resource-snapshot', snapshot: { response } });
const networkEvent = lines([resource({ _failureText: networkChange })]);

function failedRun() {
  const repositoryRoot = temporaryDirectory('trace-network-');
  const { results } = browserRunPaths(repositoryRoot, 'failed');
  return {
    writeTrace: (name: string, zip: Buffer) => {
      mkdirSync(join(results, name), { recursive: true });
      writeFileSync(join(results, name, 'trace.zip'), zip);
    },
    summary: (message = failure) => browserFailureSummary({ repositoryRoot, runKey: 'failed', message }),
  };
}

const replay = (runKey: string, outcomeStatus: string | null, extra: object = {}) => ({
  runKey,
  lane: 'diagnostic',
  sourceRunKey: 'source',
  status: 'failed_retained',
  retainedAt: '2026-10-05T01:45:31.821Z',
  cleanedAt: null,
  outcomes: outcomeStatus ? [{ id: TEST_ID, status: outcomeStatus }] : [],
  ...extra,
});

test('a second replay of the same test on the same world is refused with the exact cleanup commands', () => {
  // A1-41 on 2026-09-24: the first replay ran the stage, the second met its stock movements.
  const problem = repeatedReplayProblem({
    sourceRunKey: 'source',
    selectedTestIds: [TEST_ID],
    suite: 'audit',
    grep: 'A5-07',
    runs: [
      replay('first-replay', 'failed'),
      replay('cleaned-replay', 'passed', { cleanedAt: '2026-10-05T02:00:00.000Z' }),
    ],
  });
  expect(problem).toContain('Diagnostic replay refused: first-replay (failed_retained), cleaned-replay');
  expect(problem).toContain(
    'Clean the world: bun run test:runs cleanup source && bun run test:runs cleanup first-replay\n',
  );
  expect(problem).toContain('bun run test:audit:focused --grep "A5-07"');
});
