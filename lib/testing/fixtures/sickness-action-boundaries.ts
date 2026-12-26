// Actual sickness actions over the in-memory database: a field worker is
// refused the office reads and writes before any database access and cannot
// change a colleague's report; a report or employee record of another
// organization is not found, and nothing is written on a refusal. The shared
// calendar shows a field worker only the own absence and a manager every
// absence of the organization, never its kind. A saved change of the days names
// the closed months that miss it, for this person and organization only, and a
// failed read of them leaves the change saved. The days before a change are the
// ones the write replaced, also when someone else corrected the report first.
// A saved report says whether it overlaps this person's approved vacation, and
// a failed read of the vacation is answered as unknown, never as no overlap.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  type RpcOutcome,
  signInAs,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownRecordId = '86000000-0000-4000-8000-000000000001';
const colleagueRecordId = '86000000-0000-4000-8000-000000000002';
const foreignRecordId = '86000000-0000-4000-8000-000000000003';
const colleagueReportId = '86000000-0000-4000-8000-000000000004';
const foreignReportId = '86000000-0000-4000-8000-000000000005';
const ownReportId = '86000000-0000-4000-8000-000000000006';

const report = (id: string, organizationId: string, employeeRecordId: string) => ({
  id,
  organization_id: organizationId,
  employee_record_id: employeeRecordId,
  absence_type: 'krankheit',
  start_date: '2026-10-19',
  end_date: null,
  day_portion: 'full',
  status: 'reported',
  evidence_required: false,
  evidence_status: 'not_required',
  reported_by: null,
  cancelled_by: null,
  cancelled_at: null,
  cancellation_reason: null,
  created_at: '2026-10-19T07:00:00.000Z',
  updated_at: '2026-10-19T07:00:00.000Z',
});

const world = installActionWorld({
  employee_records: [
    { id: ownRecordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID },
    { id: colleagueRecordId, organization_id: ORGANIZATION_A, user_id: null },
    { id: foreignRecordId, organization_id: ORGANIZATION_B, user_id: null },
  ],
  sickness_reports: [
    report(ownReportId, ORGANIZATION_A, ownRecordId),
    report(colleagueReportId, ORGANIZATION_A, colleagueRecordId),
    report(foreignReportId, ORGANIZATION_B, foreignRecordId),
  ],
});
const {
  getSicknessReportsForRecord,
  reportOwnSickness,
  recordSicknessForMember,
  endSicknessReport,
  correctSicknessReport,
  cancelSicknessReport,
  setSicknessEvidence,
  getSicknessCalendarEntries,
} = await import('@/lib/sickness/actions');

const period = {
  absenceType: 'krankheit',
  startDate: '2026-10-19',
  endDate: '2026-10-21',
  dayPortion: 'full',
} as const;
const reason = 'Falsch erfasst';
const mutationsOf = (reportId: string) =>
  [
    ['endSicknessReport', () => endSicknessReport({ reportId, endDate: '2026-10-21' })],
    ['correctSicknessReport', () => correctSicknessReport({ ...period, reportId, reason })],
    ['cancelSicknessReport', () => cancelSicknessReport({ reportId, reason })],
  ] as const;
const evidenceOf = (reportId: string) =>
  [
    'setSicknessEvidence',
    () => setSicknessEvidence({ reportId, evidenceRequired: true, evidenceStatus: 'pending' }),
  ] as const;
const recordFor = (employeeRecordId: string) =>
  [
    'recordSicknessForMember',
    () => recordSicknessForMember({ ...period, employeeRecordId, evidenceRequired: false }),
  ] as const;

// Field workers are refused the office reads and writes before the
// service-role client exists, and a colleague's report after it is loaded.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['getSicknessReportsForRecord', () => getSicknessReportsForRecord(colleagueRecordId)],
    recordFor(colleagueRecordId),
    evidenceOf(colleagueReportId),
  ],
  { success: false, error: 'not_authorized' },
  'none',
);
await assertRefused(
  world,
  mutationsOf(colleagueReportId),
  { success: false, error: 'not_authorized' },
  'reads',
);

// A caller without an active organization reads no calendar.
signInAs(world, null);
await assertRefused(
  world,
  [['getSicknessCalendarEntries', () => getSicknessCalendarEntries()]],
  { success: false, error: 'no_active_org' },
  'none',
);

