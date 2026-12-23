// A Zeitkorrektur of an activity that still runs, approved before the clock-out
// (werk-flow/werkflow-planning#1178): the real submission on the web and on the
// phone, the real approval and the real clock over the in-memory database, then
// the week, the Zeitkonto and the clock as they read the day. Prints the minutes
// of every case, the running clock just before each clock-out
// (werk-flow/werkflow-planning#1189) and the answer to every refused correction
// as JSON. The stand-ins below store what the database functions store: a
// request with its revision and sources, one application per approval, and the
// segments a clock start, switch and end write.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import {
  addLocalDays,
  formatBerlinLocalDate,
  formatBerlinLocalDateTime,
  resolveBerlinWallTime,
} from '@werkflow/domain/berlin';
import { liveMinutes } from '@werkflow/domain/live-minutes';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { todayRunningSince } from '@/lib/time-tracking/helpers';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { buildWeeklyTimeData, getWeekBounds } from '@/lib/time-tracking/weekly';
import { entryCorrectionSource } from '@/lib/time-corrections/entry-source';
import { ORGANIZATION_A, installActionWorld, signInAs, type ActionWorld } from './action-boundary-world';
import { openTimeAccountRows } from './open-time-account';

type Row = Record<string, unknown>;
type Kind = 'work' | 'break';

const id = (suffix: number) => `11780000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
let created = 1000;
const newId = () => id((created += 1));
const [workerId, workerRecordId, adminId, adminRecordId, jobId] = [id(1), id(2), id(3), id(4), id(5)];
const accessToken = 'fixture-access-token';
const DAY = '2026-11-04';

/** The instant of a Berlin wall time; hours from 24 on belong to the next day. */
function at(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const date = addLocalDays(DAY, Math.floor(hours / 24));
  const wall = `${String(hours % 24).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const resolved = resolveBerlinWallTime(`${date}T${wall}`);
  assert.ok(resolved);
  return resolved.instant.toISOString();
}

const people = [
  { userId: workerId, recordId: workerRecordId, role: 'employee' },
  { userId: adminId, recordId: adminRecordId, role: 'admin' },
] as const;
const emptyDay = () => ({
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
    entry_date: null,
    exit_date: null,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: people.map(({ userId }) => ({ id: userId, first_name: 'Erika', last_name: 'Beispiel' })),
  jobs: [
    { id: jobId, organization_id: ORGANIZATION_A, job_number: 'A-1', title: 'Heizung', project_id: null },
  ],
  ...openTimeAccountRows({
    organizationId: ORGANIZATION_A,
    recordId: workerRecordId,
    accountId: id(8),
    openedOn: '2026-11-01',
  }),
  work_schedules: [
    {
      id: id(12),
      organization_id: ORGANIZATION_A,
      employee_record_id: workerRecordId,
      valid_from: '2026-11-01',
      ...Object.fromEntries(
        ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [
          `${day}_minutes`,
          0,
        ]),
      ),
    },
  ],
  time_segments: [],
  time_sessions: [],
  time_entries: [],
  time_periods: [],
  time_correction_events: [],
  time_correction_requests: [],
  time_correction_request_revisions: [],
  time_correction_request_sources: [],
  time_correction_applications: [],
});

const world: ActionWorld = installActionWorld(emptyDay());
world.accessTokens = { [accessToken]: workerId };

const rowsOf = (table: string): Row[] => (world.tables[table] ??= []);
const text = (value: unknown): string => {
  assert.equal(typeof value, 'string');
  return String(value);
};
const factsOf = (snapshot: unknown): Row[] => {
  const facts: unknown = Reflect.get(Object(snapshot), 'facts');
  assert.ok(Array.isArray(facts));
  return facts;
};

let instant = at('00:00');
const now = () => instant;
/** Moves the whole fixture's clock to a time of the day. */
function goTo(time: string): void {
  instant = at(time);
  setSystemTime(new Date(instant));
}
const openRow = (table: string) => rowsOf(table).find((row) => row.ended_at === null);

