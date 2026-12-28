// Who may review whose Arbeitsnachweis, over the in-memory database: the
// detail read names it per Arbeitsnachweis (`canReview`), the real review
// action answers the same for the same member, and `Aufgaben` lists the review
// for the same members. Without a named holder an Admin
// reviews everyone else and a Büro member only field workers; a named holder
// reviews everyone else; the work's „Projektleitung“ reviews its Regie- und
// Änderungsnachweise. Nobody reviews their own revision, the revision of an
// author who left, or another organization's. While no holder may review one,
// `Aufgaben` lists it for the Admin, who still may not review it.
import assert from 'node:assert/strict';
import type { OrgRole } from '@/lib/roles';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { embedWorkAccess } from './work-artifact-embeds';
import { databaseSnapshot } from './workforce-boundary-support';

const projectId = '8d000000-0000-4000-8000-000000000001';
const jobId = '8d000000-0000-4000-8000-000000000002';
const artifactId = '8d000000-0000-4000-8000-000000000003';
const revisionId = '8d000000-0000-4000-8000-000000000004';
const authorId = '8d000000-0000-4000-8000-000000000005';
const foreignJobId = '8d000000-0000-4000-8000-000000000006';
const foreignArtifactId = '8d000000-0000-4000-8000-000000000007';
const foreignRevisionId = '8d000000-0000-4000-8000-000000000008';
const configurationId = '8d000000-0000-4000-8000-000000000009';
const callerRecordId = '8d000000-0000-4000-8000-00000000000a';
const authorRecordId = '8d000000-0000-4000-8000-00000000000b';
const colleagueId = '8d000000-0000-4000-8000-00000000000c';
const colleagueRecordId = '8d000000-0000-4000-8000-00000000000d';
const plannedExit = '2099-12-31';

/** The action's own refusal, or `database` where only the database function refuses. */
type Refusal =
  | 'work_artifact_not_found'
  | 'not_responsible'
  | 'self_approval_not_allowed'
  | 'work_artifact_author_not_active'
  | 'database';

type ReviewCase = {
  /** Who asks, about whose Arbeitsnachweis. */
  name: string;
  caller: OrgRole;
  /** `self` for the caller's own revision, `left` for an author whose membership ended. */
  author: OrgRole | 'self' | 'left';
  /** The person the organization named for the approval; none by default. */
  namedHolder?: 'caller' | 'author';
  kind?: 'work_report' | 'change_work';
  status?: 'draft' | 'submitted' | 'approved';
  /** The caller is assigned to the job; the office needs no assignment. */
  assigned?: boolean;
  leadsWork?: boolean;
  /** Who leaves: the caller, or the Büro colleague the caller substitutes. */
  leaving?: 'caller' | 'delegator';
  /** The leaver's exit date; in years when left out. */
  exitDate?: string;
  /** The default is a stored list, written after the exit was planned, with the leaver in it. */
  storedDefault?: boolean;
  /** A third person who holds the approval: as another Admin, or as the named holder in one of these states. */
  colleague?: 'admin' | 'named' | 'named, left' | 'named, suspended' | 'named field' | 'named field on job';
  /** Null when the caller may review it. */
  refusal: Refusal | null;
  /** `Aufgaben` lists it although the caller may not review it: no holder may. */
  listedForAdmin?: true;
};

