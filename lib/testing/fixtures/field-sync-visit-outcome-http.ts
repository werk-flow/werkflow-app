// The actual field sync route handler (POST /api/field-sync/v1/operations)
// with `job.visit_outcome` operations over the in-memory database. The field
// worker reports a visit of an assigned job as teilweise, nicht möglich or
// erledigt; a resend answers replayed and reports nothing twice; the same
// operation id with another report is an idempotency_conflict. An erledigt
// whose gates fail is a conflict that names them and leaves the job. An
// unassigned job, another organization's job and envelope, a job closed
// before the report and a revoked membership are refused; a job the office
// closed after the report is office_changed. A payload outside the contract,
// a teilweise without what is left among them, never reaches the database. A
// write that cannot complete is a retry.
//
// The database function is modeled here as far as the kind sees it:
// supabase/tests/job_visit_outcome.sql proves its claim, assignment, state,
// gate and Aufgaben rules on the real schema.
import assert from 'node:assert/strict';
import { z } from '@/lib/zod';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const job = '72200000-0000-4000-8000-000000000001';
const unassignedJob = '72200000-0000-4000-8000-000000000002';
const foreignJob = '72200000-0000-4000-8000-000000000003';
const cancelledJob = '72200000-0000-4000-8000-000000000004';
const finishedJob = '72200000-0000-4000-8000-000000000005';
const gatedJob = '72200000-0000-4000-8000-000000000006';
const accessToken = 'fixture-access-token';
const officeClosedAt = '2026-10-21T07:30:00.000Z';

const world = installActionWorld({
  jobs: [
    { id: job, organization_id: ORGANIZATION_A, execution_state: 'in_progress' },
    { id: unassignedJob, organization_id: ORGANIZATION_A, execution_state: 'in_progress' },
    { id: foreignJob, organization_id: ORGANIZATION_B, execution_state: 'in_progress' },
    { id: cancelledJob, organization_id: ORGANIZATION_A, execution_state: 'cancelled' },
    { id: finishedJob, organization_id: ORGANIZATION_A, execution_state: 'execution_complete' },
    { id: gatedJob, organization_id: ORGANIZATION_A, execution_state: 'in_progress' },
  ],
  job_assignments: [job, cancelledJob, finishedJob, gatedJob].map((jobId, index) => ({
    id: `72200000-0000-4000-8000-00000000002${index}`,
    organization_id: ORGANIZATION_A,
    job_id: jobId,
    user_id: CALLER_ID,
  })),
  job_visit_reports: [],
});
world.accessTokens = { [accessToken]: CALLER_ID };

// The database function, as the kind sees it.

const reportArgs = z.object({
  p_organization_id: z.string(),
  p_actor_id: z.string(),
  p_operation_id: z.string(),
  p_job_id: z.string(),
  p_outcome: z.enum(['done', 'partial', 'not_possible']),
  p_open_point: z.string().nullable(),
  p_not_possible_reason: z.string().nullable(),
  p_note: z.string().nullable(),
  p_captured_at: z.string(),
});
const claims = new Map<string, string>();
let rpcFailure: string | null = null;

function refuse(message: string, details?: string) {
  const error = { code: 'P0001', message, details };
  return { data: null, error };
}

