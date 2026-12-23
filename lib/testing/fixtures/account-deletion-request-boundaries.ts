// Actual account deletion request actions and the page's own-state reader over
// the in-memory database: a member asks and withdraws only for themselves in
// an organization they belong to, a repeat adds nothing, and an Admin cannot
// ask. The Aufgaben derivation hands the waiting requests to Admin alone.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const TABLE = 'account_deletion_requests';
const colleagueId = '30000000-0000-4000-8000-000000000011';
const colleagueRequest = {
  id: '40000000-0000-4000-8000-000000000001',
  organization_id: ORGANIZATION_A,
  user_id: colleagueId,
  requested_at: '2026-12-01T08:00:00.000Z',
};

const world = installActionWorld({ [TABLE]: [colleagueRequest] });
world.rpc = ({ name, args }) => {
  assert.equal(name, 'read_office_attention_sets');
  return {
    data: {
      maintenance_lookahead_days: 14,
      requests: [],
      access_proposals: [],
      overdue_jobs: [],
      due_maintenance: [],
      order_extras: [],
      ai_approvals: [],
      ai_memory_proposals: [],
      visit_reports: [],
      account_deletion_requests: tableRows(world, TABLE)
        .filter((row) => row.organization_id === args.p_organization_id)
        .map((row) => ({ ...row, first_name: 'Kai', last_name: 'Kollege' })),
    },
    error: null,
  };
};

const actions = await import('@/lib/account-deletion/actions');
const { readAccountDeletionState } = await import('@/lib/account-deletion/own-state');
const { resolveActionContext } = await import('@/lib/org/action-context');
const { readManagerAttentionSets } = await import('@/lib/attention/manager-sets');
const { deriveAccountDeletionTasks } = await import('@/lib/attention/account-deletion-tasks');

const both = [actions.requestAccountDeletion, actions.withdrawAccountDeletionRequest];
const ownRows = () => tableRows(world, TABLE).filter((row) => row.user_id === CALLER_ID);
const membership = (orgId: string, role: 'admin' | 'buero' | 'employee') => ({
  orgId,
  role,
  name: 'Haustechnik',
  uniqueCode: 'ABCDEF',
  joinedAt: '2026-01-01T00:00:00.000Z',
});

async function derivedTasks() {
  const auth = await resolveActionContext();
  assert.ok(auth.success, JSON.stringify(auth));
  return deriveAccountDeletionTasks(auth.context, readManagerAttentionSets(auth.context));
}

// Signed out, with a malformed id, or for an organization of someone else:
// refused, and no row changes.
world.callerId = null;
for (const act of both) {
  assert.deepEqual(await act(ORGANIZATION_A), { success: false, error: 'not_authenticated' });
}
signInAs(world, 'employee');
for (const act of both) {
  assert.deepEqual(await act('not-a-uuid'), { success: false, error: 'invalid_input' });
  assert.deepEqual(await act(ORGANIZATION_B), { success: false, error: 'not_a_member' });
}
assert.deepEqual(tableRows(world, TABLE), [colleagueRequest]);

// Employee and Büro ask for themselves; the row names the session's person and
// the checked organization. A repeat succeeds, adds no row and keeps the time.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await readAccountDeletionState(CALLER_ID, membership(ORGANIZATION_A, role)), {
    kind: 'member',
    requestedAt: null,
  });
  assert.deepEqual(await actions.requestAccountDeletion(ORGANIZATION_A), { success: true });
  const [created] = ownRows();
  assert.ok(created);
  assert.equal(created.organization_id, ORGANIZATION_A);
  created.requested_at = '2026-12-02T08:00:00.000Z';
  assert.deepEqual(await actions.requestAccountDeletion(ORGANIZATION_A), { success: true });
  assert.equal(ownRows().length, 1);
  assert.equal(ownRows()[0]?.requested_at, '2026-12-02T08:00:00.000Z');

  // They read their own request, never the colleague's, and get no task from either.
  assert.deepEqual(await readAccountDeletionState(CALLER_ID, membership(ORGANIZATION_A, role)), {
    kind: 'member',
    requestedAt: '2026-12-02T08:00:00.000Z',
  });
  assert.deepEqual(await derivedTasks(), { tasks: [], failed: false });

  // Withdrawing removes their row alone; a second time finds nothing left to do.
  assert.deepEqual(await actions.withdrawAccountDeletionRequest(ORGANIZATION_A), { success: true });
  assert.deepEqual(await actions.withdrawAccountDeletionRequest(ORGANIZATION_A), { success: true });
  assert.deepEqual(tableRows(world, TABLE), [colleagueRequest]);
}

// Admin decides these requests, so an own one is refused; the colleague's is a task.
signInAs(world, 'admin');
assert.deepEqual(await actions.requestAccountDeletion(ORGANIZATION_A), {
  success: false,
  error: 'admin_cannot_request',
});
assert.deepEqual(tableRows(world, TABLE), [colleagueRequest]);
assert.deepEqual(await derivedTasks(), {
  tasks: [
    {
      sourceType: 'account_deletion_request',
      sourceId: colleagueRequest.id,
      userId: colleagueId,
      personName: 'Kai Kollege',
      requestedAt: colleagueRequest.requested_at,
    },
  ],
  failed: false,
});

// The Admin of another organization gets nothing of it.
signInAs(world, 'admin', ORGANIZATION_B);
assert.deepEqual(await derivedTasks(), { tasks: [], failed: false });

// A failed write or read says so.
signInAs(world, 'employee');
world.failingTables.add(TABLE);
assert.equal(
  await readAccountDeletionState(CALLER_ID, membership(ORGANIZATION_A, 'employee')),
  'load_failed',
);

// The Admin's way depends on what the organization still has to keep.
const scope = {
  members: 1,
  open_invites: 0,
  clients: 0,
  projects: 0,
  jobs: 0,
  employee_records: 1,
  documents: 0,
  retained_documents: 0,
  time_tracked_people: 0,
  closed_periods: 0,
  payroll_exports: 0,
};
for (const [change, organizationDeletable] of [
  [{}, true],
  [{ time_tracked_people: 1 }, false],
  [{ retained_documents: 1 }, false],
] as const) {
  world.rpc = ({ name, args }) => {
    assert.equal(name, 'get_organization_deletion_scope');
    assert.equal(args.p_organization_id, ORGANIZATION_A);
    return { data: { ...scope, ...change }, error: null };
  };
  assert.deepEqual(await readAccountDeletionState(CALLER_ID, membership(ORGANIZATION_A, 'admin')), {
    kind: 'admin',
    organizationDeletable,
  });
}
world.rpc = () => ({ data: null, error: { message: 'connection lost' } });
assert.equal(await readAccountDeletionState(CALLER_ID, membership(ORGANIZATION_A, 'admin')), 'load_failed');
