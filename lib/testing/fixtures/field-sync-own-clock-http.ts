// The phone's own clock read (GET /api/field-sync/v1/clock) through the real
// handler over the in-memory database: who gets an answer, and that the answer
// is the caller's own clock as the web's clock reads it, field by field, while
// nothing runs, live time runs, a break runs, the office corrected the running
// time or its job, the person lost the job, the job is parked, finished or gone,
// a session needs its recovery, and time from before live capture runs.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { ownClockSchema } from '@werkflow/contracts/own-clock';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const id = (suffix: number) => `12040000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const [OTHER_ID, callerRecord, otherRecord, foreignRecord] = [id(1), id(2), id(3), id(4)];
const [jobId, otherJobId, correctedJobId] = [id(5), id(6), id(7)];
const [session, firstPart, secondPart] = [id(10), id(11), id(12)];
const [otherSession, otherPart, foreignSession, foreignPart] = [id(13), id(14), id(15), id(16)];

/** An instant of Friday, 4 December 2026, by its Berlin wall time; the fixture reads at 11:00. */
const at = (time: string) => new Date(`2026-12-04T${time}:00+01:00`).toISOString();
const NOW = at('11:00');
const goTo = (instant: string) => setSystemTime(new Date(instant));
goTo(NOW);

type Part = { id: string; kind: 'work' | 'break' | 'standby'; from: string; to?: string; jobId?: string };
type Owner = { userId: string; recordId: string; organizationId: string };
const caller: Owner = { userId: CALLER_ID, recordId: callerRecord, organizationId: ORGANIZATION_A };
const coworker: Owner = { userId: OTHER_ID, recordId: otherRecord, organizationId: ORGANIZATION_A };
const callerInB: Owner = { userId: CALLER_ID, recordId: foreignRecord, organizationId: ORGANIZATION_B };

function sessionRow(
  sessionId: string,
  owner: Owner,
  parts: readonly Part[],
  recovery: { status?: string; recovery_reason?: string } = {},
) {
  const last = parts.at(-1);
  return {
    id: sessionId,
    organization_id: owner.organizationId,
    user_id: owner.userId,
    employee_record_id: owner.recordId,
    status: last?.to ? 'closed' : 'open',
    started_at: parts[0]?.from,
    ended_at: last?.to ?? null,
    version: parts.length,
    recovery_reason: null,
    time_segments: parts.map((part) => ({
      id: part.id,
      session_id: sessionId,
      organization_id: owner.organizationId,
      employee_record_id: owner.recordId,
      kind: part.kind,
      allocation_kind: part.kind !== 'work' ? 'none' : part.jobId ? 'job' : 'unallocated',
      job_id: part.jobId ?? null,
      internal_type: null,
      travel_route: null,
      travel_role: null,
      standby_context: part.kind === 'standby' ? 'remote' : null,
      started_at: part.from,
      ended_at: part.to ?? null,
      created_at: part.from,
      updated_at: part.from,
    })),
    ...recovery,
  };
}

const record = (recordId: string, organizationId: string, userId: string) => ({
  id: recordId,
  organization_id: organizationId,
  user_id: userId,
  exit_date: null,
  personnel_access_lifecycles: [],
  personnel_onboarding_requirements: [],
});
const jobRow = (rowId: string, title: string, assignedTo: string) => ({
  id: rowId,
  organization_id: ORGANIZATION_A,
  title,
  description: null,
  job_number: 'JOB-NUMBER',
  status: 'in_bearbeitung',
  project_id: id(20),
  client_id: id(21),
  job_assignments: [{ user_id: assignedTo }],
});

const world = installActionWorld({
  employee_records: [
    record(callerRecord, ORGANIZATION_A, CALLER_ID),
    record(otherRecord, ORGANIZATION_A, OTHER_ID),
    record(foreignRecord, ORGANIZATION_B, CALLER_ID),
  ],
  jobs: [
    jobRow(jobId, 'Heizungswartung', CALLER_ID),
    jobRow(correctedJobId, 'Rohrbruch', CALLER_ID),
    jobRow(otherJobId, 'COWORKER-JOB', OTHER_ID),
  ],
  projects: [{ id: id(20), organization_id: ORGANIZATION_A, name: 'PROJECT-NAME' }],
  clients: [{ id: id(21), organization_id: ORGANIZATION_A, name: 'CUSTOMER-NAME' }],
  time_entries: [],
  time_segments: [],
  time_sessions: [],
  time_correction_applications: [],
  time_correction_request_sources: [],
});
world.accessTokens.token = CALLER_ID;
// The function's own filter by window and person is SQL-tested; here it answers the organization's rows.
world.rpc = ({ name, args }) => {
  assert.equal(name, 'read_time_correction_applications');
  if (world.failingTables.has('time_correction_applications'))
    return { data: null, error: { code: '08006', message: 'connection failure' } };
  return {
    data: tableRows(world, 'time_correction_applications').filter(
      (row) => row.organization_id === args.p_organization_id,
    ),
    error: null,
  };
};

