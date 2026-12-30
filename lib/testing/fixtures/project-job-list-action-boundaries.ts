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

const { readWorkList, readWorkListPreview } = await import('@/lib/jobs/work-list-read');
world.failingTables.clear();
const filtered = { ...queries, active: jobListQuery({ search: 'Wartung', entryType: 'jobs', page: 3 }) };
world.rpc = ({ args }) => ({
  data: JSON.stringify(args.p_queries).includes('"undated":true')
    ? { active: { total: 9 } }
    : { active: empty, parked: empty, archived: empty },
  error: null,
});
const fieldStart = world.rpcCalls.length;
assert.equal((await readWorkList(filtered, ORGANIZATION_A, CALLER_ID))?.undated, null);
assert.equal(world.rpcCalls.length - fieldStart, 1, 'employees never request an office figure');
signInAs(world, 'admin');
assert.equal((await readWorkList(filtered, ORGANIZATION_A, CALLER_ID))?.undated, 9);
assert.deepEqual(
  world.rpcCalls.at(-1)?.args.p_queries,
  { active: { ...jobListQuery({ undated: true, enabled: false }), workStates: true } },
  'the undated figure includes projects and ignores search, page and type',
);
assert.equal(await readWorkList(filtered, ORGANIZATION_B, CALLER_ID), null);

assert.equal(await readWorkList(filtered, ORGANIZATION_A, 'other'), null);
world.rpc = ({ args }) => {
  if (JSON.stringify(args.p_queries).includes('"undated":true')) throw new Error('count unavailable');
  return { data: { active: empty, parked: empty, archived: empty }, error: null };
};
assert.equal((await readWorkList(filtered, ORGANIZATION_A, CALLER_ID))?.undated, 'load_failed');

const target = { organizationId: ORGANIZATION_A, targetType: 'job', targetId: jobId } as const;
const projectTarget = { ...target, targetType: 'project', targetId: projectId } as const;
const siteId = '8b000000-0000-4000-8000-000000000005';
const recordId = '8b000000-0000-4000-8000-000000000006';
const job = world.tables.jobs?.find((row) => row.id === jobId);
assert.ok(job);
Object.assign(job, { site_id: siteId, location: 'Frühere Adresse' });
world.tables.client_sites = [
  {
    organization_id: ORGANIZATION_A,
    id: siteId,
    street: 'Musterweg 1',
    postal_code: '12345',
    city: 'Musterstadt',
  },
];
world.tables.work_leads = [
  {
    organization_id: ORGANIZATION_A,
    project_id: projectId,
    ended_at: '2026-03-01',
    employee_record_id: 'old',
  },
  { organization_id: ORGANIZATION_A, project_id: projectId, ended_at: null, employee_record_id: recordId },
];
world.tables.employee_records = [
  { organization_id: ORGANIZATION_A, id: recordId, user_id: null, first_name: 'Kim', last_name: 'Muster' },
];
signInAs(world, 'employee');
const beforePreview = world.adminClientRequests;
assert.deepEqual(await readWorkListPreview(target), { success: false, error: 'not_authorized' });
assert.deepEqual(await readWorkListPreview(projectTarget), { success: false, error: 'not_authorized' });
assert.equal(world.adminClientRequests, beforePreview, 'no preview table is read for an employee');
signInAs(world, 'buero');
assert.deepEqual(await readWorkListPreview({ ...target, organizationId: ORGANIZATION_B }), {
  success: false,
  error: 'not_authorized',
});
assert.deepEqual(await readWorkListPreview({ ...target, targetId: foreignJobId }), {
  success: false,
  error: 'not_found',
});
world.tables.projects?.push({ id: foreignProjectId, organization_id: ORGANIZATION_B });
assert.deepEqual(await readWorkListPreview({ ...projectTarget, targetId: foreignProjectId }), {
  success: false,
  error: 'not_found',
});
assert.deepEqual(await readWorkListPreview(target), {
  success: true,
  address: 'Musterweg 1, 12345 Musterstadt',
  lead: 'Kim Muster',
});
const ownLead = {
  organization_id: ORGANIZATION_A,
  job_id: jobId,
  ended_at: null,
  employee_record_id: '8b000000-0000-4000-8000-000000000007',
};
world.tables.employee_records.push({
  organization_id: ORGANIZATION_A,
  id: ownLead.employee_record_id,
  user_id: null,
  first_name: 'Alex',
  last_name: 'Beispiel',
});
world.tables.work_leads.push(ownLead);
assert.deepEqual(await readWorkListPreview(target), {
  success: true,
  address: 'Musterweg 1, 12345 Musterstadt',
  lead: 'Alex Beispiel',
});
assert.deepEqual(await readWorkListPreview(projectTarget), {
  success: true,
  address: null,
  lead: 'Kim Muster',
});
Object.assign(ownLead, { ended_at: '2026-03-02' });
assert.deepEqual(await readWorkListPreview(target), {
  success: true,
  address: 'Musterweg 1, 12345 Musterstadt',
  lead: 'Kim Muster',
});
world.failingTables.add('client_sites');
assert.deepEqual(await readWorkListPreview(target), { success: false, error: 'load_failed' });
world.failingTables.clear();
world.tables.client_sites = [{ id: siteId, organization_id: ORGANIZATION_B, street: 'Fremder Ort' }];
job.project_id = null;
assert.deepEqual(await readWorkListPreview(target), {
  success: true,
  address: 'Frühere Adresse',
  lead: null,
});
