// Real job photo routes and web uploads over the in-memory database and bucket.
// A phone keeps one key per person and document through renewals and lost answers.
// A web draft can send the local file again when the staging key has expired.
import assert from 'node:assert/strict';
import { S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { setSystemTime, spyOn } from 'bun:test';
import { z } from '@/lib/zod';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  listProfileReferencesInWorld,
  signInAs,
} from './action-boundary-world';
import { installBrowserTransfer } from './browser-transfer';
import { installInMemoryBucket } from './in-memory-bucket';

setSystemTime(new Date('2026-12-05T07:45:00.000Z'));
const bucket = installInMemoryBucket();
const COWORKER_ID = '3d000000-0000-4000-8000-000000000002';
const assignedJobId = '3d000000-0000-4000-8000-000000000020';
const unassignedJobId = '3d000000-0000-4000-8000-000000000021';
const foreignJobId = '3d000000-0000-4000-8000-000000000022';
const callerToken = 'fixture-caller-token';
const coworkerToken = 'fixture-coworker-token';

const world = installActionWorld({
  jobs: [
    { id: assignedJobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: unassignedJobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: foreignJobId, organization_id: ORGANIZATION_B, project_id: null },
  ],
  job_assignments: [CALLER_ID, COWORKER_ID].map((userId, index) => ({
    id: `3d000000-0000-4000-8000-00000000003${index}`,
    organization_id: ORGANIZATION_A,
    job_id: assignedJobId,
    user_id: userId,
  })),
  documents: [],
  document_versions: [],
  document_folders: [],
  document_links: [],
  document_audit_events: [],
  personnel_documents: [],
  profiles: [],
});
world.accessTokens = { [callerToken]: CALLER_ID, [coworkerToken]: COWORKER_ID };

// The registration function as the database runs it: the document, its job link and its upload event.
// An id a document holds, or held until its permanent deletion, is refused.
const tableOf = (name: string): Record<string, unknown>[] => {
  const rows = world.tables[name];
  assert.ok(rows, `${name} is not in this fixture`);
  return rows;
};
world.rpc = ({ name, args }) => {
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  if (name === 'queue_storage_purge') return { data: null, error: null };
  assert.equal(name, 'finalize_document_upload');
  const documentId = String(args.p_document_id);
  const deletedHere = (row: Record<string, unknown>) =>
    row.organization_id === args.p_organization_id &&
    row.event_type === 'permanently_deleted' &&
    z.object({ documentId: z.string() }).safeParse(row.event_payload).data?.documentId === documentId;
  if (
    tableOf('documents').some((row) => row.id === documentId) ||
    tableOf('document_audit_events').some(deletedHere)
  )
    return { data: null, error: { code: 'P0001', message: 'already_finalized' } };
  const now = '2026-12-05T08:00:00.000Z';
  const row = {
    id: documentId,
    organization_id: args.p_organization_id,
    folder_id: null,
    storage_bucket: 'organization-documents',
    storage_path: args.p_storage_path,
    original_file_name: args.p_original_file_name,
    display_name: args.p_display_name,
    category: args.p_category,
    mime_type: args.p_mime_type,
    size_bytes: args.p_size_bytes,
    current_version_number: 1,
    uploaded_by: args.p_actor_id,
    deleted_at: null,
    filed_at: null,
    filed_by: null,
    created_at: now,
    updated_at: now,
  };
  tableOf('documents').push(row);
  tableOf('document_links').push({
    id: `${documentId.slice(0, 30)}999999`,
    organization_id: args.p_organization_id,
    document_id: documentId,
    job_id: args.p_link_target_id,
    created_by: args.p_actor_id,
    created_at: now,
  });
  tableOf('document_audit_events').push({
    id: `${documentId.slice(0, 30)}888888`,
    organization_id: args.p_organization_id,
    document_id: documentId,
    actor_id: args.p_actor_id,
    event_type: 'uploaded',
    event_payload: { jobId: args.p_link_target_id, originalFileName: args.p_original_file_name },
  });
  return { data: row, error: null };
};

const { POST: postTicket } = await import('@/app/api/field-sync/v1/uploads/route');
const { GET: getState, HEAD: headState } = await import('@/app/api/field-sync/v1/uploads/[documentId]/route');
const { POST: postOperations } = await import('@/app/api/field-sync/v1/operations/route');
const { createDocumentUploadTicket } = await import('@/lib/documents/upload-actions');
const { uploadStagingPath } = await import('@/lib/storage/r2');

