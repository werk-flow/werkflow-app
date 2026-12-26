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
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';

// docs/features/time-tracking.md, "Time accounts": the Zeitkonto counts the same work and break as
// the week, also where a correction adds a break inside live work and replaces no recorded part.

const ownProcess = inOwnPeriodProcess(import.meta.path);

const shift = (start: number, end: number, older: LiveTime['older'] = []): LiveTime => ({
  segments: liveSession('shift', start, [{ activity: WORK, until: end }]),
  older,
  applications: [],
});
const pause = (start: number, end: number) => (time: LiveTime) =>
  addBreak(time, start, end, { before: JOB, after: JOB });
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
      [
        'a break up to midnight',
        corrected(shift(at('20:00'), at('04:00', 1)), pause(at('23:30'), at('00:00', 1))),
        450,
        30,
      ],
    ])('%s: work and break as in the week, and the month can close', async (_name, time, work, rest) => {
      expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
      const prepared = await prepareLiveTime(time);
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, []]);
    });

    test('beside any edits: the same work and break as the week, and nothing blocks the close', async () => {
      await fc.assert(
        fc.asyncProperty(
          withAddedBreaks(liveTimeArbitrary({ minLength: 0, maxLength: 2 }), [JOB]),
          liveTimeWindowArbitrary,
          async (time, days) => {
            const { work, rest, blocked } = await prepareLiveTime(time, days);
            expect({ work, rest, blocked }).toEqual({ ...weekSeconds(time, days), blocked: [] });
          },
        ),
      );
    });
  });
