// The job, project, dispatch, qualification and handover actions over a
// database whose read fails for a moment: the answer is a load failure with a
// logged code, never „nicht gefunden“, which only a missing row answers. A
// caller without access hears the same whether or not the row exists.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';

const presentId = '87000000-0000-4000-8000-000000000001';
const missingId = '87000000-0000-4000-8000-000000000002';

const workRow = {
  id: presentId,
  organization_id: ORGANIZATION_A,
  client_id: null,
  site_id: null,
  contact_id: null,
  description: null,
  created_at: '2026-10-01T08:00:00.000Z',
  updated_at: '2026-10-01T08:00:00.000Z',
};
const world = installActionWorld({
  organization_members: [{ organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'admin' }],
  employee_records: [
    {
      id: '87000000-0000-4000-8000-0000000000e1',
      organization_id: ORGANIZATION_A,
      user_id: CALLER_ID,
      exit_date: null,
      personnel_access_lifecycles: [],
      personnel_onboarding_requirements: [],
    },
  ],
  // The job's and the project's number equal the id, so a read by number takes the same argument as the others.
  jobs: [
    {
      ...workRow,
      job_number: presentId,
      project_id: null,
      title: 'Heizungswartung',
      status: 'nicht_bearbeitet',
      planned_date: null,
    },
  ],
  projects: [{ ...workRow, name: 'Badsanierung', project_number: presentId }],
  clients: [{ id: presentId, organization_id: ORGANIZATION_A, name: 'Familie Berger' }],
  planning_occurrences: [{ id: presentId, organization_id: ORGANIZATION_A, status: 'scheduled' }],
  job_assignments: [],
});
const { deleteJob, getJobByNumber, getJobDetails, updateJob, updateJobAssignments } = await import(
  '@/lib/jobs/actions'
);
const { deleteProject, getProjectByNumber, getProjectDetails, updateProject } = await import(
  '@/lib/projects/actions'
);
const { previewBatchReschedule, previewDispatchReadiness } = await import('@/lib/dispatch/actions');
const { getJobQualificationDetail } = await import('@/lib/qualifications/requirement-actions');
const { loadAssignmentEvaluation } = await import('@/lib/qualifications/server');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { getWorkHandoverWorkspace } = await import('@/lib/work-handover/actions');

/** One action and the table whose read decides whether its record exists. */
type Read = {
  name: string;
  table: string;
  read: (id: string) => Promise<object>;
  absent: string;
  failed?: string;
};
const reads: Read[] = [
  { name: 'getJobDetails', table: 'jobs', read: getJobDetails, absent: 'job_not_found' },
  { name: 'getJobByNumber', table: 'jobs', read: getJobByNumber, absent: 'job_not_found' },
  { name: 'deleteJob', table: 'jobs', read: deleteJob, absent: 'job_not_found' },
  {
    name: 'updateJobAssignments',
    table: 'jobs',
    read: (id) => updateJobAssignments(id, []),
    absent: 'job_not_found',
  },
  {
    name: 'updateJob',
    table: 'jobs',
    read: (id) => updateJob(id, { title: 'Neuer Titel' }),
    absent: 'job_not_found',
  },
  {
    name: 'updateJob: customer',
    table: 'clients',
    read: (clientId) => updateJob(presentId, { clientId }),
    absent: 'client_not_found',
  },
  {
    name: 'updateJob: project',
    table: 'projects',
    read: (projectId) => updateJob(presentId, { projectId }),
    absent: 'project_not_found',
  },
  { name: 'getProjectDetails', table: 'projects', read: getProjectDetails, absent: 'project_not_found' },
  { name: 'getProjectByNumber', table: 'projects', read: getProjectByNumber, absent: 'project_not_found' },
  { name: 'deleteProject', table: 'projects', read: deleteProject, absent: 'project_not_found' },
  {
    name: 'updateProject',
    table: 'projects',
    read: (id) => updateProject(id, { name: 'Neuer Name' }),
    absent: 'project_not_found',
  },
  {
    name: 'updateProject: customer',
    table: 'clients',
    read: (clientId) => updateProject(presentId, { clientId }),
    absent: 'client_not_found',
  },
  {
    name: 'updateJob: site',
    table: 'client_sites',
    read: (siteId) => updateJob(presentId, { clientId: presentId, siteId }),
    absent: 'site_not_found',
  },
  {
    name: 'updateJob: contact',
    table: 'client_contacts',
    read: (contactId) => updateJob(presentId, { clientId: presentId, contactId }),
    absent: 'contact_not_found',
  },
  {
    name: 'updateProject: site',
    table: 'client_sites',
    read: (siteId) => updateProject(presentId, { clientId: presentId, siteId }),
    absent: 'site_not_found',
  },
  {
    name: 'updateProject: contact',
    table: 'client_contacts',
    read: (contactId) => updateProject(presentId, { clientId: presentId, contactId }),
    absent: 'contact_not_found',
  },
  {
    name: 'previewBatchReschedule',
    table: 'planning_occurrences',
    read: (id) => previewBatchReschedule({ occurrenceIds: [id], dayShift: 1, newTime: null }),
    absent: 'batch_item_not_found',
  },
  {
    name: 'previewDispatchReadiness',
    table: 'jobs',
    read: (jobId) => previewDispatchReadiness({ jobId }),
    absent: 'dispatch_job_not_found',
  },
  {
    name: 'getJobQualificationDetail',
    table: 'jobs',
    read: getJobQualificationDetail,
    absent: 'job_not_found',
  },
  {
    name: 'getWorkHandoverWorkspace: job',
    table: 'jobs',
    read: (targetId) => getWorkHandoverWorkspace({ targetType: 'job', targetId }),
    absent: 'work_handover_target_not_found',
    failed: 'work_handover_target_load_failed',
  },
  {
    name: 'getWorkHandoverWorkspace: project',
    table: 'projects',
    read: (targetId) => getWorkHandoverWorkspace({ targetType: 'project', targetId }),
    absent: 'work_handover_target_not_found',
    failed: 'work_handover_target_load_failed',
  },
];
// The evaluation other domains call with a context they authorized.
const evaluation: Read = {
  name: 'loadAssignmentEvaluation',
  table: 'jobs',
  read: (jobId) =>
    loadAssignmentEvaluation({ admin: createSupabaseAdminClient(), orgId: ORGANIZATION_A, jobId }),
  absent: 'job_not_found',
};

