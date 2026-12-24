import { describe, expect, test } from 'bun:test';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { LIVE_RECORD, type LiveTime, liveSession } from '@/lib/testing/fixtures/live-session-corrections';
import { at } from '@/lib/testing/fixtures/live-time-arbitraries';
import { DAYS, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';

// werk-flow/werkflow-planning#1246: a person with recorded time in a period is prepared, or a finding
// names them. The period is Thursday 5 to Sunday 8 November 2026; the time lies on Friday the 6th.

const ownProcess = inOwnPeriodProcess(import.meta.path);

type Employment = { entry: string | null; exit: string | null };

const WORK: LiveTime = {
  segments: liveSession('friday', at('08:00'), [
    { activity: { kind: 'work', allocationKind: 'unallocated', jobId: null }, until: at('16:00') },
  ]),
  applications: [],
};

const EMPLOYED: Employment = { entry: '2026-10-01', exit: null };

/** The person's dates of today and eight hours of target on each working day. */
const personWith = ({ entry, exit }: Employment): InMemoryTables => ({
  employee_records: [
    {
      id: LIVE_RECORD,
      organization_id: PERIOD_ORGANIZATION,
      user_id: 'user-0',
      entry_date: entry,
      exit_date: exit,
    },
  ],
  work_schedules: [
    {
      id: 'schedule',
      organization_id: PERIOD_ORGANIZATION,
      employee_record_id: LIVE_RECORD,
      valid_from: '2026-10-01',
      ...Object.fromEntries(
        ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((day) => [`${day}_minutes`, 480]),
      ),
      saturday_minutes: 0,
      sunday_minutes: 0,
    },
  ],
});

async function prepare(employment: Employment) {
  const { result, work } = await prepareLiveTime(WORK, DAYS, { rows: personWith(employment) });
  return {
    work: work / 60,
    findings: result.findingPayload.map((finding) => `${finding.severity}: ${finding.finding_kind}`),
  };
}

if (ownProcess)
  describe('A period whose employment dates changed since the time was recorded', () => {
    test.each([
      ['unchanged dates', EMPLOYED],
      ['a comeback: the new start replaced the entry date', { entry: '2027-02-01', exit: null }],
      ['an exit before the recorded time', { entry: '2026-10-01', exit: '2026-10-31' }],
      ['an entry after the recorded time', { entry: '2026-12-01', exit: null }],
      ['an exit inside the period, before the time', { entry: '2026-10-01', exit: '2026-11-05' }],
      ['an entry inside the period, after the time', { entry: '2026-11-07', exit: null }],
    ])('%s: the recorded time is prepared inside the employment or blocks', async (_name, employment) => {
      const prepared = await prepare(employment);
      const isInside =
        (employment.entry ?? '') <= '2026-11-06' && '2026-11-06' <= (employment.exit ?? '9999-12-31');
      if (isInside) expect(prepared.work).toBe(480);
      else expect(prepared.findings.filter((finding) => finding.startsWith('close_blocked'))).not.toEqual([]);
    });
  });
