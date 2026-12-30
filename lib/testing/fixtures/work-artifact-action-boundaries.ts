// Actual work-artifact and instruction-evidence writes over the in-memory
// database: an artifact is saved only on a job of the caller's organization
// that a manager runs or the employee is assigned to, an approval names a
// revision of the caller's organization, and every other write names the
// caller's organization and the caller, so the function's org-scoped lookup
// refuses an artifact, requirement or fulfillment of organization B with one
// call. A signature upload ticket names an artifact of the caller's
// organization, and a signature discard names the caller. A customer decision
// with its signature is one call in the caller's organization. An employee's rejection or
// correction request is refused before any write, so the reviewer's reason
// field is a server rule, not only a hidden one. A refused call writes nothing.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import {
  assertCallerScopedCalls,
  databaseSnapshot,
  installScopedFunctions,
} from './workforce-boundary-support';
import { installInMemoryBucket } from './in-memory-bucket';
import { embedWorkAccess } from './work-artifact-embeds';

const ownJobId = '8b000000-0000-4000-8000-000000000001';
const assignedJobId = '8b000000-0000-4000-8000-00000000000d';
const foreignJobId = '8b000000-0000-4000-8000-000000000002';
const foreignArtifactId = '8b000000-0000-4000-8000-000000000003';
const foreignRevisionId = '8b000000-0000-4000-8000-000000000004';
const foreignRequirementId = '8b000000-0000-4000-8000-000000000005';
const foreignFulfillmentId = '8b000000-0000-4000-8000-000000000006';
const newId = '8b000000-0000-4000-8000-000000000007';
const documentId = '8b000000-0000-4000-8000-000000000008';
const timeEntryId = '8b000000-0000-4000-8000-000000000009';
const ownArtifactId = '8b000000-0000-4000-8000-00000000000a';
const ownRevisionId = '8b000000-0000-4000-8000-00000000000b';
const coworkerId = '8b000000-0000-4000-8000-00000000000c';

installInMemoryBucket();
const world = installActionWorld({
  jobs: [
    { id: ownJobId, organization_id: ORGANIZATION_A },
    { id: assignedJobId, organization_id: ORGANIZATION_A },
    { id: foreignJobId, organization_id: ORGANIZATION_B },
  ],
  job_assignments: [{ organization_id: ORGANIZATION_A, job_id: assignedJobId, user_id: CALLER_ID }],
  work_artifacts: [{ id: foreignArtifactId, organization_id: ORGANIZATION_B, job_id: foreignJobId }],
  work_artifact_revisions: [
    {
      id: foreignRevisionId,
      organization_id: ORGANIZATION_B,
      artifact_id: foreignArtifactId,
      created_by: CALLER_ID,
    },
  ],
  job_instruction_item_evidence_requirements: [{ id: foreignRequirementId, organization_id: ORGANIZATION_B }],
  job_instruction_item_evidence_fulfillments: [{ id: foreignFulfillmentId, organization_id: ORGANIZATION_B }],
  work_artifact_signature_uploads: [],
  // A coworker's submitted revision in the caller's organization, and the state the
  // approval responsibility reads: no configuration, so only the defaults hold it.
  organization_members: [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' },
    { organization_id: ORGANIZATION_A, user_id: coworkerId, role: 'employee' },
  ],
  organization_responsibility_configurations: [],
  organization_responsibility_assignments: [],
  organization_responsibility_delegations: [],
  employee_records: [],
  profiles: [],
});
// The coworker's report: no Regie- oder Änderungsnachweis, so no lead reviews it.
world.tables.work_artifacts?.push({
  id: ownArtifactId,
  organization_id: ORGANIZATION_A,
  job_id: assignedJobId,
  project_id: null,
  kind: 'work_report',
});
world.tables.work_artifact_revisions?.push({
  id: ownRevisionId,
  organization_id: ORGANIZATION_A,
  artifact_id: ownArtifactId,
  created_by: coworkerId,
});
// The artifact functions load their target inside the organization they are
// given (supabase/tests/p1_15_*.sql); here only that lookup and its code.
const artifact = { table: 'work_artifacts', idArgument: 'p_artifact_id', refusal: 'work_artifact_not_found' };
installScopedFunctions(world, {
  record_work_artifact_action: artifact,
  record_work_artifact_customer_decision: artifact,
  void_work_artifact: artifact,
  link_work_artifact_document: artifact,
  link_work_artifact_source: artifact,
  fulfill_instruction_evidence: {
    table: 'job_instruction_item_evidence_requirements',
    idArgument: 'p_evidence_requirement_id',
    refusal: 'instruction_evidence_requirement_not_found',
  },
  discard_work_artifact_signature_upload: {
    table: 'work_artifact_signature_uploads',
    idArgument: 'p_document_id',
    refusal: 'work_artifact_signature_not_discardable',
  },
  remove_instruction_evidence_fulfillment: {
    table: 'job_instruction_item_evidence_fulfillments',
    idArgument: 'p_fulfillment_id',
    refusal: 'instruction_evidence_fulfillment_not_found',
  },
});
const {
  discardUnlinkedWorkArtifactSignature,
  fulfillInstructionEvidence,
  linkWorkArtifactDocument,
  linkWorkArtifactSource,
  recordWorkArtifactAction,
  removeInstructionEvidenceFulfillment,
  saveWorkArtifact,
  voidWorkArtifact,
} = await import('@/lib/work-artifacts/actions');
const { createWorkArtifactSignatureUploadTicket } = await import(
  '@/lib/work-artifacts/signature-upload-actions'
);
const { recordWorkArtifactCustomerDecision } = await import('@/lib/work-artifacts/customer-decision-actions');

