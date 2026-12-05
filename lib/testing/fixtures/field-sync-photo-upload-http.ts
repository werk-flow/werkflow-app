// The actual field sync route handlers of a job photo's upload, over the
// in-memory database and an in-memory bucket behind the actual storage
// adapter: the ticket (POST /api/field-sync/v1/uploads), the upload state
// (GET /api/field-sync/v1/uploads/{documentId}) and the `document.register`
// operation (POST /api/field-sync/v1/operations). The device creates the
// document id; the server derives its one key. A renewed ticket signs the same
// key and never replaces the bytes; a ticket and a state read for another
// person's id, a foreign job or after a revoked membership are refused; a
// registration before the upload writes nothing; a document id registers once
// and a resend answers replayed.
import assert from 'node:assert/strict';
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
const tableOf = (name: string): Record<string, unknown>[] => {
  const rows = world.tables[name];
  assert.ok(rows, `${name} is not in this fixture`);
  return rows;
};
world.rpc = ({ name, args }) => {
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  assert.equal(name, 'finalize_document_upload');
  const documentId = String(args.p_document_id);
  if (tableOf('documents').some((row) => row.id === documentId))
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
  `${ORGANIZATION_A}/staging/${documentId}/${userId}/foto`;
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

// An assigned field worker's first ticket reserves the id's one key: the URL signs a PUT of exactly
// that staging key with the content type pinned, and an empty placeholder marks the reservation.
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
assert.match(signed.searchParams.get('X-Amz-SignedHeaders') ?? '', /content-type/);
assert.ok(Date.parse(issued.expiresAt) > Date.now(), 'the ticket expired at issue');
assert.deepEqual(Object.keys(ticketSchema.strict().parse(firstTicket.body)).sort(), [
  'contentType',
  'documentId',
  'expiresAt',
  'uploadUrl',
]);
assert.deepEqual([...bucket.keys()], [ownKey], 'a ticket wrote outside its own staging key');
assert.equal(bucket.get(ownKey)?.body, '', 'the placeholder holds bytes');
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'reserved' } });

// The device puts its bytes. A renewed ticket signs the same key again and never replaces them.
bucket.set(ownKey, photoBytes);
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'uploaded' } });
const renewed = await ticket({ ...first, contentType: 'image/png' });
assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
assert.equal(
  decodeURIComponent(new URL(ticketSchema.parse(renewed.body).uploadUrl).pathname),
  signed.pathname,
);
assert.deepEqual(bucket.get(ownKey), photoBytes, 'a renewed ticket replaced the uploaded bytes');
assert.deepEqual([...bucket.keys()], [ownKey], 'a renewed ticket issued a second key');

// A job the person is not assigned to, a foreign organization's job and a file no phone photo is
// get no ticket, and write nothing.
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
assert.deepEqual([...bucket.keys()], [ownKey], 'a refused ticket wrote a placeholder');

// A coworker's id: the coworker's ticket reserves it; the person's ticket and state read are refused.
signInAsPerson(COWORKER_ID, 'employee');
const coworkerPhoto = photoRequest();
const coworkerDocumentId = String(coworkerPhoto.documentId);
assert.equal((await ticket(coworkerPhoto)).status, 200);
signInAsPerson(CALLER_ID, 'employee');
assert.deepEqual(await ticket(coworkerPhoto), { status: 403, body: forbidden });
assert.deepEqual(await state(coworkerDocumentId), { status: 403, body: forbidden });
assert.equal(
  bucket.has(stagingKey(CALLER_ID, coworkerDocumentId)),
  false,
  "a ticket for another person's id wrote a key",
);

// A revoked membership refuses the ticket and the state read as a whole.
world.memberships = [];
assert.deepEqual(await ticket(photoRequest()), { status: 403, body: forbidden });
assert.deepEqual(await state(documentId), { status: 403, body: forbidden });
signInAsPerson(CALLER_ID, 'employee');

