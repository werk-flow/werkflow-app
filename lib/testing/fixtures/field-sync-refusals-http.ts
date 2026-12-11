// The actual field sync route handler (POST /api/field-sync/v1/operations)
// over the in-memory database, with a bearer token: each refused or
// conflicted operation of a named kind and the caller's organization reaches
// the refusal record once per batch, under the caller the server identified;
// an accepted or replayed one goes too, to settle a record; a retry, an
// operation after the batch halted, another organization's operation and an
// actor mismatch reach it never; and a record that fails changes no answer.
import assert from 'node:assert/strict';
import { z } from '@/lib/zod';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const otherUserId = '8e000000-0000-4000-8000-000000000012';
const jobId = '8e000000-0000-4000-8000-000000000020';
const accessToken = 'fixture-access-token';

const world = installActionWorld({
  employee_records: [
    { id: '8e000000-0000-4000-8000-000000000001', organization_id: ORGANIZATION_A, user_id: CALLER_ID },
  ],
});
world.accessTokens = { [accessToken]: CALLER_ID };
const state = { sessionId: '8e000000-0000-4000-8000-000000000010', segmentId: null, version: 1 };
const started = { outcome: 'active', ...state, replayed: false };
let transitionAnswer: { data: unknown; error: { code?: string; message: string } | null } = {
  data: started,
  error: null,
};
world.rpc = ({ name }) => {
  assert.equal(name, 'transition_time_activity');
  return transitionAnswer;
};

const { POST } = await import('@/app/api/field-sync/v1/operations/route');

const capturedAt = '2026-11-09T07:00:00.000Z';
const sentAt = '2026-11-09T08:00:00.000Z';
let nextOperation = 0;

function operation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  nextOperation += 1;
  return {
    operationId: `8e000000-0000-4000-8000-0000000001${String(nextOperation).padStart(2, '0')}`,
    kind: 'time.transition',
    capturedAt,
    sentAt,
    organizationId: ORGANIZATION_A,
    payload: {
      action: 'start',
      expectedSessionId: null,
      expectedVersion: null,
      selection: { kind: 'work', allocationKind: 'job', jobId },
      acknowledgeLong: false,
    },
    ...overrides,
  };
}

const resultsSchema = z.object({
  results: z.array(z.object({ outcome: z.string(), code: z.string() }).loose()),
});

/** The operations' results, sent with a bearer token and no cookie session. */
async function send(
  ...operations: Record<string, unknown>[]
): Promise<z.infer<typeof resultsSchema>['results']> {
  world.callerId = null;
  const response = await POST(
    new Request('http://localhost/api/field-sync/v1/operations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ operations }),
    }),
  );
  world.callerId = CALLER_ID;
  assert.equal(response.status, 200);
  return resultsSchema.parse(await response.json()).results;
}

const fingerprintedSchema = z.array(
  z.array(z.object({ fingerprint: z.string().regex(/^[0-9a-f]{64}$/) }).loose()),
);
/** Each recorded entry's fingerprint, in the order recorded, by operation id. */
const fingerprints: Array<{ operationId: unknown; fingerprint: string }> = [];

/** The entries of each refusal record call since the last check, without their fingerprints, then clears them. */
function takeRecorded(): unknown[] {
  const calls = world.fieldSyncVerdictCalls.splice(0);
  for (const call of calls) {
    assert.equal(call.args.p_organization_id, ORGANIZATION_A);
    assert.equal(call.args.p_actor_id, CALLER_ID, 'the record must name the caller the server identified');
  }
  return fingerprintedSchema.parse(calls.map((call) => call.args.p_verdicts)).map((entries) =>
    entries.map(({ fingerprint, ...entry }) => {
      fingerprints.push({ operationId: entry.operationId, fingerprint });
      return entry;
    }),
  );
}

signInAs(world, 'employee');

// A refused time event leaves one record entry, with its job, under the caller.
transitionAnswer = { data: null, error: { code: 'WFP01', message: 'period_closed' } };
const refused = operation({ actorUserId: CALLER_ID });
assert.deepEqual(await send(refused), [
  { operationId: refused.operationId, outcome: 'rejected', code: 'closed_period' },
]);
assert.deepEqual(takeRecorded(), [
  [
    {
      operationId: refused.operationId,
      kind: 'time.transition',
      outcome: 'rejected',
      code: 'closed_period',
      capturedAt,
      sentAt,
      jobId,
      lineId: null,
    },
  ],
]);

// A retry leaves none, and neither does the operation the halted batch did not attempt.
transitionAnswer = { data: null, error: { message: 'connection reset' } };
const unreached = operation();
const waiting = operation();
assert.deepEqual(await send(unreached, waiting), [
  { operationId: unreached.operationId, outcome: 'retry', code: 'unavailable' },
  { operationId: waiting.operationId, outcome: 'retry', code: 'unavailable' },
]);
assert.deepEqual(takeRecorded(), [], 'a retry must leave no record');

