// The actual field sync route handler (POST /api/field-sync/v1/operations)
// with a `work_artifact.draft` operation over the in-memory database. A replay
// is a fresh request: a foreign organization's job id, a job the person is not
// assigned to, a foreign organization in the envelope and a revoked membership
// are refused before the database function; a failed read is a retry; a
// resend of a recorded operation reaches the function even after the
// assignment went, so it can answer `replayed`; the function's refusals keep
// their outcome class; and a bearer token and a cookie reach the same result.
// A draft the server cannot store as sent, by an unknown field, by text or a
// date the database cannot hold, or by a reference the organization does not
// hold, is refused; one with every field of the contract is taken.
import assert from 'node:assert/strict';
import { z } from '@/lib/zod';
import { WORK_ARTIFACT_KINDS } from '@werkflow/contracts/work-artifact-types';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { everyDraftField } from './work-artifact-draft-content';

const assignedJobId = '3c000000-0000-4000-8000-000000000020';
const unassignedJobId = '3c000000-0000-4000-8000-000000000021';
const foreignJobId = '3c000000-0000-4000-8000-000000000022';
const missingJobId = '3c000000-0000-4000-8000-000000000023';
const unassignedForeignJobId = '3c000000-0000-4000-8000-000000000024';
const recordedOperationId = '3c000000-0000-4000-8000-000000000050';
const accessToken = 'fixture-access-token';

const world = installActionWorld({
  jobs: [
    { id: assignedJobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: unassignedJobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: foreignJobId, organization_id: ORGANIZATION_B, project_id: null },
    { id: unassignedForeignJobId, organization_id: ORGANIZATION_B, project_id: null },
  ],
  job_assignments: [
    {
      id: '3c000000-0000-4000-8000-000000000030',
      organization_id: ORGANIZATION_A,
      job_id: assignedJobId,
      user_id: CALLER_ID,
    },
    // The caller's assignment in the other organization never opens its job from this one.
    {
      id: '3c000000-0000-4000-8000-000000000031',
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      user_id: CALLER_ID,
    },
  ],
  // A draft operation the server recorded before the office took its job from the caller.
  work_artifact_draft_operations: [
    { id: recordedOperationId, organization_id: ORGANIZATION_A, actor_id: CALLER_ID },
  ],
});
world.accessTokens = { [accessToken]: CALLER_ID };
const attached = { artifactId: 'unused', revisionId: 'unused', version: 3, replayed: false };
let attachAnswer: { data: unknown; error: { code?: string; message: string } | null } = {
  data: attached,
  error: null,
};
/** One operation the database refuses while it answers every other one with `attachAnswer`. */
let refusedInDatabase: { operationId: unknown; error: { code?: string; message: string } } | null = null;
/** What PostgREST and Postgres answer a call whose text or date they cannot hold; null for any other call. */
function unstorableAnswer(args: unknown): typeof attachAnswer | null {
  const body = JSON.stringify(args);
  // JSON escapes a surrogate only when it has no pair.
  if (/\\ud[89a-f]/.test(body))
    return { data: null, error: { code: 'PGRST102', message: 'Empty or invalid json' } };
  if (body.includes('\\u0000'))
    return { data: null, error: { code: '22P05', message: 'unsupported Unicode escape sequence' } };
  if (body.includes('"0000-'))
    return { data: null, error: { code: '22008', message: 'date/time field value out of range' } };
  return null;
}
world.rpc = ({ name, args }) => {
  assert.equal(name, 'attach_work_artifact_draft');
  if (refusedInDatabase !== null && args.p_operation_id === refusedInDatabase.operationId)
    return { data: null, error: refusedInDatabase.error };
  return unstorableAnswer(args) ?? attachAnswer;
};

const { POST } = await import('@/app/api/field-sync/v1/operations/route');

const capturedAt = '2026-11-09T07:00:00.000Z';
const sentAt = '2026-11-09T08:00:00.000Z';
let nextId = 0;
function id(): string {
  nextId += 1;
  return `3c000000-0000-4000-8000-00000001${String(nextId).padStart(4, '0')}`;
}

