import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  correctedShift,
  correctedShiftArbitrary,
  type Activity,
} from '@/lib/testing/fixtures/corrected-break-shifts';
import {
  approved,
  boundary,
  candidateFor,
  clockedOut,
  effectiveEntries,
  olderShift,
  together,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { sortTimeEntries } from '@/lib/time-tracking/effective-entries';
import type { TimeEntryStatus, TimeEntryType } from '@/lib/time-tracking/types';
import { isInEntryWindow, windowReadEnd } from '@/lib/time-tracking/work-sessions';
import { pairActivityIntervals } from '@werkflow/domain/activity-intervals';
import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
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

/**
 * The entries of one day of the time, read whole and read alone. A read of one day holds the entries up
 * to the midnight that closes it, and the corrections of the days around it with every fact they hold.
 */
function readOfDay(time: RecordedTime, day: string) {
  const window = { fromMs: berlinMidnightMs(day), toMs: berlinMidnightMs(addLocalDays(day, 1)) - 1 };
  const ofDay = (entries: RecordedTime['entries']) =>
    entries.filter((entry) => isInEntryWindow(entry, window));
  const read = time.entries.filter(({ timestamp }) => {
    const instant = Date.parse(timestamp);
    return instant >= window.fromMs && instant <= windowReadEnd(window.toMs);
  });
  return {
    whole: ofDay(effectiveEntries(time)),
    alone: ofDay(effectiveEntries({ ...time, entries: read })),
  };
}

const stretchArbitrary = fc.array(
  fc.record({ shift: correctedShiftArbitrary, daysLater: fc.integer({ min: 1, max: 2 }) }),
  { minLength: 2, maxLength: 3 },
);

// The review of werk-flow/werkflow-app#1619: a corrected break of yesterday split the break of today.
test('a day read alone counts as it does in the whole stretch, whatever a correction made of the days around it', () => {
  fc.assert(
    fc.property(stretchArbitrary, (stretch) => {
      let localDate = stretch[0]?.shift.localDate ?? '';
      const shifts = stretch.map(({ shift, daysLater }, index) => {
        if (index > 0) localDate = addLocalDays(localDate, daysLater);
        const isLast = index === stretch.length - 1;
        const capture = shift.capture === 'still running' && !isLast ? ('live' as const) : shift.capture;
        return correctedShift({ ...shift, capture, localDate }, `shift-${index}`);
      });
      const parts = shifts.flatMap(({ expected }) => expected);
      fc.pre(parts.every(({ startedAt }, index) => startedAt >= (parts[index - 1]?.until ?? 0)));
      const time = together(...shifts.map((shift) => shift.time));
      // Every day up to the end of the last part: the second day of a night may hold no start of a part.
      const dayOf = (instant: number) => formatBerlinLocalDate(new Date(instant));
      const lastDay = dayOf((parts.at(-1)?.until ?? 0) - 1);
      for (let day = dayOf(parts[0]?.startedAt ?? 0); day <= lastDay; day = addLocalDays(day, 1)) {
        const { whole, alone } = readOfDay(time, day);
        expect(alone).toEqual(whole);
      }
    }),
  );
});

// Work from 20:00 to 05:00, whose first break became work. The second day is read alone.
test.each<[name: string, corrected: [number, number], after: [number, number][], types: TimeEntryType[]]>([
  [
    'a break after midnight stays a break when the evening held a corrected one',
    [22, 23],
    [[26, 27]],
    ['break_start', 'break_end', 'clock_out'],
  ],
  ['a corrected break over midnight ends as work', [23.5, 24.5], [], ['clock_out', 'clock_in', 'clock_out']],
])('older time over midnight: %s', (_, corrected, after, types) => {
  const at = (hour: number) => berlinMidnightMs('2025-06-10') + hour * 60 * MINUTE_MS;
  const drawn = olderShift('night', at(20), [
    ...[corrected, ...after].flatMap(([from, until]) => [
      { kind: 'work' as const, until: at(from) },
      { kind: 'break' as const, until: at(until) },
    ]),
    { kind: 'work', until: at(29) },
  ]);
  // Time from before live capture was not closed and opened again at midnight.
  const night = { ...drawn, entries: drawn.entries.filter((entry) => !atMidnight(entry)) };
  const candidate = candidateFor(night, {
    kind: 'reclassify',
    source: night.entries.find(({ entryType }) => entryType === 'break_start')?.id ?? null,
    proposed: [boundary('break_start', at(corrected[0]), { activityKind: 'work' })],
  });
  if (!candidate) throw new Error('The correction was refused.');
  const { whole, alone } = readOfDay(approved(night, candidate), '2025-06-11');
  expect(alone).toEqual(whole);
  expect(alone.map(({ entryType }) => entryType)).toEqual(types);
});
