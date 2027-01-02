// Actual maintenance plan and visit-scheduling actions over the in-memory
// database: only managers write, each write is one database call that names the
// caller's organization and the caller, a foreign id is refused by that call,
// and a refusal leaves no second write or compensating delete behind.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';

const planId = '40000000-0000-4000-8000-000000000001';
const foreignPlanId = '40000000-0000-4000-8000-000000000002';
const dueWorkId = '40000000-0000-4000-8000-000000000003';
const foreignDueWorkId = '40000000-0000-4000-8000-000000000004';
const jobId = '40000000-0000-4000-8000-000000000005';
const idempotencyKey = '40000000-0000-4000-8000-000000000006';
const occurrence = { originalStartLocal: '2026-11-03T09:00', jobId, entryKind: 'job_visit' };

// The plan schema bounds its dates by today, and this child process is out of reach of the test's clock.
setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

const world = installActionWorld({ planning_occurrences: [] });
// The assessment reads of a new planning entry are owned by lib/planning; here
// it is the materialized single visit the action hands to the database.
mock.module('@/lib/planning/creation', () => ({
  preparePlanningCreation: async () => ({
    success: true,
    series: null,
    occurrences: [occurrence],
    assignments: [],
    capacitySnapshot: {},
    capacityFingerprint: 'capacity',
    qualificationSnapshot: {},
    qualificationFingerprint: 'qualification',
  }),
}));
const {
  createMaintenanceCoverage,
  createMaintenancePlan,
  createMaintenanceVisit,
  linkMaintenanceServiceCase,
  reviseMaintenancePlan,
  scheduleMaintenanceVisit,
  setMaintenanceDueException,
  transitionMaintenancePlan,
} = await import('@/lib/maintenance/actions');

// A forged paused contract is refused before identity resolution or a database write.
assert.deepEqual(
  await createMaintenanceCoverage({
    coverageId: planId,
    clientId: '40000000-0000-4000-8000-000000000008',
    siteId: null,
    status: 'suspended',
    idempotencyKey,
  }),
  { success: false, error: 'invalid_input' },
);
assert.equal(world.adminClientRequests, 0);
assert.equal(world.rpcCalls.length, 0);

const planInput = {
  planId,
  revisionId: '40000000-0000-4000-8000-000000000007',
  clientId: '40000000-0000-4000-8000-000000000008',
  siteId: '40000000-0000-4000-8000-000000000009',
  maintenanceCoverageId: null,
  status: 'active' as const,
  templateVersionId: '40000000-0000-4000-8000-00000000000a',
  effectiveFromDate: '2026-10-01',
  firstDueDate: '2026-11-01',
  intervalMonths: 6,
  dueWindowBeforeDays: 7,
  dueWindowAfterDays: 7,
  plannedDurationMinutes: 90,
  nextDueBasis: 'planned_due_date' as const,
  operationalInstructions: null,
  overlapReason: null,
  reason: 'Wartungsplan angelegt',
  equipmentIds: ['40000000-0000-4000-8000-00000000000b'],
  idempotencyKey,
};
const transitionInput = {
  planId,
  expectedVersion: 2,
  toStatus: 'active',
  reason: 'Plan aktiviert',
  idempotencyKey,
};
const scheduleInput = {
  dueWorkId,
  expectedVersion: 2,
  jobId,
  startsAtLocal: '2026-11-03T09:00',
  durationMinutes: 90,
  idempotencyKey,
};
const writes = [
  () => createMaintenancePlan(planInput),
  () => reviseMaintenancePlan({ ...planInput, expectedVersion: 2 }),
  () => transitionMaintenancePlan(transitionInput),
  () => scheduleMaintenanceVisit(scheduleInput),
];

// Field workers are denied before any database access.
signInAs(world, 'employee');
for (const write of writes) {
  assert.deepEqual(await write(), { success: false, error: 'not_authorized' });
}
assert.equal(world.adminClientRequests, 0);
assert.equal(world.rpcCalls.length, 0);