// An id nobody used reads `none`; the state read answers no HEAD request.
const unused = id();
assert.deepEqual(await state(unused), { status: 200, body: { documentId: unused, state: 'none' } });
assert.equal((await headState()).status, 405);

// A registration before the upload writes nothing: with only the ticket's placeholder, or with no
// ticket at all, the device learns that storage holds no bytes and keeps the photo.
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
signInAsPerson(CALLER_ID, 'employee');

// A foreign organization's job and a job the person is not assigned to are refused, each by its code.
for (const [jobId, expected] of [
  [foreignJobId, { outcome: 'rejected', code: 'not_found' }],
  [unassignedJobId, forbidden],
] as const) {
  const refused = register({ documentId: id(), jobId });
  assert.deepEqual(await send(refused), { operationId: refused.operationId, ...expected });
}
assert.equal(registrations().length, 0, 'a refused registration reached the database function');

// The uploaded photo registers once, under the server's organization, person, job and a key of its
// own beside the staged one, never the staging key.
const accepted = register({ documentId });
assert.deepEqual(await send(accepted), {
  operationId: accepted.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
const [registration] = registrations();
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
  new RegExp(`^${ORGANIZATION_A}/${documentId}/${CALLER_ID}/[0-9a-f-]{36}-foto$`),
);
assert.equal(bucket.has(ownKey), false, 'the staged upload outlived its registration');
assert.deepEqual(await state(documentId), { status: 200, body: { documentId, state: 'registered' } });

// A resend answers replayed, also after the office took the job from the person; the same id with
// another job or file name is an idempotency conflict. None reaches the function again.
assert.deepEqual(await send(accepted), {
  operationId: accepted.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
const resentUnderNewId = register({ documentId });
assert.deepEqual(await send(resentUnderNewId), {
  operationId: resentUnderNewId.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
const afterLoss = photoRequest();
assert.equal((await ticket(afterLoss)).status, 200);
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
assert.equal(registrations().length, 1, 'a resend registered the photo again');
// A registered id takes no new bytes.
assert.deepEqual(await ticket(first), {
  status: 409,
  body: { outcome: 'rejected', code: 'idempotency_conflict' },
});

// Without the assignment, a photo the person uploaded on an earlier ticket is refused, and its
// staged bytes go (the upload flow's rule for a registration refused before the copy).
bucket.set(stagingKey(CALLER_ID, String(afterLoss.documentId)), photoBytes);
const lost = register({ documentId: afterLoss.documentId });
assert.deepEqual(await send(lost), { operationId: lost.operationId, ...forbidden });
assert.equal(bucket.has(stagingKey(CALLER_ID, String(afterLoss.documentId))), false);
assert.ok(removedAssignment);
assignments.push(removedAssignment);

// The office needs no assignment: Büro reserves a photo on any job of its organization.
signInAs(world, 'buero');
assert.equal((await ticket(photoRequest({ jobId: unassignedJobId }))).status, 200);
assert.deepEqual(await ticket(photoRequest({ jobId: foreignJobId })), {
  status: 404,
  body: { outcome: 'rejected', code: 'not_found' },
});

// The coworker uploads and registers their photo; the person cannot register it or read its state.
signInAsPerson(COWORKER_ID, 'employee');
bucket.set(stagingKey(COWORKER_ID, coworkerDocumentId), photoBytes);
const coworkerRegistration = register({ documentId: coworkerDocumentId, uploaderId: COWORKER_ID });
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
assert.equal(registrations().length, 2);

// A read that cannot complete is a retry, never a state or a refusal.
world.failingTables.add('document_audit_events');
assert.deepEqual(await state(documentId), { status: 503, body: { outcome: 'retry', code: 'unavailable' } });
assert.deepEqual(await ticket(photoRequest()), {
  status: 503,
  body: { outcome: 'retry', code: 'unavailable' },
});
world.failingTables.delete('document_audit_events');
world.failingTables.add('documents');
const unread = register({ documentId });
assert.deepEqual(await send(unread), {
  operationId: unread.operationId,
  outcome: 'retry',
  code: 'unavailable',
});
world.failingTables.delete('documents');
