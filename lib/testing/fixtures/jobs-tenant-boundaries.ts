// Actual job and instruction-item actions over the in-memory database: an
// employee creates no job, reads no client's or member's jobs and edits no
// instruction item, and is refused before the database; an employee reads
// and ticks off items only on a job they are assigned to; and a manager of
// organization A reaches no client, member, project, job or item of
// organization B. A refused call writes nothing.
import { setSystemTime } from 'bun:test';
import assert from 'node:assert/strict';
import type { JobStatus } from '@/lib/jobs/types';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
import { databaseSnapshot } from './workforce-boundary-support';

const attemptKey = '8a000000-0000-4000-8000-000000000020';
const ownJobId = '8a000000-0000-4000-8000-000000000001';
const ownItemId = '8a000000-0000-4000-8000-000000000002';
const foreignJobId = '8a000000-0000-4000-8000-000000000003';
const foreignProjectId = '8a000000-0000-4000-8000-000000000004';
const foreignClientId = '8a000000-0000-4000-8000-000000000005';
const foreignItemId = '8a000000-0000-4000-8000-000000000006';
const foreignUserId = '8a000000-0000-4000-8000-000000000007';

const instructionItem = (id: string, organizationId: string, jobId: string) => ({
  id,
  organization_id: organizationId,
  job_id: jobId,
  project_id: null,
  content: 'Heizkörper entlüften',
  is_completed: false,
  completion_version: 1,
  sort_order: 0,
});
const ownClientId = '8a000000-0000-4000-8000-000000000010';
const visitedJobId = '8a000000-0000-4000-8000-000000000011';
const nextJobId = '8a000000-0000-4000-8000-000000000012';
const endedJobId = '8a000000-0000-4000-8000-000000000013';
const finishedJobId = '8a000000-0000-4000-8000-000000000014';
const timedSpanJobId = '8a000000-0000-4000-8000-000000000015';
const allDaySpanJobId = '8a000000-0000-4000-8000-000000000016';
const summerJobId = '8a000000-0000-4000-8000-000000000017';
const midnightAllDayJobId = '8a000000-0000-4000-8000-000000000018';
const midnightTimedJobId = '8a000000-0000-4000-8000-000000000019';
const ownClientJob = (id: string, status: JobStatus = 'nicht_bearbeitet') => ({
  id,
  organization_id: ORGANIZATION_A,
  client_id: ownClientId,
  project_id: null,
  status,
});
const visit = (jobId: string, times: Record<string, string>, overrides: Record<string, string> = {}) => ({
  id: crypto.randomUUID(),
  organization_id: ORGANIZATION_A,
  job_id: jobId,
  status: 'scheduled',
  start_at: null,
  end_at: null,
  start_date: null,
  end_date_exclusive: null,
  ...times,
  ...overrides,
});
const timed = (day: string, from: string, to: string) => ({
  start_at: `${day}T${from}:00.000Z`,
  end_at: `${day}T${to}:00.000Z`,
});
// 10:00 in Berlin.
setSystemTime(new Date('2026-12-10T09:00:00.000Z'));
const world = installActionWorld({
  jobs: [
    ownClientJob(visitedJobId, 'in_bearbeitung'),
    ownClientJob(nextJobId),
    ownClientJob(endedJobId),
    ownClientJob(finishedJobId, 'fertig'),
    ownClientJob(timedSpanJobId, 'in_bearbeitung'),
    ownClientJob(allDaySpanJobId, 'in_bearbeitung'),
    ownClientJob(summerJobId),
    {
      id: ownJobId,
      organization_id: ORGANIZATION_A,
      client_id: null,
      project_id: null,
      status: 'in_bearbeitung',
    },
    {
      id: foreignJobId,
      organization_id: ORGANIZATION_B,
      client_id: foreignClientId,
      project_id: foreignProjectId,
      status: 'geparkt',
      updated_at: '2026-10-01T08:00:00.000Z',
    },
  ],
  projects: [{ id: foreignProjectId, organization_id: ORGANIZATION_B, client_id: foreignClientId }],
  job_assignments: [
    {
      id: '8a000000-0000-4000-8000-000000000008',
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      user_id: foreignUserId,
    },
  ],
  planning_occurrences: [
    visit(visitedJobId, timed('2026-12-14', '06:30', '14:15')),
    visit(visitedJobId, timed('2026-12-10', '06:30', '14:15')),
    visit(nextJobId, timed('2026-12-11', '06:30', '14:15'), { status: 'cancelled' }),
    visit(nextJobId, timed('2026-12-11', '06:30', '14:15'), { organization_id: ORGANIZATION_B }),
    // 00:30 in Berlin, on the day of the all-day visit.
    visit(nextJobId, { start_at: '2026-12-14T23:30:00.000Z', end_at: '2026-12-15T05:00:00.000Z' }),
    visit(nextJobId, { start_date: '2026-12-15', end_date_exclusive: '2026-12-16' }),
    visit(endedJobId, timed('2026-12-10', '06:00', '08:59')),
    visit(endedJobId, { start_date: '2026-12-07', end_date_exclusive: '2026-12-10' }),
    visit(timedSpanJobId, { start_at: '2026-12-07T07:00:00.000Z', end_at: '2026-12-11T15:00:00.000Z' }),
    visit(allDaySpanJobId, { start_date: '2026-12-08', end_date_exclusive: '2026-12-12' }),
    // 01:30 in Berlin in summer time.
    visit(summerJobId, { start_at: '2027-06-30T23:30:00.000Z', end_at: '2027-07-01T04:00:00.000Z' }),
    visit(summerJobId, { start_date: '2027-07-01', end_date_exclusive: '2027-07-02' }),
    // Both end with the 19th in Berlin.
    visit(midnightAllDayJobId, { start_date: '2026-12-19', end_date_exclusive: '2026-12-20' }),
    visit(midnightTimedJobId, { start_at: '2026-12-19T19:00:00.000Z', end_at: '2026-12-19T23:00:00.000Z' }),
    visit(finishedJobId, timed('2026-12-15', '06:30', '14:15')),
    visit(foreignJobId, timed('2026-12-15', '06:30', '14:15'), { organization_id: ORGANIZATION_B }),
  ],
  job_instruction_items: [
    instructionItem(ownItemId, ORGANIZATION_A, ownJobId),
    instructionItem(foreignItemId, ORGANIZATION_B, foreignJobId),
  ],
});
const { createJob, getJobsForClient, getJobsForMember, getNextJobNumber, getParkedJobs } = await import(
  '@/lib/jobs/actions'
);
const { readNextVisits } = await import('@/lib/jobs/next-visits');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const {
  createProjectInstructionItem,
  getJobInstructionItems,
  getProjectInstructionItems,
  toggleJobInstructionItemCompletion,
  updateInstructionItemDetails,
  updateJobInstructionItemContent,
} = await import('@/lib/jobs/instruction-items-actions');

