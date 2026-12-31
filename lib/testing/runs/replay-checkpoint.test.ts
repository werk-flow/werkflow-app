import { expect, test } from 'bun:test';
import { repeatedReplayProblem } from './replay-checkpoint';

const TEST_ID = 'tests/audit/wave-1/a5.spec.ts › A5 @AUDIT-W1-A5 › A5-07: Abdeckung';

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