function draft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    artifactId: id(),
    revisionId: id(),
    authorId: CALLER_ID,
    jobId: assignedJobId,
    kind: 'work_report',
    visibility: 'internal_only',
    capturedAt,
    title: 'Heizung gewartet',
    content: { performedWork: 'Brenner gereinigt' },
    photos: [
      { linkId: id(), documentId: id() },
      { linkId: id(), documentId: id() },
    ],
    ...overrides,
  };
}

function operation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    operationId: id(),
    kind: 'work_artifact.draft',
    capturedAt,
    sentAt,
    organizationId: ORGANIZATION_A,
    payload: draft(),
    ...overrides,
  };
}

function cookieRequest(body: unknown): Request {
  return new Request('http://localhost/api/field-sync/v1/operations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: 'http://localhost',
    },
    body: JSON.stringify(body),
  });
}

function bearerRequest(body: unknown): Request {
  return new Request('http://localhost/api/field-sync/v1/operations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
}

/** The one operation result of a single-operation batch, through both authentications; they must agree. */
async function replayBoth(op: Record<string, unknown>): Promise<unknown> {
  const viaCookie = await POST(cookieRequest({ operations: [op] }));
  assert.equal(viaCookie.status, 200);
  const cookieBody: unknown = await viaCookie.json();
  // The bearer request carries no session: a signed-out cookie must not matter.
  const signedInAs = world.callerId;
  world.callerId = null;
  const viaBearer = await POST(bearerRequest({ operations: [op] }));
  world.callerId = signedInAs;
  assert.equal(viaBearer.status, 200);
  assert.deepEqual(await viaBearer.json(), cookieBody, 'bearer and cookie reach different results');
  return z.object({ results: z.array(z.unknown()).length(1) }).parse(cookieBody).results[0];
}

const forbidden = { outcome: 'rejected', code: 'forbidden' };
const invalid = { outcome: 'rejected', code: 'invalid' };

// An assigned field worker's draft is attached as a draft: the function gets
// the server's organization and user, the device's clocks, both photos and no
// submit; the same content hashes the same whatever the send time.
signInAs(world, 'employee');
const accepted = operation();
assert.deepEqual(await replayBoth(accepted), {
  operationId: accepted.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
const [cookieCall, bearerCall] = world.rpcCalls;
assert.ok(cookieCall && bearerCall);
assert.equal(cookieCall.args.p_organization_id, ORGANIZATION_A);
assert.equal(cookieCall.args.p_actor_id, CALLER_ID);
assert.equal(cookieCall.args.p_operation_id, accepted.operationId);
assert.equal(cookieCall.args.p_captured_at, capturedAt);
assert.equal(cookieCall.args.p_sent_at, sentAt);
assert.equal(cookieCall.args.p_job_id, assignedJobId);
assert.equal(z.array(z.unknown()).parse(cookieCall.args.p_photos).length, 2);
assert.equal('p_submit' in cookieCall.args, false, 'a draft operation carries no submit');
assert.match(z.string().parse(cookieCall.args.p_request_hash), /^[0-9a-f]{64}$/);
world.rpcCalls.length = 0;
await POST(cookieRequest({ operations: [{ ...accepted, sentAt: '2026-11-10T08:00:00.000Z' }] }));
assert.equal(world.rpcCalls[0]?.args.p_request_hash, cookieCall.args.p_request_hash);
await POST(cookieRequest({ operations: [{ ...accepted, capturedAt: '2026-11-09T07:30:00.000Z' }] }));
assert.notEqual(world.rpcCalls[1]?.args.p_request_hash, cookieCall.args.p_request_hash);

// A foreign organization's job id, a job that does not exist and a job the
// person is not assigned to are refused before the database function, as is
// an envelope that names another organization.
world.rpcCalls.length = 0;
for (const jobId of [foreignJobId, missingJobId, unassignedJobId]) {
  const refused = operation({ payload: draft({ jobId }) });
  assert.deepEqual(await replayBoth(refused), { operationId: refused.operationId, ...forbidden });
}
const foreignOrganization = operation({
  organizationId: ORGANIZATION_B,
  payload: draft({ jobId: foreignJobId }),
});
assert.deepEqual(await replayBoth(foreignOrganization), {
  operationId: foreignOrganization.operationId,
  outcome: 'rejected',
  code: 'organization_mismatch',
});

// A draft written by another person is never sent with this person's session: a sign-in of a
// coworker on the same phone leaves the draft waiting for its author, with no write.
const othersDraft = operation({ payload: draft({ authorId: '3c000000-0000-4000-8000-000000000099' }) });
assert.deepEqual(await replayBoth(othersDraft), {
  operationId: othersDraft.operationId,
  outcome: 'retry',
  code: 'unauthenticated',
});
assert.equal(world.rpcCalls.length, 0, "another person's draft reached the database function");

// A revoked membership refuses the whole request.
world.memberships = [];
for (const request of [
  cookieRequest({ operations: [operation()] }),
  bearerRequest({ operations: [operation()] }),
]) {
  const revoked = await POST(request);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), forbidden);
}
signInAs(world, 'employee');

// A draft that breaks the draft rules, asks for more than a draft, names a
// photo twice or names a project is refused as invalid.
for (const payload of [
  draft({ title: '' }),
  draft({ submit: true, submitActionId: id() }),
  draft({ correctsRevisionId: id(), correctionReason: 'Nachtrag' }),
  draft({ expectedVersion: 4 }),
  draft({ targetType: 'project', targetId: id() }),
  draft({
    photos: [
      { linkId: id(), documentId: assignedJobId },
      { linkId: id(), documentId: assignedJobId },
    ],
  }),
  // The same document, written in the other case.
  draft({
    photos: [
      { linkId: id(), documentId: assignedJobId },
      { linkId: id(), documentId: assignedJobId.toUpperCase() },
    ],
  }),
  draft({ photos: [{ linkId: id(), documentId: id(), storagePath: `${ORGANIZATION_B}/x.jpg` }] }),
  draft({ photos: Array.from({ length: 21 }, () => ({ linkId: id(), documentId: id() })) }),
]) {
  const refused = operation({ payload });
  assert.deepEqual(await replayBoth(refused), { operationId: refused.operationId, ...invalid });
}
assert.equal(world.rpcCalls.length, 0, 'a refused draft reached the database function');

// Every field the contract names reaches the database, for each kind: none is refused, none is lost.
const sentContentSchema = z.object({ measurementLines: z.array(z.unknown()) }).loose();
for (const kind of WORK_ARTIFACT_KINDS) {
  world.rpcCalls.length = 0;
  const complete = operation({ payload: draft({ kind, content: everyDraftField }) });
  assert.deepEqual(
    await replayBoth(complete),
    { operationId: complete.operationId, outcome: 'accepted', code: 'accepted' },
    `a complete ${kind} is refused`,
  );
  assert.deepEqual(
    sentContentSchema.parse(world.rpcCalls[0]?.args.p_content),
    {
      ...everyDraftField,
      measurementLines: everyDraftField.measurementLines.map((line) => ({ ...line, quantity: '2.5' })),
    },
    `a ${kind} lost a field`,
  );
}

/** Sends the draft before a good one: it is refused before the database, and the good one is not held up. */
async function assertRefusedAlone(payload: Record<string, unknown>, what: string): Promise<void> {
  world.rpcCalls.length = 0;
  const refused = operation({ payload });
  const next = operation();
  const response = await POST(cookieRequest({ operations: [refused, next] }));
  assert.deepEqual(
    await response.json(),
    {
      results: [
        { operationId: refused.operationId, ...invalid },
        { operationId: next.operationId, outcome: 'accepted', code: 'accepted' },
      ],
    },
    what,
  );
  assert.equal(world.rpcCalls.length, 1, `${what}: the refused draft reached the database function`);
}
const [everyLine] = everyDraftField.measurementLines;

// A field this server does not know is refused, never dropped from an accepted draft.
await assertRefusedAlone(
  draft({ content: { ...everyDraftField, boilerPressure: '1,5 bar' } }),
  'an unknown content field',
);
await assertRefusedAlone(
  draft({
    kind: 'measurement',
    content: { ...everyDraftField, measurementLines: [{ ...everyLine, diameter: '22' }] },
  }),
  'an unknown field of a measurement line',
);

// Text the database cannot hold is refused, never a retry the phone repeats forever: in the title,
// in every content field and in every field of a measurement line, for a kind that shows it or not.
for (const [name, unstorable] of [
  ['NUL', 'Rohr\u0000neu'],
  ['an unpaired high surrogate', 'Rohr neu \ud800'],
  ['an unpaired low surrogate', '\udc00 Rohr neu'],
] as const) {
  await assertRefusedAlone(draft({ title: unstorable }), `${name} in the title`);
  for (const [field, value] of Object.entries(everyDraftField)) {
    if (typeof value !== 'string') continue;
    await assertRefusedAlone(
      draft({ content: { ...everyDraftField, [field]: unstorable } }),
      `${name} in the content's ${field}`,
    );
  }
  for (const field of Object.keys(everyLine ?? {}))
    await assertRefusedAlone(
      draft({ content: { ...everyDraftField, measurementLines: [{ ...everyLine, [field]: unstorable }] } }),
      `${name} in a measurement line's ${field}`,
    );
}

// A date in year 0, which no Postgres date holds, is refused in every date and time of the draft.
for (const [field, value] of Object.entries(everyDraftField)) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) continue;
  const content = { ...everyDraftField, [field]: value.replace(/^\d{4}/, '0000') };
  // Without the start, only the year speaks against the end.
  if (field === 'visitEndedAt') Reflect.deleteProperty(content, 'visitStartedAt');
  await assertRefusedAlone(draft({ content }), `year 0 in the content's ${field}`);
}
await assertRefusedAlone(draft({ capturedAt: '0000-01-01T00:00:00.000Z' }), 'year 0 in „Erfasst am“');
// An offset can move an instant of year 1 into year 0.
await assertRefusedAlone(
  draft({ content: { ...everyDraftField, nextVisitAt: '0001-01-01T00:00:00+05:00' } }),
  'an offset into year 0',
);
// The written year 0 is refused too when its offset moves the instant into year 1.
await assertRefusedAlone(
  draft({ content: { ...everyDraftField, nextVisitAt: '0000-12-31T23:00:00-01:00' } }),
  'an offset out of year 0',
);