/** `transition_time_activity`: the open segment ends now, and a start or switch opens the next. */
function transition(args: Row): Row {
  const action = text(args.p_action);
  const ended = openRow('time_segments');
  // The same activity goes on in its segment.
  if (
    action === 'switch' &&
    ended &&
    ended.kind === args.p_segment_kind &&
    ended.allocation_kind === args.p_allocation_kind &&
    ended.job_id === args.p_job_id
  )
    return {
      outcome: 'no_change',
      sessionId: ended.session_id,
      segmentId: ended.id,
      version: openRow('time_sessions')?.version,
      replayed: false,
    };
  if (ended) Object.assign(ended, { ended_at: now(), updated_at: now() });
  if (action === 'start')
    rowsOf('time_sessions').push({
      id: newId(),
      organization_id: ORGANIZATION_A,
      employee_record_id: workerRecordId,
      user_id: workerId,
      status: 'open',
      started_at: now(),
      ended_at: null,
      version: 0,
      recovery_reason: null,
      // The rows the clock reads embedded in their session.
      time_segments: [],
    });
  const session = openRow('time_sessions');
  assert.ok(session);
  session.version = Number(session.version) + 1;
  if (action === 'end') Object.assign(session, { status: 'closed', ended_at: now() });
  else {
    const segment = {
      id: newId(),
      organization_id: ORGANIZATION_A,
      session_id: session.id,
      employee_record_id: workerRecordId,
      kind: args.p_segment_kind,
      allocation_kind: args.p_allocation_kind,
      job_id: args.p_job_id,
      internal_type: null,
      travel_route: null,
      travel_role: null,
      standby_context: null,
      started_at: now(),
      ended_at: null,
      created_at: now(),
      updated_at: now(),
    };
    rowsOf('time_segments').push(segment);
    assert.ok(Array.isArray(session.time_segments));
    session.time_segments.push(segment);
  }
  return {
    outcome: action === 'end' ? 'ended' : 'active',
    sessionId: session.id,
    segmentId: openRow('time_segments')?.id ?? null,
    version: session.version,
    replayed: false,
  };
}

/** `create_time_correction_request`: a submitted request with its first revision and its sources. */
function fileRequest(args: Row): Row {
  const requestId = newId();
  const common = { organization_id: ORGANIZATION_A, request_id: requestId, revision: 1 };
  rowsOf('time_correction_requests').push({
    id: requestId,
    organization_id: ORGANIZATION_A,
    subject_employee_record_id: args.p_subject_employee_record_id,
    subject_user_id: workerId,
    kind: args.p_kind,
    current_revision: 1,
    status: 'submitted',
  });
  rowsOf('time_correction_request_revisions').push({
    ...common,
    before_snapshot: args.p_before_snapshot,
    proposed_snapshot: args.p_proposed_snapshot,
    source_fingerprint: args.p_source_fingerprint,
  });
  assert.ok(Array.isArray(args.p_sources));
  for (const [ordinal, source] of args.p_sources.entries())
    rowsOf('time_correction_request_sources').push({
      ...common,
      ordinal,
      source_kind: source.kind,
      source_version: source.version,
      time_segment_id: source.kind === 'canonical_segment' ? source.id : null,
      correction_application_id: source.kind === 'correction_application' ? source.id : null,
    });
  return { requestId, status: 'submitted', replayed: false };
}

/** `decide_time_correction` for an approval: the proposal becomes an application. */
function approveRequest(args: Row): Row {
  const requestId = text(args.p_request_id);
  const revision = rowsOf('time_correction_request_revisions').find((row) => row.request_id === requestId);
  const request = rowsOf('time_correction_requests').find((row) => row.id === requestId);
  assert.ok(revision && request);
  request.status = 'approved';
  const applicationId = newId();
  rowsOf('time_correction_applications').push({
    id: applicationId,
    organization_id: ORGANIZATION_A,
    request_id: requestId,
    revision: 1,
    applied_by: adminId,
    applied_at: now(),
    source_fingerprint: revision.source_fingerprint,
    before_snapshot: revision.before_snapshot,
    applied_snapshot: revision.proposed_snapshot,
  });
  return { requestId, applicationId, status: 'approved', replayed: false };
}

