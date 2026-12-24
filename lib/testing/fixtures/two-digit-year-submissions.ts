// A year typed as `26` through the real actions: what the date field hands
// its form for those two digits reaches one time correction and one closure
// day as 2026. The clock stands in 2026, so the test means the same later.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { resolveCorrectedWallTime } from '@werkflow/domain/berlin';
import { buildDateFromSegments, yearFromTypedDigits } from '@/lib/ui/date-segments';
import { toLocalDateString } from '@/lib/utils';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';

const ownRecordId = '87000000-0000-4000-8000-000000000001';
const ownEntryId = '87000000-0000-4000-8000-000000000002';
const operationId = '87000000-0000-4000-8000-000000000003';

setSystemTime(new Date('2026-10-21T10:00:00.000Z'));

const recorded = {
  id: ownEntryId,
  organization_id: ORGANIZATION_A,
  user_id: CALLER_ID,
  entry_type: 'clock_in',
  timestamp: '2026-10-20T05:00:00.000Z',
  job_id: null,
  is_manual: false,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  created_at: '2026-10-20T05:00:00.000Z',
  updated_at: '2026-10-20T05:00:00.000Z',
};
const world = installActionWorld({
  employee_records: [{ id: ownRecordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID }],
  organization_members: [{ organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' }],
  time_entries: [recorded],
  organization_closure_days: [],
});
const canonicalEntries = { ...(await import('@/lib/time-tracking/canonical-entries')) };
mock.module('@/lib/time-tracking/canonical-entries', () => ({
  ...canonicalEntries,
  getCanonicalTimeEntries: async () => ({ success: true, entries: [] }),
}));
mock.module('@/lib/time-corrections/approved-projection', () => ({
  loadApprovedCorrectionProjection: async () => [],
}));
world.rpc = ({ name }) => {
  assert.equal(name, 'create_time_correction_request');
  return { data: { requestId: 'request', status: 'submitted', replayed: false }, error: null };
};
const { submitTimeCorrection } = await import('@/lib/time-corrections/actions');
const { addClosureDay } = await import('@/lib/org/calendar-actions');

/** The day the date field reports once `26` is left as its year. */
function typedDay(day: number, month: number): string {
  const year = yearFromTypedDigits('26', new Date().getFullYear());
  const date = year === undefined ? undefined : buildDateFromSegments(day, month, year);
  assert.ok(date, 'the typed day is a date');
  return toLocalDateString(date);
}

// The correction dialog moves a recorded clock-in to 06:30 of the typed day.
signInAs(world, 'employee');
const correctedStart = resolveCorrectedWallTime(`${typedDay(20, 10)}T06:30`, recorded.timestamp);
assert.ok(correctedStart, 'the dialog accepts the typed day');
const submitted = await submitTimeCorrection({
  organizationId: ORGANIZATION_A,
  subjectEmployeeRecordId: ownRecordId,
  kind: 'edit',
  reason: 'Falsch eingestempelt',
  source: { kind: 'legacy_entry', id: ownEntryId },
  proposedFacts: [
    {
      factId: 'changed',
      employeeRecordId: ownRecordId,
      entryType: 'clock_in',
      timestamp: correctedStart.toISOString(),
    },
  ],
  operationId,
});
assert.equal(submitted.success, true, JSON.stringify(submitted));
const proposed = world.rpcCalls[0]?.args.p_proposed_snapshot;
assert.ok(proposed && typeof proposed === 'object' && 'facts' in proposed && Array.isArray(proposed.facts));
assert.deepEqual(
  proposed.facts.map((fact: { timestamp: string }) => fact.timestamp),
  ['2026-10-20T04:30:00.000Z'],
);

// The office enters a closure day.
signInAs(world, 'buero');
assert.deepEqual(await addClosureDay({ closureDate: typedDay(24, 12), label: 'Betriebsruhe' }), {
  success: true,
});
assert.deepEqual(
  tableRows(world, 'organization_closure_days').map((row) => row.closure_date),
  ['2026-12-24'],
);
