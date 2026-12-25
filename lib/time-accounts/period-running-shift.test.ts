import { describe, expect, test } from 'bun:test';
import {
  corrected,
  LIVE_RECORD,
  liveSession,
  type LiveTime,
  segmentEdit,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at, DRIVE, PAUSE, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';

// docs/features/time-tracking.md, "Period close": a month prepared while a shift still runs counts its
// finished activities, corrected or not, and only the open session blocks.

const ownProcess = inOwnPeriodProcess(import.meta.path);

type Pieces = Parameters<typeof liveSession>[2];

/** A shift from 08:00 whose last activity runs. */
const runningShift = (...pieces: Pieces): LiveTime => ({
  segments: liveSession('shift', at('08:00'), pieces),
  applications: [],
});
const MORNING = { activity: WORK, until: at('12:00') };
const LUNCH = { activity: PAUSE, until: at('12:30') };
const AFTER_LUNCH = runningShift(MORNING, LUNCH, { activity: WORK, until: null });
const ON_BREAK = runningShift(MORNING, { activity: PAUSE, until: null });

/** Work and break in minutes, and what blocks the close, over 5 to 8 November. */
async function prepare(time: LiveTime) {
  const { work, rest, blocked } = await prepareLiveTime(time, undefined, {
    rows: {
      time_sessions: [
        {
          id: 'shift',
          organization_id: PERIOD_ORGANIZATION,
          employee_record_id: LIVE_RECORD,
          status: 'open',
          started_at: time.segments[0]?.startedAt,
        },
      ],
    },
  });
  return { work: work / 60, rest: rest / 60, blocked };
}

if (ownProcess)
  describe('A month prepared while a corrected shift still runs', () => {
    test.each<[string, LiveTime, number, number]>([
      ['nothing corrected', AFTER_LUNCH, 240, 30],
      [
        'work before the break',
        corrected(AFTER_LUNCH, segmentEdit('shift-0', 'clock_in', at('07:00'))),
        300,
        30,
      ],
      [
        'work between two breaks',
        corrected(
          runningShift(
            { activity: WORK, until: at('10:00') },
            { activity: PAUSE, until: at('10:15') },
            MORNING,
            LUNCH,
            { activity: WORK, until: null },
          ),
          segmentEdit('shift-2', 'break_end', at('10:30')),
        ),
        210,
        60,
      ],
      [
        'the drive after the break',
        corrected(
          runningShift(
            MORNING,
            LUNCH,
            { activity: DRIVE, until: at('14:00') },
            { activity: WORK, until: null },
          ),
          segmentEdit('shift-2', 'break_end', at('12:45')),
        ),
        315,
        45,
      ],
      ['work whose break runs', corrected(ON_BREAK, segmentEdit('shift-0', 'clock_in', at('07:00'))), 300, 0],
      [
        'the break before the running work',
        corrected(AFTER_LUNCH, segmentEdit('shift-1', 'break_start', at('11:45'))),
        225,
        45,
      ],
    ])('%s', async (_name, time, work, rest) => {
      expect(await prepare(time)).toEqual({ work, rest, blocked: ['open_session'] });
    });

    test('a corrected shift that runs over the last midnight counts its finished part', async () => {
      const lastEvening: LiveTime = {
        segments: liveSession('shift', at('20:00', 2), [
          { activity: WORK, until: at('23:00', 2) },
          { activity: PAUSE, until: null },
        ]),
        applications: [],
      };
      const time = corrected(lastEvening, segmentEdit('shift-0', 'clock_in', at('19:00', 2)));
      expect(await prepare(time)).toEqual({ work: 240, rest: 0, blocked: ['open_session'] });
    });
  });
