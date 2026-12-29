import { expect, test } from 'bun:test';
import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import { createStandInClock } from '../../e2e/stand-in-clock';
import { anna, JOB } from '../photos/fixtures';

test('in the stand-in only work and callout on the job block completion', () => {
  const capturedAt = '2026-12-24T11:00:00Z';
  for (const kind of ['travel', 'work', 'callout'] as const) {
    const clock = createStandInClock(() => 'Auftrag');
    const operation = {
      kind: TIME_TRANSITION_KIND,
      operationId: crypto.randomUUID(),
      capturedAt,
      sentAt: capturedAt,
      organizationId: anna.organizationId,
      payload: {
        action: 'start',
        expectedSessionId: null,
        expectedVersion: null,
        acknowledgeLong: false,
        selection: createActivitySelection(kind, JOB),
      },
    };
    expect(clock.take({ operations: [operation] }, false).results[0]?.code).toBe('accepted');
    expect(clock.runsOn(JOB)).toBe(kind !== 'travel');
  }
});
