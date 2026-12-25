import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  approved,
  boundary,
  candidateFor,
  clockedOut,
  effectiveEntries,
  liveShift,
  olderShift,
  refusalOf,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { sortTimeEntries } from '@/lib/time-tracking/effective-entries';
import { calculateBreakSessions, calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import type { TimeEntryStatus, TimeEntryType } from '@/lib/time-tracking/types';
import { getLocalDayEnd } from '@werkflow/domain/berlin';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { atMidnight } from './shift-end';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": an approved change of activity counts as the new activity, for each break of a shift.

type Activity = 'work' | 'callout' | 'break';

/** A shift of work and breaks in turn, each with what a correction makes of it, a break only. */
const shiftArbitrary = fc.record({
  localDate: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
  start: fc.integer({ min: 0, max: 23 * 60 }),
  startsWithBreak: fc.boolean(),
  parts: fc.array(
    fc.record({
      minutes: fc.integer({ min: 1, max: 240 }),
      becomes: fc.constantFrom<Activity>('break', 'work', 'callout'),
    }),
    { minLength: 1, maxLength: 6 },
  ),
  capture: fc.constantFrom('live', 'live', 'still running', 'older'),
});

/** The source that a correction of the break at `index` names. */
function sourceOf(time: RecordedTime, index: number, startedAt: number): string | undefined {
  const isSource = ({ entryType, timestamp }: (typeof time.entries)[number]) =>
    entryType === 'break_start' && Date.parse(timestamp) === startedAt;
  return time.segments[index]?.id ?? time.entries.find(isSource)?.id;
}

/** The shift with its corrections approved, and what each of its parts then counts as. */
function correctedShift({
  localDate,
  start,
  startsWithBreak,
  parts,
  capture,
}: typeof shiftArbitrary extends fc.Arbitrary<infer Shift> ? Shift : never) {
  const from = berlinMidnightMs(localDate) + start * MINUTE_MS;
  // Each older entry is a source of its own, so a break over midnight there is two.
  const length = parts.reduce((sum, { minutes }) => sum + minutes, 0);
  fc.pre(capture !== 'older' || start + length < 22 * 60);
  let until = from;
  const recorded = parts.map(({ minutes, becomes }, index) => {
    const startedAt = until;
    until += minutes * MINUTE_MS;
    const isBreak = (index % 2 === 0) === startsWithBreak;
    return { kind: isBreak ? ('break' as const) : ('work' as const), becomes, startedAt, until };
  });
  const pieces = recorded.map(({ kind, until: end }, index): Piece => {
    const runs = capture === 'still running' && index === recorded.length - 1;
    return { kind, until: runs ? null : end };
  });
  let time =
    capture === 'older' ? olderShift('shift', from, pieces) : liveShift('shift', from, pieces, until);
  const expected = recorded.map(({ kind, becomes, startedAt, until: end }, index) => {
    const source = kind === 'break' && becomes !== 'break' ? sourceOf(time, index, startedAt) : undefined;
    const candidate =
      source === undefined
        ? null
        : candidateFor(time, {
            kind: 'reclassify',
            source,
            proposed: [boundary('break_start', startedAt, { activityKind: becomes })],
          });
    const isApproved = candidate !== null && refusalOf(time, candidate) === null;
    if (isApproved) time = approved(time, candidate);
    return { kind: isApproved ? becomes : kind, wasCorrected: isApproved, startedAt, until: end };
  });
  // Every corrected break of live capture is accepted.
  if (capture !== 'older')
    expect(expected.map(({ kind }) => kind)).toEqual(
      recorded.map(({ kind, becomes }) => (kind === 'break' ? becomes : kind)),
    );
  return { time: clockedOut(time), expected };
}

/** The minutes of each activity, as the week and the Zeitkonto count them. */
function countedMinutes(time: RecordedTime) {
  const entries = effectiveEntries(time);
  const week = (sessions: readonly { durationMinutes: number | null }[]) =>
    sessions.reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0);
  const account = (kind: Activity) =>
    buildLegacyIntervals(entries, 'person-record')
      .filter(({ activityKind }) => activityKind === kind)
      .reduce(
        (sum, { startedAt, endedAt }) => sum + (Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS,
        0,
      );
  return {
    week: { work: week(calculateWorkSessions(entries)), break: week(calculateBreakSessions(entries)) },
    account: { work: account('work'), callout: account('callout'), break: account('break') },
  };
}

/** The same minutes, from what each part of the shift counts as. */
function expectedMinutes(parts: ReadonlyArray<{ kind: Activity; startedAt: number; until: number }>) {
  const minutesOf = (...kinds: Activity[]) =>
    parts
      .filter(({ kind }) => kinds.includes(kind))
      .reduce((sum, part) => sum + (part.until - part.startedAt) / MINUTE_MS, 0);
  return {
    week: { work: minutesOf('work', 'callout'), break: minutesOf('break') },
    account: { work: minutesOf('work'), callout: minutesOf('callout'), break: minutesOf('break') },
  };
}

test('a break that corrections made work or a call-out counts as that, and every other part as recorded', () => {
  fc.assert(
    fc.property(shiftArbitrary, (shift) => {
      const { time, expected } = correctedShift(shift);
      expect(countedMinutes(time)).toEqual(expectedMinutes(expected));
    }),
  );
});

test('a real break entered inside such time takes its minute from that time alone', () => {
  fc.assert(
    fc.property(shiftArbitrary, fc.nat(), fc.nat(), (shift, place, offset) => {
      const { time, expected } = correctedShift(shift);
      const long = expected.filter(
        ({ wasCorrected, startedAt, until }) => wasCorrected && until - startedAt >= 3 * MINUTE_MS,
      );
      const part = long[place % long.length];
      fc.pre(part !== undefined);
      const lastStart = (part.until - part.startedAt) / MINUTE_MS - 2;
      const from = part.startedAt + (1 + (offset % lastStart)) * MINUTE_MS;
      const until = from + MINUTE_MS;
      const resumed = Math.min(getLocalDayEnd(new Date(from)).getTime() + 1, part.until);
      // The boundaries of time over midnight stand there, and no second entry takes their minute.
      fc.pre([from, until].every((instant) => !atMidnight({ timestamp: new Date(instant).toISOString() })));
      const entered = [
        recordedEntry('entered-start', 'break_start', from),
        recordedEntry('entered-end', 'break_end', until),
      ];
      expect(countedMinutes({ ...time, entries: [...time.entries, ...entered] })).toEqual(
        expectedMinutes([
          ...expected.filter((other) => other !== part),
          { ...part, until: from },
          { kind: 'break', startedAt: from, until },
          // Work follows an older break end, also inside a call-out, which goes on at midnight.
          { kind: 'work', startedAt: until, until: resumed },
          { ...part, startedAt: resumed },
        ]),
      );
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
    fc.property(shiftArbitrary, undecidedArbitrary, (shift, undecided) => {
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