function recordVisitOutcome(raw: Record<string, unknown>) {
  const args = reportArgs.parse(raw);
  const {
    p_organization_id: organization,
    p_actor_id: actor,
    p_operation_id: operationId,
    ...request
  } = args;
  if (organization !== ORGANIZATION_A || actor !== CALLER_ID) return refuse('job_visit_not_authorized');
  const claimKey = `${organization}:${operationId}`;
  const claimed = claims.get(claimKey);
  if (claimed !== undefined) {
    // A replay is a fresh request: the person must still be on the job.
    const stillAssigned = tableRows(world, 'job_assignments').some(
      (row) => row.job_id === args.p_job_id && row.user_id === actor,
    );
    if (!stillAssigned) return refuse('job_visit_not_authorized');
    if (claimed !== JSON.stringify(request)) return refuse('attempt_changed');
    return { data: { reportId: operationId, executionVersion: 2, replayed: true }, error: null };
  }
  const target = tableRows(world, 'jobs').find(
    (row) => row.id === args.p_job_id && row.organization_id === organization,
  );
  if (!target) return refuse('job_visit_job_not_found');
  const assigned = tableRows(world, 'job_assignments').some(
    (row) => row.job_id === target.id && row.user_id === actor,
  );
  if (!assigned) return refuse('job_visit_not_authorized');
  if (target.execution_state === 'cancelled' || target.execution_state === 'execution_complete')
    return refuse(args.p_captured_at < officeClosedAt ? 'job_visit_office_changed' : 'job_visit_job_closed');
  if (args.p_outcome === 'done' && target.id === gatedJob)
    return refuse('job_visit_completion_blocked', 'activeJobClocks,incompleteRequiredInstructions');
  claims.set(claimKey, JSON.stringify(request));
  target.execution_state = args.p_outcome === 'done' ? 'execution_complete' : 'interrupted';
  tableRows(world, 'job_visit_reports').push({ ...args });
  return { data: { reportId: operationId, executionVersion: 2, replayed: false }, error: null };
}

world.rpc = ({ name, args }) => {
  if (rpcFailure) return refuse(rpcFailure);
  if (name === 'record_job_visit_outcome') return recordVisitOutcome(args);
  throw new Error(`unexpected database function ${name}`);
};

const { POST } = await import('@/app/api/field-sync/v1/operations/route');

// Requests.

let nextId = 0;
function id(): string {
  nextId += 1;
  return `72200000-0000-4000-8000-2000000${String(nextId).padStart(5, '0')}`;
}

function operation(payload: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  return {
    operationId: id(),
    kind: 'job.visit_outcome',
    capturedAt: '2026-10-21T07:00:00.000Z',
    sentAt: '2026-10-21T08:00:00.000Z',
    organizationId: ORGANIZATION_A,
    payload,
    ...overrides,
  };
}
const partial = (overrides: Record<string, unknown> = {}) => ({
  outcome: 'partial',
  jobId: job,
  openPoint: 'Zweiter Heizkörper fehlt noch',
  ...overrides,
});
const notPossible = (overrides: Record<string, unknown> = {}) => ({
  outcome: 'not_possible',
  jobId: job,
  reason: 'customer_absent',
  note: null,
  ...overrides,
});
const done = (overrides: Record<string, unknown> = {}) => ({ outcome: 'done', jobId: job, ...overrides });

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

const resultsSchema = z.object({ results: z.array(z.unknown()) });

async function sendAll(request: Request): Promise<unknown[]> {
  const response = await POST(request);
  assert.equal(response.status, 200);
  return resultsSchema.parse(await response.json()).results;
}

/** The one result of an operation through both authentications; they must agree. */
async function viaBoth(op: Record<string, unknown>): Promise<unknown> {
  const [viaCookie] = await sendAll(cookieRequest({ operations: [op] }));
  world.callerId = null;
  const [viaBearer] = await sendAll(bearerRequest({ operations: [op] }));
  world.callerId = CALLER_ID;
  assert.deepEqual(viaBearer, viaCookie, 'bearer and cookie reach different results');
  return viaCookie;
}

function serverState(): string {
  return JSON.stringify({ jobs: tableRows(world, 'jobs'), reports: tableRows(world, 'job_visit_reports') });
}

const forbidden = { outcome: 'rejected', code: 'forbidden' };
const invalid = { outcome: 'rejected', code: 'invalid' };

