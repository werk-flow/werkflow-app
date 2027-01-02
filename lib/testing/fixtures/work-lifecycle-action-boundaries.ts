// Actual work-lifecycle actions over the in-memory database: an employee
// reads no predecessors, reads no approvals and links none, and is
// refused before the database; every lifecycle read and write names the
// caller's organization and the caller, so the function's org-scoped lookup
// refuses a job, project, blocker or dependency of organization B with one
// call, and the approval list of a foreign target is empty. Nothing changes.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import {
  assertCallerScopedCalls,
  databaseSnapshot,
  installScopedFunctions,
} from './workforce-boundary-support';

const foreignJobId = '88000000-0000-4000-8000-000000000001';
const foreignProjectId = '88000000-0000-4000-8000-000000000002';
const foreignBlockerId = '88000000-0000-4000-8000-000000000003';
const foreignDependencyId = '88000000-0000-4000-8000-000000000004';
const foreignArtifactId = '88000000-0000-4000-8000-000000000005';
const foreignRevisionId = '88000000-0000-4000-8000-000000000006';
const foreignActionId = '88000000-0000-4000-8000-000000000007';
const ownRecordId = '88000000-0000-4000-8000-000000000008';
const foreignItemId = '88000000-0000-4000-8000-00000000000a';
const ownItemId = '88000000-0000-4000-8000-00000000000b';

const world = installActionWorld({
  employee_records: [{ id: ownRecordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID }],
  jobs: [{ id: foreignJobId, organization_id: ORGANIZATION_B }],
  projects: [{ id: foreignProjectId, organization_id: ORGANIZATION_B }],
  work_blockers: [
    {
      id: foreignBlockerId,
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      state: 'resolved',
      reason: 'material',
      details: null,
      responsible_employee_record_id: '88000000-0000-4000-8000-000000000009',
      next_review_date: '2026-11-02',
    },
  ],
  work_dependencies: [{ id: foreignDependencyId, organization_id: ORGANIZATION_B }],
  job_instruction_items: [
    {
      id: foreignItemId,
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      content: 'Fremde Heizung',
      created_at: '2026-10-01T08:00:00.000Z',
    },
    {
      id: ownItemId,
      organization_id: ORGANIZATION_A,
      job_id: null,
      content: 'Heizung entlüften',
      created_at: '2026-10-02T08:00:00.000Z',
    },
  ],
  work_artifacts: [
    {
      id: foreignArtifactId,
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      status: 'approved',
      current_revision_id: foreignRevisionId,
    },
  ],
  work_artifact_revisions: [
    { id: foreignRevisionId, organization_id: ORGANIZATION_B, title: 'Abnahmeprotokoll', revision_number: 1 },
  ],
  work_artifact_actions: [
    {
      id: foreignActionId,
      organization_id: ORGANIZATION_B,
      revision_id: foreignRevisionId,
      action_type: 'internal_approved',
      created_at: '2026-10-01T08:00:00.000Z',
    },
  ],
});
// The lifecycle functions load their target inside the organization they are
// given (supabase/tests/p1_14_*.sql); here only that lookup and its code.
const job = (idArgument: string, refusal: string) => ({ table: 'jobs', idArgument, refusal });
const dependency = {
  table: 'work_dependencies',
  idArgument: 'p_dependency_id',
  refusal: 'work_dependency_not_found',
};
installScopedFunctions(world, {
  get_work_lifecycle_snapshot: {
    table: 'projects',
    idArgument: 'p_target_id',
    refusal: 'work_snapshot_target_not_found',
  },
  transition_work_execution: job('p_target_id', 'work_transition_target_not_found'),
  clear_project_execution_override: {
    table: 'projects',
    idArgument: 'p_project_id',
    refusal: 'work_transition_target_not_found',
  },
  upsert_work_blocker: job('p_job_id', 'work_blocker_target_mismatch'),
  set_work_blocker_state: {
    table: 'work_blockers',
    idArgument: 'p_blocker_id',
    refusal: 'work_blocker_not_found',
  },
  park_work_target: job('p_target_id', 'work_parking_target_not_found'),
  unpark_work_target: job('p_target_id', 'work_parking_target_not_found'),
  upsert_work_dependency: job('p_dependent_job_id', 'work_dependency_not_found'),
  set_declared_work_dependency_state: dependency,
  link_work_dependency_artifact_approval: dependency,
  remove_work_dependency: dependency,
});
const scopedFunctions = world.rpc;
// The predecessor search selects inside the organization it is given; this one finds nothing.
world.rpc = (call) =>
  call.name === 'search_work_predecessor_options' ? { data: [], error: null } : scopedFunctions(call);
