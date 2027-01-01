// The actual entry review with every database answer held back until the
// fixture gives it: how many waits in a row an approval costs, that a refusal
// is the same whichever read answers first, and that nothing is written before
// every check has passed.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { createInMemoryAdmin, seenRows } from './in-memory-admin';

const adminId = '6f000000-0000-4000-8000-000000000001';
const bueroId = '6f000000-0000-4000-8000-000000000002';
const fitterId = '6f000000-0000-4000-8000-000000000003';
/** A member without an employee record. */
const recordlessId = '6f000000-0000-4000-8000-000000000004';
/** A member of organization B only, with an entry left in organization A. */
const strangerId = '6f000000-0000-4000-8000-000000000005';

const openDay = '2026-10-13T06:00:00.000Z';
/** The day before, on which approved time already starts. */
const recordedDay = '2026-10-12T06:00:00.000Z';
const closedDay = '2026-09-15T06:00:00.000Z';
const entries = {
  unknown: '6f000000-0000-4000-8000-0000000000ff',
  fitterPending: '6f000000-0000-4000-8000-000000000101',
  fitterDecided: '6f000000-0000-4000-8000-000000000102',
  fitterClosed: '6f000000-0000-4000-8000-000000000103',
  fitterClosedDecided: '6f000000-0000-4000-8000-000000000104',
  adminDecided: '6f000000-0000-4000-8000-000000000105',
  recordlessPending: '6f000000-0000-4000-8000-000000000106',
  fitterConflicting: '6f000000-0000-4000-8000-000000000109',
  strangerPending: '6f000000-0000-4000-8000-000000000107',
  foreignPending: '6f000000-0000-4000-8000-000000000108',
};
const entry = (
  id: string,
  userId: string,
  status: string,
  timestamp = openDay,
  organizationId = ORGANIZATION_A,
) => ({
  id,
  organization_id: organizationId,
  user_id: userId,
  entry_type: 'clock_in',
  status,
  timestamp,
  created_at: '2026-10-13T09:00:00.000Z',
  updated_at: '2026-10-13T09:00:00.000Z',
  job_id: null,
  notes: null,
});
const member = (index: number, userId: string, role: string, organizationId = ORGANIZATION_A) => ({
  id: `6f000000-0000-4000-8000-00000000005${index}`,
  organization_id: organizationId,
  user_id: userId,
  role,
});

const world = installActionWorld({
  organization_members: [
    member(0, adminId, 'admin'),
    member(1, bueroId, 'buero'),
    member(2, fitterId, 'employee'),
    member(3, recordlessId, 'employee'),
    member(4, strangerId, 'employee', ORGANIZATION_B),
  ],
  employee_records: [adminId, bueroId, fitterId].map((userId, index) => ({
    id: `6f000000-0000-4000-8000-00000000001${index}`,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    first_name: 'Erika',
    last_name: 'Beispiel',
    exit_date: null,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: [],
  time_entries: [
    entry(entries.fitterPending, fitterId, 'pending'),
    entry(entries.fitterDecided, fitterId, 'approved', recordedDay),
    // A second start before the first one ended.
    entry(entries.fitterConflicting, fitterId, 'pending', '2026-10-12T07:00:00.000Z'),
    entry(entries.fitterClosed, fitterId, 'pending', closedDay),
    entry(entries.fitterClosedDecided, fitterId, 'approved', closedDay),
    entry(entries.adminDecided, adminId, 'approved'),
    entry(entries.recordlessPending, recordlessId, 'pending'),
    entry(entries.strangerPending, strangerId, 'pending'),
    entry(entries.foreignPending, strangerId, 'pending', openDay, ORGANIZATION_B),
  ],
  time_periods: [
    {
      id: '6f000000-0000-4000-8000-000000000301',
      organization_id: ORGANIZATION_A,
      state: 'closed',
      period_start_date: '2026-09-01',
      period_end_date: '2026-09-30',
    },
  ],
  // Role defaults decide: Admin approves Büro and employees, Büro approves employees.
  organization_responsibility_configurations: [],
  organization_responsibility_assignments: [],
  organization_responsibility_delegations: [],
});
world.rpc = ({ args }) => ({
  data: Array.isArray(args.p_versions) ? args.p_versions.length : 0,
  error: null,
});

type Held = { name: string; answer: () => void };
/** The requests in flight; each waits until the fixture answers it. */
let held: Held[] = [];
/** Requests that lose their connection. */
const failing = new Set<string>();
const lost = { data: null, error: { code: '08006', message: 'connection failure' }, count: null };
const answered = (name: string): Promise<void> =>
  new Promise((resolve) => {
    held.push({ name, answer: resolve });
  });

mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => {
    const admin = createInMemoryAdmin(world.tables);
    return {
      from: (table: string) => {
        const query = admin.from(table);
        const read = query.then.bind(query);
        query.then = (onFulfilled, onRejected) =>
          answered(table)
            .then(() => (failing.has(table) ? lost : read((result) => structuredClone(result))))
            .then(onFulfilled, onRejected);
        return query;
      },
      rpc: (name: string, args: Record<string, unknown>) => {
        // The corrections of the days, read page by page: there are none.
        if (name === 'read_time_correction_applications') {
          const read = {
            order: () => read,
            range: () =>
              answered(`rpc/${name}`).then(() => (failing.has(name) ? lost : { data: [], error: null })),
          };
          return read;
        }
        return answered(`rpc/${name}`).then(() => {
          world.rpcCalls.push({ name, args });
          return world.rpc({ name, args });
        });
      },
    };
  },
}));
const cached = await import('@/lib/data/cached');
const { getUserWithMemberships } = cached;
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getUserWithMemberships: async () => {
    await answered('identity');
    return getUserWithMemberships();
  },
}));
const { getPendingSessions, reviewEntries } = await import('@/lib/time-tracking/review-actions');
const review = (ids: readonly string[]) =>
  reviewEntries(seenRows(tableRows(world, 'time_entries'), ids), 'approved');