// 1. A teilweise reaches the database function with the caller as the actor,
//    the envelope's operation id and capture time, and what is left. A resend
//    after a lost answer answers replayed, whatever its send time; the same id
//    with another report is no resend.
signInAs(world, 'employee');
const report = operation(partial());
assert.deepEqual(await sendAll(bearerRequest({ operations: [report] })), [
  { operationId: report.operationId, outcome: 'accepted', code: 'accepted' },
]);
const [call] = world.rpcCalls;
assert.deepEqual(call, {
  name: 'record_job_visit_outcome',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_actor_id: CALLER_ID,
    p_operation_id: report.operationId,
    p_job_id: job,
    p_outcome: 'partial',
    p_open_point: 'Zweiter Heizkörper fehlt noch',
    p_not_possible_reason: null,
    p_note: null,
    p_captured_at: '2026-10-21T07:00:00.000Z',
  },
});
const reported = serverState();
assert.deepEqual(await viaBoth({ ...report, sentAt: '2026-10-21T09:00:00.000Z' }), {
  operationId: report.operationId,
  outcome: 'replayed',
  code: 'replayed',
});
for (const payload of [partial({ openPoint: 'Etwas anderes fehlt' }), notPossible(), done()]) {
  const reused = { ...report, payload };
  assert.deepEqual(await viaBoth(reused), {
    operationId: reused.operationId,
    outcome: 'rejected',
    code: 'idempotency_conflict',
  });
}
assert.equal(serverState(), reported, 'a resend or a reused id changed the server');

// 2. An erledigt whose gates fail names them and changes nothing.
const blocked = operation(done({ jobId: gatedJob }));
assert.deepEqual(await viaBoth(blocked), {
  operationId: blocked.operationId,
  outcome: 'conflict',
  code: 'completion_blocked',
  gates: ['running_clock', 'open_required_instructions'],
});
assert.equal(serverState(), reported, 'a blocked erledigt changed the server');

// 3. Refusals: a job the employee is not assigned to, another organization's
//    job, a job cancelled or finished before the report. A job the office
//    closed after the report is its change. None changes the server.
for (const [payload, capturedAt, expected] of [
  [partial({ jobId: unassignedJob }), '2026-10-21T07:00:00.000Z', forbidden],
  [
    notPossible({ jobId: foreignJob }),
    '2026-10-21T07:00:00.000Z',
    { outcome: 'rejected', code: 'not_found' },
  ],
  [notPossible({ jobId: cancelledJob }), '2026-10-21T08:00:00.000Z', forbidden],
  [done({ jobId: finishedJob }), '2026-10-21T08:00:00.000Z', forbidden],
  [
    notPossible({ jobId: cancelledJob }),
    '2026-10-21T07:00:00.000Z',
    { outcome: 'conflict', code: 'office_changed' },
  ],
  [done({ jobId: finishedJob }), '2026-10-21T07:00:00.000Z', { outcome: 'conflict', code: 'office_changed' }],
] as const) {
  const refused = operation(payload, { capturedAt });
  assert.deepEqual(
    await viaBoth(refused),
    { operationId: refused.operationId, ...expected },
    JSON.stringify(payload),
  );
}
assert.equal(serverState(), reported, 'a refused report changed the server');

// 4. A payload outside the contract never reaches the database: a teilweise
//    without what is left or with blanks, text Postgres cannot hold, another
//    reason without its note, an unknown outcome or field, a job id that is no id.
world.rpcCalls.length = 0;
for (const payload of [
  partial({ openPoint: undefined }),
  partial({ openPoint: '   ' }),
  partial({ openPoint: 'x'.repeat(1001) }),
  partial({ openPoint: 'Ventil\u0000fehlt' }),
  notPossible({ reason: 'other', note: 'Notiz\u0000mit Nullzeichen' }),
  partial({ openPoint: 'Ventil fehlt \ud800' }),
  notPossible({ reason: 'other', note: 'Notiz \udc00 ohne Paar' }),
  notPossible({ reason: 'other', note: null }),
  notPossible({ reason: 'weather' }),
  done({ openPoint: 'Rest' }),
  { outcome: 'postponed', jobId: job },
  done({ jobId: 'not-an-id' }),
]) {
  const refused = operation(payload);
  assert.deepEqual(await viaBoth(refused), { operationId: refused.operationId, ...invalid });
}
assert.equal(world.rpcCalls.length, 0, 'a payload outside the contract reached the database');

// 5. Nicht möglich with another reason and its note, then erledigt on the
//    interrupted job, in one batch: each accepted, in the sent order.
const batch = [
  operation(notPossible({ jobId: job, reason: 'other', note: 'Baustelle gesperrt' })),
  operation(done({ jobId: job })),
];
tableRows(world, 'jobs').forEach((row) => {
  if (row.id === job) row.execution_state = 'in_progress';
});
assert.deepEqual(
  await sendAll(cookieRequest({ operations: batch })),
  batch.map((op) => ({ operationId: op.operationId, outcome: 'accepted', code: 'accepted' })),
);
assert.equal(tableRows(world, 'jobs').find((row) => row.id === job)?.execution_state, 'execution_complete');

