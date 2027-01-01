// The actual manual-entry action over the in-memory database: a person still
// clocked in at another organization keeps a new open entry out, and the
// refusal names that organization only to a caller who is a member there.
import { insertManualTimeEntries } from './manual-entry-insert';
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
import { databaseSnapshot } from './workforce-boundary-support';

const employeeId = '8d000000-0000-4000-8000-000000000001';
const otherOrganizationName = 'Andere Haustechnik GmbH';
// A fixed instant: both entries lie on the day before, 08:00 and 09:00 in Berlin.
const now = '2026-11-04T10:00:00.000Z';
setSystemTime(new Date(now));
// The employee clocked in at organization B that day and never clocked out.
const openSessionStart = '2026-11-03T07:00:00.000Z';

const world = installActionWorld({
  organizations: [
    { id: ORGANIZATION_A, name: 'Eigene Haustechnik GmbH' },
    { id: ORGANIZATION_B, name: otherOrganizationName },
  ],
  organization_members: [
    { user_id: employeeId, organization_id: ORGANIZATION_A, role: 'employee' },
    { user_id: employeeId, organization_id: ORGANIZATION_B, role: 'employee' },
  ],
  time_entries: [
    {
      id: '8d000000-0000-4000-8000-000000000002',
      organization_id: ORGANIZATION_B,
      user_id: employeeId,
      entry_type: 'clock_in',
      timestamp: openSessionStart,
      is_manual: false,
      job_id: null,
      status: 'approved',
      reviewed_by: null,
      reviewed_at: null,
      created_at: openSessionStart,
      updated_at: openSessionStart,
    },
  ],
  time_periods: [],
});
const reads = world.rpc;
world.rpc = (call) =>
  call.name === 'insert_manual_time_entries' ? insertManualTimeEntries(world.tables, call.args) : reads(call);
const { addManualEntry } = await import('@/lib/time-tracking/entry-write-actions');

const openEntryIn = (organizationId: string, timestamp = '2026-11-03T08:00:00.000Z') =>
  addManualEntry({
    organizationId,
    targetUserId: employeeId,
    entries: [{ entryType: 'clock_in', timestamp }],
  });
const initialDatabase = databaseSnapshot(world);

// A Büro member of organization A only learns that the employee is clocked in
// elsewhere, never which organization: neither its id nor its name.
signInAs(world, 'buero', ORGANIZATION_A);
const refusedForNonmember = await openEntryIn(ORGANIZATION_A);
assert.deepEqual(refusedForNonmember, { success: false, error: 'working_in_other_org' });
const refusalText = JSON.stringify(refusedForNonmember);
assert.ok(!refusalText.includes(ORGANIZATION_B), 'the refusal names the other organization id');
assert.ok(!refusalText.includes(otherOrganizationName), 'the refusal names the other organization');

// A caller who belongs to both organizations still reads where the employee is clocked in.
world.memberships = [
  { orgId: ORGANIZATION_A, role: 'buero' },
  { orgId: ORGANIZATION_B, role: 'employee' },
];
assert.deepEqual(await openEntryIn(ORGANIZATION_A), {
  success: false,
  error: 'working_in_other_org',
  otherOrgName: otherOrganizationName,
});

// Organization B's id as the target is refused before anything is read about it.
signInAs(world, 'buero', ORGANIZATION_A);
assert.deepEqual(await openEntryIn(ORGANIZATION_B), { success: false, error: 'not_a_member' });

assert.equal(databaseSnapshot(world), initialDatabase, 'no refused entry may be written');

signInAs(world, 'admin', ORGANIZATION_A);
const elsewhere = { organization_id: ORGANIZATION_B, user_id: employeeId, status: 'approved' };
const midnight = '2026-11-03T23:00:00.000Z';
const tomorrow = '2026-11-05T00:00:00+01:00';
world.tables.time_entries = [];
for (const time of ['2026-11-04T10:01:00Z', tomorrow]) {
  const before = databaseSnapshot(world);
  assert.deepEqual(
    await openEntryIn(ORGANIZATION_A, time),
    { success: false, error: 'future_start_without_end' },
    `a future start at ${time} needs an end`,
  );
  assert.equal(databaseSnapshot(world), before, 'a refused future start writes nothing');
}

const end = {
  user_id: employeeId,
  organization_id: ORGANIZATION_A,
  entry_type: 'clock_out',
  status: 'approved',
};
for (const timestamp of ['2026-11-04T22:59:00.000Z', '2026-11-04T23:00:00.000Z']) {
  world.tables.time_entries = [{ ...end, timestamp }];
  const result = await openEntryIn(ORGANIZATION_A, '2026-11-04T20:00:00.000Z');
  assert.ok(result.success, `an existing end at ${timestamp} closes a new future start`);
}
world.tables.time_entries = [{ ...end, timestamp: '2026-11-04T23:00:00.000Z', status: 'rejected' }];
assert.deepEqual(
  await openEntryIn(ORGANIZATION_A, '2026-11-04T20:00:00.000Z'),
  { success: false, error: 'future_start_without_end' },
  'a rejected end at midnight leaves the future start open',
);
world.tables.time_entries = [{ ...elsewhere, entry_type: 'break_end', timestamp: midnight }];
const atNow = await openEntryIn(ORGANIZATION_A, now);
assert.ok(atNow.success, 'a break end at midnight elsewhere belongs to yesterday and allows a start at now');
const pair = await addManualEntry({
  organizationId: ORGANIZATION_A,
  targetUserId: employeeId,
  entries: [
    { entryType: 'clock_in', timestamp: tomorrow },
    { entryType: 'clock_out', timestamp: '2026-11-05T01:00:00+01:00' },
  ],
});
assert.ok(pair.success, 'Admin can enter a complete future pair');

