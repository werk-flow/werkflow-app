import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  addBreak,
  corrected,
  liveSession,
  type LiveTime,
  olderTime,
  weekSeconds,
} from '@/lib/testing/fixtures/live-session-corrections';
import {
  at,
  JOB,
  liveTimeArbitrary,
  liveTimeWindowArbitrary,
  withAddedBreaks,
  WORK,
} from '@/lib/testing/fixtures/live-time-arbitraries';
import { DAYS, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { payrollSourcesOf } from '@/lib/testing/fixtures/payroll-from-preparation';
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';

// docs/features/time-tracking.md, "Time accounts": the Zeitkonto counts the same work and break as
// the week, also where a correction adds a break inside live work and replaces no recorded part.

const ownProcess = inOwnPeriodProcess(import.meta.path);
const { buildPayrollExportRows } = await import('./payroll-export-rows');

const shift = (start: number, end: number, older: LiveTime['older'] = []): LiveTime => ({
  segments: liveSession('shift', start, [{ activity: WORK, until: end }]),
  older,
  applications: [],
});
const pause = (start: number, end: number) => (time: LiveTime) =>
  addBreak(time, start, end, { before: JOB, after: JOB });
const breakUpToMidnight = corrected(shift(at('20:00'), at('04:00', 1)), pause(at('23:30'), at('00:00', 1)));

type Prepared = Awaited<ReturnType<typeof prepareLiveTime>>['result'];
const exported = (prepared: Prepared, days = DAYS) =>
  buildPayrollExportRows(payrollSourcesOf(prepared), {
    period_start_date: days.start,
    period_end_date: days.end,
  });

if (ownProcess)
  describe('The Zeitkonto after a correction that adds a break inside live work', () => {
    test.each([
      ['one break', corrected(shift(at('06:00'), at('15:00')), pause(at('09:00'), at('09:30'))), 510, 30],
      [
        'one break, and an older one stored beside the live work',
        corrected(
          shift(
            at('06:00'),
            at('15:00'),
            olderTime([
              ['break_start', at('10:00')],
              ['break_end', at('10:30')],
            ]),
          ),
          pause(at('09:00'), at('09:30')),
        ),
        480,
        60,
      ],
      [
        'a break after midnight in a night shift',
        corrected(shift(at('20:00'), at('04:00', 1)), pause(at('02:00', 1), at('02:30', 1))),
        450,
        30,
      ],
      ['a break up to midnight', breakUpToMidnight, 450, 30],
    ])('%s: work and break as in the week, and the month can close', async (_name, time, work, rest) => {
      expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
      const prepared = await prepareLiveTime(time);
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, []]);
    });

    const segment = 'time_segment:shift-0';
    const correction = 'correction_application:application0:resume';
    test.each([
      [
        'a break up to midnight in a night shift',
        breakUpToMidnight,
        [
          ['2026-11-06', segment, 210],
          ['2026-11-07', segment, 240],
        ],
      ],
      [
        'a break before midnight in a night shift',
        corrected(shift(at('20:00'), at('04:00', 1)), pause(at('22:00'), at('22:30'))),
        [
          ['2026-11-06', correction, 90],
          ['2026-11-06', segment, 120],
          ['2026-11-07', segment, 240],
        ],
      ],
      [
        'a break in the middle of a day shift',
        corrected(shift(at('06:00'), at('15:00')), pause(at('09:00'), at('09:30'))),
        [
          ['2026-11-06', correction, 330],
          ['2026-11-06', segment, 180],
        ],
      ],
    ])('%s: the payroll export gives each source its own minutes', async (_name, time, minutes) => {
      const { result } = await prepareLiveTime(time);
      const worked = exported(result).allocationRows.filter(({ activityKind }) => activityKind === 'work');
      expect(worked.map((row) => [row.localDate, row.sourceReference, row.creditedMinutes])).toEqual(minutes);
      expect(worked.map(({ sourceSeconds }) => sourceSeconds / 60)).toEqual(
        minutes.map(([, , credited]) => Number(credited)),
      );
    });

    test('beside any edits: the same work and break as the week, and nothing blocks the close', async () => {
      await fc.assert(
        fc.asyncProperty(
          withAddedBreaks(liveTimeArbitrary({ minLength: 0, maxLength: 2 }), [JOB]),
          liveTimeWindowArbitrary,
          async (time, days) => {
            const { result, work, rest, blocked, repeatedSources } = await prepareLiveTime(time, days);
            expect({ work, rest, blocked }).toEqual({ ...weekSeconds(time, days), blocked: [] });
            expect(repeatedSources).toEqual([]);
            // The export's sources hold exactly the counted time, and share out every credited minute.
            const { allocationRows } = exported(result, days);
            const seconds = (matches: (kind: string) => boolean) =>
              allocationRows
                .filter(({ activityKind }) => matches(activityKind))
                .reduce((sum, { sourceSeconds }) => sum + sourceSeconds, 0);
            expect([seconds((kind) => kind !== 'break'), seconds((kind) => kind === 'break')]).toEqual([
              work,
              rest,
            ]);
            expect(allocationRows.reduce((sum, { creditedMinutes }) => sum + creditedMinutes, 0)).toBe(
              result.dailyPayload.reduce((sum, { credited_minutes }) => sum + Number(credited_minutes), 0),
            );
          },
        ),
        { examples: [[breakUpToMidnight, DAYS]] },
      );
    });
  });