// 6. The envelope's organization is a hint, never a switch; an operation of
//    another person waits for them; a revoked membership refuses the request.
const foreignEnvelope = operation(partial(), { organizationId: ORGANIZATION_B });
assert.deepEqual(await viaBoth(foreignEnvelope), {
  operationId: foreignEnvelope.operationId,
  outcome: 'rejected',
  code: 'organization_mismatch',
});
const anotherPerson = operation(partial(), { actorUserId: '30000000-0000-4000-8000-000000000099' });
assert.deepEqual(await viaBoth(anotherPerson), {
  operationId: anotherPerson.operationId,
  outcome: 'retry',
  code: 'unauthenticated',
});
const settled = serverState();
world.memberships = [];
for (const request of [
  cookieRequest({ operations: [operation(partial())] }),
  bearerRequest({ operations: [operation(partial())] }),
]) {
  const revoked = await POST(request);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), forbidden);
}
signInAs(world, 'employee');
assert.equal(serverState(), settled);

// 7. The database's refusals keep their outcome class; a write that cannot
//    complete is a retry, and the rest of the batch waits.
for (const [message, expected] of [
  ['job_visit_invalid_input', invalid],
  ['job_visit_not_authorized', forbidden],
  ['work_transition_not_authorized', forbidden],
  ['work_transition_stale_version', { outcome: 'conflict', code: 'version_conflict' }],
] as const) {
  rpcFailure = message;
  const refused = operation(partial());
  assert.deepEqual(await viaBoth(refused), { operationId: refused.operationId, ...expected }, message);
}
rpcFailure = 'connection reset';
const unwritten = operation(partial());
const waiting = operation(done());
assert.deepEqual(await sendAll(cookieRequest({ operations: [unwritten, waiting] })), [
  { operationId: unwritten.operationId, outcome: 'retry', code: 'unavailable' },
  { operationId: waiting.operationId, outcome: 'retry', code: 'unavailable' },
]);
rpcFailure = null;
assert.equal(serverState(), settled);

// 8. A resend after the office took the person off the job is refused, and
//    the refusal reaches the office's record of refused phone work with its job.
tableRows(world, 'jobs').forEach((row) => {
  if (row.id === gatedJob) row.execution_state = 'in_progress';
});
const offTheJob = operation(partial({ jobId: gatedJob }));
assert.deepEqual(await sendAll(cookieRequest({ operations: [offTheJob] })), [
  { operationId: offTheJob.operationId, outcome: 'accepted', code: 'accepted' },
]);
const assignments = tableRows(world, 'job_assignments');
assignments.splice(
  assignments.findIndex((row) => row.job_id === gatedJob),
  1,
);
world.fieldSyncVerdictCalls.length = 0;
world.callerId = null;
assert.deepEqual(await sendAll(bearerRequest({ operations: [offTheJob] })), [
  { operationId: offTheJob.operationId, ...forbidden },
]);
world.callerId = CALLER_ID;
const recordedSchema = z.array(
  z.object({
    args: z.object({
      p_actor_id: z.string(),
      p_verdicts: z.array(
        z.object({
          operationId: z.string(),
          kind: z.string(),
          outcome: z.string(),
          code: z.string(),
          jobId: z.string(),
        }),
      ),
    }),
  }),
);
assert.deepEqual(
  recordedSchema.parse(world.fieldSyncVerdictCalls).map(({ args }) => ({
    actor: args.p_actor_id,
    verdicts: args.p_verdicts.map(({ operationId, kind, outcome, code, jobId }) => ({
      operationId,
      kind,
      outcome,
      code,
      jobId,
    })),
  })),
  [
    {
      actor: CALLER_ID,
      verdicts: [
        {
          operationId: offTheJob.operationId,
          kind: 'job.visit_outcome',
          outcome: 'rejected',
          code: 'forbidden',
          jobId: gatedJob,
        },
      ],
    },
  ],
  'a refused visit report must reach the refusal record with its job',
);