world.tables.time_entries = ['clock_out', 'clock_in'].map((entry_type) => ({
  ...elsewhere,
  entry_type,
  timestamp: midnight,
}));
assert.deepEqual(
  await openEntryIn(ORGANIZATION_A, now),
  { success: false, error: 'working_in_other_org' },
  'an end cannot hide a clock-in at the same midnight',
);
world.tables.time_entries.push({ ...elsewhere, entry_type: 'clock_in', timestamp: openSessionStart });
assert.ok(
  (await openEntryIn(ORGANIZATION_A)).success,
  'an end elsewhere at the next midnight closes that day, and the start at that midnight is the next one’s',
);

world.tables.time_entries = [];
const live = { ...elsewhere, started_at: '2026-11-04T08:00:00.000Z', ended_at: null, status: 'open' };
world.tables.time_sessions = [live];
const beforeLive = databaseSnapshot(world);
const refused = { success: false, error: 'working_in_other_org' };
assert.deepEqual(await openEntryIn(ORGANIZATION_A, now), refused);
const later = '2026-11-04T12:00:00.000Z';
const pairNow = await addManualEntry({
  organizationId: ORGANIZATION_A,
  targetUserId: employeeId,
  entries: [
    { entryType: 'clock_in', timestamp: now },
    { entryType: 'clock_out', timestamp: later },
  ],
});
assert.deepEqual(pairNow, refused, 'a pair ending later starts a second clock now');
assert.equal(databaseSnapshot(world), beforeLive);
world.tables.time_entries = [{ ...end, timestamp: later }];
const beforeEnd = databaseSnapshot(world);
assert.deepEqual(await openEntryIn(ORGANIZATION_A, now), refused, 'a recorded future end is not effective');
assert.equal(databaseSnapshot(world), beforeEnd);
world.tables.time_entries = [];
world.memberships.push({ orgId: ORGANIZATION_B, role: 'employee' });
const named = { ...refused, otherOrgName: otherOrganizationName };
assert.deepEqual(await openEntryIn(ORGANIZATION_A, now), named);
world.failingTables.add('time_sessions');
assert.deepEqual(await openEntryIn(ORGANIZATION_A, now), { success: false, error: 'fetch_failed' });
assert.equal(databaseSnapshot(world), beforeLive, 'a running or unknown clock elsewhere allows no write');

world.failingTables.clear();
world.tables.time_sessions = [
  { ...live, organization_id: ORGANIZATION_A },
  { ...live, user_id: world.callerId },
  { ...live, ended_at: '2026-11-04T09:00:00.000Z', status: 'closed' },
];
assert.ok((await openEntryIn(ORGANIZATION_A, now)).success, 'only this person’s live clock elsewhere blocks');

// The start elsewhere is saved after the check and before the insert, which the database refuses. The
// caller reads what the check alone would have answered, and only a member there reads the name.
world.tables.time_sessions = [];
const databaseFunctions = world.rpc;
let startsElsewhere: () => void = () => {};
let insertCalls = 0;
world.rpc = (call) => {
  if (call.name !== 'insert_manual_time_entries') return databaseFunctions(call);
  insertCalls += 1;
  startsElsewhere();
  return { data: null, error: { code: 'P0001', message: 'working_in_other_org' } };
};
const openEntryBesideStart = async (startElsewhere: () => void) => {
  world.tables.time_entries = [];
  insertCalls = 0;
  startsElsewhere = startElsewhere;
  const answer = await openEntryIn(ORGANIZATION_A, now);
  const written = world.tables.time_entries.filter((row) => row.organization_id === ORGANIZATION_A);
  return { answer, written: written.length, insertCalls };
};
const startElsewhere = () => {
  world.tables.time_entries?.push({ ...elsewhere, entry_type: 'clock_in', timestamp: now });
};
assert.deepEqual(await openEntryBesideStart(startElsewhere), { answer: named, written: 0, insertCalls: 1 });
signInAs(world, 'admin', ORGANIZATION_A);
assert.deepEqual(await openEntryBesideStart(startElsewhere), { answer: refused, written: 0, insertCalls: 1 });
assert.deepEqual(
  await openEntryBesideStart(() => {}),
  { answer: refused, written: 0, insertCalls: 4 },
  'a refusal that the check never sees keeps its code and names no organization',
);