let nextId = 0;
function id(): string {
  nextId += 1;
  return `3d000000-0000-4000-8000-00000001${String(nextId).padStart(4, '0')}`;
}

/** Signs `userId` in with `role`: the cookie session and the bearer token both name that person. */
function signInAsPerson(userId: string, role: 'employee' | 'buero'): void {
  signInAs(world, role);
  world.callerId = userId;
}
const tokenOf = () => (world.callerId === COWORKER_ID ? coworkerToken : callerToken);

function bearer(url: string, init: { method: string; body?: unknown }): Request {
  return new Request(url, {
    method: init.method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf()}` },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

function cookie(url: string, init: { method: string; body?: unknown }): Request {
  return new Request(url, {
    method: init.method,
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: 'http://localhost',
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

type Answer = { status: number; body: unknown };

async function answerOf(response: Response): Promise<Answer> {
  return { status: response.status, body: await response.json() };
}

/** The ticket answer through both authentications; they must agree on the status and the outcome. */
async function ticket(body: Record<string, unknown>): Promise<Answer> {
  const url = 'http://localhost/api/field-sync/v1/uploads';
  const viaBearer = await answerOf(await postTicket(bearer(url, { method: 'POST', body })));
  const viaCookie = await answerOf(await postTicket(cookie(url, { method: 'POST', body })));
  assert.equal(viaCookie.status, viaBearer.status, 'bearer and cookie reach different tickets');
  if (viaBearer.status !== 200) assert.deepEqual(viaCookie.body, viaBearer.body);
  return viaBearer;
}

async function state(documentId: string): Promise<Answer> {
  const url = `http://localhost/api/field-sync/v1/uploads/${documentId}`;
  const route = { params: Promise.resolve({ documentId }) };
  const viaBearer = await answerOf(await getState(bearer(url, { method: 'GET' }), route));
  const viaCookie = await answerOf(
    await getState(cookie(url, { method: 'GET' }), { params: Promise.resolve({ documentId }) }),
  );
  assert.deepEqual(viaCookie, viaBearer, 'bearer and cookie read different upload states');
  return viaBearer;
}

function photoRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { documentId: id(), jobId: assignedJobId, contentType: 'image/jpeg', sizeBytes: 9, ...overrides };
}

function register(payload: Record<string, unknown>): Record<string, unknown> {
  return {
    operationId: id(),
    kind: 'document.register',
    capturedAt: '2026-12-05T07:00:00.000Z',
    sentAt: '2026-12-05T07:30:00.000Z',
    organizationId: ORGANIZATION_A,
    payload: { jobId: assignedJobId, uploaderId: CALLER_ID, fileName: 'Heizraum.jpg', ...payload },
  };
}

/** The one result of a single-operation batch, by bearer token. */
async function send(operation: Record<string, unknown>): Promise<unknown> {
  const response = await postOperations(
    bearer('http://localhost/api/field-sync/v1/operations', {
      method: 'POST',
      body: { operations: [operation] },
    }),
  );
  assert.equal(response.status, 200);
  return z.object({ results: z.array(z.unknown()).length(1) }).parse(await response.json()).results[0];
}

const stagingKey = (userId: string, documentId: string) =>
  `${ORGANIZATION_A}/staging/${documentId}/${userId}/~foto`;
const claimKey = (documentId: string, part: 'owner' | 'request' | 'registered') =>
  `${ORGANIZATION_A}/upload-claims/${documentId}/${part}`;
const photoBytes = { body: 'jpeg-data', contentType: 'image/jpeg' };
const ticketSchema = z.object({
  documentId: z.string(),
  uploadUrl: z.string(),
  contentType: z.string(),
  expiresAt: z.string(),
});
const registrations = () => world.rpcCalls.filter((call) => call.name === 'finalize_document_upload');
const forbidden = { outcome: 'rejected', code: 'forbidden' };
const invalid = { outcome: 'rejected', code: 'invalid' };
const unavailable = { outcome: 'retry', code: 'unavailable' };
const storageSend = spyOn(S3Client.prototype, 'send');

/** The next `count` storage requests fail as a network error would, before reaching the bucket. */
function failStorage(count: number): void {
  for (let index = 0; index < count; index += 1)
    storageSend.mockImplementationOnce(async () => {
      throw new Error('synthetic storage outage');
    });
}

