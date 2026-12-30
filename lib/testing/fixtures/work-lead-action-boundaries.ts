// The „Projektleitung“'s review over the in-memory database: a lead reviews a
// Regie- oder Änderungsnachweis of the work they lead, as the database's lead
// rule (read_work_lead_scope) answers, and reads its Arbeitsnachweise without
// writing them. An employee who is not the lead and the lead of another
// project are refused before any write, and a failed lead rule is a load
// failure. supabase/tests/work_leads.sql proves the rule and the database's
// own refusals.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';
import { databaseSnapshot } from './workforce-boundary-support';
import { embedWorkAccess } from './work-artifact-embeds';

const projectA = '8c000000-0000-4000-8000-000000000001';
const projectB = '8c000000-0000-4000-8000-000000000002';
const jobA1 = '8c000000-0000-4000-8000-000000000004';
const changeRecord = '8c000000-0000-4000-8000-000000000005';
const changeRevision = '8c000000-0000-4000-8000-000000000006';
const authorId = '8c000000-0000-4000-8000-000000000007';
const newId = '8c000000-0000-4000-8000-000000000009';
const siteDiary = '8c000000-0000-4000-8000-00000000000b';
const siteDiaryRevision = '8c000000-0000-4000-8000-00000000000c';

/** What read_work_lead_scope answers for the caller: the work they lead now. */
let leadScope: { projectIds: string[]; jobIds: string[] } = { projectIds: [], jobIds: [] };

// A lead reviews the attachment list without an assignment, even after uploading a receipt.
const attachments = [
  { category: 'photo', description: 'Montagefoto', uploaded_by: authorId, retention_class: null },
  { category: 'offer', description: 'Angebot', uploaded_by: authorId, retention_class: null },
  { category: 'other', description: 'Quittung', uploaded_by: authorId, retention_class: 'ten_years' },
  { category: 'invoice', description: 'Eigener Beleg', uploaded_by: CALLER_ID, retention_class: 'ten_years' },
].map((paper) => ({ ...paper, id: crypto.randomUUID(), organization_id: ORGANIZATION_A, deleted_at: null }));

const world = installActionWorld({
  projects: [
    { id: projectA, organization_id: ORGANIZATION_A, name: 'Neubau Lindenstraße', project_number: 'PRJ-1' },
    { id: projectB, organization_id: ORGANIZATION_A, name: 'Sanierung Ahornweg', project_number: 'PRJ-2' },
  ],
  jobs: [
    {
      id: jobA1,
      organization_id: ORGANIZATION_A,
      project_id: projectA,
      job_number: 'AUF-1',
      title: 'Heizung',
      description: 'Heizkörper tauschen',
      execution_state: 'in_progress',
      planned_date: '2026-11-20',
    },
  ],
  job_assignments: [],
  documents: attachments,
  document_links: attachments.map(({ id }) => ({
    organization_id: ORGANIZATION_A,
    job_id: jobA1,
    document_id: id,
  })),
  work_artifact_revision_documents: attachments.map((paper) => ({
    organization_id: ORGANIZATION_A,
    revision_id: changeRevision,
    'work_artifact_revisions.artifact_id': changeRecord,
    document_id: paper.id,
    relation: 'supporting_evidence',
    description: paper.description,
    ordinary_documents: paper,
  })),
  work_artifacts: [
    {
      id: changeRecord,
      organization_id: ORGANIZATION_A,
      job_id: jobA1,
      project_id: null,
      kind: 'change_work',
      status: 'submitted',
      current_revision_id: changeRevision,
    },
    { id: siteDiary, organization_id: ORGANIZATION_A, job_id: jobA1, project_id: null, kind: 'site_diary' },
  ],
  work_artifact_revisions: [
    { id: changeRevision, organization_id: ORGANIZATION_A, artifact_id: changeRecord, created_by: authorId },
    { id: siteDiaryRevision, organization_id: ORGANIZATION_A, artifact_id: siteDiary, created_by: authorId },
  ],
  organization_members: [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' },
    { organization_id: ORGANIZATION_A, user_id: authorId, role: 'employee' },
  ],
  organization_responsibility_configurations: [],
  organization_responsibility_assignments: [],
  organization_responsibility_delegations: [],
  employee_records: [],
  profiles: [],
});

