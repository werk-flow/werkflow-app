// The server reads of the field job page inside a real React server render, with
// every database answer held back until the fixture gives it: how many waits in
// a row opening a job costs, that a refused caller reaches no recorded time, and
// that a failed read stays a failure. Run it with `--conditions=react-server`.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mock, setSystemTime } from 'bun:test';
import { createElement } from 'react';
import { isJsonRecord } from '@/lib/supabase/json';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { createInMemoryAdmin } from './in-memory-admin';

const now = '2026-12-04T10:30:00.000Z';
setSystemTime(new Date(now));

const coworkerId = '83000000-0000-4000-8000-000000000002';
const recordId = '83000000-0000-4000-8000-000000000011';
const jobs = {
  plain: '83000000-0000-4000-8000-000000000101',
  worked: '83000000-0000-4000-8000-000000000102',
  unassigned: '83000000-0000-4000-8000-000000000103',
  foreign: '83000000-0000-4000-8000-000000000104',
};
const teamRow = (jobId: string, userId: string, organizationId = ORGANIZATION_A) => ({
  id: `assignment-${jobId}`,
  organization_id: organizationId,
  job_id: jobId,
  user_id: userId,
});
const team = [
  teamRow(jobs.plain, CALLER_ID),
  teamRow(jobs.worked, CALLER_ID),
  teamRow(jobs.unassigned, coworkerId),
  // Left behind in the other organization: it must open nothing there.
  teamRow(jobs.foreign, CALLER_ID, ORGANIZATION_B),
];
const inA = { organization_id: ORGANIZATION_A };

const world = installActionWorld({
  jobs: Object.entries(jobs).map(([name, id]) => ({
    id,
    organization_id: id === jobs.foreign ? ORGANIZATION_B : ORGANIZATION_A,
    title: 'Heizung prüfen',
    job_number: name,
    description: null,
    priority: 'mittel',
    project_id: null,
    client_id: 'client',
    site_id: 'site',
    contact_id: 'contact',
    created_at: now,
    updated_at: now,
    detail_team: team.filter((row) => row.job_id === id),
  })),
  job_assignments: team,
  employee_records: [{ ...inA, id: recordId, user_id: CALLER_ID }],
  clients: [{ ...inA, id: 'client', name: 'Kunde' }],
  client_sites: [{ ...inA, id: 'site' }],
  client_contacts: [{ ...inA, id: 'contact' }],
  profiles: [{ id: CALLER_ID, first_name: 'Kim', last_name: 'Test' }],
  // The caller has time on every job but the plain one, the refused ones included, on a day each.
  time_entries: [jobs.worked, jobs.unassigned, jobs.foreign].flatMap((jobId, day) =>
    ['clock_in', 'clock_out'].map((entryType, index) => ({
      id: `${jobId}-${entryType}`,
      organization_id: jobId === jobs.foreign ? ORGANIZATION_B : ORGANIZATION_A,
      user_id: CALLER_ID,
      job_id: jobId,
      entry_type: entryType,
      status: 'approved',
      timestamp: `2026-12-0${day + 1}T0${7 + index}:00:00.000Z`,
      created_at: now,
    })),
  ),
  planning_occurrences: [{ ...inA, id: 'visit', job_id: jobs.worked, status: 'scheduled' }],
  planning_dispatches: [
    { ...inA, id: 'dispatch', occurrence_id: 'visit', status: 'active', current_revision_id: 'revision' },
  ],
  planning_dispatch_revisions: [{ ...inA, id: 'revision', occurrence_id: 'visit', revision_number: 1 }],
  planning_dispatch_recipients: [{ ...inA, revision_id: 'revision', employee_record_id: recordId }],
  planning_customer_commitments: [
    { ...inA, occurrence_id: 'visit', status: 'active', committed_date: '2026-12-05' },
  ],
});
signInAs(world, 'employee');
const caller = {
  orgId: ORGANIZATION_A,
  userId: CALLER_ID,
  role: 'employee',
  isManagerOrAbove: false,
} as const;

type Held = { name: string; answer: () => void };
/** The requests in flight; each waits until the fixture answers it. */
let held: Held[] = [];
/** Requests that lose their connection. */
const failing = new Set<string>();
const lost = { data: null, error: { code: '08006', message: 'connection failure' }, count: null };

