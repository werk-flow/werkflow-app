// The actual „Zeit nachtragen“ of an earlier day, its approval and the job's read over the in-memory
// database (werk-flow/werkflow-planning#1168). The facts of an added day name the job on the job's
// own activities only; the break between them names none. The job's time and its billing proposal
// still count what the week counts, and nothing of the day's other job leaves the read.
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import {
  buildTimelineFacts,
  newTimelineRow,
  resolveCorrectionTimeline,
} from '@/lib/time-corrections/timeline';
import { toJson } from '@/lib/supabase/json';
import { isTimeCorrectionSnapshot } from '@/lib/time-corrections/types';
import { ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';

setSystemTime(new Date('2026-11-06T16:00:00.000Z'));

const id = (suffix: number) => `11680000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const [workerId, workerRecordId, adminId, adminRecordId] = [id(1), id(2), id(3), id(4)];
const [jobA, jobB] = [id(11), id(12)];

const people = [
  { userId: workerId, recordId: workerRecordId, role: 'employee' },
  { userId: adminId, recordId: adminRecordId, role: 'admin' },
] as const;
const organization_id = ORGANIZATION_A;
const world = installActionWorld({
  organizations: [{ id: ORGANIZATION_A, admin_id: adminId }],
  organization_members: people.map(({ userId, role }, index) => ({
    id: id(100 + index),
    organization_id,
    user_id: userId,
    role,
  })),
  employee_records: people.map(({ userId, recordId }) => ({
    id: recordId,
    organization_id,
    user_id: userId,
    first_name: 'Erika',
    last_name: 'Beispiel',
    exit_date: null,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: people.map(({ userId }) => ({ id: userId, first_name: 'Erika', last_name: 'Beispiel' })),
  jobs: [jobA, jobB].map((job) => ({ id: job, organization_id, project_id: null })),
  // The person works on both jobs, and may open only the first.
  job_assignments: [{ id: id(21), organization_id, job_id: jobA, user_id: workerId }],
  organization_responsibility_configurations: [],
  organization_responsibility_assignments: [],
  organization_responsibility_delegations: [],
  // Live capture on the first job from 07:00 to 12:00, on two Thursdays.
  time_segments: ['2026-10-29', '2026-11-05'].map((date, index) => ({
    id: id(31 + index),
    organization_id,
    session_id: id(41 + index),
    employee_record_id: workerRecordId,
    kind: 'work',
    allocation_kind: 'job',
    job_id: jobA,
    internal_type: null,
    travel_route: null,
    travel_role: null,
    standby_context: null,
    started_at: `${date}T06:00:00.000Z`,
    ended_at: `${date}T11:00:00.000Z`,
    created_at: `${date}T06:00:00.000Z`,
    updated_at: `${date}T06:00:00.000Z`,
  })),
  time_entries: [],
  time_periods: [],
  time_correction_events: [],
  time_correction_requests: [],
  time_correction_request_revisions: [],
  time_correction_request_sources: [],
  time_correction_applications: [],
});

const rowsOf = (table: string) => tableRows(world, table);

/** Stores what the submission and the approval hand to the database, as its functions do. */
let stored = 0;
world.rpc = ({ name, args }) => {
  if (name === 'read_time_correction_applications' || name === 'read_job_time_correction_applications')
    return { data: rowsOf('time_correction_applications'), error: null };
  if (name === 'create_time_correction_request') {
    const requestId = id(200 + (stored += 1));
    const revision = { organization_id, request_id: requestId, revision: 1 };
    rowsOf('time_correction_requests').push({
      id: requestId,
      organization_id,
      subject_user_id: workerId,
      kind: args.p_kind,
    });
    rowsOf('time_correction_request_revisions').push({
      ...revision,
      before_snapshot: args.p_before_snapshot,
      proposed_snapshot: args.p_proposed_snapshot,
      source_fingerprint: args.p_source_fingerprint,
    });
    const sources: unknown = args.p_sources;
    assert.ok(Array.isArray(sources));
    for (const [ordinal, source] of sources.entries())
      rowsOf('time_correction_request_sources').push({
        ...revision,
        ordinal,
        source_kind: source.kind,
        source_version: source.version,
        time_segment_id: source.kind === 'canonical_segment' ? source.id : null,
        correction_application_id: source.kind === 'correction_application' ? source.id : null,
      });
    return { data: { requestId, status: 'submitted', replayed: false }, error: null };
  }
  assert.equal(name, 'decide_time_correction');
  const revision = rowsOf('time_correction_request_revisions').find(
    (row) => row.request_id === args.p_request_id,
  );
  assert.ok(revision);
  rowsOf('time_correction_applications').push({
    id: id(300 + (stored += 1)),
    organization_id,
    request_id: revision.request_id,
    revision: 1,
    applied_at: '2026-11-06T16:00:00.000Z',
    applied_by: adminId,
    source_fingerprint: revision.source_fingerprint,
    applied_snapshot: revision.proposed_snapshot,
    before_snapshot: revision.before_snapshot,
  });
  return { data: { requestId: revision.request_id, status: 'approved', replayed: false }, error: null };
};

const { reviewTimeCorrection, submitTimeCorrection } = await import('@/lib/time-corrections/actions');
const { getTimeEntries, getTimeEntriesForJob } = await import('@/lib/time-tracking/entry-read-actions');
const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
const { calculateWorkSessions } = await import('@/lib/time-tracking/work-sessions');

type Submission = Pick<Parameters<typeof submitTimeCorrection>[0], 'kind' | 'source' | 'proposedFacts'>;

let operations = 0;
const operationId = () => id(1000 + (operations += 1));
const actAs = (role: 'employee' | 'admin') => {
  signInAs(world, role);
  world.callerId = role === 'admin' ? adminId : workerId;
};

/** The person files a correction and the office approves it. */
async function fileAndApprove(submission: Submission): Promise<void> {
  actAs('employee');
  const filed = await submitTimeCorrection({
    ...submission,
    organizationId: ORGANIZATION_A,
    subjectEmployeeRecordId: workerRecordId,
    reason: 'Zeit nachtragen',
    operationId: operationId(),
  });
  assert.ok(filed.success, JSON.stringify(filed));
  actAs('admin');
  const decided = await reviewTimeCorrection({
    requestId: filed.requestId,
    expectedRevision: 1,
    decision: 'approve',
    comment: null,
    operationId: operationId(),
  });
  assert.ok(decided.success, JSON.stringify(decided));
}

/** The day as „Zeit nachtragen“ sends it: each activity with its Berlin times; no job is a break. */
function addDay(
  date: string,
  rows: ReadonlyArray<readonly [start: string, end: string, job: string | null]>,
) {
  const timeline = resolveCorrectionTimeline(
    date,
    rows.map(([start, end, jobId], index) =>
      newTimelineRow(String(index), { kind: jobId ? 'work' : 'break', start, end, jobId }),
    ),
  );
  assert.ok(timeline.valid);
  return fileAndApprove({
    kind: 'add',
    source: null,
    proposedFacts: buildTimelineFacts(timeline.segments, workerRecordId),
  });
}

/** Minutes of the Berlin day in the week, and on each job by its time card and its billing proposal. */
async function minutesOf(date: string) {
  actAs('admin');
  const [from, to] = [`${date}T00:00:00+01:00`, `${date}T23:59:59+01:00`];
  const week = await getTimeEntries({ organizationId: ORGANIZATION_A, from, to, userId: workerId });
  assert.ok(week.success, JSON.stringify(week));
  const sum = (minutes: ReadonlyArray<number | null>) =>
    minutes.reduce<number>((total, value) => total + (value ?? 0), 0);
  const cardAndBilling = async (jobId: string) => {
    const read = await getTimeEntriesForJob(jobId);
    assert.ok(read.success, JSON.stringify(read));
    const other = jobId === jobA ? jobB : jobA;
    assert.ok(!JSON.stringify(read.entries).includes(other), 'the read names the other job of the day');
    const ofDay = read.entries.filter(({ timestamp }) => timestamp.startsWith(date));
    const card = sum(calculateWorkSessions(ofDay).map(({ durationMinutes }) => durationMinutes));
    const billed = approvedTimeOfJob(jobId, ofDay, new Date()).map(({ thousandths }) => thousandths * 0.06);
    assert.equal(Math.round(sum(billed)), card, 'the billing proposal differs from the time card');
    return card;
  };
  return {
    week: sum(calculateWorkSessions(week.entries).map(({ durationMinutes }) => durationMinutes)),
    jobA: await cardAndBilling(jobA),
    jobB: await cardAndBilling(jobB),
  };
}

await addDay('2026-11-02', [
  ['07:00', '10:00', jobA],
  ['10:00', '10:30', null],
  ['10:30', '14:00', jobA],
]);
assert.deepEqual(await minutesOf('2026-11-02'), { week: 390, jobA: 390, jobB: 0 }, 'one job');

await addDay('2026-11-03', [
  ['07:00', '10:00', jobA],
  ['10:00', '10:30', null],
  ['10:30', '14:00', jobB],
]);
assert.deepEqual(await minutesOf('2026-11-03'), { week: 390, jobA: 180, jobB: 210 }, 'another job after');

// The form asks for work after a break; the submission also accepts a day that ends in one.
const fact = (factId: string, entryType: 'clock_in' | 'break_start' | 'clock_out', time: string) => ({
  factId,
  employeeRecordId: workerRecordId,
  entryType,
  timestamp: `2026-11-04T${time}:00+01:00`,
  jobId: entryType === 'clock_in' ? jobA : null,
});
await fileAndApprove({
  kind: 'add',
  source: null,
  proposedFacts: [
    fact('in', 'clock_in', '07:00'),
    fact('pause', 'break_start', '10:00'),
    fact('out', 'clock_out', '10:30'),
  ],
});
assert.deepEqual(await minutesOf('2026-11-04'), { week: 180, jobA: 180, jobB: 0 }, 'a break at the end');

await addDay('2026-11-05', [
  ['13:00', '14:00', jobA],
  ['14:00', '14:15', null],
  ['14:15', '15:15', jobB],
]);
assert.deepEqual(await minutesOf('2026-11-05'), { week: 420, jobA: 360, jobB: 60 }, 'beside live time');

// The submission also accepts a break alone, inside live time that no correction names.
const pause = (factId: string, entryType: 'break_start' | 'break_end', time: string) => ({
  factId,
  employeeRecordId: workerRecordId,
  entryType,
  timestamp: `2026-10-29T${time}:00+01:00`,
  jobId: jobA,
});
await fileAndApprove({
  kind: 'add',
  source: null,
  proposedFacts: [pause('pause', 'break_start', '10:00'), pause('resume', 'break_end', '10:30')],
});
assert.deepEqual(await minutesOf('2026-10-29'), { week: 270, jobA: 270, jobB: 0 }, 'a break in live time');

// The added day is corrected again, and then deleted, one activity after the other.
await addDay('2026-10-30', [
  ['07:00', '10:00', jobA],
  ['10:00', '10:30', null],
  ['10:30', '14:00', jobA],
]);
/** Corrects the activity the latest approved correction starts with. */
const correctFirstActivity = (kind: 'edit' | 'delete', proposedFacts: Submission['proposedFacts']) => {
  const latest = rowsOf('time_correction_applications').at(-1);
  const snapshot = toJson(latest?.applied_snapshot);
  assert.ok(isTimeCorrectionSnapshot(snapshot));
  const factId = snapshot.facts[0]?.factId;
  assert.ok(factId);
  const source = { kind: 'correction_application' as const, id: String(latest?.id), factId };
  return fileAndApprove({ kind, source, proposedFacts });
};
await correctFirstActivity('edit', [
  {
    factId: 'boundary',
    employeeRecordId: workerRecordId,
    entryType: 'clock_in',
    timestamp: '2026-10-30T06:30:00+01:00',
  },
]);
assert.deepEqual(await minutesOf('2026-10-30'), { week: 420, jobA: 420, jobB: 0 }, 'corrected again');
await correctFirstActivity('delete', []);
assert.deepEqual(await minutesOf('2026-10-30'), { week: 210, jobA: 210, jobB: 0 }, 'one activity deleted');
await correctFirstActivity('delete', []);
assert.deepEqual(await minutesOf('2026-10-30'), { week: 0, jobA: 0, jobB: 0 }, 'deleted');

// The person may open the first job only, and reads their own time of it without a trace of the second.
actAs('employee');
const ownRead = await getTimeEntriesForJob(jobA);
assert.ok(ownRead.success, JSON.stringify(ownRead));
assert.ok(ownRead.entries.length > 0);
assert.ok(!JSON.stringify(ownRead).includes(jobB));
assert.equal((await getTimeEntriesForJob(jobB)).success, false);
