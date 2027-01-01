import { expect, mock, test } from 'bun:test';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { correctionFactToEntry, type TimeCorrectionFact } from './types';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { calculateEmployeePeriod } from '@/lib/time-accounts/calculation';
import type { SubmitTimeCorrectionInput } from './validation';

// docs/features/time-tracking.md, "Corrections": splitting keeps the stored activity's details.
const organizationId = '88000000-0000-4000-8000-000000000001';
const employeeRecordId = '88000000-0000-4000-8000-000000000002';
const userId = '88000000-0000-4000-8000-000000000003';
const otherJobId = '88000000-0000-4000-8000-000000000006';
const tables = {
  jobs: [{ id: otherJobId, organization_id: organizationId }],
  employee_records: [{ id: employeeRecordId, organization_id: organizationId, user_id: userId }],
  organization_members: [{ organization_id: organizationId, user_id: userId, role: 'employee' }],
};
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => createInMemoryAdmin(tables) }));
const { proposeSubmission } = await import('./submission');
const drive: TimeActivitySelection = {
  kind: 'travel',
  allocationKind: 'unallocated',
  jobId: null,
  travelRoute: 'home_to_site',
  travelRole: 'driver',
};
const at = (hour: string) => `2026-10-14T${hour}:00:00.000Z`;
const piece = (
  entryType: TimeCorrectionFact['entryType'],
  hour: string,
): SubmitTimeCorrectionInput['proposedFacts'][number] => ({
  factId: `${entryType}-${hour}`,
  employeeRecordId,
  entryType,
  timestamp: at(hour),
  activityKind: 'travel',
  jobId: null,
});
const pieces = [
  piece('clock_in', '08'),
  piece('clock_out', '09'),
  piece('clock_in', '09'),
  piece('clock_out', '10'),
];
const before = [piece('clock_in', '08'), piece('clock_out', '10')].map(
  (fact): TimeCorrectionFact => ({
    ...fact,
    userId,
    jobId: null,
    activityKind: 'travel',
    activity: drive,
    isManual: false,
  }),
);
const source = { kind: 'canonical_segment' as const, id: '88000000-0000-4000-8000-000000000004' };
const split = (proposedFacts = pieces, storedFacts = before) =>
  proposeSubmission({
    submission: {
      organizationId,
      subjectEmployeeRecordId: employeeRecordId,
      kind: 'split',
      reason: 'Zeit aufteilen',
      source,
      proposedFacts,
      operationId: '88000000-0000-4000-8000-000000000005',
    },
    subject: { id: employeeRecordId, userId, role: 'employee' },
    sourceInputs: [source],
    contexts: [{ source: { ...source, version: 'v1' }, snapshot: { schemaVersion: 1, facts: storedFacts } }],
  });

test('the time account credits both split pieces with their stored route and role', async () => {
  const result = await split();
  if (!result.success) throw new Error(result.error);
  expect(result.proposed.facts.map((fact) => fact.activity)).toEqual([drive, drive, drive, drive]);
  expect(result.before.facts).toEqual(before);
  const entries = result.proposed.facts.map((fact) =>
    correctionFactToEntry(fact, {
      applicationId: 'approved-split',
      appliedAt: at('11'),
      appliedBy: userId,
      sourceFingerprint: 'v1',
    }),
  );
  const intervals = buildLegacyIntervals(entries, employeeRecordId);
  expect(intervals).toHaveLength(2);
  for (const interval of intervals) {
    expect(interval).toMatchObject({ travelRoute: 'home_to_site', travelRole: 'driver' });
    const credited = calculateEmployeePeriod({
      employeeRecordId,
      periodStart: '2026-10-14',
      periodEnd: '2026-10-14',
      accountOpenedOn: '2026-10-14',
      previousBalanceMinutes: 0,
      policy: {
        id: 'policy',
        version: 1,
        effectiveFrom: '2026-10-01',
        vacationTreatment: 'paid',
        sicknessTreatment: 'paid',
        warningRules: [],
        nightWindow: { start: '22:00', end: '06:00' },
        supplementRules: [],
        creditRules: [
          { activityKind: 'travel', travelRoute: 'home_to_site', travelRole: 'driver', percentage: 50 },
        ],
      },
      standbyRules: [],
      publicHolidayDates: new Set(),
      dailyTargets: [],
      accountEvents: [],
      activityIntervals: [interval],
    });
    expect(credited.activityBuckets).toMatchObject([
      { sourceMinutes: 60, creditedMinutes: 30, percentage: 50 },
    ]);
  }
});

test.each(['standby', 'internal_activity', 'travel'] as const)(
  'a split cannot introduce %s without its details',
  async (activityKind) => {
    const work = before.map(
      (fact): TimeCorrectionFact => ({
        ...fact,
        activityKind: 'work',
        activity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
      }),
    );
    const changed = pieces.map((fact, index) =>
      index < 2 ? { ...fact, activityKind: 'work' as const } : { ...fact, activityKind },
    );
    expect(await split(changed, work)).toEqual({ success: false, error: 'activity_context_required' });
  },
);

test('a plain work segment cannot split into work and travel without travel details', async () => {
  const work = before.map((fact): TimeCorrectionFact => {
    const plain = { ...fact, activityKind: 'work' as const };
    delete plain.activity;
    return plain;
  });
  const changed = pieces.map((fact, index) =>
    index < 2 ? { ...fact, activityKind: 'work' as const } : fact,
  );
  expect(await split(changed, work)).toEqual({ success: false, error: 'activity_context_required' });
});

test('an empty segment snapshot cannot split into travel without its details', async () => {
  expect(await split(pieces, [])).toEqual({ success: false, error: 'activity_context_required' });
});

test('a split cannot turn a stored drive into work', async () => {
  const changed = pieces.map((fact) => ({ ...fact, activityKind: 'work' as const }));
  expect(await split(changed)).toEqual({ success: false, error: 'activity_context_required' });
});

test('a split cannot change the stored job even with complete travel details', async () => {
  const changed = pieces.map((fact) => ({
    ...fact,
    jobId: otherJobId,
    activity: { ...drive, allocationKind: 'job' as const, jobId: otherJobId },
  }));
  expect(await split(changed)).toEqual({ success: false, error: 'activity_context_required' });
});