/**
 * Sends the operation before a good one; the database refuses it with `error`, or by its own dates.
 * Returns the verdict on the refused operation, then the one on the good operation, each found by its id.
 */
async function answersWithGoodDraftBehind(
  refused: Record<string, unknown>,
  error: { code?: string; message: string } | null,
): Promise<unknown> {
  refusedInDatabase = error && { operationId: refused.operationId, error };
  const next = operation();
  const response = await POST(cookieRequest({ operations: [refused, next] }));
  refusedInDatabase = null;
  const { results } = z
    .object({ results: z.array(z.looseObject({ operationId: z.string() })).length(2) })
    .parse(await response.json());
  const verdicts = new Map(results.map(({ operationId, ...verdict }) => [operationId, verdict]));
  return [refused, next].map(({ operationId }) => verdicts.get(z.string().parse(operationId)));
}
const acceptedVerdict = { outcome: 'accepted', code: 'accepted' };

// A site, an instruction or a responsible person the organization does not hold, because the office
// deleted it meanwhile or because it is another organization's or job's: one final answer that names
// the draft's own field and never which of the two it is. The good draft behind it is accepted.
for (const [message, reference] of [
  ['work_artifact_revision_site_org_mismatch', 'siteId'],
  ['work_artifact_revision_instruction_target_mismatch', 'instructionItemId'],
  ['work_artifact_defect_responsible_org_mismatch', 'responsibleEmployeeRecordId'],
] as const)
  assert.deepEqual(
    await answersWithGoodDraftBehind(operation(), { code: 'P0001', message }),
    [{ outcome: 'rejected', code: 'not_found', reference }, acceptedVerdict],
    message,
  );

