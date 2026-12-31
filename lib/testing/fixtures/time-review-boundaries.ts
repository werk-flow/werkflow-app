// The actual entry review over the in-memory database, with the real
// responsibility resolution at action time: a caller outside an entry's
// organization gets one refusal, the same for an unknown id, a pending entry
// and a decided entry, so the answer says nothing about the entry. Inside the
// organization the pending state is reported only to an approver of its
// person, and one decision over several people loads the responsibility state
// once.
import assert from 'node:assert/strict';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const adminId = '6e000000-0000-4000-8000-000000000001';
const bueroId = '6e000000-0000-4000-8000-000000000002';
const fitterId = '6e000000-0000-4000-8000-000000000003';
const apprenticeId = '6e000000-0000-4000-8000-000000000004';
const people = [
  { userId: adminId, role: 'admin' },
  { userId: bueroId, role: 'buero' },
  { userId: fitterId, role: 'employee' },
  { userId: apprenticeId, role: 'employee' },
] as const;

const unknownEntry = '6e000000-0000-4000-8000-0000000000ff';
const fitterPending = '6e000000-0000-4000-8000-000000000101';
const fitterApproved = '6e000000-0000-4000-8000-000000000102';
const apprenticePending = '6e000000-0000-4000-8000-000000000103';
const apprenticeApproved = '6e000000-0000-4000-8000-000000000104';
const bueroPending = '6e000000-0000-4000-8000-000000000105';
const apprenticeOldPending = '6e000000-0000-4000-8000-000000000106';
const fitterMidnightEnd = '6e000000-0000-4000-8000-000000000107';
const otherOrganizationPending = '6e000000-0000-4000-8000-000000000201';

const entry = (id: string, userId: string, status: string, organizationId = ORGANIZATION_A) => ({
  id,
  organization_id: organizationId,
  user_id: userId,
  entry_type: 'clock_in',
  status,
  // Each on a day of its own, so approving the pending one breaks no order.
  timestamp: status === 'pending' ? '2026-10-13T06:00:00.000Z' : '2026-10-12T06:00:00.000Z',
  created_at: '2026-10-13T09:00:00.000Z',
  updated_at: '2026-10-13T09:00:00.000Z',
  job_id: null,
  notes: null,
});

