import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  corrected,
  LIVE_RECORD,
  liveSession,
  olderTime,
  segmentEdit,
  weekEntries,
  weekSeconds,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at, PAUSE, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { DAYS, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import { ALL_TIME } from '@/lib/testing/time-correction-arbitraries';
import { clockDayTotals } from '@/lib/time-tracking/clock-day-totals';
import { memberStatusOf } from '@/lib/time-tracking/member-day';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { buildLegacyIntervals } from './legacy-intervals';
import { legacyBookingGaps } from './legacy-projection';

const shift = {
  segments: liveSession('shift', at('08:00'), [
    { activity: WORK, until: at('12:00') },
    { activity: PAUSE, until: at('15:00') },
    { activity: WORK, until: at('15:30') },
  ]),
  applications: [],
};
const edited = corrected(shift, segmentEdit('shift-0', 'clock_in', at('08:05')));
const manual = (minutes: number) =>
  olderTime([
    ['clock_in', at('12:30')],
    ['clock_out', at('12:30') + minutes * 60_000],
  ]);

if (inOwnPeriodProcess(import.meta.path)) {
  test('a manual shift inside a live break counts once and only the overlap blocks, even after a correction', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 149 }), async (minutes) => {
        for (const [live, worked] of [
          [shift, 270],
          [edited, 265],
        ] as const) {
          const time = { ...live, older: manual(minutes) };
          const entries = weekEntries(time, DAYS);
          const settings = getDefaultTimeTrackingSettings(PERIOD_ORGANIZATION);
          const member = memberStatusOf(entries, settings, '2026-11-06');
          const expected = { work: (worked + minutes) * 60, rest: 180 * 60 };
          expect(weekSeconds(time, DAYS)).toEqual(expected);
          const presence = worked + minutes + 180;
          expect(member).toMatchObject({ trackedBreakMinutes: 180, todayMinutes: presence });
          expect(clockDayTotals(entries, false)).toMatchObject({
            breakMinutes: 180,
            presenceMinutes: presence,
          });
          const { work, rest, blocked } = await prepareLiveTime(time);
          expect({ work, rest, blocked }).toEqual({ ...expected, blocked: ['overlap'] });
        }
      }),
      { examples: [[60]] },
    );
  });

  test('only its own approved end clears the interrupted break’s missing booking and counts rest', () => {
    const entries = weekEntries({ ...edited, older: manual(60) }, DAYS);
    for (const status of [
      'approved',
      'pending',
      'rejected',
      'pending_delete',
      'missing',
      'unrelated',
    ] as const) {
      const day = entries.flatMap((entry) => {
        if (entry.entryType !== 'break_end') return [entry];
        if (status === 'unrelated') return [{ ...entry, endedBreakSegmentId: 'another-break' }];
        return status === 'missing' ? [] : [{ ...entry, status }];
      });
      const breaks = buildLegacyIntervals(day, LIVE_RECORD).filter(
        ({ activityKind }) => activityKind === 'break',
      );
      expect(legacyBookingGaps(day, ALL_TIME).missingEnd).toBe(status !== 'approved');
      expect(breaks).toHaveLength(status === 'approved' ? 1 : 0);
    }
  });
}
