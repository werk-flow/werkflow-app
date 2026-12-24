import { describe, expect, test } from 'bun:test';
import {
  LIVE_RECORD,
  LIVE_USER,
  type LiveTime,
  olderTime,
  storeCorrection,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at } from '@/lib/testing/fixtures/live-time-arbitraries';
import { prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntryType } from '@/lib/time-tracking/types';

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

if (ownProcess)
  describe('Older time that ends at the last midnight of a period', () => {
    test.each([
      ['work', older(['clock_in', at('21:00')], ['clock_out', MIDNIGHT]), 180, 0],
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
      ],
    ])('%s counts in the period that ends and not in the next', async (_name, time, work, rest) => {
      const ending = await prepareLiveTime(time, LAST_DAYS);
      expect([ending.work / 60, ending.rest / 60, ending.blocked]).toEqual([work, rest, []]);
      const next = await prepareLiveTime(time, NEXT_DAYS);
      expect([next.work, next.rest, next.blocked]).toEqual([0, 0, []]);
    });

    test('time of the day before the period is not listed as its time without a match', async () => {
      const time = older(['clock_in', at('08:00')], ['clock_out', at('12:00')]);
      const { result } = await prepareLiveTime(time, NEXT_DAYS);
      expect(result.findingPayload.map((finding) => finding.finding_kind)).not.toContain('unallocated_time');
    });
  });
