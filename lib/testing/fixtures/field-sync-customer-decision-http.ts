// The actual field sync route handlers of a customer's decision on site, over
// the in-memory database and bucket: the signature's upload ticket
// (POST /api/field-sync/v1/uploads with `signature`) and the
// `work_artifact.customer_decision` operation (POST /api/field-sync/v1/operations).
// The decision binds to the exact revision the customer saw. A later
// revision, a voided Arbeitsnachweis and a revision that holds a decision are
// conflicts; another organization, work the caller is not on, another
// person's internal draft, a revision of another Arbeitsnachweis, another
// person's signature upload and a revoked membership are refused. A resend
// answers replayed; other content under its id is an idempotency conflict.
// The phone and the web's Server Action record through one core.
//
// The database functions are modeled after
// 20271211200000_record_a_customer_decision_from_the_phone.sql, whose refusals
// supabase/tests/work_artifact_customer_decision_operations.sql proves on Postgres.
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { canonicalize } from '@/lib/format/canonical-json';
import { z } from '@/lib/zod';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  listProfileReferencesInWorld,
  signInAs,
} from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

setSystemTime(new Date('2026-12-10T09:00:00.000Z'));
const bucket = installInMemoryBucket();
const COWORKER_ID = '71800000-0000-4000-8000-000000000002';
const jobId = '71800000-0000-4000-8000-000000000020';
const otherJobId = '71800000-0000-4000-8000-000000000021';
const foreignJobId = '71800000-0000-4000-8000-000000000022';
const callerToken = 'fixture-caller-token';

const world = installActionWorld({
  jobs: [
    { id: jobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: otherJobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: foreignJobId, organization_id: ORGANIZATION_B, project_id: null },
  ],
  job_assignments: [CALLER_ID, COWORKER_ID].map((userId, index) => ({
    id: `71800000-0000-4000-8000-00000000003${index}`,
    organization_id: ORGANIZATION_A,
    job_id: jobId,
    user_id: userId,
  })),
  work_artifacts: [],
  documents: [],
  document_versions: [],
  document_folders: [],
  document_links: [],
  document_audit_events: [],
  personnel_documents: [],
  profiles: [],
});
world.accessTokens = { [callerToken]: CALLER_ID };

// The Arbeitsnachweise, their revisions and the recorded customer actions, as the database holds them.
type Revision = { artifactId: string; visibility: 'customer_facing' | 'internal_only' };
const revisions = new Map<string, Revision>();
type Action = { id: string; artifactId: string; revisionId: string; type: string; actorId: string };
const actions: Action[] = [];
const reservations = new Map<string, { artifactId: string; revisionId: string; actorId: string }>();
const registered = new Map<string, string>();
const claims = new Map<string, { actorId: string; request: string }>();
const artifactRows = () => world.tables.work_artifacts ?? [];

function artifactRow(artifactId: string, organizationId: string) {
  return artifactRows().find((row) => row.id === artifactId && row.organization_id === organizationId);
}

let nextId = 0;
function id(): string {
  nextId += 1;
  return `71800000-0000-4000-8000-1000000${String(nextId).padStart(5, '0')}`;
}

/** A new Arbeitsnachweis of `job` with its first revision; returns both ids. */
function report(options: { job?: string; organization?: string; visibility?: Revision['visibility'] } = {}): {
  artifactId: string;
  revisionId: string;
} {
  const artifactId = id();
  const revisionId = id();
  artifactRows().push({
    id: artifactId,
    organization_id: options.organization ?? ORGANIZATION_A,
    job_id: options.job ?? jobId,
    project_id: null,
    status: 'draft',
    version: 1,
    current_revision_id: revisionId,
  });
  revisions.set(revisionId, { artifactId, visibility: options.visibility ?? 'customer_facing' });
  return { artifactId, revisionId };
}

/** The office writes a later revision of the Arbeitsnachweis. */
function laterRevision(artifactId: string): void {
  const row = artifactRows().find((candidate) => candidate.id === artifactId);
  assert.ok(row);
  const revisionId = id();
  revisions.set(revisionId, { artifactId, visibility: 'customer_facing' });
  row.current_revision_id = revisionId;
  row.version = Number(row.version) + 1;
}

const failure = (message: string) => ({ data: null, error: { code: 'P0001', message } });