const {
  clearProjectWorkExecutionOverride,
  getApprovedArtifactActionsForTarget,
  getWorkLifecycleSnapshot,
  linkWorkDependencyArtifactApproval,
  parkWorkTarget,
  removeWorkDependency,
  reopenWorkBlocker,
  saveWorkBlocker,
  saveWorkDependency,
  searchWorkPredecessors,
  setDeclaredWorkDependencyState,
  setWorkBlockerResolved,
  transitionWorkExecution,
  unparkWorkTarget,
} = await import('@/lib/work-lifecycle/actions');

const initialDatabase = databaseSnapshot(world);
const notAuthorized = { success: false, error: 'not_authorized' };
const foreignJob = { targetType: 'job' as const, targetId: foreignJobId };
const link = () =>
  linkWorkDependencyArtifactApproval({
    dependencyId: foreignDependencyId,
    expectedVersion: 1,
    actionId: foreignActionId,
    reason: 'Freigabe liegt vor',
  });

// A caller without an organization reopens no blocker.
signInAs(world, null);
const reopen = () =>
  reopenWorkBlocker({ blockerId: foreignBlockerId, expectedVersion: 1, reason: 'Fehlt noch' });
assert.deepEqual(await reopen(), { success: false, error: 'no_active_org' });
assert.equal(world.adminClientRequests, 0);

// An employee reads no predecessors, neither the first ones nor a search, reads no approvals and links none, before any database access.
signInAs(world, 'employee');
for (const type of ['job', 'project', 'instruction'] as const)
  for (const query of ['', 'Heizung'])
    assert.deepEqual(await searchWorkPredecessors({ type, query }), notAuthorized);
assert.deepEqual(await getApprovedArtifactActionsForTarget(foreignJob), notAuthorized);
assert.deepEqual(await link(), notAuthorized);
assert.equal(world.adminClientRequests, 0);

// A snapshot of another organization's project is refused by its scoped read.
assert.deepEqual(await getWorkLifecycleSnapshot({ targetType: 'project', targetId: foreignProjectId }), {
  success: false,
  error: 'work_action_failed',
});
assertCallerScopedCalls(world);

// The office's snapshot reads no predecessor choice: a job or project page and each live event send it.
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  world.failingTables.add('job_instruction_items');
  assert.deepEqual(await getWorkLifecycleSnapshot({ targetType: 'project', targetId: foreignProjectId }), {
    success: false,
    error: 'work_action_failed',
  });
  world.failingTables.clear();
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['get_work_lifecycle_snapshot'],
    `${role}: the snapshot reads the dependency dialog's choices`,
  );
}

// An Admin of organization A reaches no job, project, blocker or dependency of organization B.
signInAs(world, 'admin');
const writes = [
  () => transitionWorkExecution({ ...foreignJob, expectedVersion: 1, toState: 'in_progress' }),
  () =>
    clearProjectWorkExecutionOverride({
      projectId: foreignProjectId,
      expectedVersion: 1,
      reason: 'Zurücksetzen',
    }),
  () =>
    saveWorkBlocker({
      ...foreignJob,
      reason: 'material',
      responsibleEmployeeRecordId: ownRecordId,
      nextReviewDate: '2026-11-02',
    }),
  () =>
    setWorkBlockerResolved({ blockerId: foreignBlockerId, expectedVersion: 1, resolutionNote: 'Geliefert' }),
  () =>
    parkWorkTarget({
      ...foreignJob,
      expectedExecutionVersion: 1,
      reason: 'material',
      responsibleEmployeeRecordId: ownRecordId,
      nextReviewDate: '2026-11-02',
    }),
  () => unparkWorkTarget({ ...foreignJob, blockerVersion: 1, reason: 'Material da' }),
  () =>
    saveWorkDependency({
      ...foreignJob,
      predecessor: { type: 'declared', kind: 'approval' },
      description: 'Kunde gibt frei',
      effect: 'blocks_start',
    }),
  () =>
    setDeclaredWorkDependencyState({
      dependencyId: foreignDependencyId,
      expectedVersion: 1,
      state: 'satisfied',
      reason: 'Liegt vor',
    }),
  link,
  () => removeWorkDependency({ dependencyId: foreignDependencyId, expectedVersion: 1, reason: 'Entfällt' }),
];
// A foreign blocker is not found by the organization-scoped read, so its reopen calls no function.
world.rpcCalls.length = 0;
assert.deepEqual(await reopen(), { success: false, error: 'work_action_failed' });
assert.equal(world.rpcCalls.length, 0, 'a foreign blocker reached the reopen function');
for (const [index, write] of writes.entries()) {
  world.rpcCalls.length = 0;
  assert.deepEqual(await write(), { success: false, error: 'work_action_failed' }, `write ${index}`);
  assert.equal(world.rpcCalls.length, 1, `write ${index}: a refused write made a second call`);
  assertCallerScopedCalls(world);
}

