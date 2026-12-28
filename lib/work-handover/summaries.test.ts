import { describe, expect, test } from 'bun:test';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import {
  addBreak,
  addTime,
  clockOut,
  correctOlder,
  editLatestCorrection,
  LIVE_RECORD,
  liveTimeRows,
  reallocate,
  storeCorrection,
  corrected,
  deleteSegment,
  LIVE_USER,
  liveSession,
  type LiveTime,
  olderTime,
  segmentEdit,
} from '@/lib/testing/fixtures/live-session-corrections';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { collectJobWorkSessions } from '@/lib/time-tracking/job-work-sessions';
import { approvedTimeOfJob } from '@/lib/orders/billing-time';
import { isJsonRecord } from '@/lib/supabase/json';
import { at, JOB, PAUSE, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { seedLiveTimePeriod } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';

// docs/features/jobs-and-projects.md, "Office handover": the time summary a release freezes counts
// the job's recorded time as its time card does, live, added and corrected time included.

const ownProcess = inOwnPeriodProcess(import.meta.path);
const { readCorrectedJobTime } = await import('@/lib/time-tracking/job-entry-read');
const { loadFrozenSummaries } = await import('./summaries');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

const OTHER_JOB = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const OTHER_WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'job', jobId: OTHER_JOB };
const NOTHING: LiveTime = { segments: [], applications: [] };

/** The summary's number of bookings, first and last instant, in milliseconds. */
async function summaryOf(time: LiveTime, target: 'job' | 'project' = 'job') {
  const organization_id = PERIOD_ORGANIZATION;
  seedLiveTimePeriod(time, LIVE_USER, {
    job_material_lines: [],
    jobs: [JOB, OTHER_JOB].map((id) => ({ id, organization_id, project_id: PROJECT })),
  });
  const { timeSummary } = await loadFrozenSummaries(createSupabaseAdminClient(), PERIOD_ORGANIZATION, {
    targetType: target,
    targetId: target === 'job' ? JOB : PROJECT,
  });
  const summary = isJsonRecord(timeSummary) ? timeSummary : {};
  const instant = (label: string) => {
    const value = summary[label];
    return typeof value === 'string' ? Date.parse(value) : null;
  };
  return [summary['Erfasste Buchungen'], instant('Erste Buchung'), instant('Letzte Buchung')];
}

const day: LiveTime = {
  segments: liveSession('day', at('07:00'), [
    { activity: WORK, until: at('10:00') },
    { activity: PAUSE, until: at('10:30') },
    { activity: WORK, until: at('15:00') },
  ]),
  applications: [],
};

if (ownProcess)
  describe('the time summary of a handover', () => {
    test('counts live time by the work sessions of the job card', async () => {
      expect(await summaryOf(day)).toEqual([2, at('07:00'), at('15:00')]);
    });

    test('counts added time', async () => {
      const added = addTime(NOTHING, at('07:00'), [
        { activity: WORK, until: at('10:00') },
        { activity: PAUSE, until: at('10:30') },
        { activity: WORK, until: at('14:00') },
      ]);
      if (!added) throw new Error('the added day is refused');
      expect(await summaryOf(added)).toEqual([2, at('07:00'), at('14:00')]);
    });

    test('starts at the corrected start', async () => {
      const time = corrected(day, segmentEdit('day-0', 'clock_in', at('06:50')));
      expect(await summaryOf(time)).toEqual([2, at('06:50'), at('15:00')]);
    });

    test('counts older clock entries by session', async () => {
      const older = olderTime([
        ['clock_in', at('07:00')],
        ['clock_out', at('12:00')],
      ]).map((entry) => ({ ...entry, jobId: JOB }));
      expect(await summaryOf({ ...NOTHING, older })).toEqual([1, at('07:00'), at('12:00')]);
    });

    test('counts nothing when a correction deleted the only time', async () => {
      const shift = liveSession('shift', at('07:00'), [{ activity: WORK, until: at('12:00') }]);
      const deleted = deleteSegment({ segments: shift, applications: [] }, 'shift-0');
      if (!deleted) throw new Error('the deletion is refused');
      expect(await summaryOf(deleted)).toEqual([0, null, null]);
    });

    test("leaves out another job's time, and a project counts all its jobs", async () => {
      const shared: LiveTime = {
        segments: liveSession('shared', at('07:00'), [
          { activity: WORK, until: at('10:00') },
          { activity: OTHER_WORK, until: at('15:00') },
        ]),
        applications: [],
      };
      expect(await summaryOf(shared)).toEqual([1, at('07:00'), at('10:00')]);
      expect(await summaryOf(shared, 'project')).toEqual([2, at('07:00'), at('15:00')]);
    });
  });

const recipient = { userId: 'recipient', employeeRecordId: 'other-record' };
const own = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
const shift = (activity: TimeActivitySelection, ...rest: Parameters<typeof liveSession>[2]): LiveTime => ({
  segments: liveSession('shift', at('07:00'), [{ activity, until: at('10:00') }, ...rest]),
  applications: [],
});
const source = [{ kind: 'canonical_segment' as const, id: 'shift-0', version: 'v' }];
const replaces = (index: number) => [
  { kind: 'correction_application' as const, id: 'application' + index, version: 'v' },
];
const unrelated = Array.from({ length: 10001 }, (_, i) => ({
  id: 'past' + i,
  request_id: 'past' + i,
  revision: 1,
  applied_snapshot: {
    schemaVersion: 1,
    facts: [correctionFact('past', 'clock_in', at('07:00', -i - 1), own)],
  },
}));