const own = 'self_approval_not_allowed';
const cases: ReviewCase[] = [
  { name: 'Admin, office author', caller: 'admin', author: 'buero', refusal: null },
  { name: 'Admin, field author', caller: 'admin', author: 'employee', refusal: null },
  { name: 'only Admin, own work', caller: 'admin', author: 'self', refusal: own, listedForAdmin: true },
  {
    name: 'Admin beside another, own work',
    caller: 'admin',
    author: 'self',
    colleague: 'admin',
    refusal: own,
  },
  {
    name: 'only Admin who leads the work, own Regienachweis',
    caller: 'admin',
    author: 'self',
    kind: 'change_work',
    leadsWork: true,
    refusal: own,
    listedForAdmin: true,
  },
  {
    name: 'Admin, author who left',
    caller: 'admin',
    author: 'left',
    refusal: 'work_artifact_author_not_active',
    listedForAdmin: true,
  },
  {
    name: 'Büro as Projektleitung, Regienachweis of an author who left',
    caller: 'buero',
    author: 'left',
    kind: 'change_work',
    leadsWork: true,
    refusal: 'work_artifact_author_not_active',
  },
  { name: 'Büro by default, office author', caller: 'buero', author: 'buero', refusal: 'not_responsible' },
  { name: 'Büro by default, Admin author', caller: 'buero', author: 'admin', refusal: 'not_responsible' },
  { name: 'Büro by default, field author', caller: 'buero', author: 'employee', refusal: null },
  { name: 'Büro by default, own work', caller: 'buero', author: 'self', refusal: own },
  {
    name: 'named Büro holder, office author',
    caller: 'buero',
    author: 'buero',
    namedHolder: 'caller',
    refusal: null,
  },
  {
    name: 'named Büro holder, own work',
    caller: 'buero',
    author: 'self',
    namedHolder: 'caller',
    refusal: own,
  },
  {
    name: 'named field holder on the job, office author',
    caller: 'employee',
    author: 'buero',
    namedHolder: 'caller',
    assigned: true,
    refusal: null,
  },
  {
    name: 'Admin, own work of the only named holder',
    caller: 'admin',
    author: 'employee',
    namedHolder: 'author',
    refusal: 'not_responsible',
    listedForAdmin: true,
  },
  {
    name: 'Büro, own work of the only named holder',
    caller: 'buero',
    author: 'employee',
    namedHolder: 'author',
    refusal: 'not_responsible',
  },
  {
    name: 'Admin beside a named holder',
    caller: 'admin',
    author: 'employee',
    colleague: 'named',
    refusal: 'not_responsible',
  },
  {
    name: 'Admin, named field holder assigned to the job',
    caller: 'admin',
    author: 'buero',
    colleague: 'named field on job',
    refusal: 'not_responsible',
  },
  {
    name: 'Admin, named field holder cannot open the job',
    caller: 'admin',
    author: 'buero',
    colleague: 'named field',
    refusal: 'not_responsible',
    listedForAdmin: true,
  },
  {
    name: 'Admin, named holder who left',
    caller: 'admin',
    author: 'employee',
    colleague: 'named, left',
    refusal: 'not_responsible',
    listedForAdmin: true,
  },
  {
    name: 'Admin, named holder without access',
    caller: 'admin',
    author: 'employee',
    colleague: 'named, suspended',
    refusal: 'not_responsible',
    listedForAdmin: true,
  },
  {
    name: 'field worker on the job, coworker',
    caller: 'employee',
    author: 'employee',
    assigned: true,
    refusal: 'not_responsible',
  },
  {
    name: 'Projektleitung, Regienachweis of an office author',
    caller: 'employee',
    author: 'buero',
    kind: 'change_work',
    leadsWork: true,
    refusal: null,
  },
  {
    name: 'Projektleitung on the job, own Regienachweis',
    caller: 'employee',
    author: 'self',
    kind: 'change_work',
    leadsWork: true,
    assigned: true,
    refusal: own,
  },
  {
    name: 'Projektleitung, Arbeitsbericht',
    caller: 'employee',
    author: 'employee',
    leadsWork: true,
    refusal: 'not_responsible',
  },
  {
    name: 'Büro as Projektleitung, Regienachweis of an office author',
    caller: 'buero',
    author: 'buero',
    kind: 'change_work',
    leadsWork: true,
    refusal: null,
  },
  {
    name: 'named holder who only leads the work, Arbeitsbericht',
    caller: 'employee',
    author: 'employee',
    namedHolder: 'caller',
    leadsWork: true,
    refusal: 'not_responsible',
  },
  // A planned exit takes the approval from nobody before its date (supabase/tests/work_artifact_approver_exit.sql).
  {
    name: 'Büro with a planned exit, field author',
    caller: 'buero',
    author: 'employee',
    leaving: 'caller',
    refusal: null,
  },
  {
    name: 'field worker as substitute of a Büro colleague with a planned exit',
    caller: 'employee',
    author: 'employee',
    assigned: true,
    leaving: 'delegator',
    refusal: null,
  },
  {
    name: 'Büro with a planned exit on the stored default',
    caller: 'buero',
    author: 'employee',
    leaving: 'caller',
    storedDefault: true,
    refusal: null,
  },
  {
    name: 'field worker as substitute of a colleague with a planned exit on the stored default',
    caller: 'employee',
    author: 'employee',
    assigned: true,
    leaving: 'delegator',
    storedDefault: true,
    refusal: null,
  },
  {
    name: 'Büro whose exit date has passed on the stored default',
    caller: 'buero',
    author: 'employee',
    leaving: 'caller',
    exitDate: '2026-01-01',
    storedDefault: true,
    refusal: 'not_responsible',
  },
  {
    name: 'field worker as substitute of a colleague who left, on the stored default',
    caller: 'employee',
    author: 'employee',
    assigned: true,
    leaving: 'delegator',
    exitDate: '2026-01-01',
    storedDefault: true,
    refusal: 'not_responsible',
  },
  { name: 'Admin, draft', caller: 'admin', author: 'employee', status: 'draft', refusal: 'database' },
  { name: 'Admin, approved', caller: 'admin', author: 'employee', status: 'approved', refusal: 'database' },
];

