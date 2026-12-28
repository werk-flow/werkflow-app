// The world of a Zeitkorrektur (werk-flow/werkflow-planning#1178) and of time entered by hand: the
// real submission on the web and on the phone, the real approval and the real clock over the in-memory
// database, and the week, the Zeitkonto and the clock as they read the day. The stand-ins below store
// what the database functions store: a request with its revision and sources, one application per
// approval, and the segments a clock start, switch and end write. A fixture imports it first.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import {
  addLocalDays,
  formatBerlinLocalDate,
  formatBerlinLocalDateTime,
  resolveBerlinWallTime,
} from '@werkflow/domain/berlin';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { liveMinutes } from '@werkflow/domain/live-minutes';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { todayRunningSince } from '@/lib/time-tracking/helpers';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { TimeEntryStatus, TimeEntryType } from '@/lib/time-tracking/types';
import { buildWeeklyTimeData, getWeekBounds } from '@/lib/time-tracking/weekly';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { entryCorrectionTarget } from '@/lib/time-corrections/entry-source';
import { ORGANIZATION_A, installActionWorld, signInAs, type ActionWorld } from './action-boundary-world';
import { openTimeAccountRows } from './open-time-account';

export type Row = Record<string, unknown>;
type Kind = 'work' | 'break';