function heldQuery(table: string) {
  const query = createInMemoryAdmin(world.tables).from(table);
  const read = query.then.bind(query);
  query.then = (onFulfilled, onRejected) =>
    new Promise<void>((answer) => held.push({ name: table, answer }))
      .then(() => (failing.has(table) ? lost : read((result) => structuredClone(result))))
      .then(onFulfilled, onRejected);
  return query;
}
/** A database function answers like a table of its name. */
const heldClient = { from: heldQuery, rpc: (name: string) => heldQuery(`rpc/${name}`).select() };
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => heldClient }));
mock.module('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => heldClient }));

const { getJobByNumber } = await import('@/lib/jobs/actions');
const { readTimeEntriesForJob } = await import('@/lib/time-tracking/job-entry-read');
const { loadFieldWorkPackData } = await import('@/components/auftraege/work-pack/field-work-pack-data');

// React shares a render's reads across an await through this global, which Next sets.
Object.assign(globalThis, { AsyncLocalStorage });
const rendererPath = 'next/dist/compiled/react-server-dom-turbopack/server.node';
const renderer: unknown = await import(rendererPath);
assert.ok(isJsonRecord(renderer) && typeof renderer.renderToReadableStream === 'function');
const { renderToReadableStream } = renderer;

/** Lets the render run on until it only waits for held requests. */
async function runUntilHeld(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** Runs the reads in one server render; the requests in flight together are one wait. */
async function renderInRounds<Result>(
  read: () => Promise<Result>,
): Promise<{ result: Result; rounds: string[][] }> {
  const outcome = Promise.withResolvers<Result>();
  async function Page() {
    await read().then(outcome.resolve, outcome.reject);
    return null;
  }
  const stream: unknown = Reflect.apply(renderToReadableStream, undefined, [createElement(Page), {}]);
  assert.ok(stream instanceof ReadableStream);
  const rendered = new Response(stream).text();
  const rounds: string[][] = [];
  for (await runUntilHeld(); held.length > 0; await runUntilHeld()) {
    const round = held;
    held = [];
    rounds.push(round.map(({ name }) => name).toSorted());
    for (const { answer } of round) answer();
  }
  await rendered;
  return { result: await outcome.promise, rounds };
}

/** The page's reads: the job, then its work pack. */
async function openJob(jobNumber: string) {
  const read = await getJobByNumber(jobNumber);
  if (!read.success) return read;
  const [assignment] = read.job.assignments;
  assert.ok(assignment);
  const pack = await loadFieldWorkPackData(read.job, CALLER_ID, assignment);
  return { success: true as const, time: pack.timeResult, dispatch: pack.dispatchResult };
}

// The caller's identity comes before these waits. The job's own read carries the
// access facts, so no reader of the page asks for the assignment again.
const plain = await renderInRounds(() => openJob('plain'));
assert.ok(plain.result.success);
assert.deepEqual(plain.result.time, { success: true, entries: [], participants: [] });
assert.deepEqual(plain.result.dispatch, { success: true, cards: [] });
assert.equal(plain.rounds.length, 4, JSON.stringify(plain.rounds, null, 1));
assert.ok(!plain.rounds.flat().includes('job_assignments'));

const worked = await renderInRounds(() => openJob('worked'));
assert.ok(worked.result.success && worked.result.time.success && worked.result.dispatch.success);
assert.deepEqual(
  worked.result.time.entries.map(({ id }) => id),
  [`${jobs.worked}-clock_in`, `${jobs.worked}-clock_out`],
);
assert.deepEqual(
  worked.result.dispatch.cards.map(({ dispatchId, committedWindowText }) => [
    dispatchId,
    committedWindowText,
  ]),
  [['dispatch', '2026-12-05']],
);
assert.equal(worked.rounds.length, 5, JSON.stringify(worked.rounds, null, 1));

// A job of another organization and a job of others answer alike, and only the job was asked for.
for (const jobNumber of ['foreign', 'unassigned']) {
  const refused = await renderInRounds(() => openJob(jobNumber));
  assert.deepEqual(refused.result, { success: false, error: 'not_authorized' });
  assert.deepEqual(refused.rounds, [['jobs']]);
}

// The time read refuses both by itself, also in a render that established the caller's own job.
for (const [jobId, error, rounds] of [
  [jobs.foreign, 'job_not_found', [['jobs']]],
  [jobs.unassigned, 'not_authorized', [['jobs'], ['job_assignments']]],
] as const) {
  const refused = await renderInRounds(() => readTimeEntriesForJob(caller, jobId));
  assert.deepEqual(refused.result, { success: false, error });
  assert.deepEqual(refused.rounds, rounds);
  const afterOwnJob = await renderInRounds(async () => {
    assert.ok((await getJobByNumber('worked')).success);
    return readTimeEntriesForJob(caller, jobId);
  });
  assert.deepEqual(afterOwnJob.result, { success: false, error });
  assert.deepEqual(afterOwnJob.rounds.slice(2), rounds);
}
// What one render established opens nothing in the next one.
for (const row of team) if (row.job_id === jobs.worked) row.user_id = coworkerId;
assert.deepEqual((await renderInRounds(() => readTimeEntriesForJob(caller, jobs.worked))).result, {
  success: false,
  error: 'not_authorized',
});
for (const row of team) if (row.job_id === jobs.worked) row.user_id = CALLER_ID;

// A failed read is a failure, never a refusal and never an empty list.
const timeFailures = {
  jobs: 'load_failed',
  job_assignments: 'load_failed',
  employee_records: 'fetch_failed',
  time_segments: 'fetch_failed',
  time_entries: 'fetch_failed',
  'rpc/read_job_time_correction_applications': 'unexpected_error',
};
for (const [table, error] of Object.entries(timeFailures)) {
  failing.add(table);
  const { result } = await renderInRounds(() => readTimeEntriesForJob(caller, jobs.worked));
  failing.clear();
  assert.deepEqual(result, { success: false, error }, table);
}
const { loadEmployeeDispatchCards } = await import('@/lib/dispatch/server');
const readCards = () =>
  renderInRounds(() =>
    loadEmployeeDispatchCards({ orgId: ORGANIZATION_A, userId: CALLER_ID, jobId: jobs.worked }),
  );
for (const table of [
  'employee_records',
  'planning_occurrences',
  'planning_dispatches',
  'planning_dispatch_revisions',
  'planning_dispatch_recipients',
  'planning_dispatch_acknowledgements',
  'planning_customer_commitments',
]) {
  failing.add(table);
  assert.equal((await readCards()).result, null, table);
  failing.clear();
}
// Nobody dispatches a person without a record, whatever the visits answer.
world.tables.employee_records = [];
failing.add('planning_occurrences');
assert.deepEqual((await readCards()).result, []);