/** `read_time_correction_applications`: those whose recorded or corrected span meets the window. */
function readApplications(args: Row): Row[] {
  const [from, to] = [Date.parse(text(args.p_from)), Date.parse(text(args.p_to))];
  return rowsOf('time_correction_applications').filter((application) =>
    [application.before_snapshot, application.applied_snapshot].some((snapshot) => {
      const times = factsOf(snapshot).map((fact) => Date.parse(text(fact.timestamp)));
      return times.length > 0 && Math.min(...times) <= to && Math.max(...times) >= from;
    }),
  );
}

world.rpc = ({ name, args }) => {
  if (name === 'read_time_correction_applications')
    return { data: structuredClone(readApplications(args)), error: null };
  if (name === 'transition_time_activity') return { data: transition(args), error: null };
  if (name === 'create_time_correction_request') return { data: fileRequest(args), error: null };
  if (name === 'decide_time_correction') return { data: approveRequest(args), error: null };
  throw new Error(`${name} is outside this fixture`);
};

const cached = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
  getCachedOrganizationSettings: async () => getDefaultTimeTrackingSettings(ORGANIZATION_A),
}));
const vacation = await import('@/lib/vacation/server');
const sickness = await import('@/lib/sickness/server');
const schoolDays = await import('@/lib/personnel/school-day-server');
mock.module('@/lib/vacation/server', () => ({
  ...vacation,
  loadApprovedVacationSpansByRecord: async () => new Map(),
}));
mock.module('@/lib/sickness/server', () => ({
  ...sickness,
  loadActiveSicknessSpansByRecord: async () => new Map(),
}));
mock.module('@/lib/personnel/school-day-server', () => ({
  ...schoolDays,
  loadSchoolDaySpansByRecord: async () => new Map(),
}));

const { submitTimeCorrection, reviewTimeCorrection } = await import('@/lib/time-corrections/actions');
const { recordTimeTransition } = await import('@/lib/time-tracking/transition-core');
const { readTimeEntriesWindow } = await import('@/lib/time-tracking/entry-window-read');
const { buildTimePeriodPreparation } = await import('@/lib/time-accounts/period-preparation');
const { getCurrentClockState } = await import('@/lib/time-tracking/clock-state-actions');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { POST } = await import('@/app/api/field-sync/v1/operations/route');

const as = (role: 'employee' | 'admin') => {
  signInAs(world, role);
  world.callerId = role === 'admin' ? adminId : workerId;
};

type Submission = Pick<Parameters<typeof submitTimeCorrection>[0], 'kind' | 'source' | 'proposedFacts'>;
type Filing = (submission: Submission) => Promise<unknown>;

const reason = 'Zeit korrigieren';
const onTheWeb: Filing = async (submission) => {
  const result = await submitTimeCorrection({
    ...submission,
    organizationId: ORGANIZATION_A,
    subjectEmployeeRecordId: workerRecordId,
    reason,
    operationId: newId(),
  });
  return result.success ? 'accepted' : result.error;
};
const onThePhone: Filing = async (submission) => {
  const response = await POST(
    new Request('http://localhost/api/field-sync/v1/operations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        operations: [
          {
            operationId: newId(),
            kind: 'time.correction_request',
            capturedAt: now(),
            sentAt: now(),
            organizationId: ORGANIZATION_A,
            payload: { ...submission, subjectEmployeeRecordId: workerRecordId, reason },
          },
        ],
      }),
    }),
  );
  const results: unknown = Reflect.get(Object(await response.json()), 'results');
  assert.ok(Array.isArray(results));
  return Reflect.get(Object(results[0]), 'code');
};

/** What the person's own clock shows now: its counter, and since when the shift and the activity run. */
async function readClock() {
  as('employee');
  const result = await getCurrentClockState(ORGANIZATION_A);
  assert.ok(result.success, JSON.stringify(result));
  const { state } = result;
  const running = state.isClockedIn ? todayRunningSince(state.statusStartedAt, Date.parse(now())) : null;
  const wallTime = (value: string | null) => value && formatBerlinLocalDateTime(value).slice(11, 16);
  return {
    state,
    shows: {
      presence: liveMinutes(state.todayMinutes, running, Date.parse(now())),
      shiftSince: wallTime(state.clockInTime),
      since: wallTime(state.statusStartedAt),
      ...(state.breakStartTime === null ? {} : { breakSince: wallTime(state.breakStartTime) }),
    },
  };
}

