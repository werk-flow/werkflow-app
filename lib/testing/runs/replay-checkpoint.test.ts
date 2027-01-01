import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { failedTestsWroteWorld } from '../runner/group-recovery';
import { repeatedReplayProblem, retainedTestStages } from './replay-checkpoint';
import { temporaryDirectory } from '../temporary-directory';

const TEST_ID = 'tests/audit/wave-1/a5.spec.ts › A5 @AUDIT-W1-A5 › A5-07: Abdeckung';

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

/** Results of failed tests as Playwright leaves them: a trace each, and a name where its error context has one. */
function resultsWith(traces: { events: object[]; name?: string; deflate?: boolean }[]): string {
  const resultsDirectory = temporaryDirectory('replay-checkpoint-');
  traces.forEach(({ events, name, deflate = true }, index) => {
    const directory = join(resultsDirectory, `test-${index}`);
    mkdirSync(directory);
    const text = events.map((event) => JSON.stringify(event)).join('\n');
    writeFileSync(
      join(directory, 'trace.zip'),
      zipOf([
        { name: 'resources/a.txt', text: 'stored', deflate: false },
        { name: 'test.trace', text, deflate },
      ]),
    );
    if (name) writeFileSync(join(directory, 'error-context.md'), `# Test info\n\n- Name: ${name}\n`);
  });
  return resultsDirectory;
}

const retainedStages = (...events: object[]) =>
  retainedTestStages({
    resultsDirectory: resultsWith([{ events }]),
    testId: TEST_ID,
    failedTestIds: [TEST_ID],
  });

test('a retained trace shows whether the test body started: hooks, their fixtures and attachments are no body', () => {
  const hooks = [
    { type: 'before', callId: 'hook@1', method: 'hook', title: 'Before Hooks' },
    { type: 'before', callId: 'fixture@2', parentId: 'hook@1', method: 'fixture', title: 'Fixture "page"' },
    { type: 'before', callId: 'attach@3', method: 'test.attach', title: 'Attach "screenshot"' },
  ];
  // Only a test that wrote to its world may be diagnosed on a fresh one (group-recovery.ts).
  expect(retainedStages()?.bodyStarted).toBe(false);
  expect(retainedStages(...hooks)?.bodyStarted).toBe(false);
  const action = { type: 'before', callId: 'click@4', method: 'click', title: 'Click' };
  expect(retainedStages(...hooks, action)?.bodyStarted).toBe(true);
});

test('a failed first step counts as a started body', () => {
  const stages = retainedStages(
    { type: 'before', callId: 'test.step@5', method: 'test.step', title: 'Kalender-Drag prüfen' },
    { type: 'after', callId: 'test.step@5', error: { message: 'hit point is covered' } },
  );
  expect(stages?.bodyStarted).toBe(true);
});

test('an unnamed uncompressed trace identifies a hook failure only when one test failed', () => {
  const hook = { type: 'before', callId: 'hook@1', method: 'hook', title: 'Before Hooks' };
  const click = { type: 'before', callId: 'click@2', method: 'click', title: 'Click' };
  const trace = (events: object[], failedTestIds: string[]) =>
    retainedTestStages({
      resultsDirectory: resultsWith([{ events, deflate: false }]),
      testId: TEST_ID,
      failedTestIds,
    });
  expect(trace([hook], [TEST_ID])?.bodyStarted).toBe(false);
  expect(trace([hook, click], [TEST_ID])?.bodyStarted).toBe(true);
  expect(trace([hook], [TEST_ID, 'other'])).toBeNull();
});

test('of several failed tests each finds its own trace by name, so a failure in the hooks wrote nothing', () => {
  const hook = { type: 'before', callId: 'hook@1', method: 'hook', title: 'Before Hooks' };
  const click = { type: 'before', callId: 'click@2', method: 'click', title: 'Click' };
  const other = 'tests/audit/wave-1/a5.spec.ts › A5 @AUDIT-W1-A5 › A5-08: Andere';
  const path = 'wave-1/a5.spec.ts >> A5 @AUDIT-W1-A5 >> ';
  const resultsDirectory = resultsWith([
    { name: `${path}A5-08: Andere`, events: [hook, click] },
    { name: `${path}A5-07: Abdeckung`, events: [hook] },
  ]);
  const wrote = (testId: string) =>
    failedTestsWroteWorld([
      retainedTestStages({ resultsDirectory, testId, failedTestIds: [TEST_ID, other] }),
    ]);
  expect(wrote(TEST_ID)).toBe(false);
  expect(wrote(other)).toBe(true);
});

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
      replay('first-replay', 'failed', { diagnosticWorld: 'retained' }),
      replay('cleaned-replay', 'passed', { cleanedAt: '2026-10-05T02:00:00.000Z' }),
      replay('other-world', 'failed', { sourceRunKey: 'elsewhere', diagnosticWorld: 'retained' }),
      replay('fresh-world', 'failed', { diagnosticWorld: 'fresh' }),
    ],
  });
  expect(problem).toContain('Diagnostic replay refused: first-replay (failed_retained), cleaned-replay');
  expect(problem).toContain(
    'Clean the world: bun run test:runs cleanup source && bun run test:runs cleanup first-replay\n',
  );
  expect(problem).toContain('bun run test:audit:focused --grep "A5-07"');
});
