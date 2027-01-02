// How often saving an Arbeitsnachweis waits for the database, and that fewer
// waits keep its permissions: the real actions over a PostgREST stand-in that
// answers the URLs it is sent (postgrest-rounds.ts). Nothing is written for a
// job or project of another person or organization. The detail after the write
// is authorized anew: a replay can name an Arbeitsnachweis whose current
// revision is meanwhile a coworker's hidden draft, and an assignment can end
// while the save runs. A failed read is a failure, never a refusal.
import { mock, spyOn } from 'bun:test';
import assert from 'node:assert/strict';
import type { SaveWorkArtifactInput } from '@/lib/work-artifacts/types';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { RoundCountingDatabase } from './postgrest-rounds';

const id = (kind: number, index: number) =>
  `9b${kind}00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const [ownJob, coworkerJob, foreignJob, coworkerProjectJob] = [id(1, 1), id(1, 2), id(1, 3), id(1, 4)];
const [ownProject, coworkerProject, foreignProject] = [id(2, 1), id(2, 2), id(2, 3)];
const [hiddenDraft, coworkerReport, foreignReport] = [id(3, 1), id(3, 2), id(3, 3)];
const coworkerProjectReport = id(3, 4);
// Rows no write produces: work of another organization, and a current revision that is gone.
const [strayJobReport, strayProjectReport, brokenDraft] = [id(3, 5), id(3, 6), id(3, 7)];
const secondOwnJob = id(1, 5);
const coworkerId = id(4, 1);
const newArtifact = id(5, 1);
const newRevision = id(5, 2);
const now = '2026-10-01T08:00:00.000Z';
const inA = { organization_id: ORGANIZATION_A };

type Row = Record<string, unknown>;
const revisionOf = (artifactId: string) => artifactId.replace('9b3', '9b6');
const report = (artifactId: string, changes: Row = {}): Row => ({
  id: artifactId,
  ...inA,
  job_id: ownJob,
  project_id: null,
  kind: 'work_report',
  status: 'submitted',
  version: 1,
  current_revision_id: revisionOf(artifactId),
  created_by: coworkerId,
  created_at: now,
  updated_at: now,
  ...changes,
});
const revision = (artifactId: string, changes: Row = {}): Row => ({
  id: revisionOf(artifactId),
  ...inA,
  artifact_id: artifactId,
  revision_number: 1,
  title: 'Arbeitsbericht',
  visibility: 'customer_facing',
  corrects_revision_id: null,
  created_by: coworkerId,
  created_at: now,
  ...changes,
});
const seed = (): Record<string, Row[]> => ({
  projects: [
    { id: ownProject, ...inA },
    { id: coworkerProject, ...inA },
    { id: foreignProject, organization_id: ORGANIZATION_B },
  ],
  jobs: [
    { id: ownJob, ...inA, project_id: ownProject },
    { id: secondOwnJob, ...inA, project_id: ownProject },
    { id: coworkerJob, ...inA, project_id: null },
    { id: coworkerProjectJob, ...inA, project_id: coworkerProject },
    { id: foreignJob, organization_id: ORGANIZATION_B, project_id: foreignProject },
  ],
  job_assignments: [
    { id: id(7, 1), ...inA, job_id: ownJob, user_id: CALLER_ID },
    { id: id(7, 7), ...inA, job_id: secondOwnJob, user_id: CALLER_ID },
    { id: id(7, 3), ...inA, job_id: ownJob, user_id: coworkerId },
    { id: id(7, 4), ...inA, job_id: coworkerJob, user_id: coworkerId },
    { id: id(7, 2), ...inA, job_id: coworkerProjectJob, user_id: coworkerId },
    // The caller works for both organizations; this assignment counts only in the other one.
    { id: id(7, 5), organization_id: ORGANIZATION_B, job_id: foreignJob, user_id: CALLER_ID },
    // Named for the wrong organization, so it admits nobody.
    { id: id(7, 6), organization_id: ORGANIZATION_B, job_id: coworkerJob, user_id: CALLER_ID },
  ],
  work_artifacts: [
    report(hiddenDraft, { status: 'draft' }),
    report(coworkerReport, { job_id: coworkerJob }),
    report(foreignReport, { job_id: foreignJob, organization_id: ORGANIZATION_B }),
    report(coworkerProjectReport, { job_id: null, project_id: coworkerProject }),
    report(strayJobReport, { job_id: foreignJob }),
    report(strayProjectReport, { job_id: null, project_id: foreignProject }),
    report(brokenDraft, { status: 'draft' }),
  ],
  work_artifact_revisions: [
    revision(hiddenDraft, { visibility: 'internal_only' }),
    revision(coworkerReport),
    revision(foreignReport, { organization_id: ORGANIZATION_B }),
  ],
  work_artifact_actions: [],
  work_artifact_measurement_lines: [],
  work_artifact_defect_details: [],
  work_artifact_change_details: [],
  work_artifact_revision_documents: [],
  work_artifact_revision_sources: [],
});

const world = installActionWorld({});
let current = seed();
let writes = 0;
let leads = false;
/** What another person changes right after the write, before the detail is read. */
let afterWrite = () => {};
/** The revisions the database already holds, by id: a save that names one is a replay. */
const replayOf = (revisionId: unknown) =>
  current.work_artifact_revisions?.find((row) => row.id === revisionId);
const database = new RoundCountingDatabase(current, (name, args) => {
  if (name === 'read_work_lead_scope')
    return { data: { projectIds: [], jobIds: leads ? [ownJob, coworkerJob] : [] } };
  if (name === 'get_artifact_extra_state') return { data: null };
  assert.equal(name, 'create_work_artifact_revision');
  assert.deepEqual([args.p_organization_id, args.p_actor_id], [ORGANIZATION_A, CALLER_ID]);
  // As the database function decides: a replay changes nothing, a coworker's hidden draft refuses.
  const replay = replayOf(args.p_revision_id);
  const existing = current.work_artifacts?.find((row) => row.id === args.p_artifact_id);
  if (replay && existing) {
    afterWrite();
    return { data: { version: existing.version, status: existing.status, duplicate: true } };
  }
  const held = replayOf(existing?.current_revision_id);
  if (held?.visibility === 'internal_only' && held.created_by !== CALLER_ID)
    return { error: { code: 'P0001', message: 'work_artifact_not_authorized' } };
  writes += 1;
  const status = args.p_submit === true ? 'submitted' : 'draft';
  const target = { job_id: args.p_job_id, project_id: args.p_project_id, kind: args.p_kind };
  current.work_artifacts?.push(
    report(String(args.p_artifact_id), {
      ...target,
      status,
      current_revision_id: args.p_revision_id,
      created_by: CALLER_ID,
    }),
  );
  current.work_artifact_revisions?.push(
    revision(String(args.p_artifact_id), {
      id: args.p_revision_id,
      visibility: args.p_visibility,
      created_by: CALLER_ID,
    }),
  );
  afterWrite();
  return { data: { version: 1, status, duplicate: false } };
});
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => database.client() }));
// The identity check is a wait of its own; the fixture's world answers it.
const cached = await import('@/lib/data/cached');
const verifyCaller = cached.getUserWithMemberships;
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getUserWithMemberships: async () => {
    await database.wait('identity');
    return verifyCaller();
  },
}));
mock.module('@/lib/usage-statistics/capture', () => ({ captureUsage: () => {} }));
const logged = spyOn(console, 'error').mockImplementation(() => undefined);
const { getWorkArtifactDetail, getWorkArtifacts, saveWorkArtifact } = await import(
  '@/lib/work-artifacts/actions'
);

function reset(): void {
  current = seed();
  database.tables = current;
  database.reset();
  writes = 0;
  leads = false;
  afterWrite = () => {};
  logged.mockClear();
}
const draftInput: SaveWorkArtifactInput = {
  artifactId: newArtifact,
  revisionId: newRevision,
  expectedVersion: null,
  targetType: 'job',
  targetId: ownJob,
  kind: 'work_report',
  visibility: 'internal_only',
  capturedAt: '2026-10-20T10:00:00+02:00',
  title: 'Arbeitsbericht',
  content: {
    performedWork: 'Heizung gewartet',
    visitStartedAt: '2026-10-20T08:00:00+02:00',
    visitEndedAt: '2026-10-20T10:00:00+02:00',
  },
  submit: false,
};
/** One save of a new draft on the assigned job, but for the named changes. */
const save = (changes: Partial<SaveWorkArtifactInput> = {}) =>
  saveWorkArtifact({ ...draftInput, ...changes });
const submitted = { submit: true, submitActionId: id(5, 3) };
const changeWork = {
  kind: 'change_work',
  content: { changeDescription: 'Mehr', changeReason: 'Wunsch', requestedByContext: 'Kundin' },
} as const;

const DETAIL = [
  'work_artifact_actions',
  'work_artifact_change_details',
  'work_artifact_defect_details',
  'work_artifact_measurement_lines',
  'work_artifact_revision_documents',
  'work_artifact_revision_sources',
  'work_artifact_revisions',
];
const WRITE = 'rpc/create_work_artifact_revision';
const LEAD = 'rpc/read_work_lead_scope';
const EXTRA = 'rpc/get_artifact_extra_state';
const refused = (error: string) => ({ success: false, error });
const onJob = (targetId: string) => ({ targetType: 'job', targetId }) as const;
const onProject = (targetId: string) => ({ targetType: 'project', targetId }) as const;

// Five waits after the first identity check, whoever saves what where: may the caller write here, the
// write, the identity again, the Arbeitsnachweis with the caller's access to it, and its detail.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  for (const [target, table] of [
    [onJob(ownJob), 'jobs'],
    [onProject(ownProject), 'projects'],
  ] as const) {
    for (const [changes, extra] of [
      [{}, []],
      [submitted, []],
      [changeWork, [EXTRA]],
      [{ ...changeWork, ...submitted }, [EXTRA]],
    ] as const) {
      reset();
      const saved = await save({ ...target, ...changes });
      assert.deepEqual(
        database.rounds,
        [['identity'], [table], [WRITE], ['identity'], ['work_artifacts'], [...extra, ...DETAIL]],
        `${role} on ${table}`,
      );
      assert.ok(saved.success && saved.artifact, JSON.stringify(saved));
      assert.equal(writes, 1);
      const { artifact } = saved;
      assert.deepEqual(
        [artifact.id, artifact.canReview, artifact.leadReadOnly, artifact.revisions.length],
        [newArtifact, false, false, 1],
        'nobody reviews their own revision',
      );
      for (const inner of ['job', 'project', 'currentRevision'])
        assert.ok(!(inner in artifact), `${inner}: what decides the access never leaves the server`);
    }
  }
}

// Another person's work and another organization's: one read, no write, nothing logged.
signInAs(world, 'employee');
for (const target of [
  onJob(coworkerJob),
  onJob(foreignJob),
  onProject(coworkerProject),
  onProject(foreignProject),
]) {
  reset();
  // Leading the work lets a person read it, never write it.
  leads = true;
  assert.deepEqual(await save(target), refused('not_authorized'));
  assert.deepEqual(database.rounds.slice(1), [[target.targetType === 'job' ? 'jobs' : 'projects']]);
  assert.deepEqual([writes, logged.mock.calls.length], [0, 0]);
}
signInAs(world, 'buero');
for (const target of [onJob(foreignJob), onProject(foreignProject)]) {
  reset();
  assert.deepEqual(await save(target), refused('not_authorized'));
  assert.equal(writes, 0);
}

// A coworker's hidden draft: the database refuses the save, and the answer reads nothing of it.
signInAs(world, 'employee');
reset();
assert.deepEqual(
  await save({ artifactId: hiddenDraft, expectedVersion: 1 }),
  refused('work_artifact_not_authorized'),
);
assert.deepEqual(database.rounds.slice(1), [['jobs'], [WRITE]]);

// A replay of the caller's earlier revision succeeds, but the draft is a coworker's by now: the answer
// carries no detail. The office reads it.
const replayed = id(9, 1);
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  reset();
  current.work_artifact_revisions?.push(revision(hiddenDraft, { id: replayed, created_by: CALLER_ID }));
  const replay = await save({ artifactId: hiddenDraft, revisionId: replayed });
  assert.ok(replay.success);
  assert.equal(replay.artifact === null, role === 'employee', role);
  assert.equal(writes, 0);
}

// The assignment ends while the save runs: the save stands, its detail is refused anew. The work's
// „Projektleitung“ still reads it, and only reads it.
signInAs(world, 'employee');
for (const isLead of [false, true]) {
  reset();
  leads = isLead;
  afterWrite = () => {
    current.job_assignments = [];
  };
  const saved = await save();
  assert.ok(saved.success);
  assert.equal(saved.artifact?.leadReadOnly, isLead ? true : undefined);
  assert.deepEqual(database.rounds[5], [LEAD]);
}

// Opening one asks the same rule in the same read.
for (const [artifactId, isLead, expected] of [
  [hiddenDraft, false, 'not_authorized'],
  [hiddenDraft, true, 'not_authorized'],
  [coworkerReport, false, 'not_authorized'],
  [coworkerReport, true, 'lead'],
  [coworkerProjectReport, false, 'not_authorized'],
  [foreignReport, true, 'work_artifact_not_found'],
  [brokenDraft, false, 'work_artifact_load_failed'],
] as const) {
  reset();
  leads = isLead;
  const opened = await getWorkArtifactDetail(artifactId);
  if (expected === 'lead') assert.equal(opened.success && opened.artifact.leadReadOnly, true);
  else assert.deepEqual(opened, refused(expected));
}
// A void keeps the current revision's audience, including for a lead without an assignment.
for (const isLead of [false, true]) {
  reset();
  leads = isLead;
  const jobId = isLead ? coworkerJob : ownJob;
  const submittedThenVoided = id(3, 8);
  current.work_artifacts = [
    report(hiddenDraft, { job_id: jobId, status: 'voided', voided_as_draft: true }),
    report(submittedThenVoided, { job_id: jobId, status: 'voided', voided_as_draft: false }),
  ];
  current.work_artifact_revisions = [
    revision(hiddenDraft, { visibility: 'internal_only' }),
    revision(submittedThenVoided, { visibility: 'internal_only' }),
  ];
  current.work_artifact_actions = (['review_requested', 'voided'] as const).map((action_type, index) => ({
    id: id(9, index + 1),
    ...inA,
    artifact_id: submittedThenVoided,
    revision_id: revision(submittedThenVoided).id,
    action_type,
  }));
  const listed = await getWorkArtifacts(onJob(jobId));
  assert.ok(listed.success);
  assert.deepEqual(
    listed.artifacts.map((artifact) => artifact.id),
    [submittedThenVoided],
    'only the report voided after submission belongs in the list',
  );
  assert.deepEqual(await getWorkArtifactDetail(hiddenDraft), refused('not_authorized'));
  const opened = await getWorkArtifactDetail(submittedThenVoided);
  assert.deepEqual(
    opened.success && opened.artifact.revisions.map((shown) => shown.id),
    [revision(submittedThenVoided).id],
    'the report voided after submission keeps its content readable',
  );
}
// Not even the office opens a report whose work belongs to another organization.
signInAs(world, 'buero');
for (const artifactId of [strayJobReport, strayProjectReport]) {
  reset();
  assert.deepEqual(await getWorkArtifactDetail(artifactId), refused('not_authorized'));
}
signInAs(world, 'employee');

// Each request of a save loses its connection in turn. Before the write that is a failure and nothing is
// saved; after it the save stands without its detail, never with an empty or partial one.
reset();
await save({ ...changeWork, ...submitted });
const total = database.requests.filter((name) => name !== 'identity').length;
assert.equal(total, 11);
for (let index = 0; index < total; index += 1) {
  reset();
  database.failRequest = index;
  const saved = await save({ ...changeWork, ...submitted });
  if (index === 0) {
    assert.deepEqual(saved, refused('load_failed'));
    assert.deepEqual(logged.mock.calls, [['authorizeWorkArtifactSave: jobs read failed', { code: '08006' }]]);
  } else if (index === 1) assert.deepEqual(saved, refused('work_artifact_action_failed'));
  else {
    assert.ok(saved.success && saved.artifact === null, `request ${index}: ${JSON.stringify(saved)}`);
    assert.deepEqual(
      logged.mock.calls.map(([, failure]) => failure),
      [{ code: '08006' }],
      `request ${index} logs its failure once`,
    );
  }
  assert.equal(writes, index > 1 ? 1 : 0);
}
reset();
database.failingTables.add('projects');
assert.deepEqual(await save(onProject(ownProject)), refused('load_failed'));
assert.equal(writes, 0);
// The office needs no assignment, so one that cannot be read never stops its save.
for (const [role, target, written] of [
  ['buero', onJob(ownJob), 1],
  ['buero', onProject(ownProject), 1],
  ['employee', onJob(ownJob), 0],
] as const) {
  signInAs(world, role);
  reset();
  database.failingTables.add('job_assignments');
  assert.equal((await save(target)).success, written === 1, role);
  assert.equal(writes, written, role);
}
// The lead rule that cannot be read is a failure, never a refusal.
reset();
database.failRequest = 1;
assert.deepEqual(await getWorkArtifactDetail(coworkerReport), refused('load_failed'));
