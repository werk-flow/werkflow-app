// Actual maintenance workspace, coverage, plan-contract, due-work and evidence actions over
// the in-memory database (plan and visit-scheduling writes are
// maintenance-write-boundaries.ts): a field worker is refused before any
// database access and reads a job's maintenance context only on an own
// assigned job; due work, plans and jobs of another organization are unreachable.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
import { ASSIGNABLE_MANAGERS, seedManagerAssignees } from './manager-assignee-rows';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const foreignPlanId = '8e000000-0000-4000-8000-000000000001';
const foreignDueWorkId = '8e000000-0000-4000-8000-000000000002';
const foreignJobId = '8e000000-0000-4000-8000-000000000003';
const foreignSiteId = '8e000000-0000-4000-8000-000000000004';
const ownClientId = '8e000000-0000-4000-8000-000000000005';
const ownServiceCaseId = '8e000000-0000-4000-8000-000000000006';
const revisionId = '8e000000-0000-4000-8000-000000000007';
const coverageId = '8e000000-0000-4000-8000-000000000008';
const idempotencyKey = '8e000000-0000-4000-8000-000000000009';
const ownPlanId = '8e000000-0000-4000-8000-00000000000a';
const foreignCoverageId = '8e000000-0000-4000-8000-00000000000b';

const world = installActionWorld({
  maintenance_due_work: [
    {
      id: foreignDueWorkId,
      organization_id: ORGANIZATION_B,
      maintenance_plan_id: foreignPlanId,
      job_id: foreignJobId,
      status: 'visit_created',
    },
  ],
  maintenance_due_work_events: [],
  work_artifacts: [
    {
      id: revisionId,
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      current_revision_id: revisionId,
    },
  ],
  job_assignments: [],
});
const {
  getMaintenanceWorkspace,
  getMaintenanceCatalogs,
  createMaintenanceCoverage,
  setMaintenancePlanArchived,
  createMaintenanceVisit,
  setMaintenanceDueException,
  completeMaintenanceDueWork,
  linkMaintenanceServiceCase,
  recordMaintenanceVisitMissed,
  setMaintenancePlanCoverage,
  getMaintenanceEvidenceOptions,
  getAssignedMaintenanceContextForJob,
} = await import('@/lib/maintenance/actions');

const reason = 'Kunde hat gekündigt';
const dueChange = { dueWorkId: foreignDueWorkId, expectedVersion: 1, reason, idempotencyKey };
const officeCalls = [
  [
    'getMaintenanceWorkspace',
    () =>
      getMaintenanceWorkspace({ search: '', overdueOnly: false, duePage: 1, planPage: 1, coveragePage: 1 }),
  ],
  ['getMaintenanceCatalogs', () => getMaintenanceCatalogs()],
  [
    'createMaintenanceCoverage',
    () =>
      createMaintenanceCoverage({
        coverageId,
        clientId: ownClientId,
        siteId: foreignSiteId,
        status: 'active',
        idempotencyKey,
      }),
  ],
  [
    'setMaintenancePlanArchived',
    () =>
      setMaintenancePlanArchived({
        planId: foreignPlanId,
        expectedVersion: 1,
        archived: true,
        reason,
        idempotencyKey,
      }),
  ],
  [
    'createMaintenanceVisit',
    () =>
      createMaintenanceVisit({
        dueWorkIds: [foreignDueWorkId],
        expectedVersions: [1],
        reason,
        idempotencyKey,
      }),
  ],
  ['setMaintenanceDueException', () => setMaintenanceDueException({ ...dueChange, toStatus: 'skipped' })],
  [
    'completeMaintenanceDueWork',
    () =>
      completeMaintenanceDueWork({
        ...dueChange,
        scopeOutcome: 'unresolved',
        completedOn: '2026-10-20',
        workArtifactRevisionIds: [revisionId],
        defects: ['Umwälzpumpe defekt'],
        nextAction: 'return_visit',
        nextActionOwnerId: ownClientId,
        nextActionTargetDate: '2026-11-03',
        nextActionNote: '',
      }),
  ],
  [
    'linkMaintenanceServiceCase',
    () =>
      linkMaintenanceServiceCase({
        planId: foreignPlanId,
        dueWorkId: foreignDueWorkId,
        expectedDueVersion: 1,
        serviceCaseId: ownServiceCaseId,
        reason,
        idempotencyKey,
      }),
  ],
  ['getMaintenanceEvidenceOptions', () => getMaintenanceEvidenceOptions(foreignJobId)],
  [
    'recordMaintenanceVisitMissed',
    () =>
      recordMaintenanceVisitMissed({
        dueWorkId: foreignDueWorkId,
        expectedVersion: 1,
        missedReason: 'customer_absent',
        note: '',
        idempotencyKey,
      }),
  ],
  [
    'setMaintenancePlanCoverage',
    () =>
      setMaintenancePlanCoverage({
        planId: foreignPlanId,
        expectedVersion: 1,
        maintenanceCoverageId: null,
        idempotencyKey,
      }),
  ],
  [
    'setMaintenancePlanCoverage with a foreign contract',
    () =>
      setMaintenancePlanCoverage({
        planId: ownPlanId,
        expectedVersion: 1,
        maintenanceCoverageId: foreignCoverageId,
        idempotencyKey,
      }),
  ],
] as const;
const fieldContext = [
  'getAssignedMaintenanceContextForJob',
  () => getAssignedMaintenanceContextForJob(foreignJobId),
] as const;