/** A ticketed photo of the person on the assigned job, with its bytes in the staging key. */
async function stagedPhoto(): Promise<string> {
  const request = photoRequest();
  assert.equal((await ticket(request)).status, 200);
  const photoId = String(request.documentId);
  bucket.set(stagingKey(String(world.callerId), photoId), photoBytes);
  return photoId;
}

// An assigned field worker's first ticket claims the id for that person: the URL signs a PUT of
// exactly the id's staging key with the content type pinned, and the claim names the person.
signInAsPerson(CALLER_ID, 'employee');
const first = photoRequest();
const documentId = String(first.documentId);
const ownKey = stagingKey(CALLER_ID, documentId);
const firstTicket = await ticket(first);
assert.equal(firstTicket.status, 200, JSON.stringify(firstTicket.body));
const issued = ticketSchema.parse(firstTicket.body);
assert.equal(issued.documentId, documentId);
assert.equal(issued.contentType, 'image/jpeg');
const signed = new URL(issued.uploadUrl);
assert.equal(decodeURIComponent(signed.pathname), `/synthetic-bucket/${ownKey}`, 'the URL signs another key');
// The declared size is signed too: storage refuses a body of any other length.
assert.equal(signed.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host');
assert.equal(issued.expiresAt, '2026-12-05T08:15:00.000Z', 'the signed PUT is not valid for 30 minutes');
assert.deepEqual(Object.keys(ticketSchema.strict().parse(firstTicket.body)).sort(), [
  'contentType',
  'documentId',
  'expiresAt',
  'uploadUrl',
]);
assert.deepEqual([...bucket.keys()], [claimKey(documentId, 'owner')], 'a ticket wrote outside its claim');
assert.equal(bucket.get(claimKey(documentId, 'owner'))?.body, CALLER_ID);
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'reserved' } });

// The device puts its bytes. A renewed ticket signs the same key again and never replaces them.
bucket.set(ownKey, photoBytes);
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'uploaded' } });
const beforeRenewal = world.rpcCalls.length;
const renewed = await ticket({ ...first, contentType: 'image/png' });
assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
assert.equal(
  decodeURIComponent(new URL(ticketSchema.parse(renewed.body).uploadUrl).pathname),
  signed.pathname,
);
// Both the bearer ticket and the cookie ticket must renew this key's purge date.
const requeue = {
  name: 'queue_storage_purge',
  args: { p_organization_id: ORGANIZATION_A, p_paths: [ownKey] },
};
assert.deepEqual(world.rpcCalls.slice(beforeRenewal), [requeue, requeue]);
assert.deepEqual(bucket.get(ownKey), photoBytes, 'a renewed ticket replaced the uploaded bytes');
assert.deepEqual(
  [...bucket.keys()],
  [claimKey(documentId, 'owner'), ownKey],
  'a renewed ticket issued a second key',
);

// A job the person is not assigned to, a foreign organization's job and a file no phone photo is
// get no ticket, and claim nothing.
for (const [request, expected] of [
  [photoRequest({ jobId: unassignedJobId }), { status: 403, body: forbidden }],
  [photoRequest({ jobId: foreignJobId }), { status: 404, body: { outcome: 'rejected', code: 'not_found' } }],
  [photoRequest({ contentType: 'application/pdf' }), { status: 400, body: invalid }],
  [photoRequest({ sizeBytes: 0 }), { status: 400, body: invalid }],
  [photoRequest({ sizeBytes: 600 * 1024 * 1024 }), { status: 400, body: invalid }],
  [photoRequest({ storagePath: `${ORGANIZATION_B}/x.jpg` }), { status: 400, body: invalid }],
] as const) {
  assert.deepEqual(await ticket(request), expected);
}
assert.deepEqual(
  [...bucket.keys()],
  [claimKey(documentId, 'owner'), ownKey],
  'a refused ticket claimed an id',
);

// A coworker's id: the coworker's ticket claims it; the person's ticket and state read are refused.
signInAsPerson(COWORKER_ID, 'employee');
const coworkerPhoto = photoRequest();
const coworkerDocumentId = String(coworkerPhoto.documentId);
assert.equal((await ticket(coworkerPhoto)).status, 200);
signInAsPerson(CALLER_ID, 'employee');
assert.deepEqual(await ticket(coworkerPhoto), { status: 403, body: forbidden });
assert.deepEqual(await state(coworkerDocumentId), { status: 403, body: forbidden });
assert.equal(bucket.get(claimKey(coworkerDocumentId, 'owner'))?.body, COWORKER_ID);