// What the database can never store, although the schema let it pass, is refused too: a value out of
// its type's range or against a check. The same text or date fails on every resend.
for (const error of [
  { code: '22009', message: 'time zone displacement out of range' },
  { code: '22007', message: 'invalid input syntax for type timestamp with time zone' },
  { code: '23514', message: 'violates check constraint "work_artifact_defect_details_description_check"' },
])
  assert.deepEqual(
    await answersWithGoodDraftBehind(operation(), error),
    [invalid, acceptedVerdict],
    error.message,
  );
for (const year0 of [
  operation({ capturedAt: '0000-01-01T00:00:00.000Z' }),
  operation({ sentAt: '0000-01-01T00:00:00.000Z' }),
])
  assert.deepEqual(await answersWithGoodDraftBehind(year0, null), [invalid, acceptedVerdict]);
// A measurement line's id that another line holds, and a revision attached under another operation.
for (const constraint of [
  'work_artifact_measurement_lines_pkey',
  'work_artifact_draft_operations_revision_unique',
])
  assert.deepEqual(
    await answersWithGoodDraftBehind(operation(), {
      code: '23505',
      message: `duplicate key value violates unique constraint "${constraint}"`,
    }),
    [{ outcome: 'rejected', code: 'idempotency_conflict' }, acceptedVerdict],
    constraint,
  );

