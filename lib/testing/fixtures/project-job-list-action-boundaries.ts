// The actual project job page over the in-memory database: the page function
// receives the caller's organization, the caller and the caller's role, and a
// job of another organization never reaches the page even when its id does.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const foreignProjectId = '8b000000-0000-4000-8000-000000000001';
const foreignJobId = '8b000000-0000-4000-8000-000000000002';

const world = installActionWorld({
  jobs: [
    { id: foreignJobId, organization_id: ORGANIZATION_B, project_id: foreignProjectId, client_id: null },
  ],
  job_assignments: [],
});
const { getProjectJobPage } = await import('@/lib/jobs/list-actions');

// A caller without an active organization is refused before any database access.
signInAs(world, null);
assert.deepEqual(await getProjectJobPage({ projectId: foreignProjectId, page: 1 }), {
  success: false,
  error: 'no_active_org',
});
assert.equal(world.adminClientRequests, 0);

// The page function scopes by the caller; a foreign id it might return is
// dropped by the organization-scoped job read.
world.rpc = () => ({ data: { ids: [foreignJobId], total: 1 }, error: null });
signInAs(world, 'employee');
const page = await getProjectJobPage({ projectId: foreignProjectId, page: 1 });
assert.deepEqual(page, { success: true, total: 1, jobs: [], assignmentMap: {}, clientMap: {} });
const [call] = world.rpcCalls;
assert.ok(call);
assert.deepEqual(
  [call.name, call.args.p_organization_id, call.args.p_user_id, call.args.p_is_manager],
  ['list_project_job_page', ORGANIZATION_A, CALLER_ID, false],
);

const { loadJobListPage } = await import('@/lib/jobs/list-server');
const { jobListQuery } = await import('@/lib/jobs/list-page');
const jobId = '8b000000-0000-4000-8000-000000000003';
const projectId = '8b000000-0000-4000-8000-000000000004';
const blocker = {
  organization_id: ORGANIZATION_A,
  job_id: jobId,
  kind: 'parking',
  state: 'open',
  reason: 'customer',
  details: 'private note',
};
world.tables.jobs?.push({ id: jobId, organization_id: ORGANIZATION_A, status: 'geparkt' });
world.tables.projects = [{ id: projectId, organization_id: ORGANIZATION_A }];
world.tables.work_blockers = [
  blocker,
  { ...blocker, job_id: null, project_id: projectId, reason: 'approval' },
  { ...blocker, reason: 'material', state: 'resolved' },
  { ...blocker, reason: 'capacity', kind: 'blocker' },
  { ...blocker, job_id: foreignJobId, organization_id: ORGANIZATION_B },
  { ...blocker, job_id: foreignProjectId },
];
const empty = {
  entries: [],
  total: 0,
  sectionTotal: 0,
  statusCounts: { alle: 0, not_started: 0, in_progress: 0, interrupted: 0 },
};
const entries = [jobId, projectId, foreignJobId].map((id) => ({
  id,
  type: id === projectId ? 'project' : 'standalone-job',
  jobCount: 0,
  completedJobCount: 0,
  inProgressJobCount: 0,
  parkedJobCount: 0,
  cancelledJobCount: 0,
  assignedUserIds: [],
}));
world.rpc = () => ({
  data: { active: empty, parked: { ...empty, entries, total: 3, sectionTotal: 3 }, archived: empty },
  error: null,
});
const queries = { active: jobListQuery(), parked: jobListQuery(), archived: jobListQuery() };
world.failingTables.add('work_blockers');
const employee = await loadJobListPage(queries, true);
assert.equal(employee.jobs.length, 1);
assert.equal(employee.jobs[0]?.parkingReason, undefined);
assert.equal(employee.projects[0]?.parkingReason, undefined);
signInAs(world, 'buero');
await assert.rejects(loadJobListPage(queries, true), /Aufträge konnten nicht geladen werden/);
world.failingTables.clear();
const before = world.rowsRead;
const office = await loadJobListPage(queries, true);
assert.equal(world.rowsRead - before, 4, 'one local job and project, and only their open parking reasons');
assert.deepEqual(
  office.jobs.map((job) => [job.id, job.parkingReason]),
  [[jobId, 'Kunde']],
);
assert.equal(office.projects[0]?.parkingReason, 'Freigabe');
assert.ok(!JSON.stringify(office).includes('private note'));

// A parked job inside an open project shows the same reason, to the office only.
world.rpc = () => ({ data: { ids: [jobId], total: 1 }, error: null });
Object.assign(world.tables.jobs?.find((job) => job.id === jobId) ?? {}, { project_id: projectId });
const childReason = async () => {
  const result = await getProjectJobPage({ projectId, page: 1 });
  assert.ok(result.success);
  assert.ok(!JSON.stringify(result).includes('private note'));
  return result.jobs.map((job) => [job.id, job.parkingReason]);
};
assert.deepEqual(await childReason(), [[jobId, 'Kunde']]);
world.failingTables.add('work_blockers');
assert.deepEqual(await getProjectJobPage({ projectId, page: 1 }), {
  success: false,
  error: 'project_jobs_load_failed',
});
signInAs(world, 'employee');
assert.deepEqual(await childReason(), [[jobId, undefined]]);