// Two people racing for a new id: the person's claim read comes before the coworker's claim lands,
// so only the conditional write decides. The coworker keeps the id and the person gets no ticket.
const raced = photoRequest();
const racedId = String(raced.documentId);
bucket.set(claimKey(racedId, 'owner'), { body: COWORKER_ID, contentType: 'text/plain' });
storageSend.mockImplementationOnce(async () => {
  throw new S3ServiceException({ name: 'NoSuchKey', $fault: 'client', $metadata: { httpStatusCode: 404 } });
});
assert.deepEqual(await ticket(raced), { status: 403, body: forbidden });
assert.equal(bucket.get(claimKey(racedId, 'owner'))?.body, COWORKER_ID, 'a racing ticket took the claim');

// A revoked membership refuses the ticket and the state read as a whole.
world.memberships = [];
assert.deepEqual(await ticket(photoRequest()), { status: 403, body: forbidden });
assert.deepEqual(await state(documentId), { status: 403, body: forbidden });
signInAsPerson(CALLER_ID, 'employee');

// An id nobody used reads `none`; the state read answers no HEAD request.
const unused = id();
assert.deepEqual(await state(unused), { status: 200, body: { documentId: unused, state: 'none' } });
assert.equal((await headState()).status, 405);

// A registration before the upload writes nothing: with only the ticket, or with no ticket at
// all, the device learns that storage holds no bytes and keeps the photo.
const unsent = photoRequest();
assert.equal((await ticket(unsent)).status, 200);
for (const payload of [{ documentId: unsent.documentId }, { documentId: id() }]) {
  const early = register(payload);
  assert.deepEqual(await send(early), {
    operationId: early.operationId,
    outcome: 'retry',
    code: 'upload_missing',
  });
}
assert.equal(registrations().length, 0, 'a registration before the upload reached the database function');

// Another person's session on the phone leaves the photo waiting for its person, with no write.
signInAsPerson(COWORKER_ID, 'employee');
const othersSession = register({ documentId });
assert.deepEqual(await send(othersSession), {
  operationId: othersSession.operationId,
  outcome: 'retry',
  code: 'unauthenticated',
});
assert.deepEqual(bucket.get(ownKey), photoBytes, "another person's session touched the staged bytes");
// The coworker's own session cannot register the person's id either.
const coworkersTakeover = register({ documentId, uploaderId: COWORKER_ID });
assert.deepEqual(await send(coworkersTakeover), { operationId: coworkersTakeover.operationId, ...forbidden });
signInAsPerson(CALLER_ID, 'employee');

// A foreign organization's job and a job the person is not assigned to are refused, each by its
// code, and the refused photo's staged bytes go.
for (const [jobId, expected] of [
  [foreignJobId, { outcome: 'rejected', code: 'not_found' }],
  [unassignedJobId, forbidden],
] as const) {
  const photoId = await stagedPhoto();
  const refused = register({ documentId: photoId, jobId });
  assert.deepEqual(await send(refused), { operationId: refused.operationId, ...expected });
  assert.equal(bucket.has(stagingKey(CALLER_ID, photoId)), false, 'a refused photo kept its staged bytes');
}
assert.equal(registrations().length, 0, 'a refused registration reached the database function');

// A registration whose outcome stays unknown, or that the database refused for a reason the device
// may resend, keeps the staged bytes: the resend registers them without a new transfer.
const realRpc = world.rpc;
/** The next registration call answers `error`; with `commit`, after the database wrote it. */
function nextRegistrationFails(error: { code?: string; message: string }, commit = false): void {
  world.rpc = async (call) => {
    if (call.name !== 'finalize_document_upload') return realRpc(call);
    world.rpc = realRpc;
    if (commit) await realRpc(call);
    return { data: null, error };
  };
}
const accepted = register({ documentId });
for (const error of [
  { message: 'synthetic connection reset' },
  { code: 'P0001', message: 'synthetic_retryable_refusal' },
]) {
  nextRegistrationFails(error);
  assert.deepEqual(await send(accepted), { operationId: accepted.operationId, ...unavailable });
  assert.deepEqual(bucket.get(ownKey), photoBytes, `${error.message} removed the staged bytes`);
  assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'uploaded' } });
}

