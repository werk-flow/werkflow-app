import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { readerMinutes } from '@/lib/testing/fixtures/shift-ended-in-break';
import { MINUTE_MS, correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import type { TimeCorrectionFact } from '@/lib/time-corrections/types';
import { createActivitySelection, type TimeSegmentFact } from './segments';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": a fact that starts or continues time and carries the activity "break" is break up
// to the next fact, in the weekly view as in the Zeitkonto. Other time keeps its minutes.

// The weekly view leaves out entries that lie in the future.
const dateArbitrary = berlinDateArbitrary.filter((localDate) => localDate < '2026-01-01');
const minutesArbitrary = fc.integer({ min: 1, max: 120 });

/** What a fact may be followed by: time starts, pauses, goes on and ends. */
const FOLLOWERS = {
  clock_in: ['break_start', 'clock_out'],
  break_start: ['break_end', 'clock_out'],
  break_end: ['break_start', 'clock_out', 'clock_in'],
  clock_out: ['clock_in'],
} as const satisfies Record<TimeCorrectionFact['entryType'], readonly TimeCorrectionFact['entryType'][]>;

/** Time of one day, closed or still open, each fact that starts or continues time carrying work or a break. */
const factsArbitrary = fc
  .tuple(
    dateArbitrary,
    fc.array(fc.record({ pick: fc.nat(), minutes: minutesArbitrary, onBreak: fc.boolean() }), {
      minLength: 2,
      maxLength: 9,
    }),
    fc.boolean(),
  )
  .map(([localDate, draws, open]) => {
    let instant = berlinMidnightMs(localDate);
    const facts: TimeCorrectionFact[] = [];
    const add = (entryType: TimeCorrectionFact['entryType'], onBreak: boolean) =>
      facts.push(
        correctionFact(
          `fact-${facts.length}`,
          entryType,
          instant,
          onBreak || entryType === 'break_start'
            ? { activityKind: 'break', activity: createActivitySelection('break') }
            : {},
        ),
      );
    for (const { pick, minutes, onBreak } of draws) {
      const last = facts.at(-1);
      // A break end that carries work hands over to a clock-in only at its own instant.
      const followers = FOLLOWERS[last?.entryType ?? 'clock_out'].filter(
        (entryType) =>
          entryType !== 'clock_in' || last?.entryType !== 'break_end' || last.activityKind === 'break',
      );
      add(followers[pick % followers.length] ?? 'clock_in', onBreak);
      instant += minutes * MINUTE_MS;
    }
    if (!open && facts.at(-1)?.entryType !== 'clock_out') add('clock_out', false);
    return facts;
  });

/** A live-captured session of activities in a row, most of them near or over a Berlin midnight. */
const sessionArbitrary = fc
  .tuple(
    dateArbitrary,
    fc.integer({ min: -300, max: 60 }),
    fc.array(
      fc.record({
        kind: fc.constantFrom('work' as const, 'callout' as const, 'break' as const),
        minutes: minutesArbitrary,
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
      fc.property(factsArbitrary, (facts) => {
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
