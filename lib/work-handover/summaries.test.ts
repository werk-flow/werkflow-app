import { describe, expect, test } from 'bun:test';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import {
  addTime,
  corrected,
  deleteSegment,
  LIVE_USER,
  liveSession,
  type LiveTime,
  olderTime,
  segmentEdit,
} from '@/lib/testing/fixtures/live-session-corrections';
import { isJsonRecord } from '@/lib/supabase/json';
import { at, JOB, PAUSE, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { seedLiveTimePeriod } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';

// docs/features/jobs-and-projects.md, "Office handover": the time summary a release freezes counts
// the job's recorded time as its time card does, live, added and corrected time included.

const ownProcess = inOwnPeriodProcess(import.meta.path);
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
