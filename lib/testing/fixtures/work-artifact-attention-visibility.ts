// The real work-artifact attention derivation over the in-memory database: a
// field worker's list of due defects leaves out a coworker's internal draft,
// as the Arbeitsnachweis detail readers do, and keeps the caller's own draft
// and a coworker's customer-facing one. A manager sees every due defect of the
// own organization, and another organization's defect reaches nobody. A worker on
// more jobs than one answer holds keeps the tasks of every project they work on.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import type { ActionContext } from '@/lib/org/action-context';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, installActionWorld } from './action-boundary-world';
import { installRequestWaits } from './request-waits';

const coworkerId = '30000000-0000-4000-8000-000000000021';
const sharedJobId = '8c000000-0000-4000-8000-000000000001';
const foreignJobId = '8c000000-0000-4000-8000-000000000002';
const coworkerInternalDraft = '8c000000-0000-4000-8000-000000000011';
const ownInternalDraft = '8c000000-0000-4000-8000-000000000012';
const coworkerCustomerDraft = '8c000000-0000-4000-8000-000000000013';
const voidedDraft = '8c000000-0000-4000-8000-000000000016';
const foreignDraft = '8c000000-0000-4000-8000-000000000014';

type DraftSeed = {
  artifactId: string;
  organizationId: string;
  jobId: string;
  author: string;
  visibility: 'internal_only' | 'customer_facing';
};
const drafts: DraftSeed[] = [
  {
    artifactId: coworkerInternalDraft,
    organizationId: ORGANIZATION_A,
    jobId: sharedJobId,
    author: coworkerId,
    visibility: 'internal_only',
  },
  {
    artifactId: ownInternalDraft,
    organizationId: ORGANIZATION_A,
    jobId: sharedJobId,
    author: CALLER_ID,
    visibility: 'internal_only',
  },
  {
    artifactId: coworkerCustomerDraft,
    organizationId: ORGANIZATION_A,
    jobId: sharedJobId,
    author: coworkerId,
    visibility: 'customer_facing',
  },
  {
    artifactId: voidedDraft,
    organizationId: ORGANIZATION_A,
    jobId: sharedJobId,
    author: coworkerId,
    visibility: 'internal_only',
  },
  {
    artifactId: foreignDraft,
    organizationId: ORGANIZATION_B,
    jobId: foreignJobId,
    author: CALLER_ID,
    visibility: 'internal_only',
  },
];
// Each draft's revision id ends like its artifact id, with a different prefix.
const revisionOf = (artifactId: string) => artifactId.replace('8c000000', '8d000000');

const world = installActionWorld({
  jobs: [
    {
      id: sharedJobId,
      organization_id: ORGANIZATION_A,
      project_id: null,
      title: 'Heizung',
      description: null,
      job_number: 'A-1',
    },
    {
      id: foreignJobId,
      organization_id: ORGANIZATION_B,
      project_id: null,
      title: 'Fremd',
      description: null,
      job_number: 'B-1',
    },
  ],
  job_assignments: [
    { organization_id: ORGANIZATION_A, job_id: sharedJobId, user_id: CALLER_ID },
    { organization_id: ORGANIZATION_A, job_id: sharedJobId, user_id: coworkerId },
    { organization_id: ORGANIZATION_B, job_id: foreignJobId, user_id: CALLER_ID },
  ],
  employee_records: [],
  work_artifacts: drafts.map((draft) => ({
    id: draft.artifactId,
    organization_id: draft.organizationId,
    job_id: draft.jobId,
    project_id: null,
    status: draft.artifactId === voidedDraft ? 'voided' : 'draft',
    voided_as_draft: draft.artifactId === voidedDraft,
    kind: 'defect',
    current_revision_id: revisionOf(draft.artifactId),
    version: 1,
    updated_at: '2026-10-20T08:00:00.000Z',
  })),
  work_artifact_revisions: drafts.map((draft) => ({
    id: revisionOf(draft.artifactId),
    organization_id: draft.organizationId,
    artifact_id: draft.artifactId,
    title: 'Mangel',
    kind: 'defect',
    revision_number: 1,
    visibility: draft.visibility,
    created_by: draft.author,
  })),
});
// No one holds the approval responsibility; the due-defect tasks do not depend on it.
let responsibilitiesReadable = true;
mock.module('@/lib/responsibilities/server', () => ({
  loadResponsibilityRuntimeState: async () =>
    responsibilitiesReadable ? { recordByUser: new Map(), roleByUser: new Map() } : null,
  effectiveResponsibilityIn: () => ({ holders: [] }),
  findEffectiveResponsibilityHolder: () => null,
}));
const waits = await installRequestWaits(world);
const { deriveWorkArtifactTasks } = await import('@/lib/attention/work-tasks');

// Somebody named the caller, so whether they hold an approval has to be read.
const approvals = {
  time_entries_wait: false,
  time_corrections_wait: false,
  vacations_wait: false,
  handover_jobs: [],
  handover_projects: [],
  handover_candidates: [],
};

type Waiting = Parameters<typeof deriveWorkArtifactTasks>[1]['artifacts'];

function derive(
  role: ActionContext['role'],
  waiting: Waiting = [],
  due: ReadonlyArray<Pick<DraftSeed, 'artifactId'>> = drafts,
) {
  return deriveWorkArtifactTasks(
    { userId: CALLER_ID, orgId: ORGANIZATION_A, role, isManagerOrAbove: role !== 'employee' },
    {
      own_record_id: null,
      artifacts: waiting,
      approvals,
      // Another organization's defect among them reaches nobody either.
      due_defects: due.map((draft) => ({
        revision_id: revisionOf(draft.artifactId),
        due_date: '2026-01-05',
        severity: 'high',
        state: 'open',
        responsible_employee_record_id: null,
      })),
    },
  );
}