// The resend registers once, under the server's organization, person, job and a key of its own
// beside the staged one, never the staging key. The staged bytes go once the database confirmed it.
assert.deepEqual(await send(accepted), {
  operationId: accepted.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
// The request part keeps the previous release's form, its digest and then its first time, so the
// previous release still reads it after a rollback; the resends below compare only the digest.
assert.match(
  String(bucket.get(claimKey(documentId, 'request'))?.body),
  /^[0-9a-f]{64}\n\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
  'the request part left the previous release form',
);
assert.equal(registrations().length, 3);
const registration = registrations()[2];
assert.ok(registration);
assert.equal(registration.args.p_actor_id, CALLER_ID);
assert.equal(registration.args.p_organization_id, ORGANIZATION_A);
assert.equal(registration.args.p_document_id, documentId);
assert.equal(registration.args.p_link_kind, 'job');
assert.equal(registration.args.p_link_target_id, assignedJobId);
assert.equal(registration.args.p_folder_id, null);
assert.equal(registration.args.p_category, 'photo');
assert.equal(registration.args.p_original_file_name, 'Heizraum.jpg');
assert.match(
  String(registration.args.p_storage_path),
  new RegExp(`^${ORGANIZATION_A}/${documentId}/${CALLER_ID}/[0-9a-f-]{36}-~foto$`),
);
assert.equal(bucket.has(ownKey), false, 'the staged upload outlived its registration');
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'registered' } });