embedWorkAccess(world);
const initialDatabase = databaseSnapshot(world);
const notAuthorized = { success: false, error: 'not_authorized' };
const save = (targetId: string) =>
  saveWorkArtifact({
    artifactId: newId,
    revisionId: newId,
    expectedVersion: null,
    targetType: 'job',
    targetId,
    kind: 'work_report',
    visibility: 'internal_only',
    capturedAt: '2026-10-20T10:00:00+02:00',
    title: 'Arbeitsbericht',
    content: { performedWork: 'Heizung gewartet' },
    submit: false,
  });
const action = (actionType: 'internal_approved' | 'review_requested') =>
  recordWorkArtifactAction({
    artifactId: foreignArtifactId,
    revisionId: foreignRevisionId,
    actionId: newId,
    expectedVersion: 1,
    actionType,
  });

// An employee saves no artifact on a job they are not assigned to.
signInAs(world, 'employee');
assert.deepEqual(await save(ownJobId), notAuthorized);
assert.equal(world.rpcCalls.length, 0);

// An employee sends no rejection or correction request: the reviewer's reason is refused before any write.
for (const actionType of ['internal_rejected', 'correction_requested'] as const) {
  assert.deepEqual(
    await recordWorkArtifactAction({
      artifactId: ownArtifactId,
      revisionId: ownRevisionId,
      actionId: newId,
      expectedVersion: 2,
      actionType,
      reason: 'Seriennummer fehlt',
    }),
    { success: false, error: 'not_responsible' },
    actionType,
  );
}
assert.equal(world.rpcCalls.length, 0);

// An Admin of organization A saves nothing on a job of organization B and approves no foreign revision.
signInAs(world, 'admin');
assert.deepEqual(await save(foreignJobId), notAuthorized);
assert.deepEqual(await action('internal_approved'), { success: false, error: 'work_artifact_not_found' });
assert.equal(world.rpcCalls.length, 0);

