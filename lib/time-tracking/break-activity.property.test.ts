import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  activityMinutesArbitrary,
  breakActivityFactsArbitrary,
  pastDateArbitrary,
} from '@/lib/testing/break-activity-arbitraries';
import { readerMinutes } from '@/lib/testing/fixtures/shift-ended-in-break';
import { MINUTE_MS } from '@/lib/testing/time-correction-arbitraries';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import { createActivitySelection, type TimeSegmentFact } from './segments';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": a fact that starts or continues time and carries the activity "break" is break up
// to the next fact, in the weekly view as in the Zeitkonto. Other time keeps its minutes.

/** A live-captured session of activities in a row, most of them near or over a Berlin midnight. */
const sessionArbitrary = fc
  .tuple(
    pastDateArbitrary,
    fc.integer({ min: -300, max: 60 }),
    fc.array(
      fc.record({
        kind: fc.constantFrom('work' as const, 'callout' as const, 'break' as const),
        minutes: activityMinutesArbitrary,
      }),
      { minLength: 1, maxLength: 6 },
    ),
  )
  .map(([localDate, startMinutes, draws]) => {
    let instant = berlinMidnightMs(localDate) + startMinutes * MINUTE_MS;
    const segments = draws.map(({ kind, minutes }, index): TimeSegmentFact => {
      const startedAt = new Date(instant).toISOString();
      instant += minutes * MINUTE_MS;
      return {
        ...(kind === 'break' ? createActivitySelection('break') : createActivitySelection(kind)),
        id: `segment-${index}`,
        sessionId: 'session',
        organizationId: 'org',
        employeeRecordId: 'person-record',
        startedAt,
        endedAt: new Date(instant).toISOString(),
      };
    });
    const minutesOf = (onBreak: boolean) =>
      draws
        .filter(({ kind }) => (kind === 'break') === onBreak)
        .reduce((sum, { minutes }) => sum + minutes, 0);
    return { segments, minutes: { work: minutesOf(false), rest: minutesOf(true) } };
  });

describe('The weekly view and the Zeitkonto', () => {
  test('count the same work and break, whichever facts carry the activity "break"', () => {
    fc.assert(
      fc.property(breakActivityFactsArbitrary, (facts) => {
        const { weeklyView, timeAccount } = readerMinutes(facts);
        expect(weeklyView).toEqual(timeAccount);
      }),
    );
  });

  test('count live-captured time as it ran, breaks over midnight included', () => {
    fc.assert(
      fc.property(sessionArbitrary, ({ segments, minutes }) => {
        const facts = segments.flatMap(
          (segment) => createSegmentCorrectionSnapshot(segment, segments, 'person').facts,
        );
        expect(readerMinutes(facts)).toEqual({ weeklyView: minutes, timeAccount: minutes });
      }),
    );
  });
});
