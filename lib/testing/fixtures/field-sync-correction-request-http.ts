// The actual field sync route handler (POST /api/field-sync/v1/operations)
// with a `time.correction_request` operation over the in-memory database. The
// phone files a Zeitkorrektur of the caller's own time only: another person's
// record or entry, a reassignment (for every role), a foreign organization's
// record or envelope and a revoked membership are refused before the database
// function, as is a proposal into a closed period. The kind and the web's
// Server Action file the same request for the same input through one core,
// and a resend under the same operation id, from either, files nothing twice;
// other content under that id answers idempotency_conflict. A failed read is a
// retry, and the database function's refusals keep their outcome class. A
// source version the phone read that the office has since changed is a
// version_conflict, and nothing is filed.
//
// The database function's attempt claim (supabase/tests/
// time_correction_request_claim.sql) is modeled here: one actor and one
// submitted request per operation id, else `attempt_changed`.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { z } from '@/lib/zod';
import { canonicalize } from '@/lib/format/canonical-json';
import { ownTimeSchema } from '@werkflow/contracts/own-time';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

// Hex letters, so the uppercase spelling of the caller's record differs.
const ownRecordId = '71500000-0000-4000-8000-00000000000a';
const coworkerId = '71500000-0000-4000-8000-000000000002';
const coworkerRecordId = '71500000-0000-4000-8000-000000000003';
const foreignUserId = '71500000-0000-4000-8000-000000000004';
const foreignRecordId = '71500000-0000-4000-8000-000000000005';
const ownEntryId = '71500000-0000-4000-8000-000000000006';
const versionedEntryId = '71500000-0000-4000-8000-00000000000b';
const coworkerEntryId = '71500000-0000-4000-8000-000000000007';
const accessToken = 'fixture-access-token';

const recordedEntry = (id: string, userId: string) => ({
  id,
  organization_id: ORGANIZATION_A,
  user_id: userId,
  entry_type: 'clock_in',
  timestamp: '2026-10-20T05:00:00.000Z',
  job_id: null,
  is_manual: false,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  created_at: '2026-10-20T05:00:00.000Z',
  updated_at: '2026-10-20T05:00:00.000Z',
});

const world = installActionWorld({
  employee_records: [
    { id: ownRecordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID },
    { id: coworkerRecordId, organization_id: ORGANIZATION_A, user_id: coworkerId },
    { id: foreignRecordId, organization_id: ORGANIZATION_B, user_id: foreignUserId },
  ],
  organization_members: [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' },
    { organization_id: ORGANIZATION_A, user_id: coworkerId, role: 'employee' },
    { organization_id: ORGANIZATION_B, user_id: foreignUserId, role: 'employee' },
  ],
  time_entries: [
    recordedEntry(ownEntryId, CALLER_ID),
    recordedEntry(coworkerEntryId, coworkerId),
    recordedEntry(versionedEntryId, CALLER_ID),
  ],
  time_periods: [
    {
      id: '71500000-0000-4000-8000-000000000008',
      organization_id: ORGANIZATION_A,
      state: 'closed',
      period_start_date: '2026-09-01',
      period_end_date: '2026-09-30',
    },
  ],
  time_correction_events: [],
});
world.accessTokens = { [accessToken]: CALLER_ID };
mock.module('@/lib/time-corrections/approved-projection', () => ({
  loadApprovedCorrectionProjection: async () => [],
}));

const rpcArgsSchema = z.object({
  p_operation_id: z.string(),
  p_actor_id: z.string(),
  p_organization_id: z.string(),
  p_request: z.unknown(),
});
let rpcFailure: string | null = null;
let filed = 0;
world.rpc = ({ name, args }) => {
  assert.equal(name, 'create_time_correction_request');
  if (rpcFailure) return { data: null, error: { code: 'P0001', message: rpcFailure } };
  const call = rpcArgsSchema.parse(args);
  const events = tableRows(world, 'time_correction_events');
  const existing = events.find((event) => event.operation_id === call.p_operation_id);
  const request = JSON.stringify(canonicalize(call.p_request));
  if (existing) {
    if (existing.actor_id !== call.p_actor_id || existing.request !== request)
      return { data: null, error: { code: 'P0001', message: 'attempt_changed' } };
    return { data: { requestId: existing.request_id, status: 'submitted', replayed: true }, error: null };
  }
  filed += 1;
  const requestId = `71500000-0000-4000-8000-1000000000${String(filed).padStart(2, '0')}`;
  events.push({
    operation_id: call.p_operation_id,
    organization_id: call.p_organization_id,
    actor_id: call.p_actor_id,
    request_id: requestId,
    request,
  });
  return { data: { requestId, status: 'submitted', replayed: false }, error: null };
};