const world = installActionWorld({
  organizations: [{ id: ORGANIZATION_A, admin_id: adminId }],
  organization_members: people.map(({ userId, role }, index) => ({
    id: `6e000000-0000-4000-8000-00000000005${index}`,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    role,
  })),
  // The responsibility read embeds each record's access lifecycle and open access blockers.
  employee_records: people.map(({ userId }, index) => ({
    id: `6e000000-0000-4000-8000-00000000001${index}`,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    first_name: 'Erika',
    last_name: 'Beispiel',
    exit_date: null,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: people.map(({ userId }) => ({ id: userId, first_name: 'Erika', last_name: 'Beispiel' })),
  time_entries: [
    entry(fitterPending, fitterId, 'pending'),
    entry(fitterApproved, fitterId, 'approved'),
    entry(apprenticePending, apprenticeId, 'pending'),
    entry(apprenticeApproved, apprenticeId, 'approved'),
    entry(bueroPending, bueroId, 'pending'),
    {
      ...entry(fitterMidnightEnd, fitterId, 'pending'),
      entry_type: 'clock_out',
      timestamp: '2026-06-01T22:00:00.000Z',
    },
    { ...entry(apprenticeOldPending, apprenticeId, 'pending'), timestamp: '2026-04-14T06:00:00.000Z' },
    entry(otherOrganizationPending, bueroId, 'pending', ORGANIZATION_B),
  ],
  // Role defaults decide: Admin approves Büro and employees, Büro approves employees.
  organization_responsibility_configurations: [],
  organization_responsibility_assignments: [],
  organization_responsibility_delegations: [],
});

// Each read of the responsibility configurations is one load of the responsibility state.
let responsibilityLoads = 0;
const configurations = tableRows(world, 'organization_responsibility_configurations');
Object.defineProperty(world.tables, 'organization_responsibility_configurations', {
  enumerable: true,
  get: () => {
    responsibilityLoads += 1;
    return configurations;
  },
});
world.rpc = ({ name, args }) => ({
  // No correction is approved; the review reads them before it approves.
  data:
    name === 'read_time_correction_applications'
      ? []
      : Array.isArray(args.p_entry_ids)
        ? args.p_entry_ids.length
        : 0,
  error: null,
});
const { reviewEntries } = await import('@/lib/time-tracking/review-actions');

const statuses = (): unknown[] => tableRows(world, 'time_entries').map((row) => row.status);
const statusesBefore = statuses();

/** The refusals of every request; none of them reaches the database function or changes an entry. */
async function refusalsOf(requests: readonly string[][]): Promise<unknown[]> {
  world.rpcCalls.length = 0;
  const results = [];
  for (const entryIds of requests) results.push(await reviewEntries(entryIds, 'approved'));
  // The recorded days are read beside the responsibility; a refused review may read, never write.
  assert.deepEqual(
    world.rpcCalls.filter(({ name }) => name !== 'read_time_correction_applications'),
    [],
    'a refused review reached the database function',
  );
  assert.deepEqual(statuses(), statusesBefore, 'a refused review changed an entry');
  return results;
}

/** All refusals are one and the same, and it is a refusal. */
function assertOneRefusal(results: readonly unknown[], who: string): void {
  const [first] = results;
  assert.deepEqual(
    results,
    results.map(() => first),
    `${who}: the refusal differs between an unknown, a pending and a decided entry`,
  );
  assert.equal(Reflect.get(Object(first), 'success'), false, `${who}: the review was not refused`);
}

const foreignRequests = [[unknownEntry], [fitterPending], [fitterApproved]];

// An Admin of another organization learns nothing about this organization's
// entries, alone or mixed with an entry of their own organization.
signInAs(world, 'admin', ORGANIZATION_B);
world.callerId = adminId;
assertOneRefusal(await refusalsOf(foreignRequests), 'an Admin of another organization');
assertOneRefusal(
  await refusalsOf(foreignRequests.map((ids) => [otherOrganizationPending, ...ids])),
  'an Admin of another organization with an own entry in the selection',
);

// A signed-in person without any membership learns nothing either.
signInAs(world, null);
assertOneRefusal(await refusalsOf(foreignRequests), 'a person without a membership');

// A field worker who approves nobody learns nothing about a colleague's entry.
signInAs(world, 'employee');
world.callerId = fitterId;
assert.deepEqual(await refusalsOf([[apprenticePending], [apprenticeApproved]]), [
  { success: false, error: 'not_responsible' },
  { success: false, error: 'not_responsible' },
]);

// The approver hears that an entry was already decided, and decides the
// pending entries of three people with one load of the responsibility state.
signInAs(world, 'admin');
world.callerId = adminId;
assert.deepEqual(await refusalsOf([[fitterApproved], [fitterPending, apprenticeApproved]]), [
  { success: false, error: 'entry_not_pending' },
  { success: false, error: 'entry_not_pending' },
]);
responsibilityLoads = 0;
world.rpcCalls.length = 0;
assert.deepEqual(await reviewEntries([fitterPending, apprenticePending, bueroPending], 'approved'), {
  success: true,
  reviewed: 3,
  // The fake function writes no stamp, so the read-back answers the stored one.
  stamp: { entryId: fitterPending, updatedAt: '2026-10-13T09:00:00.000Z' },
});
assert.equal(
  responsibilityLoads,
  1,
  'the responsibility state loaded once per person, not once per decision',
);
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [name, args.p_organization_id, args.p_actor_id ?? null]),
  [
    ['read_time_correction_applications', ORGANIZATION_A, null],
    ['review_time_entries', ORGANIZATION_A, adminId],
  ],
);

// A selection over months reads each filed day alone, with only the people who filed on it. The
// function of the approved corrections shows it: the three reads of a day share one scope.
const readsOf = () =>
  world.rpcCalls
    .filter(({ name }) => name === 'read_time_correction_applications')
    .map(({ args }) => [String(args.p_from), args.p_to, args.p_user_ids])
    .sort(([left], [right]) => String(left).localeCompare(String(right)));
const backlog = [apprenticeOldPending, fitterPending, apprenticePending];
world.rpcCalls.length = 0;
assert.equal(Reflect.get(await reviewEntries(backlog, 'approved'), 'success'), true);
assert.deepEqual(readsOf(), [
  ['2026-04-13T22:00:00.000Z', '2026-04-14T22:00:00.000Z', [apprenticeId]],
  ['2026-10-12T22:00:00.000Z', '2026-10-13T22:00:00.000Z', [fitterId, apprenticeId]],
]);
// An end at midnight closes the day before, so that day is read; alone it breaks the day's order.
world.rpcCalls.length = 0;
assert.deepEqual(await reviewEntries([fitterMidnightEnd], 'approved'), {
  success: false,
  error: 'correction_timeline_conflict',
});
assert.deepEqual(readsOf(), [['2026-05-31T22:00:00.000Z', '2026-06-01T22:00:00.000Z', [fitterId]]]);

// One day that cannot be read, or whose page never arrived, refuses the whole decision before the database function.
const answer = world.rpc;
for (const error of [{ message: 'connection failure' }, null]) {
  world.rpc = (call) =>
    call.name === 'read_time_correction_applications' && String(call.args.p_from).startsWith('2026-04')
      ? { data: null, error }
      : answer(call);
  world.rpcCalls.length = 0;
  assert.deepEqual(await reviewEntries(backlog, 'approved'), { success: false, error: 'fetch_failed' });
  assert.ok(!world.rpcCalls.some(({ name }) => name === 'review_time_entries'), 'an unread day was approved');
}
