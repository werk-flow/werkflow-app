import { describe, expect, test } from 'bun:test';
import {
  corrected,
  correctOlder,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  olderTime,
  storeCorrection,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at } from '@/lib/testing/fixtures/live-time-arbitraries';
import { prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { z } from '@/lib/zod';

// docs/features/time-tracking.md, "Period close": a clock-out or break end at 00:00 closes the day
// before, so a month counts the end at its last midnight, and the next month does not.

const ownProcess = inOwnPeriodProcess(import.meta.path);

const LAST_DAYS = { start: '2026-11-05', end: '2026-11-06', endExclusive: '2026-11-07' };
const NEXT_DAYS = { start: '2026-11-07', end: '2026-11-08', endExclusive: '2026-11-09' };
const MIDNIGHT = at('00:00', 1);

const older = (...entries: ReadonlyArray<readonly [TimeEntryType, number]>): LiveTime => ({
  segments: [],
  applications: [],
  older: olderTime(entries),
});

/** The day and minutes of each entry the finding lists. */
const unallocatedTimeOf = (explanation: unknown) =>
  z.object({ entries: z.array(z.object({ date: z.string(), minutes: z.number() })) }).parse(explanation)
    .entries;

if (ownProcess)
  describe('Older time that ends at the last midnight of a period', () => {
    test.each([
      ['work', older(['clock_in', at('21:00')], ['clock_out', MIDNIGHT]), 180, 0, 0, []],
      [
        'work after a break',
        older(
          ['clock_in', at('20:00')],
          ['break_start', at('21:00')],
          ['break_end', at('21:30')],
          ['clock_out', MIDNIGHT],
        ),
        210,
        30,
        0,
        [],
      ],
      [
        'a break followed by an unmatched clock-out the next day',
        older(
          ['clock_in', at('20:00')],
          ['break_start', at('23:00')],
          ['break_end', MIDNIGHT],
          ['clock_out', at('02:00', 1)],
        ),
        180,
        60,
        0,
        ['missing_clock'],
      ],
      [
        'work whose start alone was corrected',
        storeCorrection(
          older(['clock_in', at('21:00')], ['clock_out', MIDNIGHT]),
          [
            correctionFact('start', 'clock_in', at('20:50'), {
              userId: LIVE_USER,
              employeeRecordId: LIVE_RECORD,
            }),
          ],
          [{ kind: 'legacy_entry', id: 'older-0', version: 'v1' }],
        ),
        190,
        0,
        0,
        [],
      ],
    ])(
      '%s counts in the period that ends and not in the next',
      async (_name, time, work, rest, workAfter, blockedAfter) => {
        const ending = await prepareLiveTime(time, LAST_DAYS);
        expect([ending.work / 60, ending.rest / 60, ending.blocked]).toEqual([work, rest, []]);
        const next = await prepareLiveTime(time, NEXT_DAYS);
        expect([next.work / 60, next.rest, next.blocked]).toEqual([workAfter, 0, blockedAfter]);
      },
    );

    test('deleting the morning end leaves no open start from the preceding period’s midnight break end', async () => {
      const night = older(
        ['clock_in', at('20:00')],
        ['break_start', at('23:00')],
        ['break_end', MIDNIGHT],
        ['clock_out', at('02:00', 1)],
      );
      const repaired = corrected(night, (time) => correctOlder(time, 'older-3', null));
      const next = await prepareLiveTime(repaired, NEXT_DAYS);
      expect([next.work, next.rest, next.blocked]).toEqual([0, 0, []]);
    });

    test('work whose end is missing before a break until the last midnight blocks the period', async () => {
      const time = older(
        ['clock_in', at('21:00')],
        ['break_start', at('23:00')],
        ['break_end', MIDNIGHT],
        ['clock_out', at('02:00', 1)],
      );
      const pendingBreakStart: LiveTime = {
        ...time,
        older: (time.older ?? []).map((entry) =>
          entry.entryType === 'break_start' ? { ...entry, status: 'pending' } : entry,
        ),
      };
      const corrected = storeCorrection(
        pendingBreakStart,
        [
          correctionFact('start', 'clock_in', at('20:50'), {
            userId: LIVE_USER,
            employeeRecordId: LIVE_RECORD,
          }),
        ],
        [{ kind: 'legacy_entry', id: 'older-0', version: 'v1' }],
      );
      const { work, rest, blocked } = await prepareLiveTime(corrected, LAST_DAYS);
      expect({ work, rest, blocked }).toEqual({
        work: 0,
        rest: 0,
        blocked: ['missing_clock', 'pending_time'],
      });
    });

    // The finding leads to „Verlauf“: there the approval of the break start, or the missing entry, lifts it.
    test.each([
      [
        'waits',
        'at the last midnight',
        'pending',
        MIDNIGHT,
        at('02:00', 1),
        [0, 0, 'missing_clock,pending_time'],
      ],
      ['was refused', 'at the last midnight', 'rejected', MIDNIGHT, at('02:00', 1), [0, 0, 'missing_clock']],
      ['is approved', 'at the last midnight', 'approved', MIDNIGHT, at('02:00', 1), [120, 60, '']],
      ['waits', 'in the evening', 'pending', at('23:30'), at('23:50'), [20, 0, 'missing_clock,pending_time']],
      ['was refused', 'in the evening', 'rejected', at('23:30'), at('23:50'), [20, 0, 'missing_clock']],
      ['is approved', 'in the evening', 'approved', at('23:30'), at('23:50'), [140, 30, '']],
    ] as const)(
      'work before a break whose start %s and that ends %s',
      async (_state, _end, status, breakEnd, clockOut, expected) => {
        const time = older(
          ['clock_in', at('21:00')],
          ['break_start', at('23:00')],
          ['break_end', breakEnd],
          ['clock_out', clockOut],
        );
        const { work, rest, blocked } = await prepareLiveTime(
          {
            ...time,
            older: (time.older ?? []).map((entry) =>
              entry.entryType === 'break_start' ? { ...entry, status } : entry,
            ),
          },
          LAST_DAYS,
        );
        expect([work / 60, rest / 60, blocked.join()]).toEqual([...expected]);
      },
    );

    test('a start at the last midnight belongs to the next period', async () => {
      const time = older(
        ['clock_in', at('21:00')],
        ['clock_out', MIDNIGHT],
        ['clock_in', MIDNIGHT],
        ['clock_out', at('02:00', 1)],
      );
      const ending = await prepareLiveTime(time, LAST_DAYS);
      expect([ending.work / 60, ending.blocked]).toEqual([180, []]);
      const next = await prepareLiveTime(time, NEXT_DAYS);
      expect([next.work / 60, next.blocked]).toEqual([120, []]);
    });

    // The start is the next period's, so the evening's end is missing: it must not close as four hours.
    test.each(['clock_in', 'break_start'] as const)(
      'an evening without its end before a %s at the last midnight blocks the period',
      async (startsNext) => {
        const { work, rest, blocked } = await prepareLiveTime(
          older(['clock_in', at('20:00')], [startsNext, MIDNIGHT], ['clock_out', at('02:00', 1)]),
          LAST_DAYS,
        );
        expect({ work, rest, blocked }).toEqual({ work: 0, rest: 0, blocked: ['missing_clock'] });
      },
    );

    // „Zeit ohne Zuordnung“ asks for an approval, so it names only time of the period.
    test.each([
      ['ends before the first midnight', older(['clock_in', at('08:00')], ['clock_out', at('12:00')]), []],
      ['ends at the first midnight', older(['clock_in', at('21:00')], ['clock_out', MIDNIGHT]), []],
      [
        'starts in the period',
        older(['clock_in', at('01:00', 1)], ['clock_out', at('06:00', 1)]),
        [{ date: '2026-11-07', minutes: 300 }],
      ],
    ])('time without a match that %s', async (_name, time, listed) => {
      const { result, work } = await prepareLiveTime(time, NEXT_DAYS);
      const finding = result.findingPayload.find((row) => row.finding_kind === 'unallocated_time');
      expect(finding ? unallocatedTimeOf(finding.explanation) : []).toEqual(listed);
      expect(work / 60).toBe(listed.reduce((sum, { minutes }) => sum + minutes, 0));
    });

    test('live time over the last midnight is listed with its part before it', async () => {
      const time: LiveTime = {
        segments: liveSession('night', at('20:00'), [
          { activity: { kind: 'work', allocationKind: 'unallocated', jobId: null }, until: at('04:00', 1) },
        ]),
        applications: [],
      };
      const { result } = await prepareLiveTime(time, LAST_DAYS);
      const finding = result.findingPayload.find((row) => row.finding_kind === 'unallocated_time');
      expect(unallocatedTimeOf(finding?.explanation)).toEqual([{ date: '2026-11-06', minutes: 240 }]);
    });
  });