const logged: unknown[][] = [];
console.error = (...line: unknown[]) => {
  logged.push(line);
};
async function whileFailing<Answer>(table: string, read: () => Promise<Answer>): Promise<Answer> {
  world.failingTables.add(table);
  try {
    return await read();
  } finally {
    world.failingTables.clear();
  }
}
const workRows = () => JSON.stringify([world.tables.jobs, world.tables.projects]);
const storedWork = workRows();

signInAs(world, 'admin');
for (const { name, table, read, absent, failed = 'load_failed' } of [...reads, evaluation]) {
  logged.length = 0;
  assert.deepEqual(
    await whileFailing(table, () => read(presentId)),
    { success: false, error: failed },
    `${name}: a failed read of an existing record`,
  );
  assert.ok(JSON.stringify(logged).includes('08006'), `${name}: the failed read is logged with its code`);
  logged.length = 0;
  assert.deepEqual(await read(missingId), { success: false, error: absent }, `${name}: a missing record`);
  assert.ok(!JSON.stringify(logged).includes('PGRST116'), `${name}: a missing record is no failed read`);
}

// The reads a delete makes before it writes answer the same way.
for (const [name, table, call] of [
  ['deleteJob: visits', 'planning_occurrences', () => deleteJob(presentId)],
  ['deleteJob: material', 'job_material_lines', () => deleteJob(presentId)],
  ['deleteProject: material', 'job_material_lines', () => deleteProject(presentId)],
] as const) {
  logged.length = 0;
  assert.deepEqual(await whileFailing(table, call), { success: false, error: 'load_failed' }, name);
  assert.ok(JSON.stringify(logged).includes('08006'), `${name}: the failed read is logged with its code`);
}

// A field worker without the job, project or responsibility learns nothing from the difference.
signInAs(world, 'employee');
for (const member of tableRows(world, 'organization_members')) member.role = 'employee';
for (const { name, table, read } of reads) {
  const refusal = await read(presentId);
  assert.ok('error' in refusal && /not_authorized$/.test(String(refusal.error)), `${name}: refused`);
  assert.deepEqual(await read(missingId), refusal, `${name}: a missing record answers like a refused one`);
  // Also while the read of who is assigned fails, which decides what a field worker may open.
  for (const failing of [table, 'job_assignments']) {
    assert.deepEqual(
      await whileFailing(failing, () => read(missingId)),
      await whileFailing(failing, () => read(presentId)),
      `${name}: a failed read of ${failing} answers the same for both`,
    );
  }
}
assert.equal(workRows(), storedWork, 'a refused or failed call changes no work');
assert.equal(world.rpcCalls.length, 0, 'a refused or failed call reaches no write function');

// Over the real client: the answer to a request without a body names no error, so a delete asks for rows.
const requests: string[] = [];
let unreadable = '';
async function answerRequest(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);
  const table = url.pathname.split('/').at(-1) ?? '';
  const method = init?.method ?? 'GET';
  requests.push(`${method} ${table}`);
  if (table === unreadable) {
    const body = method === 'HEAD' ? null : JSON.stringify({ code: 'PGRST205', message: 'not in the cache' });
    return new Response(body, { status: 404 });
  }
  return Response.json(['jobs', 'projects'].includes(table) ? [{ id: presentId }] : []);
}
const client = createClient('https://database.test', 'key', {
  global: { fetch: Object.assign(answerRequest, { preconnect: () => undefined }) },
});
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => client }));
signInAs(world, 'admin');
for (const [table, call] of [
  ['planning_occurrences', deleteJob],
  ['job_material_lines', deleteJob],
  ['job_material_lines', deleteProject],
] as const) {
  unreadable = table;
  requests.length = 0;
  logged.length = 0;
  assert.deepEqual(await call(presentId), { success: false, error: 'load_failed' }, `${table}: not found`);
  assert.ok(requests.includes(`GET ${table}`), `${table}: the client was asked`);
  assert.ok(!requests.some((request) => request.startsWith('DELETE')), `${table}: nothing is deleted`);
  assert.ok(JSON.stringify(logged).includes('PGRST205'), `${table}: the failed read is logged with its code`);
}