/** The clock just before each clock-out of the case that plays, and the minutes right after it. */
let clockOuts: Array<Awaited<ReturnType<typeof readClock>>['shows'] & { after: number }> = [];

/** The person's own clock at a time of the day. */
async function clock(
  time: string,
  action: 'start' | 'switch' | 'end',
  kind?: Kind | 'work on the job',
): Promise<void> {
  goTo(time);
  const before = action === 'end' ? await readClock() : null;
  const session = openRow('time_sessions');
  const result = await recordTimeTransition(
    { userId: workerId, organizationId: ORGANIZATION_A },
    {
      operationId: newId(),
      action,
      expectedSessionId: session ? text(session.id) : null,
      expectedVersion: session ? Number(session.version) : null,
      selection:
        kind === 'work'
          ? { kind, allocationKind: 'unallocated', jobId: null }
          : kind === 'work on the job'
            ? { kind: 'work', allocationKind: 'job', jobId }
            : kind === 'break'
              ? { kind, allocationKind: 'none' }
              : null,
      acknowledgeLong: false,
    },
    null,
  );
  assert.equal(result.success, true, JSON.stringify(result));
  if (before) clockOuts.push({ ...before.shows, after: (await readClock()).state.todayMinutes });
}

const boundary = (
  entryType: 'clock_in' | 'clock_out' | 'break_start' | 'break_end',
  time: string,
  change: Partial<Submission['proposedFacts'][number]> = {},
): Submission['proposedFacts'][number] => ({
  factId: `${entryType} ${time}`,
  employeeRecordId: workerRecordId,
  entryType,
  timestamp: at(time),
  ...change,
});

const runningSource = () => ({
  kind: 'canonical_segment' as const,
  id: text(openRow('time_segments')?.id),
});

/** The office decides on the newest request. */
async function approveLatest(): Promise<string> {
  as('admin');
  const review = await reviewTimeCorrection({
    requestId: text(rowsOf('time_correction_requests').at(-1)?.id),
    expectedRevision: 1,
    decision: 'approve',
    comment: null,
    operationId: newId(),
  });
  return review.success ? 'approved' : review.error;
}

/** Files a correction at a time of the day; the office approves it at once. */
async function correct(time: string, submission: Submission, file: Filing = onTheWeb): Promise<void> {
  goTo(time);
  as('employee');
  assert.equal(await file(submission), 'accepted');
  assert.equal(await approveLatest(), 'approved');
}

/** Corrects one boundary of the activity that runs. */
const correctRunning = (
  time: string,
  change: { entryType: 'clock_in' | 'break_start' | 'break_end'; to: string },
  file?: Filing,
): Promise<void> =>
  correct(
    time,
    { kind: 'edit', source: runningSource(), proposedFacts: [boundary(change.entryType, change.to)] },
    file,
  );

/** The entries of the day and the next one, or of the next one alone, as the person's own week lists them. */
async function weekEntries(from = '00:00') {
  as('employee');
  const window = await readTimeEntriesWindow(
    { userId: workerId, orgId: ORGANIZATION_A, role: 'employee', isManagerOrAbove: false },
    { fromTimestamp: Date.parse(at(from)), toTimestamp: Date.parse(at('48:00')) - 1, userId: workerId },
  );
  assert.ok(window.success);
  return window.entries;
}

/** Corrects one entry the week lists, by the source that the entry names. */
async function correctListed(
  time: string,
  listed: { entryType: 'clock_in' | 'clock_out'; at: string },
  change: Pick<Submission, 'kind' | 'proposedFacts'>,
): Promise<string> {
  goTo(time);
  const entry = (await weekEntries()).find(
    ({ entryType, timestamp }) =>
      entryType === listed.entryType && Date.parse(timestamp) === Date.parse(at(listed.at)),
  );
  const source = entry && entryCorrectionSource(entry);
  assert.ok(source, `the week lists no ${listed.entryType} at ${listed.at}`);
  const answer = String(await onTheWeb({ ...change, source }));
  return answer === 'accepted' ? approveLatest() : answer;
}

/**
 * The minutes of the day and the next one, as the week shows them and as the Zeitkonto counts them,
 * and those of the day the clock is read on, as the clock shows them.
 */