// Field workers are refused the office workspace before the service-role
// client exists, and a job they are not assigned to before any due-work read.
signInAs(world, 'employee');
await assertRefused(world, officeCalls, { success: false, error: 'not_authorized' }, 'none');
await assertRefused(world, [fieldContext], { success: false, error: 'not_authorized' }, 'reads');

// Büro does not find another organization's due work, and another
// organization's job shows none of its evidence or maintenance context.
signInAs(world, 'buero');
await assertRefused(world, [officeCalls[4]], { success: false, error: 'maintenance_due_not_found' }, 'reads');
assert.deepEqual(await getMaintenanceEvidenceOptions(foreignJobId), { success: true, options: [] });
assert.deepEqual(await getAssignedMaintenanceContextForJob(foreignJobId), { success: true, contexts: [] });

// Only an office member with access can take over a next step. Without the access the catalogs fail to load.
seedManagerAssignees(world.tables);
assert.deepEqual(await getMaintenanceCatalogs(), {
  success: true,
  catalogs: { templates: [], followUpOwners: ASSIGNABLE_MANAGERS },
});
world.failingTables.add('employee_records');
assert.deepEqual(await getMaintenanceCatalogs(), { success: false, error: 'maintenance_load_failed' });
world.failingTables.clear();
// Who lost access while the visit was being saved is refused by the follow-up's own check.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'owner_not_found' } });
assert.deepEqual(await officeCalls[6][1](), { success: false, error: 'owner_not_found' });

// The write functions refuse foreign ids under their lock because the action
// passes the caller's organization; one call each.
refuseForeignIds(
  world,
  new Map([
    [foreignPlanId, 'maintenance_plan_not_found'],
    [foreignDueWorkId, 'maintenance_due_not_found'],
    [foreignSiteId, 'maintenance_coverage_site_mismatch'],
    [foreignCoverageId, 'maintenance_plan_coverage_mismatch'],
  ]),
);
const refusals = [
  [officeCalls[2], 'maintenance_coverage_site_mismatch'],
  [officeCalls[3], 'maintenance_plan_not_found'],
  [officeCalls[5], 'maintenance_due_not_found'],
  [officeCalls[6], 'maintenance_due_not_found'],
  [officeCalls[7], 'maintenance_plan_not_found'],
  [officeCalls[9], 'maintenance_due_not_found'],
  [officeCalls[10], 'maintenance_plan_not_found'],
  [officeCalls[11], 'maintenance_plan_coverage_mismatch'],
] as const;
for (const [call, error] of refusals) {
  await assertRefused(world, [call], { success: false, error }, 'one-call');
  assert.equal(
    world.rpcCalls[0]?.args.p_organization_id,
    ORGANIZATION_A,
    `${call[0]}: not the caller's organization`,
  );
}

// Both visit actions pass a changed retry back to the shared dialog.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'attempt_changed' } });
for (const call of [officeCalls[6], officeCalls[9]]) {
  await assertRefused(world, [call], { success: false, error: 'attempt_changed' }, 'one-call');
  assert.equal(world.rpcCalls[0]?.args.p_idempotency_key, idempotencyKey);
}
