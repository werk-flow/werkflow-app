import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { repeatedReplayProblem, retainedTestStages } from './replay-checkpoint';
import { temporaryDirectory } from '../temporary-directory';

const TEST_ID = 'tests/audit/wave-1/a5.spec.ts › A5 @AUDIT-W1-A5 › A5-07: Abdeckung';

/** A deflated `test.trace` alone in an archive, in the layout Playwright writes. */
function traceZip(text: string): Buffer {
  const name = Buffer.from('test.trace');
  const data = deflateRawSync(text);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

function retainedStages(...events: object[]) {
  const resultsDirectory = temporaryDirectory('replay-checkpoint-');
  mkdirSync(join(resultsDirectory, 'only'));
  writeFileSync(
    join(resultsDirectory, 'only/trace.zip'),
    traceZip(events.map((event) => JSON.stringify(event)).join('\n')),
  );
  return retainedTestStages({ resultsDirectory, testId: TEST_ID, failedTestIds: [TEST_ID] });
}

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