async function minutes() {
  const [from, until] = [at('00:00'), at('48:00')];
  const days = buildWeeklyTimeData(
    await weekEntries(),
    getWeekBounds(new Date(from)).monday,
    getDefaultTimeTrackingSettings(ORGANIZATION_A),
  ).filter(({ date }) => date === DAY || date === addLocalDays(DAY, 1));
  const bounds = { start: DAY, end: addLocalDays(DAY, 1), endExclusive: formatBerlinLocalDate(until) };
  const prepared = await buildTimePeriodPreparation({
    admin: createSupabaseAdminClient(),
    context: { orgId: ORGANIZATION_A },
    bounds,
    startInstant: from,
    endInstant: until,
  });
  const { state } = await readClock();
  const counted = (kind: Kind) =>
    prepared.dailyPayload
      .filter((row) => row.employee_record_id === workerRecordId && row.activity_kind === kind)
      .reduce((sum, row) => sum + Number(row.source_minutes), 0);
  return {
    week: {
      work: days.reduce((sum, day) => sum + day.workMinutes, 0),
      break: days.reduce((sum, day) => sum + day.breakMinutes, 0),
    },
    zeitkonto: { work: counted('work'), break: counted('break') },
    clock: { presence: state.todayMinutes, break: state.trackedBreakMinutes },
    blockedBy: prepared.findingPayload
      .filter((row) => row.employee_record_id === workerRecordId && row.severity === 'close_blocked')
      .map((row) => row.finding_kind),
  };
}

/** The request for a deletion of the running activity, as it was stored before this rule. */
function fileDeletionOfRunning(facts?: Row[]): Row {
  const running = openRow('time_segments');
  const start = { entryType: 'clock_in', timestamp: running?.started_at, factId: 'start' };
  const person = { employeeRecordId: workerRecordId, userId: workerId };
  return fileRequest({
    p_subject_employee_record_id: workerRecordId,
    p_kind: 'delete',
    p_before_snapshot: {
      schemaVersion: 1,
      facts: facts ?? [{ ...start, ...person, jobId: null, activityKind: 'work', isManual: false }],
    },
    p_proposed_snapshot: { schemaVersion: 1, facts: [] },
    p_source_fingerprint: 'stored',
    p_sources: [{ kind: 'canonical_segment', id: running?.id, version: running?.updated_at }],
  });
}

const startAt = (time: string) => ({ kind: 'edit' as const, proposedFacts: [boundary('clock_in', time)] });
const endAt = (time: string) => ({ kind: 'edit' as const, proposedFacts: [boundary('clock_out', time)] });