// Another person's queued event waits for its person and leaves no record.
const held = operation({ actorUserId: otherUserId });
assert.deepEqual(await send(held), [
  { operationId: held.operationId, outcome: 'retry', code: 'unauthenticated' },
]);
assert.deepEqual(takeRecorded(), [], 'an actor mismatch must leave no record');

// Another organization's operation and an unnamed kind are no record of this organization.
const foreign = operation({ organizationId: ORGANIZATION_B });
const unnamed = operation({ kind: 'time.unknown' });
assert.deepEqual(await send(foreign, unnamed), [
  { operationId: foreign.operationId, outcome: 'rejected', code: 'organization_mismatch' },
  { operationId: unnamed.operationId, outcome: 'rejected', code: 'invalid' },
]);
assert.deepEqual(takeRecorded(), [], 'another organization or an unnamed kind must leave no record');

// A later accepted send of the refused operation goes to the record, which settles it.
transitionAnswer = { data: started, error: null };
assert.deepEqual(await send(refused), [
  { operationId: refused.operationId, outcome: 'accepted', code: 'accepted', state },
]);
assert.deepEqual(takeRecorded(), [
  [
    {
      operationId: refused.operationId,
      kind: 'time.transition',
      outcome: 'accepted',
      code: 'accepted',
      capturedAt,
      sentAt,
      jobId,
      lineId: null,
    },
  ],
]);

// A record that fails is logged and changes no answer.
world.fieldSyncVerdictAnswer = { data: null, error: { code: '57014', message: 'canceling statement' } };
transitionAnswer = { data: null, error: { message: 'time_transition_stale_version' } };
const conflicted = operation();
assert.deepEqual(await send(conflicted), [
  { operationId: conflicted.operationId, outcome: 'conflict', code: 'version_conflict' },
]);
assert.equal(takeRecorded().length, 1);
world.fieldSyncVerdictAnswer = { data: null, error: null };

// A refused correction keeps the one job its proposed facts share, and no job when they name two.
const sharedJob = operation({
  kind: 'time.correction_request',
  payload: { proposedFacts: [{ jobId }, { jobId: jobId.toUpperCase() }] },
});
const twoJobs = operation({
  kind: 'time.correction_request',
  payload: { proposedFacts: [{ jobId }, { jobId: '8e000000-0000-4000-8000-000000000021' }] },
});
assert.deepEqual(await send(sharedJob, twoJobs), [
  { operationId: sharedJob.operationId, outcome: 'rejected', code: 'invalid' },
  { operationId: twoJobs.operationId, outcome: 'rejected', code: 'invalid' },
]);
const correctionJobs = z
  .array(z.array(z.object({ jobId: z.string().nullable() }).loose()))
  .parse(takeRecorded())
  .flat()
  .map((entry) => entry.jobId);
assert.deepEqual(correctionJobs, [jobId, null]);

// A settlement binds to the refused operation: its resend carries the same fingerprint, and the
// same id with other content another one, so the database settles only the operation it refused.
const refusedPrints = fingerprints.filter((entry) => entry.operationId === refused.operationId);
assert.equal(refusedPrints.length, 2);
assert.equal(refusedPrints[0]?.fingerprint, refusedPrints[1]?.fingerprint);
transitionAnswer = { data: started, error: null };
const reused = {
  ...refused,
  payload: {
    action: 'end',
    expectedSessionId: null,
    expectedVersion: null,
    selection: null,
    acknowledgeLong: false,
  },
};
await send(reused);
takeRecorded();
assert.notEqual(fingerprints.at(-1)?.fingerprint, refusedPrints[0]?.fingerprint);

// An operation timed where PostgreSQL holds no instant is not recorded, and the rest of its batch is.
transitionAnswer = { data: null, error: { code: 'WFP01', message: 'period_closed' } };
const yearZero = operation({ capturedAt: '0000-01-01T00:00:00.000Z' });
const pastYear9999 = operation({ sentAt: '9999-12-31T23:59:59-01:00' });
const ordinary = operation();
assert.deepEqual(
  (await send(yearZero, pastYear9999, ordinary)).map((result) => result.code),
  ['closed_period', 'closed_period', 'closed_period'],
  'each operation must reach the writer, so only the record skips the unstorable ones',
);
assert.deepEqual(
  z
    .array(z.array(z.object({ operationId: z.unknown() }).loose()))
    .parse(takeRecorded())
    .flat()
    .map((entry) => entry.operationId),
  [ordinary.operationId],
);
