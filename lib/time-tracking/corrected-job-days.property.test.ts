import { describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import fc from 'fast-check';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { approvedTimeOfJob } from '@/lib/orders/billing-time';
import {
  addBreak,
  addTime,
  clockOut,
  corrected,
  editLatestCorrection,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  olderTime,
  reallocate,
  segmentDeletion,
  segmentEdit,
  storeCorrection,
  storeDeletion,
  weekEndedMinutesByJob,
  weekMissesEnd,
  weekSeconds,
  weekSecondsByJob,
  workAfterBreakMissesEnd,
} from '@/lib/testing/fixtures/live-session-corrections';
import {
  at,
  DRIVE,
  JOB,
  liveTimeArbitrary,
  PAUSE,
  runningCorrectedArbitrary,
  STANDBY,
  withAddedBreaks,
  withAddedTime,
  withCorrectedOlder,
  withWaitingDeletions,
  WORK,
} from '@/lib/testing/fixtures/live-time-arbitraries';
import { prepareLiveTime, seedLiveTimePeriod } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { recordedVisitWindow } from '@/lib/work-artifacts/visit-window';
import { intervalMinutes } from '@werkflow/domain/activity-intervals';
import { jobActivityIntervals } from './activity-intervals';
import { personDayKey } from './closed-period-dates';
import { readCorrectedJobDays } from './corrected-job-days';
import type { TimeEntry } from './types';
import { calculateWorkSessions } from './work-sessions';

// docs/features/time-tracking.md, "Connected views": job and project time and the billing proposal
// show the same accepted time as the week. A correction of one part of a live session moves that
// part's boundary, and the job's time beside it begins or ends there.

const ownProcess = inOwnPeriodProcess(import.meta.path);
const { readCorrectedJobTime } = await import('./job-entry-read');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

const OTHER_JOB = '22222222-2222-4222-8222-222222222222';
const JOBS = [JOB, OTHER_JOB];
const OTHER_WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'job', jobId: OTHER_JOB };
const NO_JOB: TimeActivitySelection = { kind: 'work', allocationKind: 'unallocated', jobId: null };
/** Time without a job, and travel to the other job. */
const BESIDE: readonly TimeActivitySelection[] = [
  NO_JOB,
  STANDBY,
  { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'internal_work' },
  {
    kind: 'travel',
    allocationKind: 'job',
    jobId: OTHER_JOB,
    travelRoute: 'company_to_site',
    travelRole: 'driver',
  },
];
const NOW = new Date('2026-11-30T12:00:00Z');
const MONTH = { start: '2026-11-01', endExclusive: '2026-12-01' };

/** The read of one request at that instant: it reads up to the present. */
async function readAt(
  now: Date,
  jobIds: readonly string[],
  onlyUserId: string | null,
  admin = createSupabaseAdminClient(),
) {
  setSystemTime(now);
  try {
    return await readCorrectedJobTime(admin, { organizationId: PERIOD_ORGANIZATION, jobIds, onlyUserId });
  } finally {
    setSystemTime();
  }
}

/** The entries of the jobs, as one request of the person or the office reads them. */
async function readJobs(time: LiveTime, jobIds: readonly string[] = JOBS, isManager = true, now = NOW) {
  seedLiveTimePeriod(time, LIVE_USER, {});
  const read = await readAt(now, jobIds, isManager ? null : LIVE_USER);
  if (!read) throw new Error('the read failed');
  return read;
}

/** Approved minutes of each job, as a billing step proposes them: work and travel. */
async function billedMinutes(time: LiveTime, now = NOW): Promise<Array<[number, number]>> {
  const open = new Set(time.segments.flatMap(({ id, endedAt }) => (endedAt === null ? [id] : [])));
  return (await readJobs(time, JOBS, true, now)).map(({ jobId, entries }) => {
    const billed = approvedTimeOfJob(jobId, entries, now, open);
    const minutes = (kind: string) =>
      Math.round(
        billed.filter((time) => time.kind === kind).reduce((sum, { thousandths }) => sum + thousandths, 0) *
          0.06,
      );
    return [minutes('time'), minutes('travel')];
  });
}