// The database refuses ids of another organization because the action passes the caller's.
signInAs(world, 'buero');
world.rpc = ({ args }) =>
  args.p_organization_id !== ORGANIZATION_A || args.p_actor_id !== CALLER_ID
    ? { data: null, error: { code: 'P0001', message: 'maintenance_not_authorized' } }
    : args.p_maintenance_plan_id === foreignPlanId
      ? { data: null, error: { code: 'P0001', message: 'maintenance_plan_not_found' } }
      : args.p_maintenance_due_work_id === foreignDueWorkId
        ? { data: null, error: { code: 'P0001', message: 'maintenance_due_not_found' } }
        : { data: { id: planId, status: 'active', version: 3 }, error: null };

for (const [write, expectedError] of [
  [() => createMaintenancePlan({ ...planInput, planId: foreignPlanId }), 'maintenance_plan_not_found'],
  [
    () => reviseMaintenancePlan({ ...planInput, planId: foreignPlanId, expectedVersion: 2 }),
    'maintenance_plan_not_found',
  ],
  [
    () => transitionMaintenancePlan({ ...transitionInput, planId: foreignPlanId }),
    'maintenance_plan_not_found',
  ],
  [
    () => scheduleMaintenanceVisit({ ...scheduleInput, dueWorkId: foreignDueWorkId }),
    'maintenance_due_not_found',
  ],
] as const) {
  world.rpcCalls.length = 0;
  assert.deepEqual(await write(), { success: false, error: expectedError });
  assert.equal(world.rpcCalls.length, 1, `${expectedError}: a refused write made a second call`);
}

// A refusal of the due work step is the refusal of the whole write: one call, nothing to undo.
world.rpc = () => ({
  data: null,
  error: { code: 'P0001', message: 'maintenance_generation_horizon_invalid' },
});
world.rpcCalls.length = 0;
assert.deepEqual(await createMaintenancePlan(planInput), {
  success: false,
  error: 'maintenance_generation_horizon_invalid',
});
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'maintenance_stale_version' } });
assert.deepEqual(await scheduleMaintenanceVisit(scheduleInput), {
  success: false,
  error: 'maintenance_stale_version',
});
assert.deepEqual(
  world.rpcCalls.map((call) => call.name),
  ['create_maintenance_plan_with_due_work', 'schedule_maintenance_visit'],
);
assert.deepEqual(world.tables.planning_occurrences, []);

world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'planning_job_parked' } });
assert.deepEqual(await scheduleMaintenanceVisit(scheduleInput), {
  success: false,
  error: 'planning_job_parked',
});

// A changed retry reaches the dialog with its specific refusal and the same key.
const dueChange = { dueWorkId, reason: 'Ersatzteil fehlt', idempotencyKey };
world.rpcCalls.length = 0;
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'attempt_changed' } });
for (const write of [
  () => scheduleMaintenanceVisit(scheduleInput),
  () => setMaintenanceDueException({ ...dueChange, expectedVersion: 2, toStatus: 'skipped' }),
  () =>
    linkMaintenanceServiceCase({
      ...dueChange,
      planId,
      expectedDueVersion: 2,
      serviceCaseId: '40000000-0000-4000-8000-00000000000c',
    }),
]) {
  assert.deepEqual(await write(), { success: false, error: 'attempt_changed' });
}
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [name, args.p_idempotency_key]),
  [
    ['schedule_maintenance_visit', idempotencyKey],
    ['set_maintenance_due_exception', idempotencyKey],
    ['link_maintenance_service_case', idempotencyKey],
  ],
);

// Each clean write is one call with the caller's organization, the caller and a server-side horizon.
world.rpc = () => ({ data: { id: planId, status: 'active', version: 3 }, error: null });
world.rpcCalls.length = 0;
for (const write of writes) {
  assert.deepEqual(await write(), { success: true });
}
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_actor_id]),
  [
    ['create_maintenance_plan_with_due_work', ORGANIZATION_A, CALLER_ID],
    ['revise_maintenance_plan_with_due_work', ORGANIZATION_A, CALLER_ID],
    ['transition_maintenance_plan_with_due_work', ORGANIZATION_A, CALLER_ID],
    ['schedule_maintenance_visit', ORGANIZATION_A, CALLER_ID],
  ],
);
for (const call of world.rpcCalls.slice(0, 3)) {
  assert.match(String(call.args.p_through_date), /^\d{4}-\d{2}-\d{2}$/);
}
const scheduled = world.rpcCalls[3];
assert.ok(scheduled);
assert.deepEqual(
  [scheduled.args.p_maintenance_due_work_id, scheduled.args.p_expected_version, scheduled.args.p_occurrence],
  [dueWorkId, 2, occurrence],
);