const world = installActionWorld({
  projects: [{ id: projectId, organization_id: ORGANIZATION_A, name: 'Neubau' }],
  jobs: [
    {
      id: jobId,
      organization_id: ORGANIZATION_A,
      project_id: projectId,
      job_number: 'P-1-1',
      title: 'Heizung',
      project: { project_number: 'P-1' },
    },
    { id: foreignJobId, organization_id: ORGANIZATION_B, project_id: null },
  ],
  work_artifact_actions: [],
  work_artifact_measurement_lines: [],
  work_artifact_defect_details: [],
  work_artifact_change_details: [],
  work_artifact_revision_documents: [],
  work_artifact_revision_sources: [],
  profiles: [],
});
let current: ReviewCase | null = null;
world.rpc = ({ name }) => {
  if (name === 'read_work_lead_scope')
    return {
      data: current?.leadsWork
        ? { projectIds: [projectId], jobIds: [jobId] }
        : { projectIds: [], jobIds: [] },
      error: null,
    };
  if (name === 'get_artifact_extra_state') return { data: null, error: null };
  if (name === 'record_work_artifact_action')
    return current?.refusal === 'database'
      ? { data: null, error: { code: 'P0001', message: 'work_artifact_not_authorized' } }
      : { data: { version: 2, status: 'approved' }, error: null };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

/** An Arbeitsnachweis with one revision. */
function artifactRows(ids: { artifact: string; revision: string; job: string; organization: string }) {
  return (
    author: string,
    kind: 'work_report' | 'change_work',
    status: NonNullable<ReviewCase['status']>,
  ) => ({
    artifact: {
      id: ids.artifact,
      organization_id: ids.organization,
      job_id: ids.job,
      project_id: null,
      current_revision_id: ids.revision,
      created_by: author,
      kind,
      status,
      version: 1,
    },
    revision: {
      id: ids.revision,
      organization_id: ids.organization,
      artifact_id: ids.artifact,
      created_by: author,
      kind,
      revision_number: 1,
      title: 'Nachweis',
      visibility: 'customer_facing',
    },
  });
}
const ownRows = artifactRows({
  artifact: artifactId,
  revision: revisionId,
  job: jobId,
  organization: ORGANIZATION_A,
});
const foreignRows = artifactRows({
  artifact: foreignArtifactId,
  revision: foreignRevisionId,
  job: foreignJobId,
  organization: ORGANIZATION_B,
});

/** Who holds the approval: the default, the named person, or the caller for a leaving colleague. */
function responsibilityRows({ namedHolder, leaving, storedDefault, colleague }: ReviewCase) {
  const inA = { organization_id: ORGANIZATION_A };
  const holder = storedDefault ? leaving : (namedHolder ?? (colleague?.startsWith('named') && 'colleague'));
  const holderId = holder
    ? {
        caller: callerRecordId,
        author: authorRecordId,
        delegator: colleagueRecordId,
        colleague: colleagueRecordId,
      }[holder]
    : null;
  return {
    organization_responsibility_delegations:
      leaving === 'delegator'
        ? [
            {
              ...inA,
              id: 'delegation',
              responsibility: 'work_artifact_approval',
              delegator_employee_record_id: colleagueRecordId,
              substitute_employee_record_id: callerRecordId,
              valid_from: '2026-01-01',
              valid_until: '2099-12-31',
              revoked_from: null,
              revoked_at: null,
            },
          ]
        : [],
    organization_responsibility_configurations: holderId
      ? [
          {
            ...inA,
            id: configurationId,
            responsibility: 'work_artifact_approval',
            mode: storedDefault ? 'role_default' : 'selected',
            effective_from: '2026-01-01T00:00:00Z',
            created_at: '2026-01-01T00:00:00Z',
          },
        ]
      : [],
    organization_responsibility_assignments: holderId
      ? [
          {
            ...inA,
            id: 'holder',
            configuration_id: configurationId,
            employee_record_id: holderId,
            source: storedDefault ? 'role_default' : 'direct',
            role_snapshot: storedDefault ? 'buero' : null,
          },
        ]
      : [],
  };
}

/** The third person of a case: the Büro colleague the caller substitutes, or another holder. */
function colleagueRows({ leaving, exitDate = plannedExit, colleague }: ReviewCase) {
  if (leaving !== 'delegator' && !colleague) return { members: [], records: [] };
  const inA = { organization_id: ORGANIZATION_A };
  return {
    members: [
      {
        ...inA,
        id: 'member-colleague',
        user_id: colleagueId,
        role: colleague?.startsWith('named field') ? 'employee' : colleague === 'admin' ? 'admin' : 'buero',
      },
    ],
    records: [
      {
        ...inA,
        id: colleagueRecordId,
        user_id: colleagueId,
        first_name: 'Maria',
        last_name: 'Beispiel',
        exit_date: colleague === 'named, left' ? '2026-01-31' : leaving ? exitDate : null,
        personnel_access_lifecycles:
          colleague === 'named, suspended'
            ? [{ state: 'suspended', scheduled_state: null, scheduled_for: null }]
            : [],
        personnel_onboarding_requirements: [],
      },
    ],
  };
}

/** The database of one case; organization B holds a submitted Arbeitsnachweis of the same author. */
function seed(reviewCase: ReviewCase): void {
  current = reviewCase;
  const {
    caller,
    author,
    leaving,
    exitDate = plannedExit,
    kind = 'work_report',
    status = 'submitted',
  } = reviewCase;
  const createdBy = author === 'self' ? CALLER_ID : authorId;
  const artifacts = [ownRows(createdBy, kind, status), foreignRows(authorId, kind, 'submitted')];
  const inA = { organization_id: ORGANIZATION_A };
  const person = { first_name: 'Erika', last_name: 'Beispiel', exit_date: null };
  const access = { personnel_access_lifecycles: [], personnel_onboarding_requirements: [] };
  const colleague = colleagueRows(reviewCase);
  Object.assign(world.tables, {
    job_assignments:
      reviewCase.assigned || reviewCase.colleague === 'named field on job'
        ? [
            {
              ...inA,
              id: 'assignment',
              job_id: jobId,
              user_id: reviewCase.assigned ? CALLER_ID : colleagueId,
              jobs: { ...inA, id: jobId, project_id: projectId },
            },
          ]
        : [],
    work_artifacts: artifacts.map((rows) => rows.artifact),
    work_artifact_revisions: artifacts.map((rows) => rows.revision),
    organization_members: [
      { ...inA, id: 'member-caller', user_id: CALLER_ID, role: caller },
      ...(author === 'left' || author === 'self'
        ? []
        : [{ ...inA, id: 'member-author', user_id: authorId, role: author }]),
      ...colleague.members,
    ],
    employee_records: [
      {
        ...inA,
        ...person,
        ...access,
        id: callerRecordId,
        user_id: CALLER_ID,
        exit_date: leaving === 'caller' ? exitDate : null,
      },
      { ...inA, ...person, ...access, id: authorRecordId, user_id: authorId },
      ...colleague.records,
    ],
    ...responsibilityRows(reviewCase),
  });
  embedWorkAccess(world);
  signInAs(world, caller);
  world.rpcCalls.length = 0;
}

const { getWorkArtifactDetail, recordWorkArtifactAction } = await import('@/lib/work-artifacts/actions');

const { deriveWorkArtifactTasks } = await import('@/lib/attention/work-tasks');

/** Whether the caller's `Aufgaben` list the review of the case's Arbeitsnachweis. */
async function listsReviewTask(
  { caller, author, namedHolder, leaving, ...reviewCase }: ReviewCase,
  onProject = false,
) {
  const { artifact } = ownRows(
    author === 'self' ? CALLER_ID : authorId,
    reviewCase.kind ?? 'work_report',
    reviewCase.status ?? 'submitted',
  );
  // The first sets carry approvals for the office and for a field worker somebody named or made a substitute.
  const mayHold = caller !== 'employee' || namedHolder === 'caller' || leaving === 'delegator';
  const { tasks, failed } = await deriveWorkArtifactTasks(
    { userId: CALLER_ID, orgId: ORGANIZATION_A, role: caller, isManagerOrAbove: caller !== 'employee' },
    {
      own_record_id: callerRecordId,
      due_defects: [],
      artifacts: [onProject ? { ...artifact, job_id: null, project_id: projectId } : artifact],
      approvals: mayHold
        ? {
            time_entries_wait: false,
            time_corrections_wait: false,
            vacations_wait: false,
            handover_jobs: [],
            handover_projects: [],
            handover_candidates: [],
          }
        : null,
    },
  );
  assert.equal(failed, false, `${reviewCase.name}: the derivation failed`);
  return tasks.some((task) => task.sourceType === 'work_artifact_review' && task.sourceId === artifactId);
}

const REVIEW_STEPS = ['internal_approved', 'internal_rejected', 'correction_requested'] as const;
const review = (
  target: { artifactId: string; revisionId: string },
  actionType: (typeof REVIEW_STEPS)[number],
) =>
  recordWorkArtifactAction({
    ...target,
    actionId: crypto.randomUUID(),
    expectedVersion: 1,
    actionType,
    ...(actionType === 'internal_approved' ? {} : { reason: 'Seriennummer fehlt' }),
  });
const recordCalls = () => world.rpcCalls.filter((call) => call.name === 'record_work_artifact_action').length;
const missing = { success: false, error: 'work_artifact_not_found' };

// Without access to the work, every review step stops before the revision or its author matters.
const other = artifactRows({
  artifact: crypto.randomUUID(),
  revision: crypto.randomUUID(),
  job: jobId,
  organization: ORGANIZATION_A,
})(authorId, 'work_report', 'submitted');
seed({
  name: 'unassigned holder',
  caller: 'employee',
  namedHolder: 'caller',
  author: 'buero',
  refusal: 'work_artifact_not_found',
});
world.tables.work_artifacts?.push(other.artifact);
world.tables.work_artifact_revisions?.push(other.revision);
for (const step of REVIEW_STEPS) {
  for (const id of [revisionId, crypto.randomUUID(), foreignRevisionId, other.revision.id])
    assert.deepEqual(await review({ artifactId, revisionId: id }, step), missing, step);
}
world.failingTables.add('work_artifact_revisions');
assert.deepEqual(await review({ artifactId, revisionId }, 'internal_approved'), missing);
world.failingTables.delete('work_artifact_revisions');
assert.equal(recordCalls(), 0, 'a review without work access reached the write');

// Even a reviewer who can open both records must name the revision of the requested one.
world.tables.job_assignments = [{ organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID }];
embedWorkAccess(world);
assert.deepEqual(await review({ artifactId, revisionId: other.revision.id }, 'internal_approved'), missing);
assert.equal(recordCalls(), 0, 'a mismatched review reached the write');

// An assignment still leaves a coworker's internal draft private.
other.artifact.status = 'draft';
other.revision.visibility = 'internal_only';
assert.deepEqual(
  await review({ artifactId: other.artifact.id, revisionId: other.revision.id }, 'internal_approved'),
  missing,
);
assert.equal(recordCalls(), 0, 'a hidden draft reached the write');

for (const reviewCase of cases) {
  const { name, refusal } = reviewCase;
  seed(reviewCase);
  const before = databaseSnapshot(world);
  const read = await getWorkArtifactDetail(artifactId);
  assert.ok(read.success, `${name}: ${JSON.stringify(read)}`);
  assert.equal(read.artifact.canReview, refusal === null, `${name}: what the detail offers`);
  const fieldHolder = reviewCase.colleague?.startsWith('named field');
  if (reviewCase.caller !== 'employee' && !fieldHolder) world.failingTables.add('job_assignments');
  assert.equal(
    await listsReviewTask(reviewCase),
    refusal === null || reviewCase.listedForAdmin === true,
    `${name}: what Aufgaben lists`,
  );
  world.failingTables.delete('job_assignments');
  if (fieldHolder) {
    assert.equal(
      await listsReviewTask(reviewCase, true),
      reviewCase.listedForAdmin === true,
      `${name}: project review`,
    );
  }
  for (const step of REVIEW_STEPS) {
    const result = await review({ artifactId, revisionId }, step);
    assert.equal(result.success, refusal === null, `${name}: ${step}`);
    if (refusal && refusal !== 'database')
      assert.deepEqual(result, { success: false, error: refusal }, `${name}: ${step}`);
  }
  if (refusal && refusal !== 'database') assert.equal(recordCalls(), 0, `${name}: a refused review was sent`);

  // Organization B's Arbeitsnachweis is missing for each of them: read, reviewed, or its revision
  // named beside an Arbeitsnachweis of their own organization.
  world.rpcCalls.length = 0;
  assert.deepEqual(await getWorkArtifactDetail(foreignArtifactId), missing, name);
  for (const target of [
    { artifactId: foreignArtifactId, revisionId: foreignRevisionId },
    { artifactId, revisionId: foreignRevisionId },
  ])
    assert.deepEqual(await review(target, 'internal_approved'), missing, name);
  assert.equal(recordCalls(), 0, `${name}: a foreign review was sent`);
  assert.equal(databaseSnapshot(world), before, `${name}: a refused call wrote`);
}

// A permission that cannot be read is a failed read, never „may not review“.
seed({ name: 'failed permission read', caller: 'buero', author: 'employee', refusal: null });
for (const table of ['work_artifacts', 'work_artifact_revisions']) {
  world.failingTables.add(table);
  assert.deepEqual(
    await review({ artifactId, revisionId }, 'internal_approved'),
    { success: false, error: 'load_failed' },
    table,
  );
  world.failingTables.delete(table);
}
assert.equal(recordCalls(), 0, 'a failed read reached the write');
for (const table of ['organization_members', 'organization_responsibility_configurations']) {
  world.failingTables.add(table);
  assert.deepEqual(
    await getWorkArtifactDetail(artifactId),
    { success: false, error: 'work_artifact_load_failed' },
    table,
  );
  world.failingTables.delete(table);
}
