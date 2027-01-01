// Actual personnel record actions over the in-memory database: an employee
// reads and writes no personnel data and is refused before the database, and
// a manager of organization A reaches no record, condition or schedule of
// organization B. Each write is one function call that names the caller's
// organization, so the function's org-scoped lock refuses the foreign id.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
import {
  assertCallerScopedCalls,
  databaseSnapshot,
  installScopedFunctions,
} from './workforce-boundary-support';

const ownRecordId = '81000000-0000-4000-8000-000000000001';
const foreignRecordId = '81000000-0000-4000-8000-000000000002';
const foreignUserId = '81000000-0000-4000-8000-000000000003';
const ownConditionId = '81000000-0000-4000-8000-000000000004';
const foreignConditionId = '81000000-0000-4000-8000-000000000005';
const ownScheduleId = '81000000-0000-4000-8000-000000000006';
const foreignScheduleId = '81000000-0000-4000-8000-000000000007';

const scoped = (id: string, organizationId: string, employeeRecordId: string) => ({
  id,
  organization_id: organizationId,
  employee_record_id: employeeRecordId,
});
const world = installActionWorld({
  employee_records: [
    { id: ownRecordId, organization_id: ORGANIZATION_A, user_id: null, last_name: 'Eigen' },
    { id: foreignRecordId, organization_id: ORGANIZATION_B, user_id: foreignUserId, last_name: 'Fremd' },
  ],
  employment_conditions: [
    scoped(ownConditionId, ORGANIZATION_A, ownRecordId),
    scoped(foreignConditionId, ORGANIZATION_B, foreignRecordId),
  ],
  work_schedules: [
    scoped(ownScheduleId, ORGANIZATION_A, ownRecordId),
    scoped(foreignScheduleId, ORGANIZATION_B, foreignRecordId),
  ],
});
const recordScope = { table: 'employee_records', idArgument: 'p_record_id', refusal: 'record_not_found' };
const conditionScope = {
  table: 'employment_conditions',
  idArgument: 'p_condition_id',
  refusal: 'condition_not_found',
};
const scheduleScope = { table: 'work_schedules', idArgument: 'p_schedule_id', refusal: 'schedule_not_found' };
installScopedFunctions(world, {
  update_employee_master_data: recordScope,
  add_employment_condition: recordScope,
  add_work_schedule: recordScope,
  update_shown_employment_condition: conditionScope,
  delete_employment_condition: conditionScope,
  update_shown_work_schedule: scheduleScope,
  delete_work_schedule: scheduleScope,
});
const {
  addEmploymentCondition,
  addWorkSchedule,
  createPersonnelRecord,
  deleteEmploymentCondition,
  deleteWorkSchedule,
  getPersonnelDetail,
  updateEmploymentCondition,
  updatePersonnelMasterData,
  updateWorkSchedule,
} = await import('@/lib/personnel/actions');
const { getPersonnelRecords, suggestPersonnelNumber } = await import('@/lib/personnel/record-read-actions');

const initialDatabase = databaseSnapshot(world);
const notAuthorized = { success: false, error: 'not_authorized' };
const condition = { validFrom: '2026-11-01', employmentType: 'vollzeit' as const, weeklyHours: 40 };
const schedule = { validFrom: '2026-11-01', dayMinutes: [480, 480, 480, 480, 480, 0, 0] };
// The values a correction's form opened with. A note from before today's limit is longer than a new one may be.
const longNote = 'Alt'.repeat(1000);
const shownCondition = { ...condition, weeklyHours: 38.5, vacationDaysPerYear: 28, note: longNote };
const shownSchedule = {
  validFrom: '2026-10-01',
  dayMinutes: [480, 480, 480, 480, 360, 0, 0],
  note: longNote,
};
const calls = (recordId: string, conditionId: string, scheduleId: string) =>
  [
    () => updatePersonnelMasterData(recordId, { exitDate: '2027-01-31' }, { exitDate: null }),
    () => addEmploymentCondition(recordId, condition),
    () => updateEmploymentCondition(conditionId, shownCondition, condition),
    () => deleteEmploymentCondition(conditionId),
    () => addWorkSchedule(recordId, schedule),
    () => updateWorkSchedule(scheduleId, shownSchedule, schedule),
    () => deleteWorkSchedule(scheduleId),
  ] as const;