// A visit whose context cannot be read creates nothing and logs which read failed.
const visitInput = {
  dueWorkIds: [dueWorkId],
  expectedVersions: [1],
  reason: 'Wartung fällig',
  idempotencyKey,
};
const inOrganization = { organization_id: ORGANIZATION_A };
world.tables.maintenance_due_work = [
  { ...inOrganization, id: dueWorkId, maintenance_plan_id: planId, maintenance_plan_revision_id: planId },
];
world.tables.maintenance_plans = [
  { ...inOrganization, id: planId, plan_number: 'WP-1', client_id: jobId, site_id: jobId },
];
world.tables.maintenance_plan_revisions = [
  { ...inOrganization, id: planId, template_version_id: planId, planned_duration_minutes: 90 },
];
world.tables.maintenance_due_work_events = [];
world.tables.jobs = [{ ...inOrganization, id: jobId, job_number: 'A-1' }];
const logged: unknown[][] = [];
console.error = (...line: unknown[]) => {
  logged.push(line);
};
async function assertLoggedFailure(table: string, label: string): Promise<void> {
  logged.length = 0;
  world.failingTables.add(table);
  assert.deepEqual(await createMaintenanceVisit(visitInput), {
    success: false,
    error: 'maintenance_visit_context_failed',
  });
  world.failingTables.clear();
  assert.deepEqual(logged, [[`createMaintenanceVisit: ${label} read failed`, { code: '08006' }]], table);
}
world.rpcCalls.length = 0;
await assertLoggedFailure('maintenance_due_work_events', 'earlier request');
await assertLoggedFailure('maintenance_due_work', 'due work');
await assertLoggedFailure('maintenance_plans', 'plan and revision');
await assertLoggedFailure('maintenance_plan_revisions', 'plan and revision');
world.tables.maintenance_due_work_events.push({
  ...inOrganization,
  actor_id: CALLER_ID,
  idempotency_key: idempotencyKey,
  request_operation: `due_visit_link:${dueWorkId}`,
  maintenance_due_work_id: dueWorkId,
  request_payload: { jobId },
  reason: visitInput.reason,
});
await assertLoggedFailure('jobs', 'earlier job');
assert.deepEqual(await createMaintenanceVisit(visitInput), { success: true, jobNumber: 'A-1' });
assert.deepEqual(
  await createMaintenanceVisit({ ...visitInput, expectedVersions: [2], reason: ' Wartung fällig ' }),
  { success: true, jobNumber: 'A-1' },
);
for (const change of [{ reason: 'Neuer Grund' }, { dueWorkIds: [foreignDueWorkId] }]) {
  assert.deepEqual(await createMaintenanceVisit({ ...visitInput, ...change }), {
    success: false,
    error: 'attempt_changed',
  });
}
const [replayEvent] = world.tables.maintenance_due_work_events;
assert.ok(replayEvent);
replayEvent.actor_id = foreignDueWorkId;
assert.deepEqual(
  await createMaintenanceVisit(visitInput),
  { success: false, error: 'attempt_changed' },
  "another manager's request is no replay",
);
replayEvent.actor_id = CALLER_ID;
const otherDueId = '40000000-0000-4000-8000-00000000000a';
world.tables.maintenance_due_work_events.push({
  ...inOrganization,
  actor_id: CALLER_ID,
  idempotency_key: idempotencyKey,
  request_operation: `due_visit_link:${otherDueId}`,
  maintenance_due_work_id: otherDueId,
  request_payload: { jobId },
  reason: visitInput.reason,
});
const combined = { ...visitInput, expectedVersions: [2, 2] };
assert.deepEqual(
  await createMaintenanceVisit({ ...combined, dueWorkIds: [otherDueId.toUpperCase(), dueWorkId] }),
  { success: true, jobNumber: 'A-1' },
);
assert.deepEqual(await createMaintenanceVisit({ ...combined, dueWorkIds: [dueWorkId, dueWorkId] }), {
  success: false,
  error: 'attempt_changed',
});
assert.equal(world.rpcCalls.length, 0, 'a failed read and a replay create no job');
