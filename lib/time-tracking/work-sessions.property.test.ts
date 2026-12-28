import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays } from '@werkflow/domain/berlin';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { RECORDED_DAY_CLOCK, recordedDayArbitrary } from '@/lib/testing/time-entry-arbitraries';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { addsWorkOnStampedTime } from '@/lib/time-corrections/added-overlap';
import { jobTimePairs } from './activity-intervals';
import { checkOtherTime, keepsOtherWork } from './entry-block-rules';
import { collectJobWorkSessions } from './job-work-sessions';
import type { TimeEntry } from './types';
import { calculateBreakSessions, calculateWorkSessions, runsWithoutGapSince } from './work-sessions';

// Property tests (docs/technical/testing.md, "Property tests"). The rules come from
// docs/features/time-tracking.md, "Activities" and "Targets": recorded work runs from a start to
// the next clock-out or break of that day, breaks are not work, an earlier start without an end
// stays uncounted, and rejected entries or pending deletions never count.

beforeAll(() => setSystemTime(RECORDED_DAY_CLOCK));
afterAll(() => setSystemTime());

const sum = (values: ReadonlyArray<number | null>): number =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);

const shuffledDay = recordedDayArbitrary.chain((day) =>
  fc.tuple(fc.constant(day), fc.shuffledSubarray(day.entries, { minLength: day.entries.length })),
);

describe('Today’s starts without an end', () => {
  const at = (time: string) => Date.parse(`2026-09-07T${time}:00+02:00`);
  const morning = recordedEntry('morning', 'clock_in', at('08:00'), { jobId: 'job' });
  const noon = recordedEntry('noon', 'clock_in', at('12:00'), { jobId: 'job' });
  const work: TimeEntry = { ...morning, canonicalSegmentId: 'work', sourceKind: 'canonical_segment' };
  const running: TimeEntry = { ...work, isRunning: true };
  const manual = [
    recordedEntry('in', 'clock_in', at('12:30'), { isManual: true, jobId: 'job' }),
    recordedEntry('out', 'clock_out', at('13:00'), { isManual: true }),
  ];
  const open = (entries: TimeEntry[]) =>
    calculateWorkSessions(entries).flatMap(({ clockIn, clockOut, isOrphan }) =>
      clockIn && !clockOut && !isOrphan ? [clockIn] : [],
    );

  beforeAll(() => setSystemTime(at('17:00')));
  afterAll(() => setSystemTime(RECORDED_DAY_CLOCK));

  test('a shift read at its own start ignores a forgotten start of the same day', () => {
    const start = new Date(at('17:00')).toISOString();
    expect(runsWithoutGapSince([morning], start)).toBe(start);
  });

  test('a switch to travel keeps the start of live work around a manual shift', () => {
    const end = recordedEntry('end', 'clock_out', at('15:00'), { canonicalSegmentId: 'work' });
    const travel = recordedEntry('travel', 'clock_in', at('15:00'), {
      canonicalSegmentId: 'travel',
      activityKind: 'travel',
      isRunning: true,
    });
    expect(runsWithoutGapSince([work, ...manual, end, travel], travel.timestamp)).toBe(work.timestamp);
  });

  test('only the last unpaired start of a person counts live on the job', () => {
    expect(open([noon, morning])).toEqual([noon]);
  });

  test('a closed manual shift leaves the surrounding work open even without a running marker', () => {
    expect(open([work, ...manual])).toEqual([work]);
  });

  test.each([
    ['recorded', running],
    ['corrected', { ...work, correctionApplicationId: 'edit' }],
  ] as const)('a marker for another job cannot take the %s live start on a corrected day', (_, start) => {
    const other = manual.map((entry) => ({ ...entry, jobId: 'other' }));
    const pairs = jobTimePairs([start, ...other], 'job', new Date(at('13:05')), new Set(['work']));
    const sessions = collectJobWorkSessions(pairs, 'job');
    expect(sessions).toMatchObject([{ clockIn: start, clockOut: null, isOrphan: false }]);
    expect(pairs.filter((entry) => entry.isRunning).map((entry) => entry.id)).toEqual([start.id]);
  });

  test('only the marked work runs while the manual end is still ahead', () => {
    setSystemTime(at('12:45'));
    try {
      expect(open([running, ...manual])).toEqual([running]);
    } finally {
      setSystemTime(at('17:00'));
    }
  });

  test('the overlap check still protects each unpaired manual block on its own', () => {
    const blocks = (start: string, end: string) => [
      { ...morning, isManual: true },
      { ...noon, isManual: true },
      recordedEntry('in', 'clock_in', at(start)),
      recordedEntry('out', 'clock_out', at(end)),
    ];
    expect(
      addsWorkOnStampedTime({
        userId: morning.userId,
        organizationId: morning.organizationId,
        window: { fromMs: at('00:00'), toMs: at('23:59') },
        before: blocks('06:00', '07:00'),
        after: blocks('09:00', '10:00'),
        stamped: [],
        applications: [],
        now: at('17:00'),
      }),
    ).toBe(true);
  });

  test('calendar edits cannot take the end of another block beside an unpaired start', () => {
    const end = recordedEntry('end', 'clock_out', at('14:00'));
    const later = recordedEntry('later', 'clock_in', at('13:00'));
    const recorded = [morning, noon, later, end];
    const kept = [morning, noon, later];
    const edit = {
      userId: morning.userId,
      organizationId: morning.organizationId,
      entries: [{ id: morning.id, version: morning.updatedAt }],
      changes: [],
      removedIds: [end.id],
      addedBreaks: [],
    };
    const day = (entries: TimeEntry[]) => ({ week: [entries], period: [entries] });
    expect(checkOtherTime(edit, day(recorded), day(kept), [])).toEqual({ error: 'block_changes_other_time' });
    expect(keepsOtherWork(edit, morning.id, { recorded, kept })).toBe(false);
  });
});