// The approval list of a foreign target is empty, and the predecessor reads name the caller's organization.
world.rpcCalls.length = 0;
assert.deepEqual(await getApprovedArtifactActionsForTarget(foreignJob), { success: true, options: [] });
assert.deepEqual(await searchWorkPredecessors({ type: 'job', query: 'Heizung' }), {
  success: true,
  options: [],
});
assert.deepEqual(await searchWorkPredecessors({ type: 'project', query: '' }), {
  success: true,
  options: [],
});
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [
    name,
    args.p_organization_id,
    args.p_kind,
    args.p_search,
    args.p_limit,
  ]),
  [
    ['search_work_predecessor_options', ORGANIZATION_A, 'job', 'Heizung', 50],
    ['search_work_predecessor_options', ORGANIZATION_A, 'project', '', 25],
  ],
);
for (const query of ['', 'Heizung'])
  assert.deepEqual(await searchWorkPredecessors({ type: 'instruction', query }), {
    success: true,
    options: [{ value: ownItemId, label: 'Heizung entlüften', description: 'Projekteintrag' }],
  });
assert.deepEqual(await searchWorkPredecessors({ type: 'job', query: 'H' }), {
  success: false,
  error: 'invalid_input',
});
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');

// A failure no screen has a sentence for is logged once with its code; a refusal the database names is not.
const logged: unknown[][] = [];
console.error = (...line: unknown[]) => {
  logged.push(line);
};
const calls = [
  ...writes,
  () => getWorkLifecycleSnapshot({ targetType: 'project', targetId: foreignProjectId }),
];
for (const [index, call] of calls.entries()) {
  world.rpc = () => ({ data: null, error: { code: '08006', message: 'connection failure' } });
  assert.deepEqual(await call(), { success: false, error: 'work_action_failed' }, `call ${index}`);
  assert.equal(logged.length, 1, `call ${index}: the failure is logged once`);
  assert.deepEqual(logged[0]?.[1], { code: '08006' }, `call ${index}: the log names the code`);
  logged.length = 0;
}
for (const [index, write] of writes.entries()) {
  world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'work_blocker_stale_version' } });
  assert.deepEqual(await write(), { success: false, error: 'work_blocker_stale_version' }, `write ${index}`);
}
assert.equal(logged.length, 0, 'a named refusal is no failure');
world.failingTables.add('work_blockers');
assert.deepEqual(await reopen(), { success: false, error: 'work_action_failed' });
assert.deepEqual(logged, [['reopenWorkBlocker: blocker read failed', { code: '08006' }]]);
logged.length = 0;
world.failingTables.clear();
assert.deepEqual(await reopen(), { success: false, error: 'work_action_failed' });
assert.equal(logged.length, 0, 'a missing blocker is no failed read');

// Reopening loads the parking context before the database refuses the state change.
const parkingId = '88000000-0000-4000-8000-00000000000e';
world.tables.work_blockers = [
  {
    id: parkingId,
    organization_id: ORGANIZATION_A,
    kind: 'parking',
    reason: 'material',
    responsible_employee_record_id: ownRecordId,
    next_review_date: '2037-11-15',
  },
];
world.rpcCalls.length = 0;
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'work_blocker_invalid_input' } });
const refusedParking = { success: false, error: 'work_blocker_invalid_input' };
assert.deepEqual(
  await setWorkBlockerResolved({ blockerId: parkingId, expectedVersion: 1, resolutionNote: 'Delivered' }),
  refusedParking,
);
assert.deepEqual(
  await reopenWorkBlocker({ blockerId: parkingId, expectedVersion: 2, reason: 'Still waiting' }),
  refusedParking,
);
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [name, args.p_state]),
  [
    ['set_work_blocker_state', 'resolved'],
    ['set_work_blocker_state', 'open'],
  ],
);

// A later edit can leave execution_version alone. Only the immutable event identifies our write.
const eventId = '88000000-0000-4000-8000-00000000000c';
const jobId = '88000000-0000-4000-8000-00000000000d';
const createdAt = '2026-10-01T08:00:00.123456+00:00';
world.tables.jobs = [{ id: jobId, organization_id: ORGANIZATION_A, updated_at: '2026-10-01T08:00:01Z' }];
world.tables.work_execution_events = [
  { id: eventId, organization_id: ORGANIZATION_A, job_id: jobId, created_at: createdAt },
];
const transition = { event_id: eventId, execution_state: 'in_progress', execution_version: 1 };
world.rpc = () => ({ data: transition, error: null });
const start = () =>
  transitionWorkExecution({ targetType: 'job', targetId: jobId, expectedVersion: 0, toState: 'in_progress' });
assert.deepEqual(await start(), { success: true, transition, jobUpdatedAt: createdAt });
world.failingTables.add('work_execution_events');
assert.deepEqual(await start(), { success: true, transition }, 'a missing stamp cannot undo a saved step');
assert.deepEqual(logged, [['transitionWorkExecution: event read failed', { code: '08006' }]]);