const { POST } = await import('@/app/api/field-sync/v1/operations/route');
const { GET: readTime } = await import('@/app/api/field-sync/v1/time/route');
const { submitTimeCorrection } = await import('@/lib/time-corrections/actions');
const { submitTimeCorrectionSchema } = await import('@/lib/time-corrections/validation');
const { TIME_CORRECTION_FAILURE_MESSAGES } = await import('@/lib/time-corrections/messages');

const capturedAt = '2026-10-21T07:00:00.000Z';
const sentAt = '2026-10-21T08:00:00.000Z';
let nextId = 0;
function id(): string {
  nextId += 1;
  return `71500000-0000-4000-8000-2000000${String(nextId).padStart(5, '0')}`;
}

/** A forgotten day of the caller's own time: clocked in at 07:00 and out at 15:30 (Berlin). */
function missedDay(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    subjectEmployeeRecordId: ownRecordId,
    kind: 'missed_clock',
    reason: 'Einstempeln vergessen',
    source: null,
    proposedFacts: [
      {
        factId: 'start',
        employeeRecordId: ownRecordId,
        entryType: 'clock_in',
        timestamp: '2026-10-19T07:00:00+02:00',
      },
      {
        factId: 'end',
        employeeRecordId: ownRecordId,
        entryType: 'clock_out',
        timestamp: '2026-10-19T15:30:00+02:00',
      },
    ],
    ...overrides,
  };
}

function operation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    operationId: id(),
    kind: 'time.correction_request',
    capturedAt,
    sentAt,
    organizationId: ORGANIZATION_A,
    payload: missedDay(),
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

const resultsSchema = z.object({ results: z.array(z.unknown()).length(1) });

async function send(request: Request): Promise<unknown> {
  const response = await POST(request);
  assert.equal(response.status, 200);
  return resultsSchema.parse(await response.json()).results[0];
}

/** The one result of a refused operation through both authentications; they must agree. */
async function refusedBoth(op: Record<string, unknown>): Promise<unknown> {
  const viaCookie = await send(cookieRequest({ operations: [op] }));
  // The bearer request carries no session: a signed-out cookie must not matter.
  const signedInAs = world.callerId;
  world.callerId = null;
  const viaBearer = await send(bearerRequest({ operations: [op] }));
  world.callerId = signedInAs;
  assert.deepEqual(viaBearer, viaCookie, 'bearer and cookie reach different results');
  return viaCookie;
}

const forbidden = { outcome: 'rejected', code: 'forbidden' };
const invalid = { outcome: 'rejected', code: 'invalid' };

