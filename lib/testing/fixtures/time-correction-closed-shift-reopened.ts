// The actual submission, phone operation and approval of a Zeitkorrektur over
// the in-memory database (werk-flow/werkflow-planning#1170): a correction never
// leaves a shift without its end that had one. The last part of a live-captured
// shift also owns the shift's clock-out, so its deletion ends the shift where
// the break before it began and corrects every part the shift keeps. A request
// for that deletion alone, stored before, is refused when it is approved. The
// part that still runs is refused with its own answer. A correction that moves an
// end and one that ends an open day stay accepted.
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import {
  isTimeCorrectionSnapshot,
  normalizeTimestampSourceVersion,
  type TimeCorrectionFact,
} from '@/lib/time-corrections/types';
import { toTimeSegmentFact } from '@/lib/time-tracking/segments';
import { z } from '@/lib/zod';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  type ActionWorld,
} from './action-boundary-world';

const today = new Date('2026-11-06T16:00:00.000Z');
setSystemTime(today);

const id = (suffix: number) => `11700000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const workerId = id(1);
const workerRecordId = id(2);
const adminId = id(3);
const adminRecordId = id(4);
const accessToken = 'fixture-access-token';

/** One activity of a session: when it starts, and null for the time that still runs. */
type Piece = readonly [kind: 'work' | 'break', startedAt: string, endedAt: string | null];

function session(sessionId: string, firstSegment: number, pieces: readonly Piece[]) {
  return pieces.map(([kind, startedAt, endedAt], index) => ({
    id: id(firstSegment + index),
    organization_id: ORGANIZATION_A,
    session_id: sessionId,
    employee_record_id: workerRecordId,
    kind,
    allocation_kind: kind === 'break' ? ('none' as const) : ('unallocated' as const),
    job_id: null,
    internal_type: null,
    travel_route: null,
    travel_role: null,
    standby_context: null,
    started_at: startedAt,
    ended_at: endedAt,
    created_at: startedAt,
    updated_at: startedAt,
  }));
}

// Berlin is an hour ahead of UTC in November.
// Case 1: work 08:00 to 12:00, break to 12:30, work to 16:00.
const endedInWork = session(id(10), 11, [
  ['work', '2026-11-02T07:00:00.000Z', '2026-11-02T11:00:00.000Z'],
  ['break', '2026-11-02T11:00:00.000Z', '2026-11-02T11:30:00.000Z'],
  ['work', '2026-11-02T11:30:00.000Z', '2026-11-02T15:00:00.000Z'],
]);
// Case 2: work 08:00 to 12:00, break to 12:30, then the end.
const endedInBreak = session(id(20), 21, [
  ['work', '2026-11-03T07:00:00.000Z', '2026-11-03T11:00:00.000Z'],
  ['break', '2026-11-03T11:00:00.000Z', '2026-11-03T11:30:00.000Z'],
]);
// Today's shift still runs after its break.
const running = session(id(30), 31, [
  ['work', '2026-11-06T07:00:00.000Z', '2026-11-06T11:00:00.000Z'],
  ['break', '2026-11-06T11:00:00.000Z', '2026-11-06T11:30:00.000Z'],
  ['work', '2026-11-06T11:30:00.000Z', null],
]);
// A switch of the job without a break at 10:00, then work 10:00 to 12:00 and 12:30 to 14:00.
const switched = session(id(50), 51, [
  ['work', '2026-10-29T07:00:00.000Z', '2026-10-29T09:00:00.000Z'],
  ['work', '2026-10-29T09:00:00.000Z', '2026-10-29T11:00:00.000Z'],
  ['break', '2026-10-29T11:00:00.000Z', '2026-10-29T11:30:00.000Z'],
  ['work', '2026-10-29T11:30:00.000Z', '2026-10-29T13:00:00.000Z'],
]);
// Two works that touch at a switch, without any break.
const switchedOnly = session(id(60), 61, [
  ['work', '2026-10-28T07:00:00.000Z', '2026-10-28T09:00:00.000Z'],
  ['work', '2026-10-28T09:00:00.000Z', '2026-10-28T11:00:00.000Z'],
]);
// The same person's shift in another company.
const elsewhere = session(id(70), 71, [
  ['work', '2026-10-27T07:00:00.000Z', '2026-10-27T11:00:00.000Z'],
  ['break', '2026-10-27T11:00:00.000Z', '2026-10-27T11:30:00.000Z'],
]).map((row) => ({ ...row, organization_id: ORGANIZATION_B }));
// A colleague's shift.
const colleagues = session(id(80), 81, [
  ['work', '2026-10-26T07:00:00.000Z', '2026-10-26T11:00:00.000Z'],
  ['break', '2026-10-26T11:00:00.000Z', '2026-10-26T11:30:00.000Z'],
]).map((row) => ({ ...row, employee_record_id: adminRecordId }));
const segments = [
  ...endedInWork,
  ...endedInBreak,
  ...running,
  ...switched,
  ...switchedOnly,
  ...elsewhere,
  ...colleagues,
];
const [lastWork, lastBreak, runningWork] = [id(13), id(22), id(33)];

const legacyEntry = (suffix: number, entryType: string, timestamp: string) => ({
  id: id(suffix),
  organization_id: ORGANIZATION_A,
  user_id: workerId,
  entry_type: entryType,
  timestamp,
  is_manual: true,
  job_id: null,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  created_at: timestamp,
  updated_at: timestamp,
});
const olderEnd = id(42);

const people = [
  { userId: workerId, recordId: workerRecordId, role: 'employee' },
  { userId: adminId, recordId: adminRecordId, role: 'admin' },
] as const;
const world: ActionWorld = installActionWorld({
  organizations: [{ id: ORGANIZATION_A, admin_id: adminId }],
  organization_members: people.map(({ userId, role }, index) => ({
    id: id(100 + index),
    organization_id: ORGANIZATION_A,
    user_id: userId,
    role,
  })),
  employee_records: people.map(({ userId, recordId }) => ({
    id: recordId,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    first_name: 'Erika',
    last_name: 'Beispiel',
    exit_date: null,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: people.map(({ userId }) => ({ id: userId, first_name: 'Erika', last_name: 'Beispiel' })),
  organization_responsibility_configurations: [],
  organization_responsibility_assignments: [],
  organization_responsibility_delegations: [],
  time_segments: segments,
  // Time from before live capture: one whole day, and one that never got its end.
  time_entries: [
    legacyEntry(41, 'clock_in', '2026-11-04T07:00:00.000Z'),
    legacyEntry(42, 'clock_out', '2026-11-04T15:00:00.000Z'),
    legacyEntry(43, 'clock_in', '2026-11-05T07:00:00.000Z'),
  ],
  time_periods: [],
  time_correction_events: [],
  time_correction_requests: [],
  time_correction_request_revisions: [],
  time_correction_request_sources: [],
});
world.accessTokens = { [accessToken]: workerId };
/** The approved corrections the database answers. */
const applications: Record<string, unknown>[] = [];
const written: string[] = [];
let filed: Record<string, unknown> = {};
world.rpc = ({ name, args }) => {
  if (name === 'read_time_correction_applications') return { data: applications, error: null };
  written.push(name);
  if (name === 'create_time_correction_request') filed = args;
  return { data: { requestId: id(900), status: 'approved', replayed: false }, error: null };
};

const { reviewTimeCorrection, reviewTimeCorrectionsBatch, submitTimeCorrection } = await import(
  '@/lib/time-corrections/actions'
);
const { POST } = await import('@/app/api/field-sync/v1/operations/route');

let operations = 0;
const operationId = () => id(1000 + (operations += 1));
const refused = { success: false, error: 'correction_timeline_conflict' };
const stillRuns = { success: false, error: 'correction_ends_running_time' };

type Submission = Pick<Parameters<typeof submitTimeCorrection>[0], 'kind' | 'source' | 'proposedFacts'>;
const deletionOf = (kind: 'canonical_segment' | 'legacy_entry', sourceId: string): Submission => ({
  kind: 'delete',
  source: { kind, id: sourceId },
  proposedFacts: [],
});
const boundary = (entryType: 'clock_in' | 'clock_out' | 'break_end', timestamp: string) => ({
  factId: 'boundary',
  employeeRecordId: workerRecordId,
  entryType,
  timestamp,
});
const submit = (submission: Submission) =>
  submitTimeCorrection({
    ...submission,
    organizationId: ORGANIZATION_A,
    subjectEmployeeRecordId: workerRecordId,
    reason: 'Zeit korrigieren',
    operationId: operationId(),
  });

/** The answer of the phone's own operation to the same correction. */
async function sendFromPhone(submission: Submission): Promise<unknown> {
  const response = await POST(
    new Request('http://localhost/api/field-sync/v1/operations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        operations: [
          {
            operationId: operationId(),
            kind: 'time.correction_request',
            capturedAt: '2026-11-06T15:00:00.000Z',
            sentAt: '2026-11-06T15:30:00.000Z',
            organizationId: ORGANIZATION_A,
            payload: { ...submission, subjectEmployeeRecordId: workerRecordId, reason: 'Zeit korrigieren' },
          },
        ],
      }),
    }),
  );
  const body: unknown = await response.json();
  const results: unknown = Reflect.get(Object(body), 'results');
  return Array.isArray(results) ? Reflect.get(Object(results[0]), 'code') : body;
}

/** Runs a call and answers what it returned and which database functions wrote. */
async function outcomeOf(call: () => Promise<unknown>): Promise<{ result: unknown; writes: string[] }> {
  written.length = 0;
  const result = await call();
  return { result, writes: [...written] };
}

const takesAwayTheEnd: ReadonlyArray<readonly [string, Submission]> = [
  ['the break between two works', deletionOf('canonical_segment', id(12))],
  ['the first work, which holds the start', deletionOf('canonical_segment', id(11))],
  ['the clock-out of older time', deletionOf('legacy_entry', olderEnd)],
];
/** What a deletion corrects, and the boundaries it leaves: a shift ends where its last break began. */
const endsTheShift: ReadonlyArray<
  readonly [what: string, segmentId: string, sources: readonly string[], left: readonly string[]]
> = [
  [
    'the last work',
    lastWork,
    [id(11), id(12), id(13)],
    ['clock_in 2026-11-02T07:00:00.000Z', 'clock_out 2026-11-02T11:00:00.000Z'],
  ],
  [
    'the final break',
    lastBreak,
    [id(21), id(22)],
    ['clock_in 2026-11-03T07:00:00.000Z', 'clock_out 2026-11-03T11:00:00.000Z'],
  ],
  [
    'the last work of a shift that switched its job before the break',
    id(54),
    [id(52), id(53), id(54)],
    ['clock_in 2026-10-29T09:00:00.000Z', 'clock_out 2026-10-29T11:00:00.000Z'],
  ],
  // As before: the work before the switch already holds its own end.
  ['work after a switch without a break', id(62), [id(62)], []],
];
const boundariesOf = (facts: readonly TimeCorrectionFact[]) =>
  facts.map(({ entryType, timestamp }) => `${entryType} ${new Date(timestamp).toISOString()}`);
const filedSources = () =>
  z
    .array(z.strictObject({ kind: z.literal('canonical_segment'), id: z.string(), version: z.string() }))
    .parse(filed.p_sources);
/** The facts of a snapshot the filed request stores. */
function filedFacts(key: 'p_before_snapshot' | 'p_proposed_snapshot'): TimeCorrectionFact[] {
  const snapshot = z.json().parse(filed[key]);
  assert.ok(isTimeCorrectionSnapshot(snapshot), key);
  return snapshot.facts;
}
/** The filed request names every part the deletion changes with its version, and holds their recorded time. */
function assertFiled([what, , sources, left]: (typeof endsTheShift)[number]): void {
  const rows = segments.filter((row) => sources.includes(row.id));
  assert.deepEqual(
    filedSources(),
    rows.map((row) => ({
      kind: 'canonical_segment',
      id: row.id,
      version: normalizeTimestampSourceVersion(row.updated_at),
    })),
    what,
  );
  const session = segments.filter((row) => row.session_id === rows[0]?.session_id).map(toTimeSegmentFact);
  assert.deepEqual(
    boundariesOf(filedFacts('p_before_snapshot')),
    boundariesOf(
      rows.flatMap((row) => createSegmentCorrectionSnapshot(toTimeSegmentFact(row), session, workerId).facts),
    ),
    what,
  );
  assert.deepEqual(boundariesOf(filedFacts('p_proposed_snapshot')), left, what);
}
const lastRunningPart = deletionOf('canonical_segment', runningWork);
const staysAccepted: ReadonlyArray<readonly [string, Submission]> = [
  [
    'an earlier end',
    {
      kind: 'edit',
      source: { kind: 'canonical_segment', id: lastWork },
      proposedFacts: [boundary('clock_out', '2026-11-02T14:00:00.000Z')],
    },
  ],
  [
    'the missing end of an open day',
    {
      kind: 'missed_clock',
      source: null,
      proposedFacts: [boundary('clock_out', '2026-11-05T15:00:00.000Z')],
    },
  ],
];

// Filed on the web by the person and by the office, and on the phone.
for (const role of ['employee', 'admin'] as const) {
  signInAs(world, role);
  world.callerId = role === 'admin' ? adminId : workerId;
  for (const [what, submission] of takesAwayTheEnd)
    assert.deepEqual(
      await outcomeOf(() => submit(submission)),
      { result: refused, writes: [] },
      `${role} files a deletion of ${what}`,
    );
  assert.deepEqual(
    await outcomeOf(() => submit(lastRunningPart)),
    { result: stillRuns, writes: [] },
    `${role} files a deletion of the part that still runs`,
  );
  for (const [what, submission] of staysAccepted) {
    const { result, writes } = await outcomeOf(() => submit(submission));
    assert.equal(Reflect.get(Object(result), 'success'), true, `${role}, ${what}: ${JSON.stringify(result)}`);
    assert.deepEqual(writes, ['create_time_correction_request'], what);
  }
  for (const shiftEnd of endsTheShift) {
    const { result, writes } = await outcomeOf(() => submit(deletionOf('canonical_segment', shiftEnd[1])));
    assert.equal(
      Reflect.get(Object(result), 'success'),
      true,
      `${role}, ${shiftEnd[0]}: ${JSON.stringify(result)}`,
    );
    assert.deepEqual(writes, ['create_time_correction_request'], shiftEnd[0]);
    assertFiled(shiftEnd);
  }
  // A colleague's part, the person's own in another company and one that does not exist answer alike.
  for (const foreign of [id(82), id(72), id(999)])
    assert.deepEqual(await outcomeOf(() => submit(deletionOf('canonical_segment', foreign))), {
      result: { success: false, error: 'source_not_found' },
      writes: [],
    });
}
signInAs(world, 'employee');
world.callerId = workerId;

// Only the lower limit exempts a deletion that turns a recorded break start into a clock-out.
const removeLast = deletionOf('canonical_segment', lastWork);
setSystemTime(new Date('2026-11-02T10:00:00.000Z'));
assert.deepEqual(await outcomeOf(() => submit(removeLast)), {
  result: { success: false, error: 'future_timestamp' },
  writes: [],
});
setSystemTime(new Date('2037-11-06T16:00:00.000Z'));
const oldDeletion = await submit(removeLast);
assert.equal(
  oldDeletion.success,
  true,
  `deleting the last live activity over ten years later: ${JSON.stringify(oldDeletion)}`,
);
assert.deepEqual(boundariesOf(filedFacts('p_proposed_snapshot')), [
  'clock_in 2026-11-02T07:00:00.000Z',
  'clock_out 2026-11-02T11:00:00.000Z',
]);
setSystemTime(today);
for (const [what, submission] of takesAwayTheEnd)
  assert.deepEqual(
    await outcomeOf(() => sendFromPhone(submission)),
    { result: 'version_conflict', writes: [] },
    `the phone files a deletion of ${what}`,
  );
assert.deepEqual(await outcomeOf(() => sendFromPhone(lastRunningPart)), { result: 'invalid', writes: [] });
for (const [what, submission] of staysAccepted)
  assert.deepEqual(
    await outcomeOf(() => sendFromPhone(submission)),
    { result: 'accepted', writes: ['create_time_correction_request'] },
    `the phone: ${what}`,
  );
for (const shiftEnd of endsTheShift) {
  assert.deepEqual(
    await outcomeOf(() => sendFromPhone(deletionOf('canonical_segment', shiftEnd[1]))),
    { result: 'accepted', writes: ['create_time_correction_request'] },
    `the phone: ${shiftEnd[0]}`,
  );
  assertFiled(shiftEnd);
}

/** Files a correction as the person and stores what the database would. */
async function file(requestId: string, submission: Submission): Promise<void> {
  signInAs(world, 'employee');
  world.callerId = workerId;
  const result = await submit(submission);
  assert.equal(result.success, true, JSON.stringify(result));
  const sources = filedSources();
  const common = { organization_id: ORGANIZATION_A, request_id: requestId, revision: 1 };
  world.tables.time_correction_requests?.push({
    id: requestId,
    organization_id: ORGANIZATION_A,
    subject_user_id: workerId,
  });
  world.tables.time_correction_request_revisions?.push({
    ...common,
    before_snapshot: filed.p_before_snapshot,
    proposed_snapshot: filed.p_proposed_snapshot,
  });
  world.tables.time_correction_request_sources?.push(
    ...sources.map(({ id: segmentId, version }, ordinal) => ({
      ...common,
      ordinal,
      source_kind: 'canonical_segment',
      source_version: version,
      time_segment_id: segmentId,
    })),
  );
  signInAs(world, 'admin');
  world.callerId = adminId;
}
/** Runs a check with stored requests approved. */
async function withApproved(requestIds: readonly string[], check: () => Promise<void>): Promise<void> {
  for (const requestId of requestIds) {
    const revision = world.tables.time_correction_request_revisions?.find(
      (row) => row.request_id === requestId,
    );
    assert.ok(revision);
    applications.push({
      id: requestId,
      request_id: requestId,
      revision: 1,
      applied_at: '2026-11-06T15:45:00.000Z',
      applied_by: adminId,
      source_fingerprint: 'version',
      applied_snapshot: revision.proposed_snapshot,
      before_snapshot: revision.before_snapshot,
    });
  }
  await check();
  applications.length = 0;
}

/** Stores a submitted request for a live segment, as one filed before this rule is stored. */
function storeRequest(
  requestId: string,
  segmentId: string,
  propose: (before: TimeCorrectionFact[]) => TimeCorrectionFact[],
): void {
  const segment = segments.find((row) => row.id === segmentId);
  assert.ok(segment);
  const facts = createSegmentCorrectionSnapshot(
    toTimeSegmentFact(segment),
    segments.filter((row) => row.session_id === segment.session_id).map(toTimeSegmentFact),
    workerId,
  ).facts;
  const common = { organization_id: ORGANIZATION_A, request_id: requestId, revision: 1 };
  world.tables.time_correction_requests?.push({
    id: requestId,
    organization_id: ORGANIZATION_A,
    subject_user_id: workerId,
  });
  world.tables.time_correction_request_revisions?.push({
    ...common,
    before_snapshot: { schemaVersion: 1, facts },
    proposed_snapshot: { schemaVersion: 1, facts: propose(facts) },
  });
  world.tables.time_correction_request_sources?.push({
    ...common,
    ordinal: 0,
    source_kind: 'canonical_segment',
    source_version: segment.updated_at,
    time_segment_id: segmentId,
  });
}

const [storedWork, storedBreak, storedRunning, storedEdit] = [id(501), id(502), id(503), id(504)];
storeRequest(storedWork, lastWork, () => []);
storeRequest(storedBreak, lastBreak, () => []);
storeRequest(storedRunning, runningWork, () => []);
storeRequest(storedEdit, lastWork, (facts) =>
  facts.map((fact) =>
    fact.entryType === 'clock_out' ? { ...fact, timestamp: '2026-11-02T14:00:00.000Z' } : fact,
  ),
);

signInAs(world, 'admin');
world.callerId = adminId;
const approve = (requestId: string) =>
  reviewTimeCorrection({
    requestId,
    expectedRevision: 1,
    decision: 'approve',
    comment: null,
    operationId: operationId(),
  });
const approveTogether = (...requestIds: string[]) =>
  reviewTimeCorrectionsBatch({
    requests: requestIds.map((requestId) => ({ requestId, expectedRevision: 1 })),
    decision: 'approve',
    comment: null,
  });
for (const call of [
  () => approve(storedWork),
  () => approve(storedBreak),
  () => approveTogether(storedWork, storedBreak),
])
  assert.deepEqual(await outcomeOf(call), { result: refused, writes: [] });
for (const call of [() => approve(storedRunning), () => approveTogether(storedRunning, storedEdit)])
  assert.deepEqual(await outcomeOf(call), { result: stillRuns, writes: [] });
const { result, writes } = await outcomeOf(() => approve(storedEdit));
assert.equal(Reflect.get(Object(result), 'success'), true, JSON.stringify(result));
assert.deepEqual(writes, ['decide_time_correction']);
assert.deepEqual(await outcomeOf(() => approveTogether(storedEdit)), {
  result: { success: true },
  writes: ['decide_time_correction_batch'],
});
// A stored request of this shape can still be declined.
const declined = await outcomeOf(() =>
  reviewTimeCorrection({
    requestId: storedWork,
    expectedRevision: 1,
    decision: 'reject',
    comment: 'Bitte das Ende ändern.',
    operationId: operationId(),
  }),
);
assert.deepEqual(declined.writes, ['decide_time_correction']);

// The deletion of a last part, filed now, is approved alone and in a batch.
const [endsWork, endsBreak, movesStart, movesEnd] = [id(601), id(602), id(603), id(604)];
await file(endsWork, deletionOf('canonical_segment', lastWork));
await file(endsBreak, deletionOf('canonical_segment', lastBreak));
await file(movesStart, {
  kind: 'edit',
  source: { kind: 'canonical_segment', id: id(11) },
  proposedFacts: [boundary('clock_in', '2026-11-02T06:00:00.000Z')],
});
await file(movesEnd, {
  kind: 'edit',
  source: { kind: 'canonical_segment', id: lastWork },
  proposedFacts: [boundary('clock_out', '2026-11-02T14:00:00.000Z')],
});
for (const requestId of [endsWork, endsBreak]) {
  const approved = await outcomeOf(() => approve(requestId));
  assert.equal(Reflect.get(Object(approved.result), 'success'), true, JSON.stringify(approved.result));
  assert.deepEqual(approved.writes, ['decide_time_correction']);
}
assert.deepEqual(await outcomeOf(() => approveTogether(endsWork, endsBreak)), {
  result: { success: true },
  writes: ['decide_time_correction_batch'],
});
// Two corrections of one shift wait: the first approval wins, and both together are refused.
for (const other of [movesStart, movesEnd]) {
  for (const requestIds of [
    [endsWork, other],
    [other, endsWork],
  ])
    assert.deepEqual(await outcomeOf(() => approveTogether(...requestIds)), { result: refused, writes: [] });
  await withApproved([endsWork], async () =>
    assert.deepEqual(await outcomeOf(() => approve(other)), { result: refused, writes: [] }),
  );
  await withApproved([other], async () => {
    assert.deepEqual(await outcomeOf(() => approve(endsWork)), { result: refused, writes: [] });
    // A new deletion names the whole shift, including the segment that approval replaced.
    assert.deepEqual(await outcomeOf(() => submit(deletionOf('canonical_segment', lastWork))), {
      result: { success: false, error: 'time_correction_stale_source' },
      writes: [],
    });
  });
}