// An outage says nothing about the draft: it and the rest of the batch wait. So does a reference
// deleted between the database's check and its write; the resend meets the check.
for (const error of [
  { message: 'TypeError: fetch failed' },
  { code: '57014', message: 'canceling statement due to statement timeout' },
  { code: '40P01', message: 'deadlock detected' },
  { code: '53300', message: 'sorry, too many clients already' },
  { code: 'PGRST002', message: 'Could not query the database for the schema cache' },
  { code: '23503', message: 'violates foreign key constraint "work_artifact_revisions_site_id_fkey"' },
])
  assert.deepEqual(
    await answersWithGoodDraftBehind(operation(), error),
    [
      { outcome: 'retry', code: 'unavailable' },
      { outcome: 'retry', code: 'unavailable' },
    ],
    error.message,
  );
world.rpcCalls.length = 0;

// An office role needs no assignment, but the job must be the organization's.
signInAs(world, 'buero');
const office = operation({ payload: draft({ jobId: unassignedJobId }) });
assert.deepEqual(await replayBoth(office), {
  operationId: office.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
const officeForeign = operation({ payload: draft({ jobId: foreignJobId }) });
assert.deepEqual(await replayBoth(officeForeign), { operationId: officeForeign.operationId, ...forbidden });
signInAs(world, 'employee');

// A read that cannot complete is a retry, never a refusal, and the rest of the batch waits.
world.rpcCalls.length = 0;
for (const table of ['work_artifact_draft_operations', 'jobs', 'job_assignments']) {
  world.failingTables.add(table);
  const unread = operation();
  const waiting = operation();
  const readFailure = await POST(cookieRequest({ operations: [unread, waiting] }));
  assert.deepEqual(await readFailure.json(), {
    results: [
      { operationId: unread.operationId, outcome: 'retry', code: 'unavailable' },
      { operationId: waiting.operationId, outcome: 'retry', code: 'unavailable' },
    ],
  });
  world.failingTables.delete(table);
}
assert.equal(world.rpcCalls.length, 0);

// A resend of a recorded operation reaches the function without the job
// check, so the person learns the draft arrived after the office took the job.
attachAnswer = { data: { ...attached, replayed: true }, error: null };
const resent = operation({ operationId: recordedOperationId, payload: draft({ jobId: unassignedJobId }) });
assert.deepEqual(await replayBoth(resent), {
  operationId: recordedOperationId,
  outcome: 'replayed',
  code: 'replayed',
});
assert.equal(world.rpcCalls.length, 2);

// An online save whose answer was lost wrote the draft's revision; the device then sends the draft
// under a new operation id. The function adopts the author's own revision and answers replayed, so
// the device removes its copy instead of showing a refusal.
world.rpcCalls.length = 0;
attachAnswer = { data: { ...attached, replayed: true }, error: null };
const savedOnline = draft({ photos: [] });
const afterLostAnswer = operation({ payload: savedOnline });
assert.deepEqual(await replayBoth(afterLostAnswer), {
  operationId: afterLostAnswer.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
assert.equal(world.rpcCalls[0]?.args.p_revision_id, savedOnline.revisionId);

// The same lost answer, but the draft changed after that save (or the revision carries no draft
// marker): the function refuses to adopt it, and the device learns a version conflict, never
// `replayed`, so it keeps the draft.
world.rpcCalls.length = 0;
attachAnswer = { data: null, error: { message: 'work_artifact_stale_version' } };
const changedSinceSave = operation({ payload: draft({ photos: [] }) });
assert.deepEqual(await replayBoth(changedSinceSave), {
  operationId: changedSinceSave.operationId,
  outcome: 'conflict',
  code: 'version_conflict',
});
assert.equal(world.rpcCalls[0]?.args.p_captured_at, changedSinceSave.capturedAt);

// The database function's refusals keep their outcome class.
for (const [message, expected] of [
  ['work_artifact_not_authorized', forbidden],
  ['work_artifact_draft_photo_invalid', invalid],
  ['work_artifact_draft_idempotency_conflict', { outcome: 'rejected', code: 'idempotency_conflict' }],
  ['work_artifact_revision_idempotency_conflict', { outcome: 'rejected', code: 'idempotency_conflict' }],
  ['work_artifact_stale_version', { outcome: 'conflict', code: 'version_conflict' }],
  ['work_artifact_is_voided', { outcome: 'conflict', code: 'office_changed' }],
  ['connection reset', { outcome: 'retry', code: 'unavailable' }],
] as const) {
  attachAnswer = { data: null, error: { message } };
  const refused = operation();
  assert.deepEqual(await replayBoth(refused), { operationId: refused.operationId, ...expected });
}

// X-WerkFlow-Organization selects a membership with that membership's own role: Büro in
// one organization never carries into another where the caller is an employee.
attachAnswer = { data: attached, error: null };
world.memberships = [
  { orgId: ORGANIZATION_A, role: 'buero' },
  { orgId: ORGANIZATION_B, role: 'employee' },
];
world.callerId = null;
async function sendSelected(op: Record<string, unknown>, organizationId: string): Promise<unknown> {
  const request = bearerRequest({ operations: [op] });
  request.headers.set('X-WerkFlow-Organization', organizationId);
  const response = await POST(request);
  assert.equal(response.status, 200);
  return z.object({ results: z.array(z.unknown()).length(1) }).parse(await response.json()).results[0];
}
world.rpcCalls.length = 0;
const asEmployee = operation({
  organizationId: ORGANIZATION_B,
  payload: draft({ jobId: unassignedForeignJobId }),
});
assert.deepEqual(await sendSelected(asEmployee, ORGANIZATION_B), {
  operationId: asEmployee.operationId,
  ...forbidden,
});
assert.equal(world.rpcCalls.length, 0, 'the selected employee membership reached the database function');
const asOffice = operation({ payload: draft({ jobId: unassignedJobId }) });
assert.deepEqual(await sendSelected(asOffice, ORGANIZATION_A), {
  operationId: asOffice.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
signInAs(world, 'employee');