const initialDatabase = databaseSnapshot(world);
const notAuthorized = { success: false, error: 'not_authorized' };
const details = {
  itemKind: 'checklist' as const,
  requirementState: 'required' as const,
  evidence: [],
  predecessorItemIds: [],
};
const itemDetails = (itemId: string) =>
  updateInstructionItemDetails({ itemId, shown: { ...details, fulfillmentIds: [] }, ...details });
const relatedNothing = { success: true, jobs: [], projects: [], clientMap: {}, jobAssignmentMap: {} };

// A caller without an organization gets no job number.
signInAs(world, null);
assert.deepEqual(await getNextJobNumber(), { success: false, error: 'no_active_org' });
assert.equal(world.adminClientRequests, 0);

// An employee creates no job and reads no client's, member's or project's work, before any database access.
signInAs(world, 'employee');
assert.deepEqual(await createJob({ title: 'Neuer Auftrag' }), notAuthorized);
assert.deepEqual(await getJobsForClient(foreignClientId), notAuthorized);
assert.deepEqual(await getJobsForMember(foreignUserId), notAuthorized);
assert.deepEqual(await getProjectInstructionItems(foreignProjectId), notAuthorized);
assert.deepEqual(
  await createProjectInstructionItem({ attemptKey, projectId: foreignProjectId, content: 'Prüfen' }),
  notAuthorized,
);
assert.equal(world.adminClientRequests, 0);

// An employee reads and ticks off items only on a job they are assigned to, and edits none.
assert.deepEqual(await getJobInstructionItems(ownJobId), notAuthorized);
assert.deepEqual(await toggleJobInstructionItemCompletion({ itemId: ownItemId }), notAuthorized);
assert.deepEqual(
  await updateJobInstructionItemContent({ itemId: ownItemId, content: 'Geändert' }),
  notAuthorized,
);
assert.deepEqual(await itemDetails(ownItemId), notAuthorized);
// The employee's parked jobs are only those they are assigned to.
assert.deepEqual(await getParkedJobs(), { success: true, jobs: [] });