// Where the Regienachweis's Nachtrag stands as the database answers it, with a stray price and
// version the field read must not pass on.
const extraAnswer = {
  leadState: 'reported',
  decision: 'released',
  returnReason: null,
  priceStatus: 'agreed',
  amountCents: 45000,
  version: 3,
};
world.rpc = ({ name }) => {
  if (name === 'read_work_lead_scope') return { data: structuredClone(leadScope), error: null };
  if (name === 'get_artifact_extra_state') return { data: structuredClone(extraAnswer), error: null };
  if (name === 'record_work_artifact_action')
    return { data: { version: 2, status: 'approved' }, error: null };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

const { getWorkArtifactDetail, getWorkArtifacts, recordWorkArtifactAction, saveWorkArtifact } = await import(
  '@/lib/work-artifacts/actions'
);

embedWorkAccess(world);
const initialDatabase = databaseSnapshot(world);
const notAuthorized = { success: false, error: 'not_authorized' };
const approve = (artifactId: string, revisionId: string) =>
  recordWorkArtifactAction({
    artifactId,
    revisionId,
    actionId: newId,
    expectedVersion: 1,
    actionType: 'internal_approved',
  });
const writes = () =>
  world.rpcCalls.filter(
    (call) => call.name !== 'read_work_lead_scope' && call.name !== 'get_artifact_extra_state',
  );

// An employee who is not the lead, and the lead of project B, review and read
// nothing in project A; nothing is written.
signInAs(world, 'employee');
const jobTarget = { targetType: 'job', targetId: jobA1 } as const;
for (const scope of [
  { projectIds: [], jobIds: [] },
  { projectIds: [projectB], jobIds: [] },
]) {
  leadScope = scope;
  assert.deepEqual(await approve(changeRecord, changeRevision), {
    success: false,
    error: 'work_artifact_not_found',
  });
  assert.deepEqual(await getWorkArtifacts(jobTarget), notAuthorized);
  assert.deepEqual(await getWorkArtifactDetail(changeRecord), notAuthorized);
}
// The lead of project A reviews no Bautagebuch.
leadScope = { projectIds: [projectA], jobIds: [jobA1] };
assert.deepEqual(await approve(siteDiary, siteDiaryRevision), { success: false, error: 'not_responsible' });
assert.deepEqual(writes(), [], 'a refused review wrote');
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');

// The lead of project A approves the job's Regienachweis, recorded as the lead.
assert.equal((await approve(changeRecord, changeRevision)).success, true);
const recorded = writes();
assert.equal(recorded.length, 1);
assert.equal(recorded[0]?.args.p_organization_id, ORGANIZATION_A);
assert.equal(recorded[0]?.args.p_actor_id, CALLER_ID);
assert.deepEqual(recorded[0]?.args.p_responsibility_snapshot, {
  responsibility: 'work_lead',
  target: { targetType: 'job', targetId: jobA1 },
});

// The lead reads the job's Arbeitsnachweise, may review the Regienachweis and
// writes no new one.
world.rpcCalls.length = 0;
const detail = await getWorkArtifactDetail(changeRecord);
assert.ok(detail.success, JSON.stringify(detail));
assert.deepEqual([detail.artifact.canReview, detail.artifact.leadReadOnly], [true, true]);
assert.deepEqual(
  detail.artifact.documents.map(({ relation, description }) => [relation, description]),
  [['supporting_evidence', 'Montagefoto']],
  'an unassigned lead sees the shared attachment list without a personal upload exception',
);
const { getDocumentSignedUrl, getDocumentViewSignedUrl } = await import('@/lib/documents/actions');
for (const { id } of attachments) {
  assert.deepEqual(await getDocumentSignedUrl(id), notAuthorized);
  assert.deepEqual(await getDocumentViewSignedUrl(id), notAuthorized);
}
// A lead's read of the Nachtrag has no price: it reads where the Nachtrag stands, and a stray price stays out.
assert.deepEqual(world.rpcCalls.find((call) => call.name === 'get_artifact_extra_state')?.args, {
  p_organization_id: ORGANIZATION_A,
  p_artifact_id: changeRecord,
});
assert.deepEqual(detail.artifact.extra, { leadState: 'reported', decision: 'released', returnReason: null });
assert.equal((await getWorkArtifacts(jobTarget)).success, true);
world.rpcCalls.length = 0;
assert.deepEqual(
  await saveWorkArtifact({
    artifactId: newId,
    revisionId: newId,
    expectedVersion: null,
    targetType: 'job',
    targetId: jobA1,
    kind: 'change_work',
    visibility: 'internal_only',
    capturedAt: '2026-10-20T10:00:00+02:00',
    title: 'Regienachweis',
    content: { changeDescription: 'Mehr', changeReason: 'Wunsch', requestedByContext: 'Kundin' },
    submit: false,
  }),
  notAuthorized,
);
assert.deepEqual(writes(), [], 'the lead wrote a revision');

// A failed lead rule is a failure, never access and never a refusal.
world.rpc = ({ name }) =>
  name === 'read_work_lead_scope'
    ? { data: null, error: { code: '08006', message: 'connection failure' } }
    : { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
world.rpcCalls.length = 0;
assert.deepEqual(await getWorkArtifacts(jobTarget), { success: false, error: 'load_failed' });
assert.deepEqual(await approve(changeRecord, changeRevision), { success: false, error: 'load_failed' });
assert.deepEqual(writes(), []);

// A saved draft sent to review keeps the submit's rule: a recorded answer of the customer without who,
// how and when is refused before the database writes; with them, the review request is written. Only a
// writer of the work learns that: the unassigned lead is refused before the answer is read.
world.rpc = ({ name }) =>
  name === 'read_work_lead_scope'
    ? { data: structuredClone(leadScope), error: null }
    : name === 'record_work_artifact_action'
      ? { data: { version: 2, status: 'submitted' }, error: null }
      : { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
const requestReview = () =>
  recordWorkArtifactAction({
    artifactId: changeRecord,
    revisionId: changeRevision,
    actionId: newId,
    expectedVersion: 1,
    actionType: 'review_requested',
  });
world.tables.work_artifacts = tableRows(world, 'work_artifacts').map((row) =>
  row.id === changeRecord ? { ...row, status: 'draft' } : row,
);
embedWorkAccess(world);
const answer = {
  organization_id: ORGANIZATION_A,
  revision_id: changeRevision,
  authorization_state: 'authorized',
};
world.tables.work_artifact_change_details = [
  { ...answer, authorized_by: 'Erika Musterfrau', authorization_channel: null, authorized_on: null },
];
world.rpcCalls.length = 0;
assert.deepEqual(await requestReview(), notAuthorized);
world.tables.job_assignments = [
  { id: crypto.randomUUID(), organization_id: ORGANIZATION_A, job_id: jobA1, user_id: CALLER_ID },
];
assert.deepEqual(await requestReview(), { success: false, error: 'authorization_facts_required' });
assert.deepEqual(writes(), [], 'an incomplete answer reached the database');
world.tables.work_artifact_change_details = [
  {
    ...answer,
    authorized_by: 'Erika Musterfrau',
    authorization_channel: 'verbal',
    authorized_on: '2026-10-20',
  },
];
assert.equal((await requestReview()).success, true);
assert.deepEqual(
  writes().map((call) => call.name),
  ['record_work_artifact_action'],
);