// The caller's own forgotten day is filed as a request: the function gets the
// server's organization and user, the envelope's operation id and the
// submitted content, which the claim compares on a resend.
signInAs(world, 'employee');
setSystemTime(new Date(sentAt));
const filedDay = operation();
assert.deepEqual(await send(bearerRequest({ operations: [filedDay] })), {
  operationId: filedDay.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
const [firstCall] = world.rpcCalls;
assert.ok(firstCall);
assert.equal(firstCall.args.p_organization_id, ORGANIZATION_A);
assert.equal(firstCall.args.p_actor_id, CALLER_ID);
assert.equal(firstCall.args.p_operation_id, filedDay.operationId);
assert.equal(firstCall.args.p_subject_employee_record_id, ownRecordId);
assert.equal(
  z.object({ subjectEmployeeRecordId: z.string() }).parse(firstCall.args.p_request).subjectEmployeeRecordId,
  ownRecordId,
);
assert.ok(
  !JSON.stringify(firstCall.args.p_request).includes(z.string().parse(filedDay.operationId)),
  'the request carries its key',
);

// The filed operation still replays after its times have aged out of a new request.
setSystemTime(new Date('2036-10-20T08:00:00Z'));
// A resend after a lost answer is replayed, through either authentication and
// whatever its send time; the same operation id with other content is no resend.
assert.deepEqual(
  await send(cookieRequest({ operations: [{ ...filedDay, sentAt: '2026-10-21T09:00:00.000Z' }] })),
  {
    operationId: filedDay.operationId,
    outcome: 'replayed',
    code: 'replayed',
  },
);
assert.deepEqual(
  await send(
    bearerRequest({ operations: [{ ...filedDay, payload: missedDay({ reason: 'Ausstempeln vergessen' }) }] }),
  ),
  { operationId: filedDay.operationId, outcome: 'rejected', code: 'idempotency_conflict' },
);
const tooOld = operation();
assert.deepEqual(
  await send(bearerRequest({ operations: [tooOld] })),
  { operationId: tooOld.operationId, ...invalid },
  'a new correction cannot set time more than ten years back',
);
assert.equal(filed, 1, 'a resend or an out-of-range correction filed a second request');
setSystemTime(new Date(sentAt));

// The web's Server Action and the kind file the same request for the same
// input: one core, so every argument but the operation id is the same. A web
// retry of the phone's operation id files nothing twice.
world.rpcCalls.length = 0;
const webOperationId = id();
assert.deepEqual(
  await submitTimeCorrection(
    submitTimeCorrectionSchema.parse({
      ...missedDay(),
      organizationId: ORGANIZATION_A,
      operationId: webOperationId,
    }),
  ),
  { success: true, requestId: '71500000-0000-4000-8000-100000000002', status: 'submitted', replayed: false },
);
const [webCall] = world.rpcCalls;
assert.ok(webCall);
assert.deepEqual(
  { ...webCall.args, p_operation_id: filedDay.operationId },
  firstCall.args,
  'the web and the phone file different requests for the same input',
);
assert.deepEqual(
  await submitTimeCorrection(
    submitTimeCorrectionSchema.parse({
      ...missedDay(),
      organizationId: ORGANIZATION_A,
      operationId: filedDay.operationId,
    }),
  ),
  { success: true, requestId: '71500000-0000-4000-8000-100000000001', status: 'submitted', replayed: true },
);
assert.equal(filed, 2);

// A resend never rebuilds its proposal from recorded time that changed since
// the first send: after the office removed the entry a filed deletion named,
// the resend still answers replayed, and other content under its id still
// answers idempotency_conflict.
const deletion = operation({
  payload: missedDay({ kind: 'delete', source: { kind: 'legacy_entry', id: ownEntryId }, proposedFacts: [] }),
});
assert.deepEqual(await send(bearerRequest({ operations: [deletion] })), {
  operationId: deletion.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
world.tables.time_entries = tableRows(world, 'time_entries').filter((entry) => entry.id !== ownEntryId);
assert.deepEqual(await send(bearerRequest({ operations: [deletion] })), {
  operationId: deletion.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
assert.deepEqual(
  await send(
    bearerRequest({ operations: [{ ...deletion, payload: missedDay({ reason: 'Doppelt gestempelt' }) }] }),
  ),
  { operationId: deletion.operationId, outcome: 'rejected', code: 'idempotency_conflict' },
);
assert.equal(filed, 3);

// Only the caller's own time, whatever the role: another person's record, a
// fact or entry of another person, a foreign organization's record and a
// reassignment are refused before the database function. The web still lets
// Admin and Büro file for others; the phone never does.
world.rpcCalls.length = 0;
const coworkerFact = {
  factId: 'other',
  employeeRecordId: coworkerRecordId,
  entryType: 'clock_in',
  timestamp: '2026-10-19T07:00:00+02:00',
};
for (const role of ['employee', 'buero', 'admin'] as const) {
  signInAs(world, role);
  for (const payload of [
    missedDay({
      subjectEmployeeRecordId: coworkerRecordId,
      proposedFacts: [{ ...coworkerFact, factId: 'start' }],
    }),
    missedDay({
      subjectEmployeeRecordId: foreignRecordId,
      proposedFacts: [{ ...coworkerFact, employeeRecordId: foreignRecordId }],
    }),
    missedDay({
      kind: 'reassign',
      source: { kind: 'legacy_entry', id: ownEntryId },
      proposedFacts: [coworkerFact],
    }),
    missedDay({ kind: 'delete', source: { kind: 'legacy_entry', id: coworkerEntryId }, proposedFacts: [] }),
  ]) {
    const refused = operation({ payload });
    assert.deepEqual(await refusedBoth(refused), { operationId: refused.operationId, ...forbidden }, role);
  }
}
// A fact for a coworker inside the caller's own request is a malformed proposal.
signInAs(world, 'employee');
const namesCoworker = operation({ payload: missedDay({ proposedFacts: [coworkerFact] }) });
assert.deepEqual(await refusedBoth(namesCoworker), { operationId: namesCoworker.operationId, ...invalid });
assert.equal(world.rpcCalls.length, 0, "another person's time reached the database function");

// An envelope naming another organization is refused, never switched to.
const foreignEnvelope = operation({ organizationId: ORGANIZATION_B });
assert.deepEqual(await refusedBoth(foreignEnvelope), {
  operationId: foreignEnvelope.operationId,
  outcome: 'rejected',
  code: 'organization_mismatch',
});

// A proposal into a closed month is refused before anything is written.
const closedMonth = operation({
  payload: missedDay({
    proposedFacts: [
      {
        factId: 'start',
        employeeRecordId: ownRecordId,
        entryType: 'clock_in',
        timestamp: '2026-09-15T07:00:00+02:00',
      },
      {
        factId: 'end',
        employeeRecordId: ownRecordId,
        entryType: 'clock_out',
        timestamp: '2026-09-15T15:30:00+02:00',
      },
    ],
  }),
});
assert.deepEqual(await refusedBoth(closedMonth), {
  operationId: closedMonth.operationId,
  outcome: 'rejected',
  code: 'closed_period',
});
assert.equal(world.rpcCalls.length, 0, 'a refused proposal reached the database function');

// A payload that names its own organization or operation id, or breaks the
// correction rules, is refused as invalid.
for (const payload of [
  { ...missedDay(), organizationId: ORGANIZATION_A },
  { ...missedDay(), operationId: id() },
  missedDay({ reason: '' }),
  // Text Postgres cannot hold.
  missedDay({ reason: 'Einstempeln\u0000vergessen' }),
  missedDay({ reason: 'Einstempeln vergessen \ud83d' }),
  missedDay({ kind: 'edit' }),
]) {
  const refused = operation({ payload });
  assert.deepEqual(await refusedBoth(refused), { operationId: refused.operationId, ...invalid });
}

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
assert.equal(world.rpcCalls.length, 0);

// A clock-out at Berlin midnight closes the day before, as on application: a
// day of August 31 that ends at the midnight opening the closed September is filed.
const endsAtMidnight = operation({
  payload: missedDay({
    proposedFacts: [
      {
        factId: 'start',
        employeeRecordId: ownRecordId,
        entryType: 'clock_in',
        timestamp: '2026-08-31T20:00:00+02:00',
      },
      {
        factId: 'end',
        employeeRecordId: ownRecordId,
        entryType: 'clock_out',
        timestamp: '2026-09-01T00:00:00+02:00',
      },
    ],
  }),
});
assert.deepEqual(await send(bearerRequest({ operations: [endsAtMidnight] })), {
  operationId: endsAtMidnight.operationId,
  outcome: 'accepted',
  code: 'accepted',
});

// A client that spells the caller's own record in uppercase files its own time.
const upperRecordId = ownRecordId.toUpperCase();
const upperCase = operation({
  payload: missedDay({
    subjectEmployeeRecordId: upperRecordId,
    proposedFacts: [
      {
        factId: 'start',
        employeeRecordId: upperRecordId,
        entryType: 'clock_in',
        timestamp: '2026-10-12T07:00:00+02:00',
      },
      {
        factId: 'end',
        employeeRecordId: ownRecordId,
        entryType: 'clock_out',
        timestamp: '2026-10-12T15:30:00+02:00',
      },
    ],
  }),
});
assert.deepEqual(await send(bearerRequest({ operations: [upperCase] })), {
  operationId: upperCase.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
assert.equal(world.rpcCalls.at(-1)?.args.p_subject_employee_record_id, ownRecordId);
world.rpcCalls.length = 0;

// A read that cannot complete is a retry, never a refusal, and the rest of the batch waits.
for (const table of ['employee_records', 'time_periods', 'time_timeline_revisions']) {
  world.failingTables.add(table);
  const unread = operation();
  const waiting = operation();
  const response = await POST(cookieRequest({ operations: [unread, waiting] }));
  assert.deepEqual(await response.json(), {
    results: [
      { operationId: unread.operationId, outcome: 'retry', code: 'unavailable' },
      { operationId: waiting.operationId, outcome: 'retry', code: 'unavailable' },
    ],
  });
  world.failingTables.delete(table);
}
assert.equal(world.rpcCalls.length, 0);

// A proposed fact's job that cannot be read is a retry; a job that does not exist stays forbidden.
const onJob = (): Record<string, unknown> =>
  operation({
    payload: missedDay({
      proposedFacts: [
        {
          factId: 'start',
          employeeRecordId: ownRecordId,
          entryType: 'clock_in',
          timestamp: '2026-10-19T07:00:00+02:00',
          jobId: '71500000-0000-4000-8000-000000000009',
          activityKind: 'work',
        },
        {
          factId: 'end',
          employeeRecordId: ownRecordId,
          entryType: 'clock_out',
          timestamp: '2026-10-19T15:30:00+02:00',
        },
      ],
    }),
  });
world.failingTables.add('jobs');
const jobUnread = onJob();
assert.deepEqual(await send(bearerRequest({ operations: [jobUnread] })), {
  operationId: jobUnread.operationId,
  outcome: 'retry',
  code: 'unavailable',
});
world.failingTables.delete('jobs');
const jobMissing = onJob();
assert.deepEqual(await refusedBoth(jobMissing), { operationId: jobMissing.operationId, ...forbidden });
assert.equal(world.rpcCalls.length, 0);

// The database function's refusals keep their outcome class.
for (const [message, expected] of [
  ['period_closed', { outcome: 'rejected', code: 'closed_period' }],
  ['time_correction_source_stale_or_wrong_subject', { outcome: 'conflict', code: 'version_conflict' }],
  // A source an approved correction already applied, refused at filing.
  ['time_correction_source_already_applied', { outcome: 'conflict', code: 'version_conflict' }],
  ['time_correction_timeline_changed', { outcome: 'conflict', code: 'version_conflict' }],
  ['time_correction_idempotency_conflict', { outcome: 'rejected', code: 'idempotency_conflict' }],
  ['attempt_changed', { outcome: 'rejected', code: 'idempotency_conflict' }],
  // A new operation for a source another open request already covers is no transient failure.
  [
    'duplicate key value violates unique constraint "time_correction_requests_open_scope_unique"',
    { outcome: 'conflict', code: 'version_conflict' },
  ],
  // Another correction call took the operation id while this request was written.
  [
    'duplicate key value violates unique constraint "time_correction_events_operation_id_key"',
    { outcome: 'rejected', code: 'idempotency_conflict' },
  ],
  // An immediate application under an operation id another organization's call took meanwhile.
  [
    'duplicate key value violates unique constraint "time_correction_applications_operation_id_key"',
    { outcome: 'rejected', code: 'idempotency_conflict' },
  ],
  ['time_correction_not_responsible', forbidden],
  ['connection reset', { outcome: 'retry', code: 'unavailable' }],
] as const) {
  rpcFailure = message;
  const refused = operation();
  assert.deepEqual(await refusedBoth(refused), { operationId: refused.operationId, ...expected }, message);
}
// The web files the same refusal as the stale source its dialogs explain.
rpcFailure = 'time_correction_source_already_applied';
assert.deepEqual(
  await submitTimeCorrection(
    submitTimeCorrectionSchema.parse({ ...missedDay(), organizationId: ORGANIZATION_A, operationId: id() }),
  ),
  { success: false, error: 'time_correction_stale_source' },
);
assert.equal(
  TIME_CORRECTION_FAILURE_MESSAGES.time_correction_stale_source,
  'Der ursprüngliche Eintrag hat sich geändert. Bitte lade neu.',
);
rpcFailure = null;

// The phone files an edit with the version its own time read gave the entry.
// While the entry is unchanged it is filed; once the office changed the entry,
// a request built on the earlier read answers version_conflict and files
// nothing, through either authentication. A resend of the request filed before
// the change still answers replayed, and a payload without a version files as
// before. A change between this check and the database function's lock is the
// function's `time_correction_source_stale_or_wrong_subject`, and a source an
// approved correction applied meanwhile its `time_correction_source_already_applied`,
// both mapped above.
signInAs(world, 'employee');
world.rpcCalls.length = 0;
const sourceSchema = z.object({ kind: z.string(), id: z.string(), version: z.string().optional() });
const sourcesSchema = z.array(z.object({ kind: z.string(), id: z.string(), version: z.string() }));
async function readSourceOf(entryId: string): Promise<z.infer<typeof sourceSchema>> {
  const response = await readTime(
    new Request('http://localhost/api/field-sync/v1/time?from=2026-10-20&to=2026-10-20', {
      headers: { authorization: `Bearer ${accessToken}` },
    }),
  );
  assert.equal(response.status, 200, await response.clone().text());
  const source = ownTimeSchema
    .parse(await response.json())
    .entries.find((item) => item.id === entryId)?.correctionSource;
  assert.ok(source, 'the read names the entry source');
  return sourceSchema.parse(source);
}
function editOf(source: z.infer<typeof sourceSchema>, reason = 'Früher angefangen'): Record<string, unknown> {
  return missedDay({
    kind: 'edit',
    reason,
    source,
    proposedFacts: [
      {
        factId: 'start',
        employeeRecordId: ownRecordId,
        entryType: 'clock_in',
        timestamp: '2026-10-20T06:30:00+02:00',
      },
    ],
  });
}
const readVersion = await readSourceOf(versionedEntryId);
assert.deepEqual(
  { kind: readVersion.kind, id: readVersion.id },
  { kind: 'legacy_entry', id: versionedEntryId },
);
const current = operation({ payload: editOf(readVersion) });
assert.deepEqual(await send(bearerRequest({ operations: [current] })), {
  operationId: current.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
const currentCall = world.rpcCalls.at(-1);
assert.ok(currentCall);
assert.deepEqual(
  sourcesSchema.parse(currentCall.args.p_sources).map((source) => source.id),
  [versionedEntryId],
  'the request rests on the entry the phone read',
);
assert.deepEqual(
  sourceSchema.parse(z.object({ source: z.unknown() }).parse(currentCall.args.p_request).source),
  readVersion,
  'the claim compares the version the phone read',
);

const officeEdited = tableRows(world, 'time_entries').find((row) => row.id === versionedEntryId);
assert.ok(officeEdited);
officeEdited.timestamp = '2026-10-20T05:15:00.000Z';
officeEdited.updated_at = '2026-10-21T06:00:00.000Z';
const filedBeforeChange = filed;
const callsBeforeChange = world.rpcCalls.length;
const stale = operation({ payload: editOf(readVersion, 'Früher angefangen, nachgetragen') });
assert.deepEqual(await refusedBoth(stale), {
  operationId: stale.operationId,
  outcome: 'conflict',
  code: 'version_conflict',
});
assert.equal(world.rpcCalls.length, callsBeforeChange, 'a stale proposal reached the database function');
assert.equal(filed, filedBeforeChange, 'a stale proposal was filed');

// The request filed before the change is a resend, never compared with the source again.
assert.deepEqual(await send(bearerRequest({ operations: [current] })), {
  operationId: current.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
const reread = await readSourceOf(versionedEntryId);
assert.notEqual(reread.version, readVersion.version, 'the office edit changed the version');
const rebuilt = operation({ payload: editOf(reread, 'Früher angefangen, neu gelesen') });
assert.deepEqual(await send(bearerRequest({ operations: [rebuilt] })), {
  operationId: rebuilt.operationId,
  outcome: 'accepted',
  code: 'accepted',
});

// An older client sends no version: the request is filed and claimed exactly as before.
const unversioned = operation({
  payload: editOf({ kind: 'legacy_entry', id: versionedEntryId }, 'Früher angefangen, ohne Version'),
});
assert.deepEqual(await send(bearerRequest({ operations: [unversioned] })), {
  operationId: unversioned.operationId,
  outcome: 'accepted',
  code: 'accepted',
});
assert.deepEqual(
  z.object({ source: z.unknown() }).parse(world.rpcCalls.at(-1)?.args.p_request).source,
  { kind: 'legacy_entry', id: versionedEntryId },
  'a payload without a version claims the same request as before',
);
