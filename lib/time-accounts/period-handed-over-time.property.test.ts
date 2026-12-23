import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  breakOverWorkSeconds,
  corrected,
  liveSession,
  type LiveTime,
  olderTime,
  segmentEdit,
  weekMissesEnd,
  weekSeconds,
  workAfterBreakMissesEnd,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { DAYS, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { validateDayEntrySequence } from '@/lib/time-tracking/validation';

// docs/features/time-tracking.md, "Time accounts": the Zeitkonto counts the same work and break as
// the week. When a person goes on or ends with live capture while older time is open, the clock
// writes that time's end. On a day of a corrected live session it counts like any recorded entry.

const ownProcess = inOwnPeriodProcess(import.meta.path);

type Entries = ReadonlyArray<readonly [TimeEntryType, number]>;

/** What the clock wrote to end older time; an edit can change its type and time later. */
const written = (entries: Entries): TimeEntry[] =>
  olderTime(entries).map((entry) => ({ ...entry, id: `written-${entry.id}` }));

/** Live work with its end corrected to a quarter of an hour later. */
const laterEnd = (start: number, end: number): LiveTime =>
  corrected(
    { segments: liveSession('live', start, [{ activity: WORK, until: end }]), applications: [] },
    segmentEdit('live-0', 'clock_out', end + 15 * 60_000),
  );
const fromTen = laterEnd(at('10:00'), at('14:00'));
const fromNoon = laterEnd(at('12:00'), at('14:00'));

const WEEK_ENDS: Partial<Record<TimeEntryType, readonly TimeEntryType[]>> = {
  clock_in: ['break_start', 'clock_out'],
  break_start: ['break_end', 'clock_out'],
  break_end: ['break_start', 'clock_out'],
};

/** Two older entries always pair, unlike in the week; so where the week pairs them otherwise, the clock wrote one. */
function markWritten(draws: ReadonlyArray<{ entry: TimeEntry; isWritten: boolean }>) {
  const written = new Set(draws.flatMap(({ entry, isWritten }) => (isWritten ? [entry.id] : [])));
  const approved = draws
    .map(({ entry }) => entry)
    .filter(({ status }) => status === 'approved')
    .sort(compareTimeEntries);
  for (const [index, entry] of approved.entries()) {
    const next = approved[index + 1];
    if (!next || entry.entryType === 'clock_out' || written.has(entry.id)) continue;
    const pairs =
      WEEK_ENDS[entry.entryType]?.includes(next.entryType) &&
      entryBusinessDate(entry) === entryBusinessDate(next);
    if (!pairs) written.add(next.id);
  }
  const { handOvers = [], older = [] } = Object.groupBy(
    draws.map(({ entry }) => entry),
    ({ id }) => (written.has(id) ? 'handOvers' : 'older'),
  );
  return { handOvers, older };
}

/**
 * A corrected live session by day or over midnight, and before or after it up to six older entries of
 * any type, some written by the clock, some rejected, the last one also at midnight. A start of the
 * day before can still be open.
 */
const handedOverArbitrary: fc.Arbitrary<LiveTime> = fc
  .record({
    live: fc.constantFrom(fromNoon, laterEnd(at('20:00'), at('04:00', 1))),
    place: fc.constantFrom('before', 'after'),
    isOpenBefore: fc.boolean(),
    endsAtMidnight: fc.boolean(),
    entries: fc.array(
      fc.record({
        entryType: fc.constantFrom('clock_in', 'break_start', 'break_end', 'clock_out', 'clock_out'),
        minutes: fc.integer({ min: 1, max: 90 }),
        isWritten: fc.boolean(),
        isRejected: fc.constantFrom(false, false, false, true),
      }),
      { minLength: 1, maxLength: 5 },
    ),
  })
  .map(({ live, place, isOpenBefore, endsAtMidnight, entries }) => {
    const isNight = live !== fromNoon;
    const day = place === 'after' && isNight ? 1 : 0;
    let now = place === 'before' ? at('01:00') : isNight ? at('05:00', 1) : at('15:00');
    const drawn = entries.map(({ entryType, minutes, isWritten, isRejected }) => ({
      type: entryType,
      instant: (now += minutes * 60_000),
      isWritten,
      isRejected,
    }));
    if (place === 'after' && endsAtMidnight)
      drawn.push({ type: 'clock_out', instant: at('00:00', day + 1), isWritten: true, isRejected: false });
    if (isOpenBefore)
      drawn.unshift({ type: 'clock_in', instant: at('07:00', -1), isWritten: false, isRejected: false });
    const beside = olderTime(drawn.map(({ type, instant }) => [type, instant]));
    return {
      ...live,
      ...markWritten(
        beside.map((entry, index) => ({
          entry: drawn[index]?.isRejected ? { ...entry, status: 'rejected' } : entry,
          isWritten: drawn[index]?.isWritten ?? false,
        })),
      ),
    };
  });

/** Whether the older entries that count are on each day a sequence the clock accepts, up to its clock-out. */
const isComplete = ({ older = [], handOvers = [] }: LiveTime): boolean =>
  [
    ...Map.groupBy(
      [...older, ...handOvers].filter(({ status }) => status === 'approved').sort(compareTimeEntries),
      entryBusinessDate,
    ).values(),
  ].every((entries) => entries.at(-1)?.entryType === 'clock_out' && validateDayEntrySequence(entries).valid);

if (ownProcess)
  describe('Older open time that live capture ended, on a day of a corrected session', () => {
    test.each([
      ['the person went on', fromTen, [['clock_in', at('07:00')]], [['clock_out', at('10:00')]], 435, 0, []],
      [
        'the person ended, and came back later',
        fromNoon,
        [['clock_in', at('07:00')]],
        [['clock_out', at('10:00')]],
        315,
        0,
        [],
      ],
      [
        'the older time was left open the day before: it blocks and adds nothing',
        fromTen,
        [['clock_in', at('07:00', -1)]],
        [['clock_out', at('10:00')]],
        255,
        0,
        ['missing_clock'],
      ],
      [
        'the office made the end a break end: the older time has no end, and that blocks',
        fromTen,
        [['clock_in', at('07:00')]],
        [['break_end', at('10:00')]],
        255,
        0,
        ['missing_clock'],
      ],
      [
        'the office made the end a break start, and the clock ended the break',
        fromNoon,
        [['clock_in', at('07:00')]],
        [
          ['break_start', at('10:00')],
          ['clock_out', at('10:30')],
        ],
        315,
        30,
        [],
      ],
      [
        'the office made the end a start and added the end',
        fromTen,
        [['clock_out', at('10:00')]],
        [['clock_in', at('07:00')]],
        435,
        0,
        [],
      ],
      [
        'the clock ended it at midnight',
        laterEnd(at('07:00'), at('10:00')),
        [['clock_in', at('20:00')]],
        [['clock_out', at('00:00', 1)]],
        435,
        0,
        [],
      ],
      [
        'the live session began the evening before',
        laterEnd(at('20:00', -1), at('04:00')),
        [['clock_in', at('07:00')]],
        [['clock_out', at('10:00')]],
        675,
        0,
        [],
      ],
    ] satisfies Array<[string, LiveTime, Entries, Entries, number, number, string[]]>)(
      '%s',
      async (_name, live, older, clockWritten, work, rest, blocked) => {
        const time = { ...live, older: olderTime(older), handOvers: written(clockWritten) };
        expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
        const prepared = await prepareLiveTime(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, blocked]);
      },
    );

    test('a rejected start of the day never lets the clock end time of the day before', async () => {
      const [open, rejected] = olderTime([
        ['clock_in', at('07:00', -1)],
        ['clock_in', at('08:00')],
      ]);
      if (!open || !rejected) throw new Error('two entries');
      const prepared = await prepareLiveTime({
        ...fromTen,
        older: [open, { ...rejected, status: 'rejected' }],
        handOvers: written([['clock_out', at('10:00')]]),
      });
      expect([prepared.work / 60, prepared.blocked]).toEqual([255, ['missing_clock']]);
    });

    test('without a correction it counts as before: the older time blocks', async () => {
      const prepared = await prepareLiveTime({
        segments: liveSession('live', at('10:00'), [{ activity: WORK, until: at('14:00') }]),
        older: olderTime([['clock_in', at('07:00')]]),
        handOvers: written([['clock_out', at('10:00')]]),
        applications: [],
      });
      expect([prepared.work / 60, prepared.blocked]).toEqual([240, ['missing_clock']]);
    });

    test('a break that lost its end before a clock-in counts nothing and blocks; the week lets it run on over the work', async () => {
      const older: Entries = [
        ['clock_in', at('07:00')],
        ['break_start', at('10:00')],
      ];
      // Live work from 12:00 to 14:15. The week ends the break of 10:00 at 14:15.
      for (const time of [
        { ...fromNoon, older: olderTime(older) },
        { ...fromNoon, older: olderTime(older.slice(0, 1)), handOvers: written(older.slice(1)) },
      ]) {
        const prepared = await prepareLiveTime(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([
          180 + 135,
          0,
          ['missing_clock'],
        ]);
        expect(weekSeconds(time, DAYS)).toEqual({ work: 315 * 60, rest: 255 * 60 });
        expect(breakOverWorkSeconds(time, DAYS)).toBe(255 * 60);
      }
    });

    test('entries of any type and status count the hours of the week, and a missing end blocks', async () => {
      await fc.assert(
        fc.asyncProperty(handedOverArbitrary, async (time) => {
          const { work, rest, blocked } = await prepareLiveTime(time);
          const missesEnd = weekMissesEnd(time, DAYS) || workAfterBreakMissesEnd(time, DAYS);
          const week = weekSeconds(time, DAYS);
          // The one difference: a break that lost its end counts nothing here, and it blocks.
          const overWork = breakOverWorkSeconds(time, DAYS);
          expect({ work, rest }).toEqual({ work: week.work, rest: week.rest - overWork });
          if (overWork > 0) expect(blocked).toEqual(['missing_clock']);
          if (missesEnd || blocked.length > 0) expect(blocked).toEqual(['missing_clock']);
          if (isComplete(time) && !missesEnd) expect(blocked).toEqual([]);
        }),
      );
    });
  });
