// The office's job page after a save. Count caller-scoped reads as well as admin reads.
// Compare the server render with the same page readers in a GET scope.
import { AsyncLocalStorage } from 'node:async_hooks';
import { mock, setSystemTime } from 'bun:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { isJsonRecord } from '@/lib/supabase/json';
import type { WorkHandoverTarget } from '@/lib/work-handover/types';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  listProfileReferencesInWorld,
} from './action-boundary-world';
import { field, shownElement } from './page-render';
import { installRequestWaits } from './request-waits';

const now = '2026-10-01T08:00:00.000Z';
setSystemTime(new Date(now));
const id = (kind: number, index: number) =>
  `6b${kind}00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const jobId = id(1, 1);
const jobNumber = 'A-2026-014';
const org = { organization_id: ORGANIZATION_A };
const member = { ...org, user_id: CALLER_ID, role: 'admin' };
const onJob = { ...org, job_id: jobId, created_by: CALLER_ID, created_at: now, updated_at: now };
const world = installActionWorld({
  jobs: [
    {
      ...org,
      id: jobId,
      job_number: jobNumber,
      title: 'Heizung prüfen',
      project_id: null,
      execution_state: 'not_started',
      execution_version: 0,
      status: 'nicht_bearbeitet',
      priority: 'mittel',
      detail_team: [],
      work_billing_parties: [],
      work_leads: [],
    },
  ],
  organization_members: [member],
  profiles: [{ id: CALLER_ID }],
  employee_records: [
    {
      ...member,
      id: id(2, 1),
      exit_date: null,
      personnel_access_lifecycles: [],
      personnel_onboarding_requirements: [],
    },
  ],
});
const job = world.tables.jobs?.[0];
assert.ok(job);
const site = { ...org, id: id(7, 1), name: 'Werkstatt', access_notes: 'Seiteneingang' };
world.tables.client_sites = [site];
signInAs(world, 'admin');
world.rpc = ({ name, args }) => {
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  if (name === 'get_org_members_for_user') return { data: [member], error: null };
  if (name === 'get_work_handover_gate_snapshot')
    return { data: { snapshot: {}, fingerprint: 'ok' }, error: null };
  if (name === 'list_shortened_material_lines') return { data: [], error: null };
  assert.equal(name, 'get_work_lifecycle_snapshot');
  return {
    error: null,
    data: {
      targetType: 'job',
      targetId: jobId,
      executionState: job.execution_state,
      executionVersion: job.execution_version,
      isLegacy: false,
      isPlanned: false,
      blockers: [],
      dependencies: [],
      history: [],
      gates: {
        incompleteRequiredInstructions: 0,
        reopenedInstructionPredecessors: 0,
        incompleteInstructionEvidence: 0,
        openBlockers: 0,
        openStartDependencies: 0,
        openCompletionDependencies: 0,
        activeJobClocks: 0,
        incompleteProjectChildren: 0,
        measurementArtifacts: 0,
        openDefects: 0,
        pendingFormalApprovals: 0,
        requiredCustomerDecisions: 0,
        requiredSignatures: 0,
        artifactFacts: [],
        notAssessable: [],
      },
    },
  };
};
const logged: string[] = [];
mock.module('@/lib/logging', () => ({ logError: (message: string) => logged.push(message) }));
const waits = await installRequestWaits(world);
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
mock.module('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => createSupabaseAdminClient(),
}));
const { withReadRequest } = await import('@/lib/data/read-request-cache');
// The React server build can't load client components. Keep the real page and all its reads.
mock.module('@/components/auftraege/job-detail/job-detail-content-loader', () => ({
  JobDetailContentDownload: () => null,
  OfficeJobPage: () => null,
  WorkOrdersSection: () => null,
  WorkChargingBasisSection: () => null,
}));
mock.module('@/components/auftraege/work-pack/field-work-pack-page', () => ({
  FieldWorkPackPage: () => null,
}));
mock.module('@/components/shared/region-load-error', () => ({ RegionLoadError: () => null }));
mock.module('@/components/shared/route-redirect', () => ({ RouteRedirect: () => null }));
mock.module('@/components/ki/ki-panel-button', () => ({ KiPanelButton: () => null }));
mock.module('@/app/(app)/auftraege/[jobNumber]/loading', () => ({ default: () => null }));
const { default: Page } = await import('@/app/(app)/auftraege/[jobNumber]/page');
const { getJobByNumber } = await import('@/lib/jobs/actions');
const { readOrganizationJob } = await import('@/lib/jobs/job-access-reads');
const { getJobInstructionItems } = await import('@/lib/jobs/instruction-items-actions');
const { previewDispatchReadiness } = await import('@/lib/dispatch/actions');
const { getJobMaterialLines } = await import('@/lib/inventory/actions');
const { getWorkHandoverWorkspace } = await import('@/lib/work-handover/actions');

Object.assign(globalThis, { AsyncLocalStorage });
const rendererPath = 'next/dist/compiled/react-server-dom-turbopack/server.node';
const renderer: unknown = await import(rendererPath);
assert.ok(isJsonRecord(renderer) && typeof renderer.renderToReadableStream === 'function');
const { renderToReadableStream } = renderer;

async function inRender<Result>(read: () => Promise<Result>): Promise<Result> {
  const outcome = Promise.withResolvers<Result>();
  async function OfficePage() {
    await read().then(outcome.resolve, outcome.reject);
    return null;
  }
  const stream: unknown = Reflect.apply(renderToReadableStream, undefined, [createElement(OfficePage), {}]);
  assert.ok(stream instanceof ReadableStream);
  const [result] = await Promise.all([outcome.promise, new Response(stream).text()]);
  return result;
}

const readPage = () => shownElement(() => Page({ params: Promise.resolve({ jobNumber }) }));
// React adds a debug owner to JSX created inside the renderer.
const payload = (props: unknown) =>
  JSON.stringify(props, (key, value: unknown) => (key === '_owner' ? undefined : value));

for (const [size, visits] of [
  [1, 0],
  [20, 5],
] as const) {
  world.tables.inventory_items = Array.from({ length: size }, (_, i) => ({
    ...org,
    id: id(3, i),
    name: 'Pumpe',
    unit: 'piece',
    item_type: 'material',
    is_billable: true,
  }));
  world.tables.job_material_lines = Array.from({ length: size }, (_, i) => ({
    ...onJob,
    id: id(4, i),
    item_id: id(3, i),
    planned_quantity: size,
    is_billable: true,
    status: 'planned',
  }));
  world.tables.job_instruction_items = Array.from({ length: size }, (_, i) => ({
    ...onJob,
    id: id(5, i),
    content: 'Prüfen',
    item_kind: 'checklist',
    requirement_state: 'required',
    is_completed: true,
    completion_version: 1,
    last_status_changed_by: CALLER_ID,
  }));
  world.tables.planning_occurrences = Array.from({ length: visits }, (_, i) => ({
    ...onJob,
    id: id(6, i),
    entry_kind: 'job_visit',
    status: 'scheduled',
    time_kind: 'all_day',
    start_date: `2026-10-0${i + 2}`,
    end_date_exclusive: `2026-10-0${i + 3}`,
    assignments: [],
  }));
  // Seed the state returned after each save. Only the ensuing page reads are measured.
  const line = world.tables.job_material_lines[0];
  assert.ok(line);
  for (const siteId of [null, site.id]) {
    job.site_id = siteId;
    for (const save of ['tick', 'material', 'status']) {
      line.planned_quantity = save === 'tick' ? size : size + 1;
      job.execution_state = save === 'status' ? 'in_progress' : 'not_started';
      job.execution_version = save === 'status' ? 1 : 0;
      waits.reset();
      const page = await withReadRequest(new Request('https://example.test/'), readPage);
      const baseline = waits.rounds.flat();
      assert.equal(baseline.filter((name) => name === 'jobs').length, 4);
      assert.equal(baseline.filter((name) => name === 'job_material_lines').length, 1);
      if (!siteId) assert.ok(waits.rounds.length <= 6 && baseline.length <= 38, JSON.stringify(waits.rounds));

      waits.reset();
      const actual = await inRender(readPage);
      const calls = waits.rounds.flat();
      const trace = JSON.stringify({ size, siteId, save, rounds: waits.rounds });
      assert.equal(payload(actual.props), payload(page.props));
      assert.equal(field(actual.props, 'content', 'instructionItems', 'length'), size);
      assert.equal(field(actual.props, 'content', 'instructionItems', '0', 'isCompleted'), true);
      assert.equal(field(actual.props, 'content', 'materialLines', 'length'), size);
      assert.equal(
        field(actual.props, 'content', 'materialLines', '0', 'plannedQuantity'),
        line.planned_quantity,
      );
      assert.equal(field(actual.props, 'content', 'job', 'scheduledVisitCount'), visits);
      assert.equal(
        field(actual.props, 'content', 'lifecycleSnapshot', 'executionState'),
        job.execution_state,
      );
      assert.equal(field(actual.props, 'content', 'lifecycleSnapshot', 'readinessLoadFailed'), false);
      assert.ok(field(actual.props, 'content', 'handoverWorkspace'));
      assert.equal(calls.filter((name) => name === 'job_material_lines').length, 1);
      assert.ok(calls.length <= (siteId ? 37 : 35) && waits.rounds.length <= (siteId ? 6 : 4), trace);
      const sections = waits.rounds[siteId ? 3 : 2] ?? [];
      assert.ok(sections.includes('job_instruction_items') && sections.includes('job_material_lines'), trace);
      assert.equal(calls.filter((name) => name === 'jobs').length, 2, trace);
      assert.equal(calls.filter((name) => name === 'client_sites').length, siteId ? 2 : 0, trace);
    }
  }
}

// A warm office read cannot bypass the assignment check.
const notAuthorized = { success: false, error: 'not_authorized' };
await withReadRequest(new Request('https://example.test/'), async () => {
  assert.ok((await getJobMaterialLines(jobId)).success);
  signInAs(world, 'employee');
  assert.deepEqual(await getJobMaterialLines(jobId), notAuthorized);
});
signInAs(world, 'admin');
// A Server Action has no read scope. A read after a write must see the new data.
for (const quantity of [2, 3]) {
  const first = world.tables.job_material_lines?.[0];
  assert.ok(first);
  first.planned_quantity = quantity;
  const result = await getJobMaterialLines(jobId);
  assert.ok(result.success);
  assert.equal(result.lines[0]?.plannedQuantity, quantity);
}

// A Büro read carries the project pointer but cannot stand in for another job, organization or assignment.
const foreignId = id(1, 2);
world.tables.jobs = [
  job,
  { ...job, id: foreignId, job_number: 'A-2026-015', organization_id: ORGANIZATION_B },
];
job.project_id = id(8, 1);
const missingJob = { success: false, error: 'job_not_found' };
const missingTarget = { success: false, error: 'dispatch_job_not_found' };
signInAs(world, 'buero');
await inRender(async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  assert.deepEqual(await readOrganizationJob(ORGANIZATION_A, jobId), {
    data: { id: jobId, project_id: job.project_id },
    error: null,
  });
  assert.deepEqual(await getJobInstructionItems(foreignId), missingJob);
  assert.deepEqual(await previewDispatchReadiness({ jobId: foreignId }), missingTarget);
  signInAs(world, 'admin', ORGANIZATION_B);
  assert.deepEqual(await getJobMaterialLines(jobId), missingJob);
  assert.deepEqual(await previewDispatchReadiness({ jobId }), missingTarget);
  signInAs(world, 'employee');
  assert.deepEqual(await getJobInstructionItems(jobId), notAuthorized);
  assert.deepEqual(await getJobMaterialLines(jobId), notAuthorized);
  assert.deepEqual(await getJobByNumber(jobNumber), notAuthorized);
});

// Even in the same render, an assigned employee gets the field projection.
world.tables.job_assignments = [{ ...onJob, id: id(9, 1), user_id: CALLER_ID }];
await inRender(async () => {
  signInAs(world, 'admin');
  assert.ok((await getJobByNumber(jobNumber)).success);
  const office = await getJobMaterialLines(jobId);
  assert.ok(office.success && office.lines[0]?.isBillable);
  signInAs(world, 'employee');
  const employee = await getJobMaterialLines(jobId);
  assert.ok(employee.success);
  assert.equal(employee.lines[0]?.isBillable, false);
});
world.tables.job_assignments = [];
assert.deepEqual(await getJobMaterialLines(jobId), notAuthorized);

signInAs(world, 'admin');
async function readinessSite() {
  const result = await previewDispatchReadiness({ jobId });
  assert.ok(result.success);
  const dimension = result.readiness.dimensions.find(({ key }) => key === 'site');
  assert.ok(dimension);
  return dimension;
}

// A changed site must reach the next render and independent actions, including after a GET.
for (const notes of ['Haupteingang', 'Hinterhof']) {
  site.access_notes = notes;
  await inRender(async () => {
    assert.ok((await getJobByNumber(jobNumber)).success);
    assert.deepEqual((await readinessSite()).details, [site.name, notes]);
  });
}
site.access_notes = 'Klingeln';
assert.deepEqual((await readinessSite()).details, [site.name, site.access_notes]);
await withReadRequest(new Request('https://example.test/'), async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  site.access_notes = 'Hoftor';
  assert.deepEqual((await readinessSite()).details, [site.name, site.access_notes]);
});

// A configured site with no matching row still needs a scoped readiness read.
await inRender(async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  world.tables.client_sites = [];
  assert.ok((await getJobByNumber(jobNumber)).success);
  const missing = await readinessSite();
  assert.equal(missing.state, 'unknown');
  assert.equal(missing.loadFailed, undefined);
  assert.deepEqual(logged, []);

  waits.reset();
  waits.failing.add('client_sites');
  assert.equal((await readinessSite()).loadFailed, true);
  assert.equal(waits.rounds.flat().filter((name) => name === 'client_sites').length, 1);
});
assert.deepEqual(logged.splice(0), ['loadSiteFacts: site failed']);

// A failed detail read seeds neither a job nor a site.
world.tables.client_sites = [site];
waits.reset();
await inRender(async () => {
  waits.failing.add('client_sites');
  assert.deepEqual(await getJobByNumber(jobNumber), { success: false, error: 'load_failed' });
  assert.equal((await readinessSite()).loadFailed, true);
  assert.equal(waits.rounds.flat().filter((name) => name === 'jobs').length, 3);
});
assert.deepEqual(logged, ['loadJobDetailRelations: site or contact failed', 'loadSiteFacts: site failed']);
waits.reset();
waits.failing.add('jobs');
assert.deepEqual(await previewDispatchReadiness({ jobId }), { success: false, error: 'load_failed' });
assert.equal(logged.at(-1), 'composeReadinessForTarget: job failed');
waits.reset();
world.tables.jobs = [];
assert.deepEqual(await getJobMaterialLines(jobId), missingJob);
await inRender(async () => {
  assert.deepEqual(await getJobByNumber(jobNumber), missingJob);
  assert.deepEqual(await previewDispatchReadiness({ jobId }), missingTarget);
});

// A successful detail read establishes scope only. The handover sees a later edit.
world.tables.jobs = [job];
job.project_id = null;
const target = { targetType: 'job', targetId: jobId } as const;
const related = [
  'document_links',
  'rpc/get_work_handover_gate_snapshot',
  'work_artifacts',
  'work_handover_packages',
];
signInAs(world, 'buero');
member.role = 'buero';
await inRender(async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  job.title = 'Pumpe tauschen';
  job.execution_version = 3;
  site.name = 'Lager';
  waits.reset();
  const result = await getWorkHandoverWorkspace(target);
  assert.ok(result.success);
  assert.equal(result.workspace.targetSnapshot.title, job.title);
  assert.equal(result.workspace.targetSnapshot.siteName, site.name);
  assert.equal(result.workspace.executionVersion, job.execution_version);
  const targetRound = waits.rounds.find((round) => round.includes('jobs'));
  assert.ok(
    related.every((name) => targetRound?.includes(name)),
    JSON.stringify(waits.rounds),
  );
});

async function assertHandoverFailure(error: string, input: WorkHandoverTarget = target) {
  assert.deepEqual(await getWorkHandoverWorkspace(input), { success: false, error });
}

// If the target fails, a sequential reader never starts the related reads.
async function assertTargetFirst(input: WorkHandoverTarget = target) {
  waits.reset();
  waits.failing.add(input.targetType === 'job' ? 'jobs' : 'projects');
  await assertHandoverFailure('work_handover_target_load_failed', input);
  assert.deepEqual(
    waits.rounds.flat().filter((name) => related.includes(name)),
    [],
  );
  waits.reset();
}
await inRender(() => assertTargetFirst());
await withReadRequest(new Request('https://example.test/'), async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  await assertTargetFirst();
});

await inRender(async () => {
  waits.failing.add('client_sites');
  assert.deepEqual(await getJobByNumber(jobNumber), { success: false, error: 'load_failed' });
  await assertTargetFirst();
  assert.ok((await getJobByNumber(jobNumber)).success);
  await assertTargetFirst({ targetType: 'project', targetId: jobId });
  await assertTargetFirst({ targetType: 'job', targetId: foreignId });

  // Even a holder in both organizations cannot carry the first organization's proof across.
  const employee = world.tables.employee_records?.[0];
  assert.ok(employee);
  world.tables.organization_members?.push({ ...member, organization_id: ORGANIZATION_B });
  world.tables.employee_records?.push({ ...employee, id: id(2, 2), organization_id: ORGANIZATION_B });
  signInAs(world, 'buero', ORGANIZATION_B);
  await assertTargetFirst();
  signInAs(world, 'buero');
  job.project_id = id(8, 1);
  assert.ok((await getJobByNumber(jobNumber)).success);
  await assertTargetFirst();
  job.project_id = null;
});

// A holder still needs an office role, and an assignment never establishes office access.
world.tables.organization_responsibility_configurations = [
  {
    ...org,
    id: 'review',
    responsibility: 'work_handover_review',
    mode: 'selected',
    effective_from: now,
    created_at: now,
  },
];
await inRender(async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  waits.reset();
  await assertHandoverFailure('work_handover_not_authorized');
  assert.deepEqual(
    waits.rounds.flat().filter((name) => name === 'jobs' || related.includes(name)),
    [],
  );
  world.tables.organization_responsibility_assignments = [
    { ...org, id: 'holder', configuration_id: 'review', employee_record_id: id(2, 1), source: 'direct' },
  ];
  signInAs(world, 'employee');
  member.role = 'employee';
  await assertTargetFirst();
});
for (const assigned of [false, true]) {
  await inRender(async () => {
    signInAs(world, 'employee');
    member.role = 'employee';
    if (assigned) job.detail_team = [{ ...onJob, id: id(9, 1), user_id: CALLER_ID }];
    const detail = await getJobByNumber(jobNumber);
    if (assigned) assert.ok(detail.success);
    else assert.deepEqual(detail, notAuthorized);
    signInAs(world, 'admin');
    member.role = 'admin';
    await assertTargetFirst();
  });
}

// A source can reject before the party lookup. Its failure only wins if the target succeeds.
await inRender(async () => {
  assert.ok((await getJobByNumber(jobNumber)).success);
  waits.reset();
  waits.failing.add('work_artifacts');
  await assertHandoverFailure('work_handover_sources_load_failed');
  waits.failing.add('client_sites');
  await assertHandoverFailure('work_handover_target_load_failed');
  world.tables.jobs = [];
  await assertHandoverFailure('work_handover_target_not_found');
});