const id = (suffix: number) => `a1780000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
let created = 1000;
export const newId = () => id((created += 1));
export const [workerId, workerRecordId, adminId, adminRecordId, jobId] = [id(1), id(2), id(3), id(4), id(5)];
/** A second job, for work that a correction moves. */
export const otherJobId = id(6);
const accessToken = 'fixture-access-token';
const DAY = '2026-11-04';

/** The instant of a Berlin wall time; hours from 24 on belong to the next day. An instant stays as it is. */
export function at(time: string): string {
  if (time.includes('T')) return time;
  const [hours = 0, minutes = 0, seconds = 0] = time.split(':').map(Number);
  const date = addLocalDays(DAY, Math.floor(hours / 24));
  const wall = `${String(hours % 24).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const resolved = resolveBerlinWallTime(`${date}T${wall}`);
  assert.ok(resolved);
  return new Date(resolved.instant.getTime() + seconds * 1000).toISOString();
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
    employee_earlier_employments: [],
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: people.map(({ userId }) => ({ id: userId, first_name: 'Erika', last_name: 'Beispiel' })),
  jobs: [
    { id: jobId, job_number: 'A-1', title: 'Heizung' },
    { id: otherJobId, job_number: 'A-2', title: 'Bad' },
  ].map((job) => ({
    ...job,
    organization_id: ORGANIZATION_A,
    project_id: null,
    job_assignments: [{ user_id: workerId }],
  })),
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

export const world: ActionWorld = installActionWorld(emptyDay());
world.accessTokens = { [accessToken]: workerId };

export const rowsOf = (table: string): Row[] => (world.tables[table] ??= []);
export const text = (value: unknown): string => {
  assert.equal(typeof value, 'string');
  return String(value);
};
export const factsOf = (snapshot: unknown): Row[] => {
  const facts: unknown = Reflect.get(Object(snapshot), 'facts');
  assert.ok(Array.isArray(facts));
  return facts;
};

let instant = at('00:00');
export const now = () => instant;
/** Moves the whole fixture's clock to a time of the day. */
export function goTo(time: string): void {
  instant = at(time);
  setSystemTime(new Date(instant));
}
export const openRow = (table: string) => rowsOf(table).find((row) => row.ended_at === null);

/** Whether the last approved correction of a segment, if any, leaves its last activity and job as recorded. */
function countsAsRecorded(segment: Row): boolean {
  const correctionOf = (column: string, source: unknown): Row | undefined => {
    const requests = rowsOf('time_correction_request_sources')
      .filter((row) => row[column] === source)
      .map((row) => row.request_id);
    const application = rowsOf('time_correction_applications').find((row) =>
      requests.includes(row.request_id),
    );
    return application && (correctionOf('correction_application_id', application.id) ?? application);
  };
  const inForce = correctionOf('time_segment_id', segment.id);
  const last = inForce && factsOf(inForce.applied_snapshot).at(-1);
  return !inForce || (last?.activityKind === segment.kind && last?.jobId === segment.job_id);
}

/** Takes the worker off a job; a colleague stays on it. */
export function unassign(job: string): void {
  const row = rowsOf('jobs').find(({ id: jobRowId }) => jobRowId === job);
  assert.ok(row);
  row.job_assignments = [{ user_id: adminId }];
}

/** Whether the database refuses the worker this job (`time_transition_job_not_assigned`). */
const isUnassigned = (job: unknown): boolean =>
  rowsOf('jobs').some(
    ({ id: jobRowId, job_assignments: assigned }) =>
      jobRowId === job && !(Array.isArray(assigned) && assigned.some((row) => row.user_id === workerId)),
  );

/** `transition_time_activity`: the open segment ends now, and a start or switch opens the next. */
function transition(args: Row): Row {
  const action = text(args.p_action);
  const ended = openRow('time_segments');
  // The same activity goes on in its segment, unless a correction has made another one of it.
  if (
    action === 'switch' &&
    ended &&
    ended.kind === args.p_segment_kind &&
    ended.allocation_kind === args.p_allocation_kind &&
    ended.job_id === args.p_job_id &&
    ended.travel_route === (args.p_travel_route ?? null) &&
    ended.travel_role === (args.p_travel_role ?? null) &&
    countsAsRecorded(ended)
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
      travel_route: args.p_travel_route ?? null,
      travel_role: args.p_travel_role ?? null,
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

const SOURCE_COLUMNS = ['time_entry_id', 'time_segment_id', 'correction_application_id'] as const;
const sourceIdsOf = (requestId: unknown): unknown[] =>
  rowsOf('time_correction_request_sources')
    .filter((row) => row.request_id === requestId)
    .flatMap((row) => SOURCE_COLUMNS.map((column) => row[column]).filter(Boolean));

/** A source feeds one application only (`time_correction_applied_sources`). */
function refuseAppliedSources(ids: readonly unknown[]): void {
  const applied = rowsOf('time_correction_applications').flatMap((row) => sourceIdsOf(row.request_id));
  if (ids.some((source) => applied.includes(source)))
    throw new Error('time_correction_source_already_applied');
}

/** `create_time_correction_request`: a submitted request with its first revision and its sources. */
export function fileRequest(args: Row): Row {
  assert.ok(Array.isArray(args.p_sources));
  refuseAppliedSources(args.p_sources.map((source) => source.id));
  // One open request per scope (`time_correction_requests_open_scope_unique`).
  const isOpen = rowsOf('time_correction_requests').some(
    (row) => row.status === 'submitted' && row.source_scope_key === args.p_source_scope_key,
  );
  if (isOpen) throw new Error('violates unique constraint "time_correction_requests_open_scope_unique"');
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
    source_scope_key: args.p_source_scope_key,
  });
  rowsOf('time_correction_request_revisions').push({
    ...common,
    before_snapshot: args.p_before_snapshot,
    proposed_snapshot: args.p_proposed_snapshot,
    source_fingerprint: args.p_source_fingerprint,
  });
  for (const [ordinal, source] of args.p_sources.entries())
    rowsOf('time_correction_request_sources').push({
      ...common,
      ordinal,
      source_kind: source.kind,
      source_version: source.version,
      time_segment_id: source.kind === 'canonical_segment' ? source.id : null,
      time_entry_id: source.kind === 'legacy_entry' ? source.id : null,
      correction_application_id: source.kind === 'correction_application' ? source.id : null,
    });
  return { requestId, status: 'submitted', replayed: false };
}

/** `decide_time_correction` for an approval: the proposal becomes an application. */
export function approveRequest(args: Row): Row {
  const requestId = text(args.p_request_id);
  const revision = rowsOf('time_correction_request_revisions').find((row) => row.request_id === requestId);
  const request = rowsOf('time_correction_requests').find((row) => row.id === requestId);
  assert.ok(revision && request);
  refuseAppliedSources(sourceIdsOf(requestId));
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

/** A refusal reaches the caller as the error a database function raises. */
function answerOf(write: () => Row) {
  try {
    return { data: write(), error: null };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { data: null, error: { message: error.message } };
  }
}

world.rpc = ({ name, args }) => {
  if (name === 'read_time_correction_applications' || name === 'read_job_time_correction_applications')
    return { data: structuredClone(readApplications(args)), error: null };
  if (name === 'transition_time_activity')
    return isUnassigned(args.p_job_id)
      ? { data: null, error: { code: 'P0001', message: 'time_transition_job_not_assigned' } }
      : { data: transition(args), error: null };
  if (name === 'create_time_correction_request') return answerOf(() => fileRequest(args));
  if (name === 'decide_time_correction') return answerOf(() => approveRequest(args));
  if (name === 'decide_time_correction_batch') {
    const requestIds = args.p_request_ids;
    assert.ok(Array.isArray(requestIds));
    return answerOf(() => ({ decided: requestIds.map((p_request_id) => approveRequest({ p_request_id })) }));
  }
  throw new Error(`${name} is outside this fixture`);
};

/** The organization's break rule, as a case sets it. */
export const rules: { breakMode: 'manual' | 'automatic' } = { breakMode: 'manual' };

const settings = () => ({
  ...getDefaultTimeTrackingSettings(ORGANIZATION_A),
  breakMode: rules.breakMode,
});

const cached = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
  getCachedOrganizationSettings: async () => settings(),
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

const { submitTimeCorrection, reviewTimeCorrection, reviewTimeCorrectionsBatch } = await import(
  '@/lib/time-corrections/actions'
);
const { recordTimeTransition } = await import('@/lib/time-tracking/transition-core');
const { readTimeEntriesWindow } = await import('@/lib/time-tracking/entry-window-read');
const { buildTimePeriodPreparation } = await import('@/lib/time-accounts/period-preparation');
const { getTimeEntriesForJob } = await import('@/lib/time-tracking/entry-read-actions');
const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
const { getCurrentClockState } = await import('@/lib/time-tracking/clock-state-actions');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { POST } = await import('@/app/api/field-sync/v1/operations/route');

export const as = (role: 'employee' | 'admin') => {
  signInAs(world, role);
  world.callerId = role === 'admin' ? adminId : workerId;
};

export type Submission = Pick<
  Parameters<typeof submitTimeCorrection>[0],
  'kind' | 'source' | 'proposedFacts' | 'calendarAdjustment'
>;
type Filing = (submission: Submission) => Promise<unknown>;

const reason = 'Zeit korrigieren';
export const onTheWeb: Filing = async (submission) => {
  const result = await submitTimeCorrection({
    ...submission,
    organizationId: ORGANIZATION_A,
    subjectEmployeeRecordId: workerRecordId,
    reason,
    operationId: newId(),
  });
  return result.success ? 'accepted' : result.error;
};
export const onThePhone: Filing = async (submission) => {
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

export type Older = { type: TimeEntryType; status: TimeEntryStatus };

/** An entry of its own, as one from before live capture or one added by hand. */
export const recordEntry = (time: string, { type, status }: Older) =>
  rowsOf('time_entries').push({
    id: newId(),
    user_id: workerId,
    organization_id: ORGANIZATION_A,
    entry_type: type,
    timestamp: at(time),
    is_manual: status !== 'approved',
    job_id: null,
    status,
    reviewed_by: null,
    reviewed_at: null,
    created_at: at(time),
    updated_at: at(time),
    operation_id: null,
  });

/** What the person's own clock shows now: its counter, and since when the activity runs. */
export async function readClock(role: 'employee' | 'buero' | 'admin' = 'employee') {
  signInAs(world, role);
  world.callerId = workerId;
  const result = await getCurrentClockState(ORGANIZATION_A);
  assert.ok(result.success, JSON.stringify(result));
  const { state } = result;
  const running = state.isClockedIn ? todayRunningSince(state.statusStartedAt, Date.parse(now())) : null;
  const wallTime = (value: string | null) => value && formatBerlinLocalDateTime(value).slice(11, 16);
  return {
    state,
    shows: {
      presence: liveMinutes(state.todayMinutes, running, Date.parse(now())),
      since: wallTime(state.statusStartedAt),
      ...(state.breakStartTime === null ? {} : { breakSince: wallTime(state.breakStartTime) }),
    },
  };
}

/** The clock just before each clock-out of the case that plays, and the minutes right after it. */
export let clockOuts: Array<Awaited<ReturnType<typeof readClock>>['shows'] & { after: number }> = [];

/** Empties the world for the next case. */
export function startCase(): void {
  world.tables = emptyDay();
  clockOuts = [];
}

/** The person's own clock at a time of the day. */
export async function clock(
  time: string,
  action: 'start' | 'switch' | 'end',
  kind?: Kind | 'work on the job' | TimeActivitySelection,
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
        typeof kind === 'object'
          ? kind
          : kind === 'work'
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

export const boundary = (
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

export const startAt = (time: string) => ({
  kind: 'edit' as const,
  proposedFacts: [boundary('clock_in', time)],
});
export const endAt = (time: string) => ({
  kind: 'edit' as const,
  proposedFacts: [boundary('clock_out', time)],
});

export const runningSource = () => ({
  kind: 'canonical_segment' as const,
  id: text(openRow('time_segments')?.id),
});

/** The office decides on the newest request. */
export async function approveLatest(): Promise<string> {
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

/** The office decides on every waiting request in one batch. */
export async function approveTogether(): Promise<string> {
  as('admin');
  const waiting = rowsOf('time_correction_requests').filter(({ status }) => status === 'submitted');
  const review = await reviewTimeCorrectionsBatch({
    requests: waiting.map((request) => ({ requestId: text(request.id), expectedRevision: 1 })),
    decision: 'approve',
    comment: null,
  });
  return review.success ? 'approved' : review.error;
}

/** Files a correction at a time of the day; the office approves it at once. */
export async function correct(time: string, submission: Submission, file: Filing = onTheWeb): Promise<void> {
  goTo(time);
  as('employee');
  assert.equal(await file(submission), 'accepted');
  assert.equal(await approveLatest(), 'approved');
}

/** Corrects one boundary of the activity that runs. */
export const correctRunning = (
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
export async function weekEntries(from = '00:00', until = '48:00') {
  as('employee');
  const window = await readTimeEntriesWindow(
    { userId: workerId, orgId: ORGANIZATION_A, role: 'employee', isManagerOrAbove: false },
    { fromTimestamp: Date.parse(at(from)), toTimestamp: Date.parse(at(until)) - 1, userId: workerId },
  );
  assert.ok(window.success);
  return window.entries;
}

/** Corrects one entry the week lists, by the source that the dialog names for it. */
export async function correctListed(
  time: string,
  listed: { entryType: 'clock_in' | 'clock_out'; at: string },
  change: Pick<Submission, 'kind' | 'proposedFacts'>,
): Promise<string> {
  goTo(time);
  const entry = (await weekEntries()).find(
    ({ entryType, timestamp }) =>
      entryType === listed.entryType && Date.parse(timestamp) === Date.parse(at(listed.at)),
  );
  const source = entry && entryCorrectionTarget(entry);
  assert.ok(source, `the week lists no ${listed.entryType} at ${listed.at}`);
  const answer = String(await onTheWeb({ ...change, source }));
  return answer === 'accepted' ? approveLatest() : answer;
}

/**
 * The minutes of the first two or three days, as the week shows them and as the Zeitkonto counts them,
 * and those of the day the clock is read on, as the clock shows them.
 */
export async function minutes(end: '48:00' | '72:00' = '48:00') {
  const [from, until] = [at('00:00'), at(end)];
  const endExclusive = formatBerlinLocalDate(until);
  const days = buildWeeklyTimeData(
    await weekEntries('00:00', end),
    getWeekBounds(new Date(from)).monday,
    settings(),
  ).filter(({ date }) => date >= DAY && date < endExclusive);
  const bounds = { start: DAY, end: addLocalDays(endExclusive, -1), endExclusive };
  const prepared = await buildTimePeriodPreparation({
    admin: createSupabaseAdminClient(),
    context: { orgId: ORGANIZATION_A },
    bounds,
    startInstant: from,
    endInstant: until,
  });
  const { state } = await readClock();
  const counted = (...kinds: unknown[]) =>
    prepared.dailyPayload
      .filter((row) => row.employee_record_id === workerRecordId && kinds.includes(row.activity_kind))
      .reduce((sum, row) => sum + Number(row.source_minutes), 0);
  return {
    week: {
      work: days.reduce((sum, day) => sum + day.workMinutes, 0),
      break: days.reduce((sum, day) => sum + day.breakMinutes, 0),
    },
    zeitkonto: { work: counted('work', 'callout', 'travel'), break: counted('break') },
    clock: { presence: state.todayMinutes, break: state.trackedBreakMinutes },
    blockedBy: prepared.findingPayload
      .filter((row) => row.employee_record_id === workerRecordId && row.severity === 'close_blocked')
      .map((row) => row.finding_kind),
  };
}

/** A job's minutes on its card and in its billing proposal. */
export async function jobMinutes(id: string) {
  as('admin');
  const read = await getTimeEntriesForJob(id);
  assert.ok(read.success, JSON.stringify(read));
  const total = (values: ReadonlyArray<number | null>) =>
    values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const billed = approvedTimeOfJob(id, read.entries, new Date(now()));
  return {
    card: total(calculateWorkSessions(read.entries).map(({ durationMinutes }) => durationMinutes)),
    billing: Math.round(total(billed.map(({ thousandths }) => thousandths * 0.06))),
  };
}
