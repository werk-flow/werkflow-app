import { describe, expect, test } from 'bun:test';
import {
  addTime,
  corrected,
  correctOlder,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  olderTime,
  segmentEdit,
  storeCorrection,
  weekSeconds,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at, PAUSE, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { DAYS, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { splitCorrectionFactsAtMidnight } from '@/lib/time-corrections/timeline-validation';
import type { TimeEntry, TimeEntryStatus, TimeEntryType } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Time that starts inside other time": an entry ends only time of its
// own Berlin day, in the week as in the Zeitkonto. A start without its end and a clock-out without its
// start count nothing, and „Fehlende Buchung“ blocks their month.

const ownProcess = inOwnPeriodProcess(import.meta.path);

/** The night from the last day of one period to the first day of the next. */
const ENDING = { start: '2026-11-05', end: '2026-11-06', endExclusive: '2026-11-07' };
const NEXT = { start: '2026-11-07', end: '2026-11-08', endExclusive: '2026-11-09' };

const older = (...entries: ReadonlyArray<readonly [TimeEntryType, number]>): LiveTime => ({
  segments: [],
  applications: [],
  older: olderTime(entries),
});
const own = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
const night = older(['clock_in', at('20:00')], ['clock_out', at('04:00', 1)]);

/** One added `Zeitkorrektur` for the whole night, as the submission files it: cut at midnight. */
const addedNight = (time: LiveTime): LiveTime =>
  storeCorrection(
    time,
    splitCorrectionFactsAtMidnight([
      correctionFact('in', 'clock_in', at('20:00'), own),
      correctionFact('out', 'clock_out', at('04:00', 1), own),
    ]),
  );

const withStatus = (time: LiveTime, id: string, status: TimeEntryStatus): LiveTime => ({
  ...time,
  older: (time.older ?? []).map((entry): TimeEntry => (entry.id === id ? { ...entry, status } : entry)),
});

/** Work minutes, break minutes and blocking findings of the period that ends and of the next one. */
async function bothPeriods(time: LiveTime) {
  const [ending, next] = [await prepareLiveTime(time, ENDING), await prepareLiveTime(time, NEXT)];
  return [ending, next].map(({ work, rest, blocked }) => [work / 60, rest / 60, blocked.join()]);
}

if (ownProcess)
  describe('Time on its Berlin day only', () => {
    test('an older night counts nothing, and both months report it', async () => {
      expect(await bothPeriods(night)).toEqual([
        [0, 0, 'missing_clock'],
        [0, 0, 'missing_clock'],
      ]);
    });

    test('inside one period it counts nothing in the week and in the Zeitkonto', async () => {
      expect(weekSeconds(night, DAYS)).toEqual({ work: 0, rest: 0 });
      const { work, rest, blocked } = await prepareLiveTime(night);
      expect({ work, rest, blocked }).toEqual({ work: 0, rest: 0, blocked: ['missing_clock'] });
    });

    test.each(['00:00', '02:00'])(
      'moving Wednesday’s hour leaves the start at 20:00 unpaired even with a Friday end at %s',
      async (end) => {
        const days = { ...DAYS, start: '2026-11-04' };
        for (const [from, to] of [
          ['22:00', '23:00'],
          ['08:00', '09:00'],
        ] as const) {
          const time = older(
            ['clock_in', at('20:00', -2)],
            ['clock_in', at(from, -2)],
            ['clock_out', at(to, -2)],
            ['clock_out', at(end)],
          );
          expect(weekSeconds(time, days).work / 60).toBe(60);
          const wednesday = await prepareLiveTime(time, {
            ...days,
            end: '2026-11-04',
            endExclusive: '2026-11-05',
          });
          expect([wednesday.work / 60, wednesday.blocked]).toEqual([60, ['missing_clock']]);
          const { work, blocked } = await prepareLiveTime(time, days);
          expect([work / 60, blocked]).toEqual([60, ['missing_clock']]);
        }
      },
    );

    test('after deleting both entries, adding the night in one correction counts both days', async () => {
      const repaired = corrected(
        night,
        (time) => correctOlder(time, 'older-0', null),
        (time) => correctOlder(time, 'older-1', null),
        (time) => addTime(time, at('20:00'), [{ activity: WORK, until: at('04:00', 1) }]),
      );
      expect(weekSeconds(repaired, DAYS)).toEqual({ work: 480 * 60, rest: 0 });
      const { work, blocked } = await prepareLiveTime(repaired);
      expect([work / 60, blocked]).toEqual([480, []]);
      expect(await bothPeriods(repaired)).toEqual([
        [240, 0, ''],
        [240, 0, ''],
      ]);
    });

    test('the next month can close once its own end is gone, also when the evening stays in a closed month', async () => {
      const evening = older(['clock_in', at('20:00')]);
      expect(await bothPeriods(evening)).toEqual([
        [0, 0, 'missing_clock'],
        [0, 0, ''],
      ]);
    });

    test('an end that a correction moves to the evening counts the evening, and its old day has no finding', async () => {
      const moved = storeCorrection(
        night,
        [correctionFact('out', 'clock_out', at('23:59'), own)],
        [{ kind: 'legacy_entry', id: 'older-1', version: 'v1' }],
      );
      expect(await bothPeriods(moved)).toEqual([
        [239, 0, ''],
        [0, 0, ''],
      ]);
    });

    test.each([
      ['alone on its day', older(['clock_out', at('10:00', 1)]), 0],
      [
        'after another clock-out',
        older(['clock_in', at('07:00', 1)], ['clock_out', at('10:00', 1)], ['clock_out', at('12:00', 1)]),
        180,
      ],
      ['at the midnight that ends its day', older(['clock_out', at('00:00', 2)]), 0],
    ])('a clock-out without a start %s blocks its month', async (_name, time, work) => {
      expect(await bothPeriods(time)).toEqual([
        [0, 0, ''],
        [work, 0, 'missing_clock'],
      ]);
    });

    const liveNight: LiveTime = {
      segments: liveSession('night', at('20:00'), [{ activity: WORK, until: at('04:00', 1) }]),
      applications: [],
    };
    const nightInBreak: LiveTime = {
      segments: liveSession('night', at('20:00'), [
        { activity: WORK, until: at('23:30') },
        { activity: PAUSE, until: at('00:30', 1) },
        { activity: WORK, until: at('04:00', 1) },
      ]),
      applications: [],
    };
    test.each([
      ['a live night', liveNight, [240, 0], [240, 0]],
      ['a live night with a break over midnight', nightInBreak, [210, 30], [210, 30]],
      [
        'a corrected live night',
        corrected(liveNight, segmentEdit('night-0', 'clock_out', at('04:10', 1))),
        [240, 0],
        [250, 0],
      ],
      [
        'a corrected live night with a break over midnight',
        corrected(nightInBreak, segmentEdit('night-2', 'clock_out', at('04:10', 1))),
        [210, 30],
        [220, 30],
      ],
      ['an added night cut at midnight', addedNight({ segments: [], applications: [] }), [240, 0], [240, 0]],
    ])(
      '%s blocks neither the month it starts in nor the month it ends in',
      async (_name, time, ending, next) => {
        expect(await bothPeriods(time)).toEqual([
          [...ending, ''],
          [...next, ''],
        ]);
      },
    );

    test.each(['pending', 'rejected'] as const)(
      'a %s clock-out without a start raises no missing booking',
      async (status) => {
        const finding = status === 'pending' ? 'pending_time' : '';
        const time = older(
          ['clock_in', at('07:00', 1)],
          ['clock_out', at('10:00', 1)],
          ['clock_out', at('12:00', 1)],
        );
        expect(await bothPeriods(withStatus(time, 'older-2', status))).toEqual([
          [0, 0, ''],
          [180, 0, finding],
        ]);
        expect(
          await bothPeriods(withStatus(older(['clock_out', at('10:00', 1)]), 'older-0', status)),
        ).toEqual([
          [0, 0, ''],
          [0, 0, finding],
        ]);
      },
    );

    test.each([
      ['moved', [correctionFact('out', 'clock_out', at('11:00', 1), own)], ['older-1'], 240],
      ['deleted with its start', [], ['older-0', 'older-1'], 0],
    ])('a clock-out that a correction %s raises nothing', async (_name, facts, ids, work) => {
      const time = storeCorrection(
        older(['clock_in', at('07:00', 1)], ['clock_out', at('10:00', 1)]),
        facts,
        ids.map((id) => ({ kind: 'legacy_entry', id, version: 'v1' })),
      );
      expect(await bothPeriods(time)).toEqual([
        [0, 0, ''],
        [work, 0, ''],
      ]);
    });
  });