const cases: Record<string, () => Promise<void>> = {
  'an earlier start': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    await clock('15:21', 'end');
  },
  'an earlier start, filed on the phone': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' }, onThePhone);
    await clock('15:21', 'end');
  },
  'an earlier end of the break before': async () => {
    await clock('08:00', 'start', 'work');
    await clock('12:00', 'switch', 'break');
    await clock('12:30', 'switch', 'work');
    await correctRunning('13:00', { entryType: 'break_end', to: '12:15' });
    await clock('15:21', 'end');
  },
  'an earlier start, corrected twice': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    assert.equal(
      await correctListed('11:00', { entryType: 'clock_in', at: '07:30' }, startAt('07:15')),
      'approved',
    );
    await clock('15:21', 'end');
  },
  'an earlier start, and then no such work at all': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    await clock('15:21', 'end');
    const removal = { kind: 'delete' as const, proposedFacts: [] };
    assert.equal(await correctListed('16:00', { entryType: 'clock_out', at: '15:21' }, removal), 'approved');
  },
  'an earlier start, and then the end': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    await clock('15:21', 'end');
    assert.equal(
      await correctListed('16:00', { entryType: 'clock_out', at: '15:21' }, endAt('15:51')),
      'approved',
    );
  },
  'a second correction filed before the clock-out and approved after it': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    const applied = rowsOf('time_correction_applications').at(-1);
    as('employee');
    const factId = text(factsOf(applied?.applied_snapshot)[0]?.factId);
    const source = { kind: 'correction_application' as const, id: text(applied?.id), factId };
    assert.equal(await onTheWeb({ ...startAt('07:15'), source }), 'accepted');
    await clock('15:21', 'end');
    assert.equal(await approveLatest(), 'approved');
  },
  'an earlier start, then breaks and work again': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    await clock('12:00', 'switch', 'break');
    await clock('12:30', 'switch', 'work');
    await clock('15:21', 'end');
  },
  'a running break that ends the shift': async () => {
    await clock('08:00', 'start', 'work');
    await clock('12:00', 'switch', 'break');
    await correctRunning('12:20', { entryType: 'break_start', to: '11:50' });
    await clock('12:30', 'end');
  },
  'an earlier start before midnight': async () => {
    await clock('20:00', 'start', 'work');
    await correctRunning('22:00', { entryType: 'clock_in', to: '19:30' });
    await clock('28:00', 'end');
  },
  'an earlier start, corrected after midnight': async () => {
    await clock('20:00', 'start', 'work');
    await correctRunning('26:00', { entryType: 'clock_in', to: '19:30' });
    await clock('28:00', 'end');
  },
  'an earlier start before midnight, and then no work that evening': async () => {
    await clock('20:00', 'start', 'work');
    await correctRunning('22:00', { entryType: 'clock_in', to: '19:30' });
    const removal = { kind: 'delete' as const, proposedFacts: [] };
    assert.equal(await correctListed('25:00', { entryType: 'clock_in', at: '19:30' }, removal), 'approved');
    await clock('28:00', 'end');
  },
  'an earlier start before midnight, and then an earlier end that evening': async () => {
    await clock('20:00', 'start', 'work');
    await correctRunning('22:00', { entryType: 'clock_in', to: '19:30' });
    assert.equal(
      await correctListed('25:00', { entryType: 'clock_out', at: '24:00' }, endAt('23:00')),
      'approved',
    );
    await clock('28:00', 'end');
  },
  'an earlier start before midnight, and then the end': async () => {
    await clock('20:00', 'start', 'work');
    await correctRunning('22:00', { entryType: 'clock_in', to: '19:30' });
    await clock('28:00', 'end');
    assert.equal(
      await correctListed('29:00', { entryType: 'clock_out', at: '28:00' }, endAt('28:30')),
      'approved',
    );
  },
  'work that was a break': async () => {
    await clock('08:00', 'start', 'work');
    await clock('12:00', 'switch', 'work on the job');
    await correct('12:10', {
      kind: 'reclassify',
      source: runningSource(),
      proposedFacts: [boundary('clock_in', '12:00', { activityKind: 'break' })],
    });
    await clock('12:30', 'switch', 'work');
    await clock('15:21', 'end');
  },
  'work before midnight that was a break': async () => {
    await clock('20:00', 'start', 'work');
    await clock('23:30', 'switch', 'work on the job');
    await correct('23:40', {
      kind: 'reclassify',
      source: runningSource(),
      proposedFacts: [boundary('clock_in', '23:30', { activityKind: 'break' })],
    });
    await clock('25:00', 'end');
  },
  'a corrected start on both days': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    await clock('15:21', 'end');
    await clock('32:00', 'start', 'work');
    await correctRunning('34:00', { entryType: 'clock_in', to: '31:30' });
    await clock('36:00', 'end');
  },
  'work deleted while it ran, before this rule, and a corrected start on the next day': async () => {
    await clock('07:00', 'start', 'work');
    await clock('07:30', 'switch', 'break');
    await clock('08:00', 'switch', 'work');
    approveRequest({ p_request_id: fileDeletionOfRunning().requestId });
    await clock('15:21', 'end');
    await clock('32:00', 'start', 'work');
    await correctRunning('34:00', { entryType: 'clock_in', to: '31:30' });
    await clock('36:00', 'end');
  },
  'a start alone, added, and a corrected start on the next day': async () => {
    await clock('08:00', 'start', 'work');
    await clock('10:00', 'end');
    await correct('11:00', {
      kind: 'missed_clock',
      source: null,
      proposedFacts: [boundary('clock_in', '10:30', { activityKind: 'work' })],
    });
    await clock('32:00', 'start', 'work');
    await correctRunning('34:00', { entryType: 'clock_in', to: '31:30' });
    await clock('36:00', 'end');
  },
};