let settingsFail = false;
const cached = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationSettings: async (organizationId: string) => {
    if (settingsFail) throw new Error('organization_settings_read_failed');
    return {
      ...getDefaultTimeTrackingSettings(organizationId),
      breakMode: 'automatic',
      autoBreakThresholdMinutes: 120,
      autoBreakDurationMinutes: 15,
      secondStep: { thresholdMinutes: 540, durationMinutes: 45 },
    };
  },
}));
const { GET, HEAD } = await import('@/app/api/field-sync/v1/clock/route');
const { GET: webClock } = await import('@/app/api/time-tracking-state/route');
const { getCurrentClockState } = await import('@/lib/time-tracking/clock-state-actions');

const read = (headers: Record<string, string> = {}, query = '') =>
  GET(
    new Request(`http://localhost/api/field-sync/v1/clock${query}`, {
      headers: { authorization: 'Bearer token', ...headers },
    }),
  );
async function refusal(response: Response, status: number): Promise<unknown> {
  assert.equal(response.status, status, await response.clone().text());
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return response.json();
}
/** Only the bearer token establishes identity on the route. */
function asBearer(role: 'admin' | 'buero' | 'employee' | null): void {
  signInAs(world, role);
  world.callerId = null;
}

/** The sessions the database holds: the case's own, beside one a coworker always runs. */
function holds(...sessions: ReturnType<typeof sessionRow>[]): void {
  const coworkers = sessionRow(otherSession, coworker, [
    { id: otherPart, kind: 'work', from: at('06:00'), jobId: otherJobId },
  ]);
  world.tables.time_sessions = [coworkers, ...sessions];
  world.tables.time_segments = [coworkers, ...sessions].flatMap((row) => row.time_segments);
}

/**
 * The phone's answer, after three checks every case shares: the contract holds,
 * no field differs from the web's clock at the same instant, and nothing of the
 * coworker, the customer or the project is in it.
 */
async function readClock(headers?: Record<string, string>, query?: string) {
  const response = await read(headers, query);
  const body = await response.text();
  assert.equal(response.status, 200, body);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const clock = ownClockSchema.parse(JSON.parse(body));
  const ofTheCoworker = [OTHER_ID, otherRecord, otherSession, otherPart, otherJobId, 'COWORKER-JOB'];
  for (const withheld of [...ofTheCoworker, 'CUSTOMER-NAME', 'PROJECT-NAME', 'JOB-NUMBER'])
    assert.ok(!body.includes(withheld), `the clock withholds ${withheld}`);

  const pageCaller = world.callerId;
  world.callerId = CALLER_ID;
  const web = await getCurrentClockState(clock.organizationId);
  if (clock.organizationId === ORGANIZATION_A) {
    const url = `http://localhost/api/time-tracking-state?kind=clock&organizationId=${clock.organizationId}`;
    assert.deepEqual(await (await webClock(new Request(url))).json(), web);
  }
  world.callerId = pageCaller;
  assert.ok(web.success, JSON.stringify(web));
  const shared = Object.entries(clock).filter(([field]) => field in web.state);
  const hasStart = 'recoveryMeasuredFrom' in clock;
  assert.equal('recoveryMeasuredFrom' in web.state, hasStart, 'both clocks carry the same start');
  assert.equal(shared.length, hasStart ? 21 : 20, 'the facts keep the names of the web clock');
  assert.deepEqual(
    Object.fromEntries(shared),
    Object.fromEntries(shared.map(([field]) => [field, Reflect.get(web.state, field)])),
    'the phone and the web read one clock',
  );
  assert.equal(clock.confirmedAt, web.state.fetchedAt);
  return clock;
}