/** can_access_work_artifact_target: Admin and Büro reach every job, a field worker an assigned one. */
function canAccess(actorId: string, organizationId: string, artifactJobId: unknown): boolean {
  if (
    actorId === CALLER_ID &&
    world.memberships.some((m) => m.orgId === organizationId && m.role !== 'employee')
  )
    return true;
  return (world.tables.job_assignments ?? []).some(
    (row) =>
      row.job_id === artifactJobId && row.user_id === actorId && row.organization_id === organizationId,
  );
}

/** check_work_artifact_customer_revision: the refusal of a revision the actor may not decide on, or null. */
function revisionRefusal(args: Record<string, unknown>): string | null {
  const row = artifactRow(String(args.p_artifact_id), String(args.p_organization_id));
  if (!row) return 'work_artifact_not_found';
  const revision = revisions.get(String(args.p_revision_id));
  if (!revision || revision.artifactId !== row.id) return 'work_artifact_not_found';
  if (!canAccess(String(args.p_actor_id), String(args.p_organization_id), row.job_id))
    return 'work_artifact_not_authorized';
  if (row.status === 'voided') return 'work_artifact_is_voided';
  if (row.current_revision_id !== args.p_revision_id) return 'work_artifact_action_requires_current_revision';
  if (revision.visibility !== 'customer_facing')
    return 'work_artifact_customer_action_requires_customer_visibility';
  if (
    actions.some((action) => action.revisionId === args.p_revision_id && action.type !== 'signature_captured')
  )
    return 'work_artifact_customer_decision_recorded';
  return null;
}

type Args = Record<string, unknown>;

/** reserve_work_artifact_revision_signature_upload: idempotent for its person and revision. */
function reserveRevisionSignature(args: Args) {
  const refusal = revisionRefusal(args);
  if (refusal) return failure(refusal);
  const documentId = String(args.p_document_id);
  const held = reservations.get(documentId);
  const wanted = {
    artifactId: String(args.p_artifact_id),
    revisionId: String(args.p_revision_id),
    actorId: String(args.p_actor_id),
  };
  if (held)
    return JSON.stringify(held) === JSON.stringify(wanted)
      ? { data: null, error: null }
      : failure('work_artifact_signature_upload_taken');
  if (registered.has(documentId)) return failure('work_artifact_signature_upload_taken');
  reservations.set(documentId, wanted);
  return { data: null, error: null };
}

/** The claimed request: the payload without the server's wording and capture method. */
function claimedRequest(args: Args): string {
  const signer = z.record(z.string(), z.unknown()).parse(args.p_customer_context);
  return JSON.stringify(
    canonicalize({
      artifactId: args.p_artifact_id,
      revisionId: args.p_revision_id,
      decision: args.p_decision,
      reason: args.p_reason,
      signer: { ...signer, wordingSnapshot: null, captureMethod: null },
      signature: [args.p_signature_action_id, args.p_signature_document_id],
    }),
  );
}

/** The phone step's signature refusal: the caller's own upload, reserved for this revision and registered. */
function signatureRefusal(args: Args, artifactId: string): string | null {
  const signatureId = args.p_signature_document_id;
  if (typeof signatureId !== 'string') return null;
  const reservation = reservations.get(signatureId);
  if (
    !reservation ||
    reservation.actorId !== args.p_actor_id ||
    reservation.revisionId !== args.p_revision_id ||
    reservation.artifactId !== artifactId
  )
    return 'work_artifact_signature_not_reserved';
  return registered.has(signatureId) ? null : 'work_artifact_signature_upload_missing';
}

let decisionFailure: string | null = null;