// Büro does not find another organization's employee record or report.
signInAs(world, 'buero');
await assertRefused(
  world,
  [recordFor(foreignRecordId)],
  { success: false, error: 'record_not_found' },
  'reads',
);
await assertRefused(
  world,
  [...mutationsOf(foreignReportId), evidenceOf(foreignReportId)],
  { success: false, error: 'not_found' },
  'reads',
);
// Another organization's employee record lists none of its reports.
assert.deepEqual(await getSicknessReportsForRecord(foreignRecordId), { success: true, reports: [] });
assert.equal(world.rpcCalls.length, 0);

// The calendar shows a field worker only the own absence, a manager every
// absence of the organization, and no one its kind.
const calendarIds = async (): Promise<string[]> => {
  const calendar = await getSicknessCalendarEntries({ from: '2026-10-01', to: '2026-10-31' });
  assert.ok(calendar.success, `the calendar failed: ${JSON.stringify(calendar)}`);
  assert.doesNotMatch(JSON.stringify(calendar.entries), /krankheit|absenceType|absence_type/);
  return calendar.entries.map((entry) => entry.id).sort();
};
signInAs(world, 'employee');
assert.deepEqual(await calendarIds(), [ownReportId]);
signInAs(world, 'buero');
assert.deepEqual(await calendarIds(), [colleagueReportId, ownReportId].sort());

// The person's own report asks for the own record's months only, whatever the
// organization's other months are; the answer holds dates and nothing else.
const september = { ...period, startDate: '2026-09-29', endDate: null };
const october = '2026-10-01';
const missing = (month: string, dates: string[]) => ({
  employee_record_id: ownRecordId,
  period_start_date: month,
  differing_dates: dates,
});
let months: RpcOutcome = { data: [], error: null };
/** The days the locked row holds when they are not the loaded report's: a correction that landed in between. */
let lockedDays: { start_date: string; end_date: string | null } | null = null;
let writes = 0;
world.tables.sickness_report_events = [];
world.rpc = ({ name, args }) => {
  if (name === 'read_closed_months_missing_absences') return months;
  const loaded =
    world.tables.sickness_reports?.find((row) => row.id === args.p_report_id) ??
    report(ownReportId, ORGANIZATION_A, String(args.p_employee_record_id));
  const locked: Record<string, unknown> = { ...loaded, ...lockedDays };
  writes += 1;
  const now = `2026-10-20T07:00:${String(writes).padStart(2, '0')}.123456+00:00`;
  const event = (event_type: string, event_payload: object) =>
    world.tables.sickness_report_events?.push({
      organization_id: locked.organization_id,
      sickness_report_id: locked.id,
      created_at: now,
      event_type,
      event_payload,
    });
  // The payloads end_sickness_report and correct_sickness_report write.
  if (name === 'end_sickness_report') event('ended', { before: { end_date: locked.end_date } });
  if (name === 'correct_sickness_report')
    event('corrected', { before: { start_date: locked.start_date, end_date: locked.end_date } });
  return {
    data: {
      ...locked,
      start_date: args.p_start_date ?? locked.start_date,
      end_date: name === 'cancel_sickness_report' ? locked.end_date : (args.p_end_date ?? null),
      status: name === 'cancel_sickness_report' ? 'cancelled' : 'reported',
      updated_at: now,
    },
    error: null,
  };
};
const readArguments = () => {
  const reads = world.rpcCalls.filter((call) => call.name === 'read_closed_months_missing_absences');
  world.rpcCalls.length = 0;
  return reads.map((call) => call.args);
};
const ownRead = (first: string, last: string) => ({
  p_organization_id: ORGANIZATION_A,
  p_employee_record_ids: [ownRecordId],
  p_first_date: first,
  p_last_date: last,
});
const closedMonthsOf = (result: object) => Reflect.get(result, 'closedMonths');
signInAs(world, 'employee');
world.rpcCalls.length = 0;
months = { data: [missing('2026-09-01', ['2026-09-29']), missing(october, ['2026-10-01'])], error: null };
assert.deepEqual(closedMonthsOf(await reportOwnSickness(september)), ['2026-09-01', october]);
assert.deepEqual(readArguments(), [ownRead('2026-09-29', 'infinity')]);