// A Büro manager of organization A reaches no client, member, project, job or item of organization B.
signInAs(world, 'buero');
assert.deepEqual(await getJobsForClient(foreignClientId), { ...relatedNothing, nextVisits: {} });
assert.deepEqual(await getJobsForMember(foreignUserId), relatedNothing);
// Each unfinished job of an own customer names its nearest visit, one under way included.
const ownWork = await getJobsForClient(ownClientId);
assert.ok(ownWork.success);
assert.deepEqual(ownWork.nextVisits, {
  [visitedJobId]: {
    date: '2026-12-10',
    endDate: '2026-12-10',
    startAt: '2026-12-10T06:30:00.000Z',
    endAt: '2026-12-10T14:15:00.000Z',
  },
  [nextJobId]: { date: '2026-12-15', endDate: '2026-12-15', startAt: null, endAt: null },
  [timedSpanJobId]: {
    date: '2026-12-07',
    endDate: '2026-12-11',
    startAt: '2026-12-07T07:00:00.000Z',
    endAt: '2026-12-11T15:00:00.000Z',
  },
  [allDaySpanJobId]: { date: '2026-12-08', endDate: '2026-12-11', startAt: null, endAt: null },
  [summerJobId]: { date: '2027-07-01', endDate: '2027-07-01', startAt: null, endAt: null },
});
// Midnight passes while the visits are read: two that end with the day are both still there or both over.
const midnightVisits = async (instant: string) => {
  let clock = Date.parse(instant);
  const RealDate = Date;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args) => (args.length === 0 ? new target(clock++) : Reflect.construct(target, args)),
  });
  try {
    const jobIds = [midnightAllDayJobId, midnightTimedJobId];
    return Object.keys((await readNextVisits(createSupabaseAdminClient(), ORGANIZATION_A, jobIds)) ?? {});
  } finally {
    globalThis.Date = RealDate;
  }
};
assert.deepEqual((await midnightVisits('2026-12-19T22:59:59.999Z')).toSorted(), [
  midnightAllDayJobId,
  midnightTimedJobId,
]);
assert.deepEqual(await midnightVisits('2026-12-19T23:00:00.000Z'), []);
// Visits that could not be read never read as "no visit", and the work itself stays.
world.failingTables.add('planning_occurrences');
const withoutVisits = await getJobsForClient(ownClientId);
assert.ok(withoutVisits.success);
assert.equal(withoutVisits.nextVisits, null);
assert.equal(withoutVisits.jobs.length, 7);
world.failingTables.clear();
assert.deepEqual(await getProjectInstructionItems(foreignProjectId), {
  success: false,
  error: 'project_not_found',
});
// The key is checked before looking up the target.
for (const key of [{}, { attemptKey: 'invalid' }]) {
  const input = { projectId: foreignProjectId, content: 'Step', ...key };
  assert.deepEqual(await Reflect.apply(createProjectInstructionItem, null, [input]), {
    success: false,
    error: 'invalid_input',
  });
}
assert.deepEqual(
  await createProjectInstructionItem({ attemptKey, projectId: foreignProjectId, content: 'Prüfen' }),
  {
    success: false,
    error: 'project_not_found',
  },
);
assert.deepEqual(await getJobInstructionItems(foreignJobId), { success: false, error: 'job_not_found' });
const itemNotFound = { success: false, error: 'item_not_found' };
assert.deepEqual(
  await updateJobInstructionItemContent({ itemId: foreignItemId, content: 'Geändert' }),
  itemNotFound,
);
assert.deepEqual(await toggleJobInstructionItemCompletion({ itemId: foreignItemId }), itemNotFound);
assert.deepEqual(await itemDetails(foreignItemId), itemNotFound);
assert.equal(world.rpcCalls.length, 0);

// The parked list of organization A never shows organization B's parked job.
assert.deepEqual(await getParkedJobs(), { success: true, jobs: [] });

// The job number is generated for the caller's organization.
world.rpc = () => ({ data: 'AUF-2026-001', error: null });
assert.deepEqual(await getNextJobNumber(), { success: true, jobNumber: 'AUF-2026-001' });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_org_id]),
  [['generate_job_number', ORGANIZATION_A]],
);
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');