/** The web's record function and the phone's operation function, with their idempotency. */
function recordDecision(phone: boolean, args: Args) {
  if (decisionFailure) return failure(decisionFailure);
  const actionId = String(args.p_operation_id ?? args.p_decision_action_id);
  const actorId = String(args.p_actor_id);
  // The claim: one actor and one request per operation id. A refused write rolls its claim back.
  const request = claimedRequest(args);
  const claim = phone ? claims.get(actionId) : undefined;
  if (claim && (claim.actorId !== actorId || claim.request !== request)) return failure('attempt_changed');
  const row = artifactRow(String(args.p_artifact_id), String(args.p_organization_id));
  const existing = actions.find((action) => action.id === actionId);
  if (existing && row) {
    if (existing.actorId !== actorId || existing.revisionId !== args.p_revision_id)
      return failure('work_artifact_action_idempotency_conflict');
    return { data: { actionId, version: row.version, status: row.status, duplicate: true }, error: null };
  }
  const refusal = revisionRefusal(args);
  if (refusal) return failure(refusal);
  assert.ok(row);
  const artifactId = String(row.id);
  if (!phone && row.version !== args.p_expected_version) return failure('work_artifact_stale_version');
  const unsigned = phone ? signatureRefusal(args, artifactId) : null;
  if (unsigned) return failure(unsigned);
  const revisionId = String(args.p_revision_id);
  actions.push({ id: actionId, artifactId, revisionId, type: String(args.p_decision), actorId });
  const signatureActionId = args.p_signature_action_id;
  if (typeof signatureActionId === 'string')
    actions.push({ id: signatureActionId, artifactId, revisionId, type: 'signature_captured', actorId });
  row.version = Number(row.version) + (typeof signatureActionId === 'string' ? 2 : 1);
  if (phone) claims.set(actionId, { actorId, request });
  return { data: { actionId, version: row.version, status: row.status, duplicate: false }, error: null };
}

world.rpc = ({ name, args }) => {
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  if (name === 'reserve_work_artifact_revision_signature_upload') return reserveRevisionSignature(args);
  if (name === 'record_work_artifact_customer_decision_operation') return recordDecision(true, args);
  assert.equal(name, 'record_work_artifact_customer_decision', `unexpected database function ${name}`);
  return recordDecision(false, args);
};

const { POST: postOperations } = await import('@/app/api/field-sync/v1/operations/route');
const { POST: postTicket } = await import('@/app/api/field-sync/v1/uploads/route');
const { recordWorkArtifactCustomerDecision } = await import('@/lib/work-artifacts/customer-decision-actions');