const counts: Record<string, unknown> = {};
const running: Record<string, typeof clockOuts> = {};
for (const [name, play] of Object.entries(cases)) {
  world.tables = emptyDay();
  clockOuts = [];
  await play();
  running[name] = clockOuts;
  counts[name] = await minutes();
}

// Work made a break before midnight stays one after it, in a view that starts on the next day.
world.tables = emptyDay();
clockOuts = [];
await clock('20:00', 'start', 'work');
await clock('23:00', 'switch', 'work on the job');
await correct('23:10', {
  kind: 'reclassify',
  source: runningSource(),
  proposedFacts: [boundary('clock_in', '23:00', { activityKind: 'break' })],
});
await clock('25:00', 'end');
const nextDay = (await weekEntries('24:00')).map(({ entryType, activityKind }) => [entryType, activityKind]);

/** Corrections of work that runs since 08:00, after a break from 07:30. */
const stopping: Record<string, () => Submission> = {
  'a deletion': () => ({ kind: 'delete', source: runningSource(), proposedFacts: [] }),
  'a split': () => ({
    kind: 'split',
    source: runningSource(),
    proposedFacts: (
      [
        ['clock_in', '08:00'],
        ['clock_out', '09:00'],
        ['clock_in', '09:00'],
        ['clock_out', '09:50'],
      ] as const
    ).map(([entryType, time]) => boundary(entryType, time, { activityKind: 'work' })),
  }),
  'another person': () => ({
    kind: 'reassign',
    source: runningSource(),
    proposedFacts: [boundary('clock_in', '08:00', { employeeRecordId: adminRecordId })],
  }),
  'a start before the work before it': () => ({
    kind: 'edit',
    source: runningSource(),
    proposedFacts: [boundary('break_end', '06:50')],
  }),
};
async function workAfterBreak(): Promise<void> {
  world.tables = emptyDay();
  await clock('07:00', 'start', 'work');
  await clock('07:30', 'switch', 'break');
  await clock('08:00', 'switch', 'work');
  goTo('10:00');
}
const refusals: Record<string, unknown> = {};
for (const [name, submission] of Object.entries(stopping)) {
  await workAfterBreak();
  // Only the office moves time to another person.
  as(name === 'another person' ? 'admin' : 'employee');
  const web = await onTheWeb(submission());
  const phone = name === 'another person' ? undefined : await onThePhone(submission());
  assert.equal(rowsOf('time_correction_requests').length, 0, `${name} stores no request`);
  refusals[name] = { web, ...(phone === undefined ? {} : { phone }) };
}

// A deletion in the same millisecond as the start, or by a server whose clock is behind the database's.
world.tables = emptyDay();
await clock('08:00', 'start', 'work');
as('employee');
const removal: Submission = { kind: 'delete', source: runningSource(), proposedFacts: [] };
refusals['a deletion of work that starts now'] = {
  web: await onTheWeb(removal),
  phone: await onThePhone(removal),
};

// In that same millisecond a start moved over midnight is refused as at any later time.
world.tables = emptyDay();
await clock('24:05', 'start', 'work');
as('employee');
const overMidnight: Submission = { ...startAt('23:55'), source: runningSource() };
refusals['a start over midnight of work that starts now'] = {
  web: await onTheWeb(overMidnight),
  phone: await onThePhone(overMidnight),
};

// So is one of work that starts at midnight itself, whose start looks like a continuation.
world.tables = emptyDay();
await clock('24:00', 'start', 'work');
goTo('24:15');
as('employee');
const fromMidnight: Submission = { ...startAt('23:55'), source: runningSource() };
refusals['a start before the midnight it was recorded at'] = {
  web: await onTheWeb(fromMidnight),
  phone: await onThePhone(fromMidnight),
};

// A deletion stored without any time, as that instant once allowed.
world.tables = emptyDay();
await clock('08:00', 'start', 'work');
fileDeletionOfRunning([]);
goTo('09:00');
refusals['a stored deletion without a time'] = { approval: await approveLatest() };

// A deletion filed before this rule: the office cannot approve it while the work runs.
await workAfterBreak();
fileDeletionOfRunning();
refusals['a stored deletion'] = { approval: await approveLatest() };

process.stdout.write(JSON.stringify({ counts, running, nextDay, refusals }));