/** The job's minutes on its time card, and how many of its sessions there miss their end. */
function cardTime(entries: TimeEntry[]) {
  // As the card keeps the job's sessions; the start that superseded one without its end names no job.
  const sessions = calculateWorkSessions(entries).filter(
    ({ clockIn, jobId }) => clockIn !== null && jobId !== null,
  );
  return {
    minutes: sessions.reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0),
    withoutEnd: sessions.filter(({ clockOut }) => clockOut === null).length,
  };
}

/** The job's starts without an end, as billing pairs them: none where the week misses no end. */
const startsWithoutEnd = (time: LiveTime, entries: TimeEntry[], jobId: string): number =>
  weekMissesEnd(time, MONTH) || workAfterBreakMissesEnd(time, MONTH)
    ? jobActivityIntervals(entries, jobId, NOW).filter(({ start, end }) => start && !end).length
    : 0;

const live = (id: string, start: number, pieces: Parameters<typeof liveSession>[2]): LiveTime => ({
  segments: liveSession(id, start, pieces),
  applications: [],
});
const day = live('day', at('07:00'), [
  { activity: WORK, until: at('10:00') },
  { activity: PAUSE, until: at('10:30') },
  { activity: WORK, until: at('15:00') },
]);
const twoJobs = live('two', at('07:00'), [
  { activity: DRIVE, until: at('07:30') },
  { activity: WORK, until: at('10:00') },
  { activity: PAUSE, until: at('10:30') },
  { activity: OTHER_WORK, until: at('13:00') },
  { activity: WORK, until: at('15:00') },
]);
const jobsBeforeBreak = live('jobs', at('07:00'), [
  { activity: WORK, until: at('10:00') },
  { activity: OTHER_WORK, until: at('12:00') },
  { activity: PAUSE, until: at('12:30') },
  { activity: WORK, until: at('15:00') },
]);
const night = live('night', at('20:00'), [
  { activity: WORK, until: at('22:00') },
  { activity: PAUSE, until: at('22:30') },
  { activity: WORK, until: at('04:00', 1) },
]);
const own = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
const dayKeyOf = (instant: number) => `${LIVE_USER}:${formatBerlinLocalDate(new Date(instant))}`;
/** The time after a second correction removed everything the last one left. */
const deleteCorrection = (time: LiveTime): LiveTime => {
  const id = time.applications.at(-1)?.applicationId;
  if (id === undefined) throw new Error('no correction to delete');
  return storeCorrection(time, [], [{ kind: 'correction_application', id, version: 'v1' }]);
};
const segment = (id: string) => [{ kind: 'canonical_segment' as const, id, version: 'v1' }];