function bearer(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${callerToken}` },
    body: JSON.stringify(body),
  });
}

function cookie(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: 'http://localhost',
    },
    body: JSON.stringify(body),
  });
}

const OPERATIONS_URL = 'http://localhost/api/field-sync/v1/operations';
const UPLOADS_URL = 'http://localhost/api/field-sync/v1/uploads';
const resultsSchema = z.object({ results: z.array(z.unknown()).length(1) });

/** The one result of a single-operation batch through both authentications; they must agree. */
async function send(operation: Record<string, unknown>): Promise<unknown> {
  const viaBearer = await postOperations(bearer(OPERATIONS_URL, { operations: [operation] }));
  assert.equal(viaBearer.status, 200);
  const first = resultsSchema.parse(await viaBearer.json()).results[0];
  const viaCookie = await postOperations(cookie(OPERATIONS_URL, { operations: [operation] }));
  assert.equal(viaCookie.status, 200);
  const second = resultsSchema.parse(await viaCookie.json()).results[0];
  // The second send is a resend: an accepted first answers replayed, any refusal the same refusal.
  const accepted = z.object({ outcome: z.literal('accepted') }).safeParse(first).success;
  assert.deepEqual(
    second,
    accepted ? { operationId: operation.operationId, outcome: 'replayed', code: 'replayed' } : first,
    'the bearer send and its cookie resend disagree',
  );
  return first;
}

/** The ticket answer through both authentications; a refusal must agree. */
async function ticket(body: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
  const viaBearer = await postTicket(bearer(UPLOADS_URL, body));
  const viaCookie = await postTicket(cookie(UPLOADS_URL, body));
  const answered: unknown = await viaBearer.json();
  const answer = { status: viaBearer.status, body: answered };
  assert.equal(viaCookie.status, answer.status, 'bearer and cookie reach different tickets');
  if (answer.status !== 200) assert.deepEqual(await viaCookie.json(), answer.body);
  return answer;
}

function signatureTicket(
  target: { artifactId: string; revisionId: string },
  overrides: Record<string, unknown> = {},
) {
  return {
    documentId: id(),
    jobId,
    contentType: 'image/png',
    sizeBytes: 2048,
    signature: target,
    ...overrides,
  };
}

function decision(
  target: { artifactId: string; revisionId: string },
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    operationId: id(),
    kind: 'work_artifact.customer_decision',
    capturedAt: '2026-12-10T08:00:00.000Z',
    sentAt: '2026-12-10T08:55:00.000Z',
    organizationId: ORGANIZATION_A,
    payload: {
      artifactId: target.artifactId,
      revisionId: target.revisionId,
      recorderId: CALLER_ID,
      decision: 'customer_acknowledged',
      signer: { name: 'Erika Beispiel', relationship: 'Eigentümerin' },
      ...overrides,
    },
  };
}

const accepted = (operation: Record<string, unknown>) => ({
  operationId: operation.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
const verdict = (operation: Record<string, unknown>, outcome: string, code: string) => ({
  operationId: operation.operationId,
  outcome,
  code,
});
const decisionsOn = (revisionId: string) =>
  actions.filter((action) => action.revisionId === revisionId).length;

signInAs(world, 'employee');

// The signature: the ticket reserves the device-made id for the exact revision, then signs the job
// photo key of the id. A renewed ticket keeps the reservation.
const signed = report();
const signatureRequest = signatureTicket(signed);
const signatureId = String(signatureRequest.documentId);
const firstTicket = await ticket(signatureRequest);
assert.equal(firstTicket.status, 200, JSON.stringify(firstTicket.body));
const { uploadUrl } = z.object({ uploadUrl: z.string() }).parse(firstTicket.body);
assert.equal(
  decodeURIComponent(new URL(uploadUrl).pathname),
  `/synthetic-bucket/${ORGANIZATION_A}/staging/${signatureId}/${CALLER_ID}/~foto`,
);
assert.deepEqual(reservations.get(signatureId), { ...signed, actorId: CALLER_ID });
assert.equal((await ticket(signatureRequest)).status, 200, 'a renewed signature ticket was refused');
const reservationCalls = world.rpcCalls.filter(
  (call) => call.name === 'reserve_work_artifact_revision_signature_upload',
);
assert.equal(reservationCalls.at(-1)?.args.p_organization_id, ORGANIZATION_A);
assert.equal(reservationCalls.at(-1)?.args.p_actor_id, CALLER_ID);

// The decision before its signature registered waits for the registration; then it is recorded once.
const signedDecision = decision(signed, { signature: { actionId: id(), documentId: signatureId } });
assert.deepEqual(await send(signedDecision), verdict(signedDecision, 'retry', 'upload_missing'));
assert.equal(decisionsOn(signed.revisionId), 0);
registered.set(signatureId, CALLER_ID);
assert.deepEqual(await send(signedDecision), accepted(signedDecision));
assert.equal(decisionsOn(signed.revisionId), 2);
const phoneCall = world.rpcCalls.findLast(
  (call) => call.name === 'record_work_artifact_customer_decision_operation',
);
assert.ok(phoneCall);
assert.equal(phoneCall.args.p_organization_id, ORGANIZATION_A);
assert.equal(phoneCall.args.p_actor_id, CALLER_ID);
assert.equal(phoneCall.args.p_operation_id, signedDecision.operationId);
assert.equal(phoneCall.args.p_revision_id, signed.revisionId);
assert.ok(!('p_expected_version' in phoneCall.args), 'the phone binds an artifact version');

// A resend after a lost answer is replayed, also after the office wrote a later revision; the same
// id with another decision is an idempotency conflict, and a second decision on the revision a conflict.
laterRevision(signed.artifactId);
assert.deepEqual(await send(signedDecision), verdict(signedDecision, 'replayed', 'replayed'));
const changed = {
  ...signedDecision,
  payload: {
    ...z.record(z.string(), z.unknown()).parse(signedDecision.payload),
    decision: 'customer_reserved',
    reason: 'Kratzer am Gehäuse',
  },
};
assert.deepEqual(await send(changed), verdict(changed, 'rejected', 'idempotency_conflict'));
const onRecorded = report();
const firstOnRecorded = decision(onRecorded);
assert.deepEqual(await send(firstOnRecorded), accepted(firstOnRecorded));
const secondOnRecorded = decision(onRecorded, { decision: 'customer_refused', reason: 'Kunde prüft selbst' });
assert.deepEqual(await send(secondOnRecorded), verdict(secondOnRecorded, 'conflict', 'version_conflict'));
assert.equal(decisionsOn(onRecorded.revisionId), 1);

// The office changed the content the customer saw: a later revision and a voided Arbeitsnachweis are
// conflicts; their tickets are too. Nothing is attached to other content.
const replaced = report();
const beforeReplacement = signatureTicket(replaced);
assert.equal((await ticket(beforeReplacement)).status, 200);
laterRevision(replaced.artifactId);
const beforeRefusal = world.rpcCalls.length;
assert.deepEqual(await ticket(beforeReplacement), {
  status: 409,
  body: { outcome: 'conflict', code: 'office_changed' },
});
assert.deepEqual(
  world.rpcCalls.slice(beforeRefusal).map(({ name }) => name),
  ['reserve_work_artifact_revision_signature_upload', 'reserve_work_artifact_revision_signature_upload'],
  'a refused renewal must not extend the staging deadline through either authentication',
);
const voided = report();
const voidedRow = artifactRows().find((row) => row.id === voided.artifactId);
assert.ok(voidedRow);
voidedRow.status = 'voided';
for (const target of [replaced, voided]) {
  const late = decision(target);
  assert.deepEqual(await send(late), verdict(late, 'conflict', 'office_changed'));
  assert.equal(decisionsOn(target.revisionId), 0);
  assert.deepEqual(await ticket(signatureTicket(target)), {
    status: 409,
    body: { outcome: 'conflict', code: 'office_changed' },
  });
}

// Refused: another person's internal draft, a revision of another Arbeitsnachweis, an Arbeitsnachweis
// of another organization or of a job the caller is not on, and another person's signature upload.
const forbidden = { outcome: 'rejected', code: 'forbidden' };
const coworkerDraft = report({ visibility: 'internal_only' });
const unassigned = report({ job: otherJobId });
const foreign = report({ job: foreignJobId, organization: ORGANIZATION_B });
const coworkerSigned = report();
const coworkerSignature = id();
reservations.set(coworkerSignature, { ...coworkerSigned, actorId: COWORKER_ID });
registered.set(coworkerSignature, COWORKER_ID);
const ownElsewhere = id();
reservations.set(ownElsewhere, { ...onRecorded, actorId: CALLER_ID });
registered.set(ownElsewhere, CALLER_ID);
for (const refused of [
  decision(coworkerDraft),
  decision({ artifactId: unassigned.artifactId, revisionId: coworkerDraft.revisionId }),
  decision(unassigned),
  decision(foreign),
  decision(coworkerSigned, { signature: { actionId: id(), documentId: coworkerSignature } }),
  decision(coworkerSigned, { signature: { actionId: id(), documentId: ownElsewhere } }),
]) {
  assert.deepEqual(await send(refused), { operationId: refused.operationId, ...forbidden });
}
assert.equal(decisionsOn(coworkerDraft.revisionId) + decisionsOn(coworkerSigned.revisionId), 0);
assert.deepEqual(await ticket(signatureTicket(coworkerDraft)), { status: 403, body: forbidden });
assert.deepEqual(await ticket(signatureTicket(unassigned, { jobId: otherJobId })), {
  status: 403,
  body: forbidden,
});
const notFound = { status: 404, body: { outcome: 'rejected', code: 'not_found' } };
assert.deepEqual(await ticket(signatureTicket(foreign, { jobId: foreignJobId })), notFound);
// A signature ticket names the Arbeitsnachweis's own job.
assert.deepEqual(await ticket(signatureTicket(coworkerSigned, { jobId: otherJobId })), notFound);
// An id another person reserved, or the caller for another revision, or a document holds, gets no ticket.
const taken = { status: 409, body: { outcome: 'rejected', code: 'idempotency_conflict' } };
assert.deepEqual(await ticket(signatureTicket(coworkerSigned, { documentId: coworkerSignature })), taken);
assert.deepEqual(await ticket(signatureTicket(coworkerSigned, { documentId: signatureId })), taken);
// An id a coworker's photo ticket claimed is refused as for a photo, before any reservation.
const coworkerPhoto = id();
bucket.set(`${ORGANIZATION_A}/upload-claims/${coworkerPhoto}/owner`, {
  body: COWORKER_ID,
  contentType: 'text/plain',
});
assert.deepEqual(await ticket(signatureTicket(coworkerSigned, { documentId: coworkerPhoto })), {
  status: 403,
  body: forbidden,
});
assert.equal(reservations.has(coworkerPhoto), false, 'a refused photo claim left a signature reservation');

// The person who took the decision: a coworker's session on the same phone leaves it waiting.
const othersDecision = decision(coworkerSigned, { recorderId: COWORKER_ID });
assert.deepEqual(await send(othersDecision), verdict(othersDecision, 'retry', 'unauthenticated'));
assert.equal(decisionsOn(coworkerSigned.revisionId), 0);

// An envelope of another organization is refused, never switched to; a malformed payload is invalid.
const foreignEnvelope = { ...decision(coworkerSigned), organizationId: ORGANIZATION_B };
assert.deepEqual(await send(foreignEnvelope), verdict(foreignEnvelope, 'rejected', 'organization_mismatch'));
const sameIds = decision(coworkerSigned);
const invalidOperations = [
  {
    ...sameIds,
    payload: {
      ...z.record(z.string(), z.unknown()).parse(sameIds.payload),
      signature: { actionId: sameIds.operationId, documentId: id() },
    },
  },
  decision(coworkerSigned, { decision: 'customer_refused' }),
  decision(coworkerSigned, { expectedVersion: 1 }),
  decision(coworkerSigned, { decision: 'customer_absent' }),
  decision(coworkerSigned, { signer: { name: 'E', relationship: 'Eigentümerin' } }),
];
for (const refused of invalidOperations) {
  assert.deepEqual(await send(refused), verdict(refused, 'rejected', 'invalid'));
}
assert.equal(decisionsOn(coworkerSigned.revisionId), 0);

// A revoked membership refuses the request and the ticket as a whole.
world.memberships = [];
for (const request of [
  bearer(OPERATIONS_URL, { operations: [decision(coworkerSigned)] }),
  cookie(OPERATIONS_URL, { operations: [decision(coworkerSigned)] }),
]) {
  const revoked = await postOperations(request);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), forbidden);
}
assert.deepEqual(await ticket(signatureTicket(coworkerSigned)), { status: 403, body: forbidden });
signInAs(world, 'employee');
assert.equal(decisionsOn(coworkerSigned.revisionId), 0);

// The web's Server Action and the kind record through one core: the same signer context, decision
// and signature for the same input; the web binds the version its dialog showed.
const webTarget = report();
const webSignature = { actionId: id(), documentId: id() };
const web = await recordWorkArtifactCustomerDecision({
  ...webTarget,
  expectedVersion: 1,
  decisionActionId: id(),
  decision: 'customer_acknowledged',
  signer: { name: 'Erika Beispiel', relationship: 'Eigentümerin' },
  signature: webSignature,
});
assert.equal(web.success, true, JSON.stringify(web));
const webCall = world.rpcCalls.findLast((call) => call.name === 'record_work_artifact_customer_decision');
assert.ok(webCall);
const phoneTarget = report();
const phoneSignature = { actionId: id(), documentId: id() };
reservations.set(phoneSignature.documentId, { ...phoneTarget, actorId: CALLER_ID });
registered.set(phoneSignature.documentId, CALLER_ID);
const phoneDecision = decision(phoneTarget, { signature: phoneSignature });
assert.deepEqual(await send(phoneDecision), accepted(phoneDecision));
const phoneArgs = world.rpcCalls.findLast(
  (call) => call.name === 'record_work_artifact_customer_decision_operation',
)?.args;
assert.ok(phoneArgs);
assert.deepEqual(webCall.args.p_customer_context, phoneArgs.p_customer_context);
for (const key of ['p_organization_id', 'p_actor_id', 'p_decision', 'p_reason'] as const)
  assert.equal(webCall.args[key], phoneArgs[key], key);

// The core's refusals keep their outcome class; an unknown failure is a retry.
for (const [message, expected] of [
  ['work_artifact_signature_deleted', ['conflict', 'office_changed']],
  ['work_artifact_action_idempotency_conflict', ['rejected', 'idempotency_conflict']],
  ['work_artifact_stale_version', ['retry', 'unavailable']],
  ['connection reset', ['retry', 'unavailable']],
] as const) {
  decisionFailure = message;
  const refused = decision(coworkerSigned);
  assert.deepEqual(await send(refused), verdict(refused, expected[0], expected[1]), message);
}
decisionFailure = null;