const workOnJob = { kind: 'work', allocationKind: 'job', jobId };
const withoutTheJob = { kind: 'work', allocationKind: 'unallocated', jobId: null };
const jobLabel = { id: jobId, title: 'Heizungswartung' };
const morning: Part = { id: firstPart, kind: 'work', from: at('07:00'), to: at('10:00'), jobId };
const running: Part = { id: secondPart, kind: 'work', from: at('10:00'), jobId };

// Nothing runs: today's closed minutes, split by the rule the ended day counts by.
asBearer('employee');
holds(sessionRow(session, caller, [morning]));
const idle = await readClock();
assert.deepEqual(
  [idle.status, idle.captureModel, idle.sessionId, idle.sessionVersion, idle.recoveryReason],
  ['clocked_out', 'none', null, null, null],
);
assert.ok(!('recoveryMeasuredFrom' in idle), 'a stopped clock has no recorded start');
assert.deepEqual([idle.clockInTime, idle.statusStartedAt, idle.currentActivity], [null, null, null]);
assert.deepEqual([idle.todayMinutes, idle.workMinutes, idle.breakMinutes], [180, 165, 15]);
assert.equal(idle.dayBreakPolicy?.autoBreakThresholdMinutes, 120);
assert.deepEqual([idle.userId, idle.organizationId], [CALLER_ID, ORGANIZATION_A]);
assert.deepEqual([idle.confirmedAt, idle.berlinDate], [NOW, '2026-12-04']);

// Live time runs: its session, activity, job and start, and only the closed minutes before it.
const standby: Part = { id: firstPart, kind: 'standby', from: at('07:00'), to: at('10:00') };
holds({ ...sessionRow(session, caller, [standby, running]), started_at: '2026-12-04T07:00:00+01:00' });
const live = await readClock();
assert.ok(!('recoveryMeasuredFrom' in live), 'a different offset still names the same instant');
assert.deepEqual(
  [live.status, live.captureModel, live.sessionId, live.sessionVersion, live.currentSegmentId],
  ['working', 'canonical', session, 2, secondPart],
);
assert.deepEqual([live.currentActivity, live.currentJob], [workOnJob, jobLabel]);
assert.deepEqual([live.clockInTime, live.statusStartedAt], [at('07:00'), at('10:00')]);
assert.deepEqual([live.todayMinutes, live.standbyMinutes, live.breakMinutes], [180, 180, 0]);
assert.deepEqual(live.breakPolicy, {
  breakMode: 'automatic',
  autoBreakThresholdMinutes: 120,
  autoBreakDurationMinutes: 15,
  secondStep: { thresholdMinutes: 540, durationMinutes: 45 },
});
assert.equal(live.dayBreakPolicy, null);

// A break names what it interrupted, with that job.
holds(sessionRow(session, caller, [morning, { id: secondPart, kind: 'break', from: at('10:00') }]));
const onBreak = await readClock();
assert.deepEqual([onBreak.status, onBreak.currentJob], ['on_break', null]);
assert.deepEqual(onBreak.currentActivity, { kind: 'break', allocationKind: 'none' });
assert.deepEqual([onBreak.resumeActivity, onBreak.resumeJob], [workOnJob, jobLabel]);

// The office approved an earlier start of the running time: the activity and the shift count from it.
holds(sessionRow(session, caller, [running]));
const uncorrected = await readClock();
assert.ok(!('recoveryMeasuredFrom' in uncorrected), 'an uncorrected session has one start');
assert.deepEqual([uncorrected.clockInTime, uncorrected.statusStartedAt], [at('10:00'), at('10:00')]);
const correction = { organization_id: ORGANIZATION_A, request_id: id(30), revision: 1 };
const earlierStart = {
  factId: 'start',
  employeeRecordId: callerRecord,
  userId: CALLER_ID,
  entryType: 'clock_in',
  timestamp: at('09:30'),
  jobId,
  activityKind: 'work',
  isManual: false,
};
world.tables.time_correction_applications = [
  {
    ...correction,
    id: id(31),
    applied_by: OTHER_ID,
    applied_at: at('10:30'),
    source_fingerprint: 'fingerprint',
    applied_snapshot: { schemaVersion: 1, facts: [earlierStart] },
  },
];
world.tables.time_correction_request_sources = [
  {
    ...correction,
    ordinal: 0,
    source_kind: 'canonical_segment',
    source_version: at('10:00'),
    time_entry_id: null,
    time_session_id: null,
    time_segment_id: secondPart,
    correction_application_id: null,
  },
];
const corrected = await readClock();
assert.deepEqual([corrected.clockInTime, corrected.statusStartedAt], [at('09:30'), at('09:30')]);
assert.equal(corrected.recoveryMeasuredFrom, at('10:00'), 'recovery still uses the recorded start');
assert.deepEqual([corrected.sessionId, corrected.currentSegmentId], [session, secondPart]);
assert.notEqual(corrected.version, uncorrected.version, 'the correction answers a new version');