// Every other write names the caller's organization and is refused by its one call.
const writes = [
  () => action('review_requested'),
  () =>
    recordWorkArtifactCustomerDecision({
      artifactId: foreignArtifactId,
      revisionId: foreignRevisionId,
      expectedVersion: 1,
      decisionActionId: newId,
      decision: 'customer_acknowledged',
      signer: { name: 'Erika Beispiel', relationship: 'Ansprechperson vor Ort' },
      signature: { actionId: timeEntryId, documentId },
    }),
  () =>
    voidWorkArtifact({
      artifactId: foreignArtifactId,
      actionId: newId,
      expectedVersion: 1,
      reason: 'Falsch',
    }),
  () =>
    linkWorkArtifactDocument({
      artifactId: foreignArtifactId,
      revisionId: foreignRevisionId,
      linkId: newId,
      expectedVersion: 1,
      documentId,
      relation: 'supporting_evidence',
    }),
  () =>
    linkWorkArtifactSource({
      artifactId: foreignArtifactId,
      revisionId: foreignRevisionId,
      linkId: newId,
      expectedVersion: 1,
      timeEntryId,
    }),
  () =>
    fulfillInstructionEvidence({
      fulfillmentId: newId,
      evidenceRequirementId: foreignRequirementId,
      documentId,
    }),
  () =>
    removeInstructionEvidenceFulfillment({
      fulfillmentId: foreignFulfillmentId,
      expectedVersion: 1,
      reason: 'Falsch',
    }),
];
for (const [index, write] of writes.entries()) {
  world.rpcCalls.length = 0;
  assert.deepEqual(await write(), { success: false, error: 'work_artifact_action_failed' }, `write ${index}`);
  assert.equal(world.rpcCalls.length, 1, `write ${index}: a refused write made a second call`);
  assertCallerScopedCalls(world);
}
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');

// A signature upload ticket for another organization's artifact gets no ticket and no
// reservation, and a failed artifact read is a load failure, never a refusal.
const signatureTicket = (artifactId = foreignArtifactId, fileName = 'Unterschrift.png') =>
  createWorkArtifactSignatureUploadTicket({
    artifactId,
    fileName,
    fileSizeBytes: 100,
    mimeType: 'image/png',
  });
world.rpcCalls.length = 0;
assert.deepEqual(await signatureTicket(), { success: false, error: 'work_artifact_not_found' });
world.failingTables.add('work_artifacts');
assert.deepEqual(await signatureTicket(), { success: false, error: 'load_failed' });
world.failingTables.delete('work_artifacts');
assert.equal(world.rpcCalls.length, 0);

// A discard names the caller and the caller's organization; without a reservation of the
// caller the function refuses it, and nothing is deleted.
assert.deepEqual(await discardUnlinkedWorkArtifactSignature(documentId), notAuthorized);
assert.equal(world.rpcCalls.length, 1);
assertCallerScopedCalls(world);
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');

// The signature pad's key is the one the reservation queues in document_writes.sql.
// A refusal must withhold the URL, and no second call should be needed to queue it.
world.rpcCalls.length = 0;
world.rpc = () => ({ data: null, error: null });
const signed = await signatureTicket(ownArtifactId);
assert.ok(signed.success, JSON.stringify(signed));
const signatureId = signed.ticket.documentId;
assert.equal(
  new URL(signed.ticket.uploadUrl).pathname,
  `/synthetic-bucket/${ORGANIZATION_A}/staging/${signatureId}/${CALLER_ID}/Unterschrift.png`,
);
assert.deepEqual(world.rpcCalls, [
  {
    name: 'reserve_work_artifact_signature_upload',
    args: {
      p_organization_id: ORGANIZATION_A,
      p_actor_id: CALLER_ID,
      p_document_id: signatureId,
      p_artifact_id: ownArtifactId,
    },
  },
]);
world.rpcCalls.length = 0;
assert.deepEqual(await signatureTicket(ownArtifactId, 'anderer-name.png'), {
  success: false,
  error: 'invalid_input',
});
assert.equal(world.rpcCalls.length, 0);
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'work_artifact_is_voided' } });
assert.deepEqual(await signatureTicket(ownArtifactId), { success: false, error: 'work_artifact_is_voided' });
assert.equal(world.rpcCalls.length, 1);