describe('A recorded day’s sessions', () => {
  test('count every work run and every break exactly once, in any input order', () => {
    fc.assert(
      fc.property(shuffledDay, ([day, shuffled]) => {
        const work = calculateWorkSessions(shuffled);
        const breaks = calculateBreakSessions(shuffled);
        expect(work.map((session) => session.durationMinutes)).toEqual(day.runs);
        expect(work.map((session) => session.jobId)).toEqual(day.runJobs);
        expect(work.some((session) => session.isOrphan)).toBe(false);
        expect(sum(breaks.map((session) => session.durationMinutes))).toBe(day.breakMinutes);
        expect(breaks).toHaveLength(day.breaks);
      }),
    );
  });

  test('stay the same when an entry is added and then rejected or withdrawn', () => {
    fc.assert(
      fc.property(
        recordedDayArbitrary,
        fc.nat(),
        fc.constantFrom('rejected', 'pending_delete'),
        fc.constantFrom('clock_in', 'clock_out', 'break_start', 'break_end'),
        (day, at, status, entryType) => {
          const [first] = day.entries;
          if (!first) throw new Error('a recorded day has entries');
          const last = day.entries.at(-1) ?? first;
          const start = Date.parse(first.timestamp);
          const instant = start + (at % (Date.parse(last.timestamp) - start + 1));
          const cancelled: TimeEntry = {
            ...first,
            id: '00000000-0000-4000-8000-ffffffffffff',
            entryType,
            timestamp: new Date(instant).toISOString(),
            status,
          };
          const withCancelled = [...day.entries, cancelled];
          expect(calculateWorkSessions(withCancelled)).toEqual(calculateWorkSessions(day.entries));
          expect(calculateBreakSessions(withCancelled)).toEqual(calculateBreakSessions(day.entries));
        },
      ),
    );
  });

  test('leave an earlier day’s start without its clock-out uncounted, as „Ende fehlt“', () => {
    fc.assert(
      fc.property(recordedDayArbitrary, (day) => {
        const withoutEnd = day.entries.slice(0, -1);
        const work = calculateWorkSessions(withoutEnd);
        const unclosed = work.at(-1);
        expect(unclosed?.durationMinutes).toBeNull();
        expect(unclosed?.isOrphan).toBe(true);
        expect(sum(work.map((session) => session.durationMinutes))).toBe(
          day.workMinutes - (day.runs.at(-1) ?? 0),
        );
      }),
    );
  });

  test('leave a stamped break unpaired and inactive when another clock-in follows', () => {
    const start = Date.parse('2026-09-07T08:00:00Z');
    const breakStart = recordedEntry('break', 'break_start', start);
    fc.assert(
      fc.property(fc.boolean(), fc.integer({ min: 1, max: 600 }), (tiedClockOut, gap) => {
        const next = start + gap * MINUTE_MS;
        const breaks = calculateBreakSessions([
          breakStart,
          ...(tiedClockOut ? [recordedEntry('out', 'clock_out', start)] : []),
          recordedEntry('later-in', 'clock_in', next),
          recordedEntry('later-out', 'clock_out', next + 60 * MINUTE_MS),
        ]);
        expect(breaks).toMatchObject([{ breakStart, breakEnd: null, durationMinutes: null, isOpen: false }]);
      }),
      { examples: [[true, 60]] },
    );
  });

  test('a new shift read at its start does not run from an earlier unpaired break', () => {
    const entries = [
      recordedEntry('in', 'clock_in', Date.parse('2026-09-07T06:00:00Z')),
      recordedEntry('break', 'break_start', Date.parse('2026-09-07T10:00:00Z')),
      recordedEntry('later-in', 'clock_in', Date.parse('2026-09-07T10:30:00Z')),
      recordedEntry('later-out', 'clock_out', Date.parse('2026-09-07T14:00:00Z')),
    ];
    const start = '2026-09-07T15:00:00.000Z';
    setSystemTime(new Date(start));
    try {
      expect(runsWithoutGapSince(entries, start)).toBe(start);
    } finally {
      setSystemTime(RECORDED_DAY_CLOCK);
    }
  });

  test('close a start with a clock-out at the next midnight, and orphan it past that midnight', () => {
    // After every drawn day, so no entry is still ahead.
    setSystemTime(new Date(Date.UTC(2101, 0, 1)));
    try {
      fc.assert(
        fc.property(
          berlinDateArbitrary,
          fc.integer({ min: 1, max: 600 }),
          fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 600 * 60_000 })),
          (date, minutesBeforeMidnight, millisecondsPastMidnight) => {
            const midnight = berlinMidnightMs(addLocalDays(date, 1));
            const entry = (entryType: 'clock_in' | 'clock_out', instant: number, id: string): TimeEntry => ({
              id,
              userId: 'user-1',
              organizationId: 'organization-1',
              entryType,
              timestamp: new Date(instant).toISOString(),
              isManual: false,
              jobId: null,
              status: 'approved',
              reviewedBy: null,
              reviewedAt: null,
              createdAt: new Date(instant).toISOString(),
              updatedAt: new Date(instant).toISOString(),
            });
            const work = calculateWorkSessions([
              entry('clock_in', midnight - minutesBeforeMidnight * 60_000, 'start'),
              entry('clock_out', midnight + millisecondsPastMidnight, 'end'),
            ]);
            if (millisecondsPastMidnight === 0) {
              // The split at midnight closes the day's slice there: the minutes stay on the day.
              expect(work.map((session) => session.durationMinutes)).toEqual([minutesBeforeMidnight]);
            } else {
              // A real gap: the start stays uncounted, as „Ende fehlt“.
              expect(work.map((session) => [session.durationMinutes, session.isOrphan])).toEqual([
                [null, true],
                [null, true],
              ]);
            }
          },
        ),
      );
    } finally {
      setSystemTime(RECORDED_DAY_CLOCK);
    }
  });
});