// A correction to another job: the clock names that job and goes on with it.
const workOnCorrectedJob = { ...workOnJob, jobId: correctedJobId };
const laterStart = { ...earlierStart, timestamp: at('10:15') };
const onCorrectedJob = { ...laterStart, jobId: correctedJobId, activity: workOnCorrectedJob };
world.tables.time_correction_applications = world.tables.time_correction_applications.map((row) => ({
  ...row,
  applied_snapshot: { schemaVersion: 1, facts: [onCorrectedJob] },
}));
const otherJob = await readClock();
assert.equal(otherJob.clockInTime, at('10:15'));
assert.equal(otherJob.recoveryMeasuredFrom, at('10:00'));
assert.deepEqual(
  [otherJob.currentActivity, otherJob.resumeActivity],
  [workOnCorrectedJob, workOnCorrectedJob],
);
assert.deepEqual(otherJob.currentJob, { id: correctedJobId, title: 'Rohrbruch' });
world.tables.time_correction_applications = [];
world.tables.time_correction_request_sources = [];

// An employee goes on without a job they are no longer assigned to; what runs keeps its job.
const jobs = tableRows(world, 'jobs');
world.tables.jobs = jobs.map((row) => ({ ...row, job_assignments: [] }));
const lostJob = await readClock();
assert.deepEqual([lostJob.currentActivity, lostJob.currentJob], [workOnJob, jobLabel]);
assert.deepEqual([lostJob.resumeActivity, lostJob.resumeJob], [withoutTheJob, null]);
asBearer('buero');
assert.deepEqual((await readClock()).resumeActivity, workOnJob, 'Büro may clock on every job');

// Nobody goes on with a parked, finished or missing job, which the database refuses for every role;
// the running activity keeps its job.
const working = sessionRow(session, caller, [running]);
const paused = sessionRow(session, caller, [morning, { id: secondPart, kind: 'break', from: at('10:00') }]);
const unavailableJobs = [
  ...(['geparkt', 'fertig'] as const).flatMap((status) =>
    (['employee', 'buero'] as const).map((role) => ({
      name: `${status} for ${role}`,
      role,
      rows: jobs.map((row) => ({ ...row, status })),
      label: jobLabel,
    })),
  ),
  { name: 'missing for buero', role: 'buero' as const, rows: [], label: null },
];
for (const { name, role, rows, label } of unavailableJobs) {
  asBearer(role);
  world.tables.jobs = rows;
  holds(working);
  const atWork = await readClock();
  assert.deepEqual([atWork.currentActivity, atWork.currentJob], [workOnJob, label], `${name}: what runs`);
  assert.deepEqual([atWork.resumeActivity, atWork.resumeJob], [withoutTheJob, null], `${name}: a switch`);
  holds(paused);
  const atBreak = await readClock();
  assert.deepEqual([atBreak.resumeActivity, atBreak.resumeJob], [withoutTheJob, null], `${name}: a break`);
}
asBearer('employee');
world.tables.jobs = jobs;

// A session that ends only through recovery says so: one the database marked, one open over a day.
const marked = { status: 'recovery_required', recovery_reason: 'open_segment_missing' };
holds(sessionRow(session, caller, [running], marked));
assert.equal((await readClock()).recoveryReason, 'open_segment_missing');
holds(sessionRow(session, caller, [{ ...running, from: '2026-12-03T06:00:00.000Z' }]));
assert.equal((await readClock()).recoveryReason, 'unusually_long');

