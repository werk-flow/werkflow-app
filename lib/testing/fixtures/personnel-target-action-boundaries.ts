// Actual daily-target reads over the in-memory database: a field worker reads
// only the own weekly targets and never the team's targets of today; both
// refusals come before any database access. The office's read for a person of
// another organization is no error: it answers as for a person without a
// personnel record and reads no row of theirs.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const colleagueUserId = '89000000-0000-4000-8000-000000000001';
const foreignUserId = '89000000-0000-4000-8000-000000000002';
const foreignRecordId = '89000000-0000-4000-8000-000000000003';
const unknownUserId = '89000000-0000-4000-8000-000000000004';

const world = installActionWorld({
  // Employed only from 2099, so targets that read this record would be empty.
  employee_records: [
    {
      id: foreignRecordId,
      organization_id: ORGANIZATION_B,
      user_id: foreignUserId,
      entry_date: '2099-01-01',
      exit_date: null,
      employee_earlier_employments: [],
    },
  ],
});
const cached = { ...(await import('@/lib/data/cached')) };
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
}));
const { getWeeklyTargets, getTodayTargetsForMembers } = await import('@/lib/personnel/target-actions');

signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['getWeeklyTargets', () => getWeeklyTargets({ userId: colleagueUserId })],
    ['getTodayTargetsForMembers', () => getTodayTargetsForMembers()],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const withoutRecord = await getWeeklyTargets({ userId: unknownUserId });
  assert.ok(withoutRecord.success, 'the office could not read weekly targets');
  world.rowsRead = 0;
  assert.deepEqual(await getWeeklyTargets({ userId: foreignUserId }), withoutRecord);
  assert.equal(world.rowsRead, 0, `${role}: read a row of a person of another organization`);
}
