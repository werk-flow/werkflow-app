// The office's job page after a save. Count caller-scoped reads as well as admin reads.
// A GET scope gives the page readers the request lifetime React supplies in a server render.
import { mock, setSystemTime } from 'bun:test';
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, signInAs, listProfileReferencesInWorld } from './action-boundary-world';
import { field, installPageWorld, shownElement } from './page-render';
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
const world = await installPageWorld({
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
      executionState: 'not_started',
      executionVersion: 0,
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
const waits = await installRequestWaits(world);
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
mock.module('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => createSupabaseAdminClient(),
}));
const { withReadRequest } = await import('@/lib/data/read-request-cache');
const { default: Page } = await import('@/app/(app)/auftraege/[jobNumber]/page');
const { getJobMaterialLines } = await import('@/lib/inventory/actions');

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
  waits.reset();
  const page = await withReadRequest(new Request('https://example.test/'), () =>
    shownElement(() => Page({ params: Promise.resolve({ jobNumber }) })),
  );
  assert.equal(field(page.props, 'instructionItems', 'length'), size);
  assert.equal(field(page.props, 'materialLines', 'length'), size);
  assert.equal(field(page.props, 'job', 'scheduledVisitCount'), visits);
  assert.equal(field(page.props, 'lifecycleSnapshot', 'readinessLoadFailed'), false);
  assert.ok(field(page.props, 'handoverWorkspace'));
  const calls = waits.rounds.flat();
  assert.equal(
    calls.filter((name) => name === 'job_material_lines').length,
    1,
    'readiness and the material section share their lines',
  );
  assert.ok(waits.rounds.length <= 6 && calls.length <= 38, JSON.stringify(waits.rounds));
}
// A warm office read cannot bypass the assignment check.
await withReadRequest(new Request('https://example.test/'), async () => {
  assert.ok((await getJobMaterialLines(jobId)).success);
  signInAs(world, 'employee');
  assert.deepEqual(await getJobMaterialLines(jobId), { success: false, error: 'not_authorized' });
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