// An employee reads no personnel list, detail or number and writes nothing, before any database access.
signInAs(world, 'employee');
assert.deepEqual(await getPersonnelRecords(), notAuthorized);
assert.deepEqual(await getPersonnelDetail(ownRecordId), notAuthorized);
assert.deepEqual(await suggestPersonnelNumber(), notAuthorized);
assert.deepEqual(await createPersonnelRecord({ lastName: 'Neu' }), notAuthorized);
for (const call of calls(ownRecordId, ownConditionId, ownScheduleId)) {
  assert.deepEqual(await call(), notAuthorized);
}
assert.equal(world.adminClientRequests, 0);
assert.equal(world.rpcCalls.length, 0);

// A Büro manager of organization A finds no record of organization B, by record or by user id.
signInAs(world, 'buero');
assert.deepEqual(await getPersonnelDetail(foreignRecordId), { success: false, error: 'record_not_found' });
assert.deepEqual(await getPersonnelDetail(foreignUserId), { success: false, error: 'record_not_found' });

// Each write of a foreign record, condition or schedule is refused by its one call, and nothing changes.
const expected = [
  'record_not_found',
  'record_not_found',
  'condition_not_found',
  'condition_not_found',
  'record_not_found',
  'schedule_not_found',
  'schedule_not_found',
];
const foreignCalls = calls(foreignRecordId, foreignConditionId, foreignScheduleId);
for (const [index, call] of foreignCalls.entries()) {
  world.rpcCalls.length = 0;
  assert.deepEqual(await call(), { success: false, error: expected[index] });
  assert.equal(world.rpcCalls.length, 1, `${expected[index]}: a refused write made a second call`);
  assertCallerScopedCalls(world);
}
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');

// The same calls on the caller's own rows reach the function and succeed.
world.rpcCalls.length = 0;
for (const call of calls(ownRecordId, ownConditionId, ownScheduleId)) {
  assert.deepEqual(await call(), { success: true });
}
assert.equal(world.rpcCalls.length, 7);
assertCallerScopedCalls(world);

assert.deepEqual(world.rpcCalls[0]?.args.p_patch, {
  exit_date: '2027-01-31',
  _expected: { exit_date: null },
});
assert.deepEqual(await updatePersonnelMasterData(ownRecordId, { phone: '123' }), { success: true });
assert.deepEqual(world.rpcCalls.at(-1)?.args.p_patch, { phone: '123' });

// A correction names the values its form opened with, and the refusal over other values reaches the caller.
assert.deepEqual(
  world.rpcCalls.flatMap(({ args }) => ('p_shown' in args ? [args.p_shown] : [])),
  [
    {
      valid_from: '2026-11-01',
      employment_type: 'vollzeit',
      weekly_hours: 38.5,
      vacation_days_per_year: 28,
      note: longNote,
    },
    { valid_from: '2026-10-01', day_minutes: [480, 480, 480, 480, 360, 0, 0], note: longNote },
  ],
);
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'stale_version' } });
const staleVersion = { success: false, error: 'stale_version' };
world.rpcCalls.length = 0;
const opened = { notes: '  original  ', phone: '123' };
assert.deepEqual(await updatePersonnelMasterData(ownRecordId, { notes: ' draft ' }, opened), staleVersion);
assert.equal(world.rpcCalls.length, 1);
assert.deepEqual(world.rpcCalls[0]?.args.p_patch, { notes: 'draft', _expected: { notes: opened.notes } });
assert.deepEqual(await updatePersonnelMasterData(ownRecordId, { notes: 'draft' }, {}), {
  success: false,
  error: 'invalid_input',
});
assert.equal(world.rpcCalls.length, 1);
assert.deepEqual(await updateEmploymentCondition(ownConditionId, shownCondition, condition), staleVersion);
assert.deepEqual(await updateWorkSchedule(ownScheduleId, shownSchedule, schedule), staleVersion);

// The list knows a deleted login by the profile alone: the record still names the person, and an exit date is no condition.
const [liveUserId, deletedUserId] = [
  '81000000-0000-4000-8000-000000000008',
  '81000000-0000-4000-8000-000000000009',
];
world.tables.employee_records = [liveUserId, deletedUserId].map((userId) => ({
  id: userId,
  organization_id: ORGANIZATION_A,
  user_id: userId,
  exit_date: null,
}));
world.tables.profiles = [
  { id: liveUserId, login_deleted_at: null },
  { id: deletedUserId, login_deleted_at: '2026-12-24T09:00:00Z' },
];
const list = await getPersonnelRecords();
assert.ok(list.success);
assert.deepEqual(
  list.entries.map((entry) => [entry.record.userId, entry.loginDeleted]),
  [
    [liveUserId, false],
    [deletedUserId, true],
  ],
);