// A correction asks for the old and the new days, and names no month whose
// difference lies on neither.
months = {
  data: [missing('2026-08-01', ['2026-08-03']), missing('2026-09-01', ['2026-09-10'])],
  error: null,
};
const corrected = await correctSicknessReport({
  ...period,
  reportId: ownReportId,
  startDate: '2026-08-03',
  endDate: '2026-08-04',
});
assert.deepEqual(closedMonthsOf(corrected), ['2026-08-01']);
assert.deepEqual(readArguments(), [ownRead('2026-08-03', 'infinity')]);

// Someone else moved the report into August after it was loaded. The months are
// those of the days each write replaced, not of the days it loaded.
lockedDays = { start_date: '2026-08-03', end_date: '2026-08-04' };
months = { data: [missing('2026-08-01', ['2026-08-04'])], error: null };
for (const [change, last] of [
  [() => endSicknessReport({ reportId: ownReportId, endDate: '2026-10-19' }), '2026-10-19'],
  [() => correctSicknessReport({ ...period, reportId: ownReportId }), '2026-10-21'],
  [() => cancelSicknessReport({ reportId: ownReportId }), '2026-08-04'],
] as const) {
  assert.deepEqual(closedMonthsOf(await change()), ['2026-08-01']);
  assert.deepEqual(readArguments(), [ownRead('2026-08-03', last)]);
}
lockedDays = null;

// Days before the change that cannot be read leave the months unknown, never empty.
world.failingTables.add('sickness_report_events');
for (const change of [
  () => endSicknessReport({ reportId: ownReportId, endDate: '2026-10-21' }),
  () => correctSicknessReport({ ...period, reportId: ownReportId }),
]) {
  const result = await change();
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(closedMonthsOf(result), null);
  assert.deepEqual(readArguments(), []);
}
world.failingTables.delete('sickness_report_events');

// A failed read answers null, and the change stays a success.
months = { data: null, error: { code: '08006', message: 'connection failure' } };
for (const change of [
  () => reportOwnSickness(september),
  () => endSicknessReport({ reportId: ownReportId, endDate: '2026-10-21' }),
  () => correctSicknessReport({ ...period, reportId: ownReportId }),
  () => cancelSicknessReport({ reportId: ownReportId }),
]) {
  const result = await change();
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(closedMonthsOf(result), null);
}
signInAs(world, 'buero');
const recorded = await recordSicknessForMember({
  ...period,
  employeeRecordId: colleagueRecordId,
  evidenceRequired: false,
});
assert.equal(recorded.success, true, JSON.stringify(recorded));
assert.equal(closedMonthsOf(recorded), null);

// A new report says whether it overlaps the person's approved vacation. A failed
// read answers null, apart from false, and the report stays saved.
const vacation = (employeeRecordId: string, status: string) => ({
  id: '86000000-0000-4000-8000-000000000007',
  organization_id: ORGANIZATION_A,
  employee_record_id: employeeRecordId,
  status,
  start_date: '2026-10-21',
  end_date: '2026-10-23',
});
const reportsOf = [
  ['employee', ownRecordId, () => reportOwnSickness(period)],
  ['buero', colleagueRecordId, recordFor(colleagueRecordId)[1]],
] as const;
const failedReads = [
  ['an error', () => ({ data: null, error: { code: '08006', message: 'connection failure' } })],
  ['an empty 404', () => ({ data: null, error: null })],
  [
    'an exception',
    () => {
      throw new Error('fetch failed');
    },
  ],
] as const;
for (const [role, employeeRecordId, save] of reportsOf) {
  signInAs(world, role);
  const overlapOf = async () => {
    const result = await save();
    assert.ok(result.success, JSON.stringify(result));
    assert.equal(result.report.employeeRecordId, employeeRecordId);
    return result.vacationOverlap;
  };
  world.tables.vacation_requests = [vacation(employeeRecordId, 'pending')];
  assert.equal(await overlapOf(), false);
  world.tables.vacation_requests = [vacation(employeeRecordId, 'approved')];
  assert.equal(await overlapOf(), true);
  for (const [failure, answer] of failedReads) {
    world.readAnswers.set('vacation_requests', answer);
    assert.equal(await overlapOf(), null, `${failure} is no answer about the vacation`);
  }
  world.readAnswers.clear();
}

// Evidence changes no day, so it asks for no month.
world.rpcCalls.length = 0;
const evidence = await setSicknessEvidence({
  reportId: colleagueReportId,
  evidenceRequired: true,
  evidenceStatus: 'pending',
});
assert.equal(evidence.success, true, JSON.stringify(evidence));
assert.equal('closedMonths' in evidence, false);
assert.deepEqual(readArguments(), []);
