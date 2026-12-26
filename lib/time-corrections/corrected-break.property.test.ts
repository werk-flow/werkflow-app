import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  correctedShift,
  correctedShiftArbitrary,
  type Activity,
} from '@/lib/testing/fixtures/corrected-break-shifts';
import { clockedOut, effectiveEntries, type RecordedTime } from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { sortTimeEntries } from '@/lib/time-tracking/effective-entries';
import type { TimeEntryStatus, TimeEntryType } from '@/lib/time-tracking/types';
import { pairActivityIntervals } from '@werkflow/domain/activity-intervals';
import { atMidnight } from './shift-end';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": an approved change of activity counts as the new activity, for each break of a shift.

/** The minutes of each activity, as the week and the Zeitkonto count them. What still runs has run until now. */
function countedMinutes(time: RecordedTime) {
  const minutesOf = (
    spans: ReadonlyArray<{ kind: string; from: string; to: string }>,
    ...kinds: Activity[]
  ) =>
    spans
      .filter(({ kind }) => kinds.some((counted) => counted === kind))
      .reduce((sum, { from, to }) => sum + (Date.parse(to) - Date.parse(from)) / MINUTE_MS, 0);
  const now = new Date(time.now);
  const week = pairActivityIntervals(effectiveEntries(time), now).map((interval) => {
    if (interval.state !== 'closed' && interval.state !== 'running') throw new Error(interval.state);
    return {
      kind: interval.kind,
      from: interval.start.timestamp,
      to: interval.end?.timestamp ?? now.toISOString(),
    };
  });
  // The Zeitkonto counts a shift once it has ended.
  const account = buildLegacyIntervals(effectiveEntries(clockedOut(time)), 'person-record').map(
    ({ activityKind, startedAt, endedAt }) => ({ kind: activityKind, from: startedAt, to: endedAt }),
  );
  return [week, account].map((spans) => ({
    work: minutesOf(spans, 'work'),
    callout: minutesOf(spans, 'callout'),
    break: minutesOf(spans, 'break'),
  }));
}

test('a break that corrections made work or a call-out counts as that, and every other part as recorded', () => {
  fc.assert(
    fc.property(correctedShiftArbitrary, (shift) => {
      const { time, expected } = correctedShift(shift);
      // Time that runs up to a midnight has not begun on the day it is read on.
      fc.pre(
        shift.capture !== 'still running' || !atMidnight({ timestamp: new Date(time.now).toISOString() }),
      );
      const minutesOf = (activity: Activity) =>
        expected
          .filter(({ kind }) => kind === activity)
          .reduce((sum, part) => sum + (part.until - part.startedAt) / MINUTE_MS, 0);
      const minutes = { work: minutesOf('work'), callout: minutesOf('callout'), break: minutesOf('break') };
      expect(countedMinutes(time)).toEqual([minutes, minutes]);
    }),
  );
});

/** Entries that wait for a decision or were refused, at or around the boundaries of the shift. */
const undecidedArbitrary = fc.array(
  fc.record({
    near: fc.nat(),
    minutes: fc.constantFrom(-1, 0, 0, 0, 1, 20),
    entryType: fc.constantFrom<TimeEntryType>('clock_in', 'clock_out', 'break_start', 'break_end'),
    status: fc.constantFrom<TimeEntryStatus>('pending', 'rejected', 'pending_delete'),
  }),
  { minLength: 1, maxLength: 3 },
);

test('an entry that waits or was refused changes nothing of a corrected break, and stays as it is', () => {
  fc.assert(
    fc.property(correctedShiftArbitrary, undecidedArbitrary, (shift, undecided) => {
      const { time } = correctedShift(shift);
      const counted = effectiveEntries(time);
      const others = undecided.map(({ near, minutes, entryType, status }, index) => ({
        ...recordedEntry(
          `undecided-${index}`,
          entryType,
          Date.parse(counted[near % counted.length]?.timestamp ?? '') + minutes * MINUTE_MS,
        ),
        status,
      }));
      expect(effectiveEntries({ ...time, entries: [...time.entries, ...others] })).toEqual(
        sortTimeEntries([...counted, ...others]),
      );
    }),
  );
});