if (ownProcess)
  describe('The time of a job after a correction of live time', () => {
    test.each([
      ['no correction', day, [450, 0], [0, 0]],
      ['an earlier start', corrected(day, segmentEdit('day-0', 'clock_in', at('06:50'))), [460, 0], [0, 0]],
      [
        'an earlier start and a later end',
        corrected(
          day,
          segmentEdit('day-0', 'clock_in', at('06:50')),
          segmentEdit('day-2', 'clock_out', at('15:10')),
        ),
        [470, 0],
        [0, 0],
      ],
      [
        'a later break start',
        corrected(day, segmentEdit('day-1', 'break_start', at('10:10'))),
        [460, 0],
        [0, 0],
      ],
      [
        'a break start on the first clock-in, which leaves no work before the break',
        corrected(
          live('early', at('07:00'), [
            { activity: WORK, until: at('10:00') },
            { activity: PAUSE, until: at('10:30') },
            { activity: OTHER_WORK, until: at('14:00') },
          ]),
          segmentEdit('early-1', 'break_start', at('07:00')),
        ),
        [0, 0],
        [210, 0],
      ],
      [
        'added time whose start and later end are named alike',
        storeCorrection(
          corrected(day, segmentEdit('day-2', 'clock_out', at('15:10'))),
          (
            [
              ['a', 'clock_in', '16:00'],
              ['b', 'break_start', '17:00'],
              ['a:end', 'break_end', '17:15'],
              ['c', 'clock_out', '18:15'],
            ] as const
          ).map(([id, type, time]) =>
            correctionFact(id, type, at(time), {
              ...own,
              activity: type === 'break_start' ? PAUSE : WORK,
              jobId: type === 'break_start' ? null : JOB,
            }),
          ),
        ),
        [580, 0],
        [0, 0],
      ],
      ['a later break end', corrected(day, segmentEdit('day-2', 'break_end', at('10:40'))), [440, 0], [0, 0]],
      [
        'a correction of a correction',
        corrected(day, segmentEdit('day-0', 'clock_in', at('06:50')), (time) =>
          editLatestCorrection(time, 0, at('06:40')),
        ),
        [470, 0],
        [0, 0],
      ],
      [
        'corrected work that a second correction deletes',
        deleteCorrection(
          storeCorrection(
            twoJobs,
            [
              correctionFact('in', 'clock_in', at('13:00'), { ...own, activity: WORK, jobId: JOB }),
              correctionFact('out', 'clock_out', at('15:30'), { ...own, activity: WORK, jobId: JOB }),
            ],
            segment('two-4'),
          ),
        ),
        [150, 30],
        [150, 0],
      ],
      [
        'an earlier start of the drive before the work',
        corrected(twoJobs, segmentEdit('two-0', 'clock_in', at('06:50'))),
        [270, 40],
        [150, 0],
      ],
      [
        'a later end of the break, where the other job begins',
        corrected(twoJobs, segmentEdit('two-3', 'break_end', at('10:45'))),
        [270, 30],
        [135, 0],
      ],
      [
        'a part that moved to the other job',
        storeCorrection(
          twoJobs,
          [
            correctionFact('in', 'clock_in', at('13:00'), { ...own, activity: OTHER_WORK, jobId: OTHER_JOB }),
            correctionFact('out', 'clock_out', at('15:00'), {
              ...own,
              activity: OTHER_WORK,
              jobId: OTHER_JOB,
            }),
          ],
          segment('two-4'),
        ),
        [150, 30],
        [270, 0],
      ],
      [
        'an earlier start of a night shift',
        corrected(night, segmentEdit('night-0', 'clock_in', at('19:50'))),
        [460, 0],
        [0, 0],
      ],
      [
        'an earlier end of a night shift',
        corrected(night, segmentEdit('night-2', 'clock_out', at('03:50', 1))),
        [440, 0],
        [0, 0],
      ],
      [
        'the last work deleted: the shift ends at its break, and each job keeps its time before it',
        corrected(jobsBeforeBreak, segmentDeletion('jobs-3')),
        [180, 0],
        [120, 0],
      ],
      [
        'the last work deleted, then the end that stays moved: the last job changes',
        corrected(jobsBeforeBreak, segmentDeletion('jobs-3'), (time) =>
          editLatestCorrection(time, 1, at('11:50')),
        ),
        [180, 0],
        [110, 0],
      ],
      [
        'the last break was deleted: work without its end bills nothing',
        storeDeletion(
          live('ended', at('07:00'), [
            { activity: WORK, until: at('10:00') },
            { activity: PAUSE, until: at('10:30') },
          ]),
          'ended-1',
        ),
        [0, 0],
        [0, 0],
      ],
      [
        'older time of the job on the same day',
        {
          ...corrected(day, segmentEdit('day-2', 'clock_out', at('15:10'))),
          older: olderTime([
            ['clock_in', at('16:00')],
            ['clock_out', at('17:00')],
          ]).map((entry) => ({ ...entry, jobId: JOB })),
        },
        [520, 0],
        [0, 0],
      ],
    ] satisfies Array<[string, LiveTime, [number, number], [number, number]]>)(
      '%s: the job time and the billing proposal follow the week',
      async (_name, time, job, otherJob) => {
        expect(await billedMinutes(time)).toEqual([job, otherJob]);
        const read = await readJobs(time);
        expect(read.map(({ entries }) => cardTime(entries))).toEqual(
          read.map(({ jobId, entries }) => {
            const [work, travel] = jobId === JOB ? job : otherJob;
            return { minutes: work + travel, withoutEnd: startsWithoutEnd(time, entries, jobId) };
          }),
        );
      },
    );

    test('time that still runs bills nothing, also after a correction and over midnight', async () => {
      const running = live('run', at('20:00'), [
        { activity: WORK, until: at('22:00') },
        { activity: PAUSE, until: at('22:30') },
        { activity: WORK, until: null },
      ]);
      for (const [now, minutes] of [
        [at('23:00'), 130],
        [at('01:00', 1), 130],
      ] as const) {
        const earlier = corrected(running, segmentEdit('run-0', 'clock_in', at('19:50')));
        expect(await billedMinutes(earlier, new Date(now))).toEqual([
          [minutes, 0],
          [0, 0],
        ]);
        const later = corrected(running, segmentEdit('run-2', 'break_end', at('22:40')));
        expect(await billedMinutes(later, new Date(now))).toEqual([
          [120, 0],
          [0, 0],
        ]);
      }
    });

    test('running time that a correction moved to another job bills nothing there', async () => {
      const running = live('run', at('20:00'), [{ activity: WORK, until: null }]);
      const context = { ...own, activity: OTHER_WORK, jobId: OTHER_JOB };
      const moved = storeCorrection(
        running,
        [
          correctionFact('in', 'clock_in', at('20:00'), context),
          correctionFact('day-end', 'clock_out', at('00:00', 1), context),
          correctionFact('day-start', 'clock_in', at('00:00', 1), context),
        ],
        segment('run-0'),
      );
      expect(await billedMinutes(moved, new Date(at('01:00', 1)))).toEqual([
        [0, 0],
        [0, 0],
      ]);
    });

    test('an approved split ends the first part of running time, as a change of activity does', async () => {
      const now = new Date(at('01:00', 1));
      const context = { ...own, activity: WORK, jobId: JOB };
      const split = storeCorrection(
        live('run', at('20:00'), [{ activity: WORK, until: null }]),
        [
          correctionFact('in', 'clock_in', at('20:00'), context),
          correctionFact('split-end', 'clock_out', at('22:00'), context),
          correctionFact('split-start', 'clock_in', at('22:00'), context),
          correctionFact('day-end', 'clock_out', at('00:00', 1), context),
          correctionFact('day-start', 'clock_in', at('00:00', 1), context),
        ],
        segment('run-0'),
      );
      const recorded = live('run', at('20:00'), [
        { activity: WORK, until: at('22:00') },
        { activity: WORK, until: null },
      ]);
      const ended: Array<[number, number]> = [
        [120, 0],
        [0, 0],
      ];
      expect(await billedMinutes(recorded, now)).toEqual(ended);
      expect(await billedMinutes(split, now)).toEqual(ended);
    });

    test('a report suggests the end of the day also after a break that no work followed', async () => {
      const visitEnd = async (older: ReturnType<typeof olderTime>) => {
        const time = {
          ...corrected(day, segmentEdit('day-0', 'clock_in', at('06:50'))),
          older: older.map((entry) => ({ ...entry, jobId: JOB })),
        };
        const now = new Date(at('18:00'));
        const entries = (await readJobs(time, [JOB], true, now))[0]?.entries ?? [];
        return recordedVisitWindow(entries, { jobId: JOB, userId: LIVE_USER, now }).endedAt;
      };
      const onBreak = [
        ['clock_in', at('16:00')],
        ['break_start', at('17:00')],
      ] as const;
      expect(await visitEnd(olderTime([...onBreak, ['clock_out', at('17:30')]]))).toBe(
        new Date(at('17:30')).toISOString(),
      );
      // The break still runs, so the visit has no end yet.
      expect(await visitEnd(olderTime(onBreak))).toBeNull();
      // An entry inside the work whose deletion waits changes neither.
      const waiting = olderTime([
        ['clock_in', at('16:20')],
        ['clock_out', at('16:40')],
      ]).map((entry): TimeEntry => ({ ...entry, id: `waiting-${entry.id}`, status: 'pending_delete' }));
      expect(await visitEnd([...olderTime([...onBreak, ['clock_out', at('17:30')]]), ...waiting])).toBe(
        new Date(at('17:30')).toISOString(),
      );
      expect(await visitEnd([...olderTime(onBreak), ...waiting])).toBeNull();
    });

    test('nobody without office rights reads the time of another person', async () => {
      const time = corrected(twoJobs, segmentEdit('two-3', 'break_end', at('10:45')));
      seedLiveTimePeriod(time, LIVE_USER, {});
      const read = await readAt(NOW, JOBS, 'a-colleague');
      expect(read).toEqual(JOBS.map((jobId) => ({ jobId, entries: [] })));
    });

    test('many corrected days in a row count every day once, with older time from midnight on', async () => {
      const days = Array.from({ length: 40 }, (_, index) => {
        const instant = (time: string) => at(time, index);
        const shift = live(`day${index}`, instant('07:00'), [{ activity: WORK, until: instant('15:00') }]);
        const { segments, applications } = corrected(
          shift,
          segmentEdit(`day${index}-0`, 'clock_in', instant('06:50')),
        );
        const older = olderTime([
          ['clock_in', instant('00:00')],
          ['clock_out', instant('01:00')],
        ]).map((entry) => ({ ...entry, id: `${index}-${entry.id}`, jobId: JOB }));
        return {
          segments,
          older,
          applications: applications.map((application) => ({
            ...application,
            applicationId: `edit-${index}`,
          })),
        };
      });
      const time = {
        segments: days.flatMap(({ segments }) => segments),
        applications: days.flatMap(({ applications }) => applications),
        older: days.flatMap(({ older }) => older),
      };
      expect(await billedMinutes(time, new Date(at('12:00', 45)))).toEqual([
        [40 * (60 + 490), 0],
        [0, 0],
      ]);
    });

    /** The reads of one request beside those of its jobs' own live time. */
    const readsOf = async (time: LiveTime, jobIds: readonly string[]) => {
      seedLiveTimePeriod(time, LIVE_USER, {});
      const admin = createSupabaseAdminClient();
      const from = spyOn(admin, 'from');
      expect(await readAt(NOW, jobIds, null, admin)).not.toBeNull();
      // The sources of the approved corrections are read once for the whole request.
      return from.mock.calls.filter(([table]) => String(table) !== 'time_correction_request_sources').length;
    };

    test('a job that no correction reaches costs no read more, whatever else is corrected', async () => {
      const elsewhere = live('else', at('07:00', 10), [
        { activity: OTHER_WORK, until: at('10:00', 10) },
        { activity: PAUSE, until: at('10:30', 10) },
      ]);
      // The day before one of the job's days, with its end stored: it cannot run on into that day.
      const eve = live('eve', at('07:00', -1), [{ activity: OTHER_WORK, until: at('15:00', -1) }]);
      const recorded = { ...day, segments: [...day.segments, ...elsewhere.segments, ...eve.segments] };
      const added = addTime(recorded, at('07:00', 12), [{ activity: OTHER_WORK, until: at('09:00', 12) }]);
      if (!added) throw new Error('the added day is refused');
      const time = storeDeletion(
        corrected(
          added,
          segmentEdit('else-0', 'clock_in', at('06:50', 10)),
          segmentEdit('eve-0', 'clock_in', at('06:50', -1)),
        ),
        'else-1',
      );
      expect(await readsOf(time, [JOB])).toBe(await readsOf(recorded, [JOB]));
      // The other job's corrected days cost one read of the corrected parts and two of its days.
      expect(await readsOf(time, [OTHER_JOB])).toBe((await readsOf(recorded, [OTHER_JOB])) + 3);
    });

    test('an added break inside live work ends the work before it and starts the work after it', async () => {
      const shift = live('shift', at('07:00'), [{ activity: WORK, until: at('12:00') }]);
      const minutes = async (before: string | null, after: string | null) => {
        const time = addBreak(shift, at('10:00'), at('10:30'), { before, after });
        if (!time) throw new Error('the added break is refused');
        expect(weekSeconds(time, MONTH).work / 60).toBe(270);
        return billedMinutes(time);
      };
      expect(await minutes(JOB, JOB)).toEqual([
        [270, 0],
        [0, 0],
      ]);
      expect(await minutes(null, OTHER_JOB)).toEqual([
        [180, 0],
        [90, 0],
      ]);
    });

    test('added time on another job that only the midnight of running time ends bills nothing yet', async () => {
      const until = (end: number | null) => live('late', at('20:00'), [{ activity: WORK, until: end }]);
      const now = new Date(at('01:00', 1));
      const who = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
      const switched = (recorded: LiveTime) =>
        storeCorrection(recorded, [
          correctionFact('stop', 'clock_out', at('22:00'), { ...who, jobId: JOB }),
          correctionFact('go', 'clock_in', at('22:30'), { ...who, jobId: OTHER_JOB }),
        ]);
      const paused = (recorded: LiveTime) =>
        addBreak(recorded, at('22:00'), at('22:30'), { before: JOB, after: OTHER_JOB }) ?? recorded;
      for (const correct of [switched, paused]) {
        const running = correct(until(null));
        expect(await billedMinutes(running, now)).toEqual([
          [0, 0],
          [0, 0],
        ]);
        const other = (await readJobs(running, JOBS, true, now)).find(({ jobId }) => jobId === OTHER_JOB);
        expect(cardTime(other?.entries ?? [])).toEqual({ minutes: 90, withoutEnd: 0 });
        // Once the person clocks out, the week's time bills: 20:00 to 22:00 and midnight to 01:00, and 90.
        expect(await billedMinutes(correct(until(at('01:00', 1))), now)).toEqual([
          [180, 0],
          [90, 0],
        ]);
      }
    });

    test.each([
      ['before midnight', at('22:00'), at('23:30'), 210],
      ['after midnight', at('22:00'), at('04:00', 1), 480],
      ['two midnights later', at('22:00'), at('01:00', 2), 1740],
      ['corrected after midnight', at('01:00', 1), at('04:00', 1), 480],
    ])(
      'work moved to another job while it ran counts there up to the clock-out: %s',
      async (_name, now, end, minutes) => {
        const running = { ...live('night', at('20:00'), [{ activity: WORK, until: null }]), now };
        const moved = corrected(running, (time) => reallocate(time, 'night-0', OTHER_JOB));
        expect(await billedMinutes(moved, new Date(now))).toEqual([
          [0, 0],
          [0, 0],
        ]);
        const ended = clockOut(moved, end);
        expect(await billedMinutes(ended)).toEqual([
          [0, 0],
          [minutes, 0],
        ]);
        expect(weekSecondsByJob(ended, MONTH)).toEqual(new Map([[OTHER_JOB, minutes * 60]]));
        expect((await prepareLiveTime(ended)).work).toBe(minutes * 60);
      },
    );

    test('a correction approved while the person works counts alike in every view, before and after the clock-out', async () => {
      // The fixture's policy credits no internal activity.
      const credited = BESIDE.filter(({ kind }) => kind !== 'internal_activity');
      const activities = [WORK, OTHER_WORK, PAUSE, PAUSE, DRIVE, ...credited];
      const recorded = liveTimeArbitrary({ minLength: 0, maxLength: 0 }, 'live only', activities);
      const minutesByJob = (time: LiveTime) => {
        const week = weekSecondsByJob(time, MONTH);
        return JOBS.map((jobId) => (week.get(jobId) ?? 0) / 60);
      };
      const billed = async (time: LiveTime, now?: Date) =>
        (await billedMinutes(time, now)).map(([work, travel]) => work + travel);
      const card = async (time: LiveTime, now?: Date) =>
        (await readJobs(time, JOBS, true, now)).map(({ entries }) => cardTime(entries).minutes);
      await fc.assert(
        fc.asyncProperty(
          runningCorrectedArbitrary(recorded, JOBS),
          fc.integer({ min: 0, max: 1800 }),
          async ({ time, start, jobId }, runsFor) => {
            const now = new Date(time.now);
            // Ended time only: what the week would show if the person stopped now, less the running activity.
            const stopped = minutesByJob(clockOut(time, time.now));
            const isRunning = (id: string) => id === jobId;
            const ran = (time.now - start) / 60_000;
            expect(await billed(time, now)).toEqual(
              JOBS.map((id, index) => (stopped[index] ?? 0) - (isRunning(id) ? ran : 0)),
            );
            expect(await card(time, now)).toEqual(minutesByJob(time));

            const ended = clockOut(time, time.now + runsFor * 60_000);
            const week = minutesByJob(ended);
            expect(await billed(ended)).toEqual(week);
            expect(await card(ended)).toEqual(week);
            for (const [index, id] of JOBS.entries()) {
              const [alone] = await readJobs(ended, [id]);
              expect(cardTime(alone?.entries ?? []).minutes).toBe(week[index] ?? 0);
            }
            const days = { start: MONTH.start, end: '2026-11-30', endExclusive: MONTH.endExclusive };
            const { work, rest, blocked } = await prepareLiveTime(ended, days);
            expect({ work, rest, blocked }).toEqual({ ...weekSeconds(ended, MONTH), blocked: [] });
          },
        ),
      );
    });

    test('beside running time each job bills what the week shows as ended', async () => {
      const activities = [WORK, OTHER_WORK, PAUSE, PAUSE, DRIVE, ...BESIDE];
      const running = liveTimeArbitrary({ minLength: 0, maxLength: 0 }, 'live only', activities).map(
        (time): LiveTime => {
          const last = time.segments.length - 1;
          return {
            ...time,
            segments: time.segments.map((part, index) =>
              index === last ? { ...part, endedAt: null } : part,
            ),
          };
        },
      );
      const days = { start: MONTH.start, endExclusive: '2026-11-12' };
      const until = new Date(berlinMidnightMs(days.endExclusive));
      await fc.assert(
        fc.asyncProperty(withAddedBreaks(withAddedTime(running, activities), JOBS), async (time) => {
          const ended = weekEndedMinutesByJob(time, days);
          const billed = (await billedMinutes(time, until)).map(([work, travel]) => work + travel);
          expect(billed).toEqual(JOBS.map((jobId) => ended.get(jobId) ?? 0));
        }),
      );
    });

    test('corrections of a former record of the person replace their sources and add no time, as in the week', async () => {
      const older = olderTime([
        ['clock_in', at('17:00')],
        ['clock_out', at('19:00')],
      ]).map((entry) => ({ ...entry, jobId: OTHER_JOB }));
      const former = (entryType: 'clock_in' | 'clock_out', instant: number) =>
        correctionFact(`former-${entryType}`, entryType, instant, {
          userId: LIVE_USER,
          employeeRecordId: 'former-record',
          jobId: OTHER_JOB,
        });
      const recorded = { ...day, older };
      const added = storeCorrection(recorded, [
        former('clock_in', at('08:00')),
        former('clock_out', at('09:00')),
      ]);
      expect(await billedMinutes(added)).toEqual(await billedMinutes(recorded));
      // It replaced the older start, so the week misses that start and counts no time for it.
      const replaced = storeCorrection(
        recorded,
        [former('clock_in', at('17:30'))],
        [{ kind: 'legacy_entry', id: 'older-0', version: 'v' }],
      );
      expect(await billedMinutes(recorded)).toEqual([
        [450, 0],
        [120, 0],
      ]);
      expect(await billedMinutes(replaced)).toEqual([
        [450, 0],
        [0, 0],
      ]);
    });

    test('the days of corrected time are read once for all jobs', async () => {
      const many = [...JOBS, ...Array.from({ length: 20 }, (_, index) => `job-${index}`)];
      const time = corrected(twoJobs, segmentEdit('two-3', 'break_end', at('10:45')));
      const added = async (jobIds: readonly string[]) =>
        (await readsOf(time, jobIds)) - (await readsOf(twoJobs, jobIds));
      expect(await added(many)).toBe(await added([JOB]));
    });

    test('a corrected day reads the same alone and with the other days, and holds its own entries', async () => {
      const arbitrary = liveTimeArbitrary({ minLength: 1, maxLength: 3 }, 'older time');
      await fc.assert(
        fc.asyncProperty(arbitrary, async (time) => {
          seedLiveTimePeriod(time, LIVE_USER, {});
          const scope = {
            organizationId: PERIOD_ORGANIZATION,
            projectionTime: NOW.toISOString(),
            applications: time.applications,
            recordByUser: new Map([[LIVE_USER, LIVE_RECORD]]),
          };
          const read = (days: readonly string[]) =>
            readCorrectedJobDays(createSupabaseAdminClient(), scope, new Set(days));
          const all = await read([-2, -1, 0, 1, 2, 3].map((day) => dayKeyOf(at('12:00', day))));
          if (!all) throw new Error('the read failed');
          for (const [key, day] of all) {
            expect(await read([key])).toEqual(new Map([[key, day]]));
            for (const entry of day.entries) expect(personDayKey(entry)).toBe(key);
          }
        }),
      );
    });

    test('each job counts what the week shows for it, alone or together, and names no other job', async () => {
      const activities = [WORK, OTHER_WORK, PAUSE, PAUSE, DRIVE, ...BESIDE];
      const recorded = liveTimeArbitrary({ minLength: 0, maxLength: 3 }, 'older time', activities).map(
        (time) => ({ ...time, older: time.older?.map((entry) => ({ ...entry, jobId: JOB })) ?? [] }),
      );
      await fc.assert(
        fc.asyncProperty(
          withWaitingDeletions(
            withAddedBreaks(withAddedTime(withCorrectedOlder(recorded), activities), JOBS),
            JOBS,
          ),
          async (time) => {
            const together = await readJobs(time);
            const week = weekSecondsByJob(time, MONTH);
            const parts = [null, ...JOBS].map((jobId) => week.get(jobId) ?? 0);
            expect(parts.reduce((sum, value) => sum + value, 0)).toBe(weekSeconds(time, MONTH).work);
            const isCounted = ({ status }: TimeEntry) => status !== 'pending_delete';
            const withoutDeletions = await readJobs({ ...time, older: time.older?.filter(isCounted) ?? [] });
            expect(
              together.map(({ jobId, entries }) => ({ jobId, entries: entries.filter(isCounted) })),
            ).toEqual(withoutDeletions);
            for (const { jobId, entries } of together) {
              const minutes = (week.get(jobId) ?? 0) / 60;
              const withoutEnd = startsWithoutEnd(time, entries, jobId);
              expect(cardTime(entries)).toEqual({ minutes, withoutEnd });
              const counted = jobActivityIntervals(entries, jobId, NOW).map((interval) =>
                interval.state === 'closed' ? intervalMinutes(interval) : 0,
              );
              expect(counted.reduce((sum, value) => sum + value, 0)).toBe(minutes);
              expect(await readJobs(time, [jobId])).toEqual([{ jobId, entries }]);
              expect(await readJobs(time, [jobId], false)).toEqual([{ jobId, entries }]);
              expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
              for (const other of JOBS)
                if (other !== jobId) expect(JSON.stringify(entries)).not.toContain(other);
            }
          },
        ),
      );
    });
  });