// A resend answers replayed, also after the office took the job from the person; the same id with
// another job or file name is an idempotency conflict. None reaches the function again.
const resentUnderNewId = register({ documentId });
assert.deepEqual(await send(resentUnderNewId), {
  operationId: resentUnderNewId.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
const afterLoss = await stagedPhoto();
// A file name Postgres cannot hold is refused before the registration, never a retry.
for (const fileName of ['Heizraum\u0000.jpg', 'Heizraum \ud83d.jpg']) {
  const unstorable = register({ documentId: afterLoss, fileName });
  assert.deepEqual(await send(unstorable), { operationId: unstorable.operationId, ...invalid });
}
assert.equal(registrations().length, 3, 'an unstorable file name reached the registration');
const assignments = tableOf('job_assignments');
const ownAssignment = assignments.findIndex((row) => row.user_id === CALLER_ID);
const [removedAssignment] = assignments.splice(ownAssignment, 1);
assert.deepEqual(await send(accepted), {
  operationId: accepted.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
for (const payload of [
  { documentId, jobId: unassignedJobId },
  { documentId, fileName: 'Anderes.jpg' },
]) {
  const conflicting = register(payload);
  assert.deepEqual(await send(conflicting), {
    operationId: conflicting.operationId,
    outcome: 'rejected',
    code: 'idempotency_conflict',
  });
}
assert.equal(registrations().length, 3, 'a resend registered the photo again');
// A registered id takes no new bytes.
assert.deepEqual(await ticket(first), {
  status: 409,
  body: { outcome: 'rejected', code: 'idempotency_conflict' },
});

// Without the assignment, a photo the person uploaded on an earlier ticket is refused, and its
// staged bytes go (the upload flow's rule for a registration refused before the copy).
const lost = register({ documentId: afterLoss });
assert.deepEqual(await send(lost), { operationId: lost.operationId, ...forbidden });
assert.equal(bucket.has(stagingKey(CALLER_ID, afterLoss)), false);
assert.ok(removedAssignment);
assignments.push(removedAssignment);

// A permanently deleted photo stays registered for its id: a late resend answers replayed and
// never registers the photo again.
for (const table of ['documents', 'document_links']) {
  const rows = tableOf(table);
  rows.splice(
    0,
    rows.length,
    ...rows.filter((row) => row.id !== documentId && row.document_id !== documentId),
  );
}
assert.deepEqual(await send(accepted), {
  operationId: accepted.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
assert.equal(registrations().length, 3, 'a resend after the deletion registered the photo again');
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'registered' } });

// An id another organization's document holds (ids are unique across organizations) ends in a
// conflict the device stops resending, and its staged bytes go.
const takenElsewhere = await stagedPhoto();
tableOf('documents').push({ id: takenElsewhere, organization_id: ORGANIZATION_B, storage_path: 'x' });
const elsewhere = register({ documentId: takenElsewhere });
assert.deepEqual(await send(elsewhere), {
  operationId: elsewhere.operationId,
  outcome: 'rejected',
  code: 'idempotency_conflict',
});
assert.equal(bucket.has(stagingKey(CALLER_ID, takenElsewhere)), false);

// An id a coworker's document of the same organization holds is no registration of this claim:
// a conflict, never replayed, and the state never reads registered.
const takenHere = await stagedPhoto();
tableOf('documents').push({
  id: takenHere,
  organization_id: ORGANIZATION_A,
  folder_id: null,
  storage_path: `${ORGANIZATION_A}/${takenHere}/${COWORKER_ID}/${id()}-~foto`,
  original_file_name: 'Zähler.jpg',
  display_name: 'Zähler.jpg',
  current_version_number: 1,
  uploaded_by: COWORKER_ID,
  deleted_at: null,
});
const collision = register({ documentId: takenHere });
assert.deepEqual(await send(collision), {
  operationId: collision.operationId,
  outcome: 'rejected',
  code: 'idempotency_conflict',
});
assert.equal(bucket.has(stagingKey(CALLER_ID, takenHere)), false);
assert.deepEqual(await state(takenHere), { status: 200, body: { documentId: takenHere, state: 'reserved' } });

// A registration that committed while its answer got lost leaves no mark on the claim. Its first
// version's key still proves it after the office saved a new version, and the deletion's audit event
// after a permanent deletion, so the resend answers replayed and a deleted photo never comes back.
const lostAnswer = await stagedPhoto();
nextRegistrationFails({ message: 'synthetic connection reset' }, true);
const lostRegistration = register({ documentId: lostAnswer });
assert.deepEqual(await send(lostRegistration), { operationId: lostRegistration.operationId, ...unavailable });
const committed = tableOf('documents').find((row) => row.id === lostAnswer);
assert.ok(committed, 'the lost registration did not commit');
const firstVersionPath = String(committed.storage_path);
const secondVersionPath = `${ORGANIZATION_A}/${lostAnswer}/versions/${id()}/2-Heizraum.jpg`;
tableOf('document_versions').push({
  id: id(),
  organization_id: ORGANIZATION_A,
  document_id: lostAnswer,
  version_number: 1,
  storage_path: firstVersionPath,
});
Object.assign(committed, { storage_path: secondVersionPath, current_version_number: 2 });
assert.deepEqual(await state(lostAnswer), {
  status: 200,
  body: { documentId: lostAnswer, state: 'registered' },
});
// The ticket reads the same proof: a registered photo takes no new upload.
assert.deepEqual(await ticket(photoRequest({ documentId: lostAnswer })), {
  status: 409,
  body: { outcome: 'rejected', code: 'idempotency_conflict' },
});
for (const table of ['documents', 'document_links', 'document_versions']) {
  const rows = tableOf(table);
  rows.splice(
    0,
    rows.length,
    ...rows.filter((row) => row.id !== lostAnswer && row.document_id !== lostAnswer),
  );
}
tableOf('document_audit_events').push({
  id: id(),
  organization_id: ORGANIZATION_A,
  document_id: null,
  actor_id: CALLER_ID,
  event_type: 'permanently_deleted',
  created_at: '2026-12-05T08:00:00.000Z',
  event_payload: {
    documentId: lostAnswer,
    displayName: 'Heizraum.jpg',
    storagePaths: [secondVersionPath, firstVersionPath],
  },
});
// A read between the deletion's steps as the reader sees them: the document row still read at its
// second version, its first version already gone. The deletion event still proves the photo.
tableOf('documents').push(committed);
assert.deepEqual(await state(lostAnswer), {
  status: 200,
  body: { documentId: lostAnswer, state: 'registered' },
});
tableOf('documents').splice(tableOf('documents').indexOf(committed), 1);
const registeredBefore = registrations().length;
world.failingTables.add('document_audit_events');
assert.deepEqual(await send(lostRegistration), { operationId: lostRegistration.operationId, ...unavailable });
world.failingTables.delete('document_audit_events');
assert.deepEqual(await send(lostRegistration), {
  operationId: lostRegistration.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
assert.equal(registrations().length, registeredBefore, 'a resend registered a deleted photo again');
assert.equal(bucket.has(stagingKey(CALLER_ID, lostAnswer)), false, 'a replay kept the staged bytes');
assert.deepEqual(await state(lostAnswer), {
  status: 200,
  body: { documentId: lostAnswer, state: 'registered' },
});

// The race the database closes (werk-flow/werkflow-planning#835): a resend found no earlier
// registration, and only then did the first send commit and an Admin permanently delete the photo.
// The database refuses the deleted id, the deletion's event proves this claim's photo, and the
// resend answers replayed: no second registration, and its own copy and the staged bytes go.
const deletedWhileSent = await stagedPhoto();
nextRegistrationFails({ message: 'synthetic connection reset' });
const deletedWhileSentRegistration = register({ documentId: deletedWhileSent });
assert.deepEqual(await send(deletedWhileSentRegistration), {
  operationId: deletedWhileSentRegistration.operationId,
  ...unavailable,
});
const deletedWhileSentCopies = () =>
  [...bucket.keys()].filter((key) => key.startsWith(`${ORGANIZATION_A}/${deletedWhileSent}/`));
const copiesBefore = deletedWhileSentCopies();
world.rpc = async (call) => {
  if (call.name !== 'finalize_document_upload') return realRpc(call);
  world.rpc = realRpc;
  tableOf('document_audit_events').push({
    id: id(),
    organization_id: ORGANIZATION_A,
    document_id: null,
    actor_id: CALLER_ID,
    event_type: 'permanently_deleted',
    created_at: '2026-12-05T08:00:00.000Z',
    event_payload: {
      documentId: deletedWhileSent,
      displayName: 'Heizraum.jpg',
      storagePaths: [`${ORGANIZATION_A}/${deletedWhileSent}/${CALLER_ID}/${id()}-~foto`],
    },
  });
  return realRpc(call);
};
const deletedWhileSentBefore = registrations().length;
assert.deepEqual(await send(deletedWhileSentRegistration), {
  operationId: deletedWhileSentRegistration.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
assert.equal(registrations().length, deletedWhileSentBefore + 1, 'the resend never reached the registration');
assert.equal(
  tableOf('documents').some((row) => row.id === deletedWhileSent),
  false,
  'a resend racing the permanent deletion registered the deleted photo again',
);
assert.deepEqual(deletedWhileSentCopies(), copiesBefore, 'the refused resend kept its own copy');
assert.equal(bucket.has(stagingKey(CALLER_ID, deletedWhileSent)), false, 'a replay kept the staged bytes');
assert.deepEqual(await state(deletedWhileSent), {
  status: 200,
  body: { documentId: deletedWhileSent, state: 'registered' },
});

// The office needs no assignment: Büro claims a photo on any job of its organization.
signInAs(world, 'buero');
assert.equal((await ticket(photoRequest({ jobId: unassignedJobId }))).status, 200);
assert.deepEqual(await ticket(photoRequest({ jobId: foreignJobId })), {
  status: 404,
  body: { outcome: 'rejected', code: 'not_found' },
});

// The coworker uploads and registers their photo; the person cannot register it or read its state.
signInAsPerson(COWORKER_ID, 'employee');
bucket.set(stagingKey(COWORKER_ID, coworkerDocumentId), photoBytes);
// The device may send its ids in capitals; they compare in canonical lowercase, as Postgres stores them.
const coworkerRegistration = register({
  documentId: coworkerDocumentId.toUpperCase(),
  uploaderId: COWORKER_ID.toUpperCase(),
});
assert.deepEqual(await send(coworkerRegistration), {
  operationId: coworkerRegistration.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
signInAsPerson(CALLER_ID, 'employee');
const takeover = register({ documentId: coworkerDocumentId });
assert.deepEqual(await send(takeover), { operationId: takeover.operationId, ...forbidden });
assert.deepEqual(await state(coworkerDocumentId), { status: 403, body: forbidden });
assert.deepEqual(await ticket({ ...coworkerPhoto }), { status: 403, body: forbidden });
// Two retryable answers, the registration, the id taken elsewhere, the lost answer, the raced send
// and its refused resend, and the coworker's.
assert.equal(registrations().length, 8);

// A revoked or suspended membership refuses a registration as a whole, before any operation runs,
// also when the request names the organization: the photo is staged and the person assigned, yet no
// document is written, nothing is recorded and the bytes wait. The membership back, the same
// operation registers.
const afterRevocation = await stagedPhoto();
const revokedRegistration = register({ documentId: afterRevocation });
const verdictsBefore = world.fieldSyncVerdictCalls.length;
for (const memberships of [
  [],
  [{ orgId: ORGANIZATION_A, role: 'employee', accessState: 'suspended' }],
] as const) {
  world.memberships = [...memberships];
  const response = await postOperations(
    new Request('http://localhost/api/field-sync/v1/operations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${callerToken}`,
        'x-werkflow-organization': ORGANIZATION_A,
      },
      body: JSON.stringify({ operations: [revokedRegistration] }),
    }),
  );
  assert.deepEqual(await answerOf(response), { status: 403, body: forbidden });
}
assert.equal(registrations().length, 8, 'a registration without a current membership reached the database');
assert.equal(
  tableOf('documents').some((row) => row.id === afterRevocation),
  false,
  'a registration without a current membership wrote a document',
);
assert.equal(world.fieldSyncVerdictCalls.length, verdictsBefore, 'a request refused as a whole was recorded');
assert.deepEqual(bucket.get(stagingKey(CALLER_ID, afterRevocation)), photoBytes);
signInAsPerson(CALLER_ID, 'employee');
assert.deepEqual(await send(revokedRegistration), {
  operationId: revokedRegistration.operationId,
  outcome: 'accepted',
  code: 'accepted',
});

// A read that cannot complete is a retry, never a state or a refusal, and the staged bytes wait.
failStorage(2);
assert.deepEqual(await state(documentId), { status: 503, body: unavailable });
failStorage(2);
assert.deepEqual(await ticket(photoRequest()), { status: 503, body: unavailable });
const waiting = await stagedPhoto();
for (const table of ['documents', 'job_assignments']) {
  world.failingTables.add(table);
  const unread = register({ documentId: waiting });
  assert.deepEqual(await send(unread), { operationId: unread.operationId, ...unavailable });
  world.failingTables.delete(table);
  assert.deepEqual(bucket.get(stagingKey(CALLER_ID, waiting)), photoBytes, 'a failed read removed the bytes');
}

// The web draft retains its Blob while offline. Only the database decides when a queued key is due.
const { purgeDueStorageObjects } = await import('@/lib/storage/purge');
const { uploadDocumentDirect } = await import('@/lib/documents/upload-client');
const transfer = installBrowserTransfer(bucket);
const local = new Blob([photoBytes.body], { type: photoBytes.contentType });
const queued: string[] = [];
world.rpc = (call) => {
  if (call.name === 'queue_storage_purge') {
    assert.equal(call.args.p_organization_id, ORGANIZATION_A);
    queued.push(...z.array(z.string()).length(1).parse(call.args.p_paths));
    return { data: null, error: null };
  }
  if (call.name === 'claim_storage_purge') {
    const data = queued
      .splice(0)
      .map((storage_path) => ({ id: id(), organization_id: ORGANIZATION_A, storage_path }));
    return { data, error: null };
  }
  if (call.name === 'complete_storage_purge') return { data: null, error: null };
  return realRpc(call);
};
const webTicket = await createDocumentUploadTicket({
  kind: 'job',
  jobId: assignedJobId,
  fileName: 'Zähler.jpg',
  fileSizeBytes: 9,
  mimeType: 'image/jpeg',
});
assert.ok(webTicket.success, JSON.stringify(webTicket));
const { documentId: webId, storagePath } = webTicket.ticket;
const webStaging = uploadStagingPath(ORGANIZATION_A, storagePath);
assert.deepEqual(queued, [webStaging]);
bucket.set(webStaging, photoBytes);
assert.deepEqual(await purgeDueStorageObjects(), { ok: true, purged: 1, failed: 0 });
assert.equal(bucket.has(webStaging), false, 'the purge left the abandoned upload');
const retry = await uploadDocumentDirect({
  file: new File([local], 'Zähler.jpg', { type: local.type }),
  target: { kind: 'job', jobId: assignedJobId },
  category: 'photo',
  expectedUploaderId: CALLER_ID,
  transferred: { documentId: webId, storagePath, version: null },
});
assert.ok(retry.status === 'saved' && retry.saved, JSON.stringify(retry));
assert.equal(transfer.sent, 1, 'a missing stage must send the local bytes once');
const [newStage] = queued;
assert.ok(newStage && newStage.startsWith(`${ORGANIZATION_A}/staging/${retry.saved.id}/`));
assert.equal(bucket.has(newStage), false, "the web's finalize kept its staging object");
// Even a PUT after finalize is covered by the ticket's queue entry.
bucket.set(newStage, { ...photoBytes, body: 'late-data' });
assert.deepEqual(await purgeDueStorageObjects(), { ok: true, purged: 1, failed: 0 });
assert.equal(bucket.has(newStage), false);
assert.deepEqual(bucket.get(retry.saved.storagePath), photoBytes);