// Time from before live capture that still runs is named as such, without a session.
holds();
world.tables.time_entries = [
  {
    id: id(40),
    organization_id: ORGANIZATION_A,
    user_id: CALLER_ID,
    entry_type: 'clock_in',
    timestamp: at('08:00'),
    is_manual: false,
    job_id: jobId,
    status: 'approved',
    reviewed_by: null,
    reviewed_at: null,
    created_at: at('08:00'),
    updated_at: at('08:00'),
  },
];
const legacy = await readClock();
assert.deepEqual([legacy.status, legacy.captureModel, legacy.sessionId], ['working', 'legacy', null]);
assert.ok(!('recoveryMeasuredFrom' in legacy), 'legacy time has no session to recover');
assert.equal(legacy.recoveryReason, null);
assert.deepEqual([legacy.statusStartedAt, legacy.currentJob], [at('08:00'), jobLabel]);
world.tables.time_entries = [];

// Admin and Büro read only their own clock here too; no request names another person.
holds(sessionRow(session, caller, [running]));
for (const role of ['admin', 'buero'] as const) {
  asBearer(role);
  assert.equal((await readClock()).sessionId, session, `${role} reads their own clock`);
}
asBearer('employee');
assert.equal((await readClock({}, `?userId=${OTHER_ID}`)).sessionId, session, 'a named person is ignored');

// The header selects only among the caller's organizations; the answer names the one it is from.
const inB = sessionRow(foreignSession, callerInB, [{ id: foreignPart, kind: 'work', from: at('09:00') }]);
holds(sessionRow(session, caller, [running]), inB);
const headerB = { 'x-werkflow-organization': ORGANIZATION_B };
const foreign = await readClock(headerB);
assert.deepEqual(
  [foreign.organizationId, foreign.sessionId],
  [ORGANIZATION_A, session],
  'a foreign organization is never selected',
);
world.memberships.push({ orgId: ORGANIZATION_B, role: 'employee' });
const chosen = await readClock(headerB);
assert.deepEqual([chosen.organizationId, chosen.sessionId], [ORGANIZATION_B, foreignSession]);
assert.deepEqual(await refusal(await read({ 'x-werkflow-organization': 'no-uuid' }), 400), {
  outcome: 'rejected',
  code: 'invalid',
});

// The content version is the weak ETag: it holds while the clock is unchanged, never over a Berlin midnight.
asBearer('employee');
holds();
const etag = `W/"${(await readClock()).version}"`;
goTo(at('11:01'));
const unchanged = await read({ 'if-none-match': etag });
assert.deepEqual([unchanged.status, await unchanged.text()], [304, '']);
assert.equal(unchanged.headers.get('etag'), etag);
goTo('2026-12-04T23:00:00.000Z');
assert.equal((await read({ 'if-none-match': etag })).status, 200, 'the next Berlin day is a new version');
goTo(NOW);
const head = await HEAD();
assert.deepEqual([head.status, head.headers.get('allow')], [405, 'GET']);

// A source that cannot be read fails the read, never a clock that stands still.
const unavailable = { outcome: 'retry', code: 'unavailable' };
holds(sessionRow(session, caller, [running]));
for (const table of ['time_sessions', 'time_entries', 'time_correction_applications', 'jobs']) {
  world.failingTables.add(table);
  assert.deepEqual(await refusal(await read(), 503), unavailable, `${table} failed`);
  world.failingTables.delete(table);
}
settingsFail = true;
assert.deepEqual(await refusal(await read(), 503), unavailable, 'the settings failed');
settingsFail = false;

// No caller, no clock: a revoked membership, a refused token, a signed-out page, another site.
asBearer(null);
assert.deepEqual(await refusal(await read({ 'if-none-match': '*' }), 403), {
  outcome: 'rejected',
  code: 'forbidden',
});
asBearer('employee');
const unauthenticated = { outcome: 'retry', code: 'unauthenticated' };
assert.deepEqual(await refusal(await read({ authorization: 'Bearer revoked' }), 401), unauthenticated);
const asPage = (headers: Record<string, string> = {}) =>
  GET(
    new Request('http://localhost/api/field-sync/v1/clock', {
      headers: { 'content-type': 'application/json', ...headers },
    }),
  );
assert.deepEqual(await refusal(await asPage(), 401), unauthenticated);
world.callerId = CALLER_ID;
assert.equal((await asPage()).status, 200, 'the web session reads its own clock');
assert.deepEqual(await refusal(await asPage({ 'sec-fetch-site': 'cross-site' }), 403), {
  outcome: 'rejected',
  code: 'forbidden',
});
setSystemTime();