type AnswerFirst = (name: string) => boolean;
/** The closed months before the responsibility, and the other way round. */
const answerOrders: AnswerFirst[] = [(name) => name === 'time_periods', (name) => name !== 'time_periods'];

/** Lets the action run on until it only waits for held requests. */
async function runUntilHeld(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

/**
 * Runs an action and answers its requests round by round; the requests in
 * flight together are one wait. With `first`, the round's requests it accepts
 * are answered, and the action runs on, before the others get their answer.
 */
async function answerInRounds<Result>(
  action: () => Promise<Result>,
  first: AnswerFirst = () => true,
  afterRound: (round: number) => void = () => undefined,
): Promise<{ result: Result; rounds: string[][] }> {
  const rounds: string[][] = [];
  const running = action();
  for (await runUntilHeld(); held.length > 0; await runUntilHeld()) {
    const round = held;
    held = [];
    rounds.push(round.map(({ name }) => name).toSorted());
    for (const { answer } of round.filter(({ name }) => first(name))) answer();
    await runUntilHeld();
    for (const { answer } of round.filter(({ name }) => !first(name))) answer();
    await runUntilHeld();
    afterRound(rounds.length);
  }
  return { result: await running, rounds };
}

const stateReads = [
  'employee_records',
  'organization_members',
  'organization_responsibility_assignments',
  'organization_responsibility_configurations',
  'organization_responsibility_delegations',
];

// Approving costs five waits: the caller, the entries, the responsibility
// beside the closed months and the time recorded on the entries' days, the
// write alone, and the stamp of the write.
const dayReads = ['rpc/read_time_correction_applications', 'time_entries', 'time_segments'];
signInAs(world, 'admin');
world.callerId = adminId;
for (const first of answerOrders) {
  const approval = await answerInRounds(() => review([entries.fitterPending]), first);
  assert.equal(approval.result.success, true);
  assert.deepEqual(approval.rounds, [
    ['identity'],
    ['time_entries'],
    [...stateReads, ...dayReads, 'time_periods'].toSorted(),
    ['rpc/review_seen_time_entries'],
    ['time_entries'],
  ]);
}

// The role comes from the membership: a member without an employee record can be decided on.
assert.equal((await answerInRounds(() => review([entries.recordlessPending]))).result.success, true);

// One refusal wins over every later one, whichever read answers first, and nothing is written.
type Refusal = {
  callerId: string;
  role: 'admin' | 'buero' | 'employee';
  entryIds: string[];
  failing?: string[];
  error: string;
};
const asAdmin = { callerId: adminId, role: 'admin' } as const;
const asFitter = { callerId: fitterId, role: 'employee' } as const;
const refusals: Refusal[] = [
  // An unknown entry, one of another organization included, before anything about authority.
  { ...asAdmin, entryIds: [entries.unknown, entries.fitterDecided], error: 'entry_not_found' },
  { ...asAdmin, entryIds: [entries.foreignPending], error: 'entry_not_found' },
  { ...asFitter, entryIds: [entries.unknown], error: 'entry_not_found' },
  ...stateReads.map((table) => ({
    ...asAdmin,
    entryIds: [entries.unknown],
    failing: [table],
    error: 'entry_not_found',
  })),
  // A person without a membership here, a member of another organization included, before the authority.
  { ...asAdmin, entryIds: [entries.strangerPending, entries.adminDecided], error: 'target_not_found' },
  { ...asFitter, entryIds: [entries.strangerPending], error: 'target_not_found' },
  // The authority before the entry's state.
  { ...asAdmin, entryIds: [entries.adminDecided], error: 'self_approval_not_allowed' },
  { ...asFitter, entryIds: [entries.recordlessPending], error: 'not_responsible' },
  { callerId: bueroId, role: 'buero', entryIds: [entries.adminDecided], error: 'not_responsible' },
  // The entry's state before the closed month.
  { ...asAdmin, entryIds: [entries.fitterClosedDecided], error: 'entry_not_pending' },
  { ...asAdmin, entryIds: [entries.fitterPending, entries.fitterClosed], error: 'period_closed' },
  // The closed month before the conflict with the time of its day.
  { ...asAdmin, entryIds: [entries.fitterConflicting, entries.fitterClosed], error: 'period_closed' },
  { ...asAdmin, entryIds: [entries.fitterConflicting], error: 'correction_timeline_conflict' },
  // A failed read refuses.
  { ...asAdmin, entryIds: [entries.fitterPending], failing: ['time_entries'], error: 'fetch_failed' },
  ...stateReads.map((table) => ({
    ...asAdmin,
    entryIds: [entries.fitterPending],
    failing: [table],
    error: 'responsibility_load_failed',
  })),
  ...['time_segments', 'read_time_correction_applications'].map((read) => ({
    ...asAdmin,
    entryIds: [entries.fitterPending],
    failing: [read],
    error: 'fetch_failed',
  })),
  { ...asAdmin, entryIds: [entries.fitterPending], failing: ['time_periods'], error: 'unexpected_error' },
  // A failed read of the closed months or of the recorded days comes last, like what it would find.
  ...[
    { ...asAdmin, entryIds: [entries.strangerPending], error: 'target_not_found' },
    { ...asAdmin, entryIds: [entries.adminDecided], error: 'self_approval_not_allowed' },
    { ...asFitter, entryIds: [entries.recordlessPending], error: 'not_responsible' },
    { ...asAdmin, entryIds: [entries.fitterDecided], error: 'entry_not_pending' },
  ].flatMap((refusal) => [
    { ...refusal, failing: ['time_periods'] },
    { ...refusal, failing: ['time_segments'] },
  ]),
];
const statusesBefore = tableRows(world, 'time_entries').map((row) => row.status);
for (const refusal of refusals) {
  for (const first of answerOrders) {
    signInAs(world, refusal.role);
    world.callerId = refusal.callerId;
    world.rpcCalls.length = 0;
    for (const table of refusal.failing ?? []) failing.add(table);
    const { result } = await answerInRounds(() => review(refusal.entryIds), first);
    failing.clear();
    assert.deepEqual(result, { success: false, error: refusal.error });
    assert.deepEqual(world.rpcCalls, [], `${refusal.error}: a refused review reached the database function`);
  }
}
assert.deepEqual(
  tableRows(world, 'time_entries').map((row) => row.status),
  statusesBefore,
);

// A role that changes while the entries are being read already counts: Büro may
// not decide on Büro, and does not learn that an entry was already decided.
const fitterMembership = tableRows(world, 'organization_members').find((row) => row.user_id === fitterId);
assert.ok(fitterMembership);
for (const entryId of [entries.fitterPending, entries.fitterDecided]) {
  signInAs(world, 'buero');
  world.callerId = bueroId;
  world.rpcCalls.length = 0;
  fitterMembership.role = 'employee';
  const promoted = await answerInRounds(
    () => review([entryId]),
    () => true,
    (round) => {
      if (round === 2) fitterMembership.role = 'buero';
    },
  );
  assert.deepEqual(promoted.result, { success: false, error: 'not_responsible' });
  assert.deepEqual(world.rpcCalls, []);
}
fitterMembership.role = 'employee';

// The queue of waiting entries loads the responsibility once; a failed load is no empty queue.
signInAs(world, 'admin');
world.callerId = adminId;
const queue = await answerInRounds(() => getPendingSessions(ORGANIZATION_A));
assert.equal(queue.result.success, true);
assert.deepEqual(
  queue.rounds.filter((round) => round.includes('organization_responsibility_configurations')),
  [stateReads],
);
failing.add('organization_responsibility_delegations');
assert.deepEqual((await answerInRounds(() => getPendingSessions(ORGANIZATION_A))).result, {
  success: false,
  error: 'responsibility_load_failed',
});
failing.clear();
signInAs(world, 'employee');
world.callerId = fitterId;
assert.deepEqual((await answerInRounds(() => getPendingSessions(ORGANIZATION_A))).result, {
  success: true,
  sessions: [],
});