async function dueDefectArtifacts(role: ActionContext['role']): Promise<string[]> {
  const result = await derive(role);
  assert.equal(result.failed, false, `${role}: the derivation failed`);
  return result.tasks
    .filter((task) => task.sourceType === 'work_defect_due')
    .map((task) => task.sourceId)
    .toSorted();
}

assert.deepEqual(
  await dueDefectArtifacts('employee'),
  [ownInternalDraft, coworkerCustomerDraft].toSorted(),
  "a field worker's due defects include a coworker's internal draft",
);
for (const role of ['admin', 'buero'] as const) {
  assert.deepEqual(
    await dueDefectArtifacts(role),
    [coworkerInternalDraft, ownInternalDraft, coworkerCustomerDraft].toSorted(),
    `${role}: a manager misses a due defect of the own organization`,
  );
}

// The first sets name the organization's waiting artifacts. The office works on all of them, a field
// worker only on those their own session returns: here the database refuses them the first.
const waitingArtifact = (id: string, revisionId: string): Waiting[number] => ({
  id,
  job_id: sharedJobId,
  project_id: null,
  status: 'correction_requested',
  kind: 'defect',
  current_revision_id: revisionId,
  version: 1,
});
const refusedArtifact = '8c000000-0000-4000-8000-000000000015';
const waiting = [
  waitingArtifact(refusedArtifact, revisionOf(ownInternalDraft)),
  waitingArtifact(ownInternalDraft, revisionOf(ownInternalDraft)),
];
for (const [role, expected] of [
  ['employee', [ownInternalDraft]],
  ['buero', [refusedArtifact, ownInternalDraft]],
] as const) {
  const { tasks } = await derive(role, waiting, []);
  assert.deepEqual(
    tasks.filter((task) => task.sourceType === 'work_artifact_correction').map((task) => task.sourceId),
    expected,
    `${role}: wrong waiting artifacts`,
  );
}

// A failed read of the responsibilities is a failure, never an empty list.
responsibilitiesReadable = false;
for (const role of ['admin', 'employee'] as const) {
  assert.deepEqual(
    await derive(
      role,
      [{ ...waitingArtifact(ownInternalDraft, revisionOf(ownInternalDraft)), status: 'submitted' }],
      [],
    ),
    { tasks: [], failed: true, missingSets: ['work_artifact_review'] },
    `${role}: a failed read looks like no task`,
  );
}
responsibilitiesReadable = true;

// Project-level defects: an employee sees those of a project they have a job in. The database answers their
// assignments in pages, so the project whose only assignment lies behind the first page keeps its defect.
const [crowdedProject, laterProject, otherProject] = [1, 2, 3].map(
  (index) => `8e000000-0000-4000-8000-00000000000${index}`,
);
const projectDraft = (projectId = '') => projectId.replace('8e000000', '8f000000');
const projectDrafts = [crowdedProject, laterProject, otherProject].map(projectDraft);
const assignedTo = (projectId: string | undefined, userId = CALLER_ID) => ({
  organization_id: ORGANIZATION_A,
  job_id: crypto.randomUUID(),
  user_id: userId,
  jobs: [{ project_id: projectId, organization_id: ORGANIZATION_A }],
});
world.tables = {
  projects: [crowdedProject, laterProject, otherProject].map((id) => ({
    id,
    organization_id: ORGANIZATION_A,
    name: 'Neubau',
    description: null,
    project_number: 'P-1',
  })),
  work_artifacts: projectDrafts.map((id, index) => ({
    id,
    organization_id: ORGANIZATION_A,
    job_id: null,
    project_id: [crowdedProject, laterProject, otherProject][index],
    status: 'draft',
    kind: 'defect',
    current_revision_id: revisionOf(id),
    version: 1,
  })),
  work_artifact_revisions: projectDrafts.map((id) => ({
    id: revisionOf(id),
    organization_id: ORGANIZATION_A,
    artifact_id: id,
    title: 'Mangel',
    kind: 'defect',
    revision_number: 1,
    visibility: 'customer_facing',
    created_by: coworkerId,
  })),
};
async function projectDefects(assignments: ReturnType<typeof assignedTo>[], failing: string[] = []) {
  world.tables.job_assignments = assignments;
  waits.reset();
  for (const name of failing) waits.failing.add(name);
  const { tasks, failed } = await derive(
    'employee',
    [],
    projectDrafts.map((artifactId) => ({ artifactId })),
  );
  const reads = waits.rounds.flat().filter((name) => name === 'job_assignments').length;
  return { found: tasks.map((task) => task.sourceId).toSorted(), failed, reads };
}
const inBothProjects = projectDrafts.slice(0, 2);
const crowdedAssignments = [
  ...Array.from({ length: ROW_PAGE_SIZE + 1 }, () => assignedTo(crowdedProject)),
  assignedTo(laterProject),
  assignedTo(otherProject, coworkerId),
];
assert.deepEqual(
  await projectDefects(crowdedAssignments),
  { found: inBothProjects, failed: false, reads: 2 },
  'a project behind the first page of assignments loses its task',
);
assert.deepEqual(
  await projectDefects([assignedTo(crowdedProject), assignedTo(laterProject)]),
  { found: inBothProjects, failed: false, reads: 1 },
  'assignments that fit one answer cost more than one request',
);
assert.deepEqual(
  await projectDefects(crowdedAssignments, ['job_assignments#2']),
  { found: [], failed: true, reads: 2 },
  'a failed later page of assignments looks like fewer tasks',
);