// Supply the two SQL result sets separately. The unscoped route always exceeds the cap.
async function jobRead(time: LiveTime, full: boolean, onlyUserId: string | null) {
  const organization_id = PERIOD_ORGANIZATION;
  const hits = liveTimeRows(time).time_correction_applications ?? [];
  seedLiveTimePeriod(time, LIVE_USER, {
    employee_records: [own, recipient].map(({ userId, employeeRecordId }) => ({
      organization_id,
      id: employeeRecordId,
      user_id: userId,
    })),
    'rpc:read_time_correction_applications': [...hits, ...unrelated],
    'rpc:read_job_time_correction_applications': full ? [...hits, ...unrelated.slice(0, 201)] : hits,
  });
  const admin = createSupabaseAdminClient();
  const jobs = await readCorrectedJobTime(admin, {
    organizationId: organization_id,
    jobIds: [JOB],
    onlyUserId,
  });
  const entries = jobs?.[0]?.entries;
  if (!entries) throw new Error('job read failed');
  const minutes = collectJobWorkSessions(entries, JOB).reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0);
  const billing = approvedTimeOfJob(JOB, entries, new Date(at('12:00', 3)));
  const frozen = await loadFrozenSummaries(admin, organization_id, { targetType: 'job', targetId: JOB });
  return { entries, minutes, billing, frozen };
}

if (ownProcess)
  test('job entries, minutes, billing and the frozen fingerprint survive 10,001 unrelated corrections', async () => {
    const edited = corrected(shift(WORK), segmentEdit('shift-0', 'clock_out', at('10:20')));
    const twice = corrected(edited, (t) => editLatestCorrection(t, 1, at('10:40')));
    const moved = corrected(shift(WORK), (t) => reallocate(t, 'shift-0', OTHER_JOB));
    const later = storeCorrection(
      moved,
      [correctionFact('later', 'clock_in', at('07:00', 1), own)],
      replaces(0),
    );
    const incoming = corrected(shift(OTHER_WORK), (t) => reallocate(t, 'shift-0', JOB));
    const split = (t: LiveTime) => addBreak(t, at('08:00'), at('08:30'), { before: null, after: OTHER_JOB });
    const older = olderTime([
      ['clock_in', at('07:00')],
      ['clock_out', at('10:00')],
    ]).map((e, i) => ({ ...e, jobId: i ? null : JOB }));
    const reassigned = storeCorrection(
      shift(WORK),
      [
        correctionFact('in', 'clock_in', at('07:00'), { ...recipient, jobId: JOB, activity: WORK }),
        correctionFact('out', 'clock_out', at('10:00'), { ...recipient, jobId: JOB, activity: WORK }),
      ],
      source,
    );
    const night = clockOut(
      storeCorrection(
        {
          segments: liveSession('shift', at('20:00'), [{ activity: OTHER_WORK, until: null }]),
          applications: [],
          now: at('22:00'),
        },
        [correctionFact('in', 'clock_in', at('20:00'), { ...own, jobId: JOB, activity: WORK })],
        source,
      ),
      at('01:00', 2),
    );
    const untilNoon = { activity: OTHER_WORK, until: at('12:00') };
    const pause = { activity: PAUSE, until: at('10:30') };
    const change = shift(WORK, untilNoon);
    const beforeBreak = shift(WORK, pause, untilNoon);
    const afterBreak = shift(OTHER_WORK, pause, { ...untilNoon, activity: WORK });
    const cases: [LiveTime | null, number, string?][] = [
      [edited, 200],
      [twice, 220],
      [storeCorrection(twice, [], replaces(1)), 0],
      [storeCorrection(later, [], replaces(1)), 0],
      [addTime(NOTHING, at('07:00'), [{ activity: WORK, until: at('09:00') }]), 120],
      [incoming, 180],
      [split(incoming), 60],
      [reassigned, 180],
      [reassigned, 0, LIVE_USER],
      [reassigned, 180, recipient.userId],
      [correctOlder({ ...NOTHING, older }, 'older-1', at('10:30')), 210],
      [corrected(change, segmentEdit('shift-1', 'clock_in', at('10:10'))), 180],
      [corrected(beforeBreak, segmentEdit('shift-1', 'break_start', at('10:10'))), 190],
      [corrected(afterBreak, segmentEdit('shift-2', 'break_end', at('10:45'))), 75],
      [night, 1740],
      [addBreak(night, at('00:20', 2), at('00:30', 2), { before: null, after: OTHER_JOB }), 1700],
    ];
    for (const [time, minutes, user = null] of cases) {
      if (!time) throw new Error('refused case for ' + minutes);
      const scoped = await jobRead(time, false, user);
      expect(scoped.minutes).toBe(minutes);
      expect(scoped).toEqual(await jobRead(time, true, user));
      if (minutes === 60) expect(scoped.billing.map((b) => b.thousandths)).toEqual([1000]);
    }
  });
