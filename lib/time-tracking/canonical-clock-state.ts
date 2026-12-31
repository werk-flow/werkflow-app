import 'server-only';
import type { ActionResult } from '@/lib/action-result';
import { loggedRead, logReadErrors } from '@/lib/data/read-request-cache';
import { getJobDisplayTitle } from '@/lib/jobs/types';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import { correctionsReadFrom, runningActivity } from '@/lib/time-corrections/projection';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import type { Tables } from '@werkflow/database-types';
import { projectedTransitionEntries } from './canonical-entries';
import { clockDayTotals } from './clock-day-totals';
import {
  toTimeActivitySelection,
  toTimeSegmentFact,
  UNUSUALLY_LONG_SESSION_MS,
  withoutJob,
  type TimeSegmentFact,
} from './segments';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { computeDayBreakdown, currentBreakPolicy, type BreakPolicy } from './settings';
import { standbyCountsOn } from './standby-rule';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { ClockJobInfo, LiveClockState } from '@werkflow/domain/clock-state';
import type { TimeEntry } from './types';
import { dayBreakPolicy } from './weekly';
import { runsWithoutGapSince } from './work-sessions';

// The caller's canonical clock day for getCurrentClockState: the segments of
// every session that overlaps today and, while one is open, its live state.
// The caller authorizes the organization and passes its own user id.

type OpenSession = Pick<
  Tables<'time_sessions'>,
  'id' | 'status' | 'started_at' | 'version' | 'recovery_reason'
>;

export type CanonicalClockDay = {
  openSession: OpenSession | null;
  /** Every segment of these sessions since the start of the read, in start order. */
  segments: TimeSegmentFact[];
  /** The segments' transitions since then, as the week reads them (`getCanonicalTimeEntries`). */
  entries: TimeEntry[];
};

/** The person's capture and approved corrections since the start of one read. */
export type ClockCapture = {
  day: CanonicalClockDay;
  /** Only the caller's own facts (`loadPersonCorrections`). */
  applications: readonly TimeCorrectionApplicationProjection[];
};

/**
 * The canonical capture of one person in one organization from `from` to the
 * end of today, in one read: the sessions open now or overlapping it, each with
 * its segments. Null when the read fails, so a failed read is never a zero day.
 */
export async function readCanonicalClockDay(
  admin: AdminClient,
  input: { organizationId: string; userId: string; from: Date; dayEnd: Date; now: Date },
): Promise<CanonicalClockDay | null> {
  const readFrom = input.from.toISOString();
  const dayEnd = input.dayEnd.toISOString();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('time_sessions')
        .select(
          'id, status, started_at, ended_at, version, recovery_reason, time_segments(id, session_id, organization_id, employee_record_id, kind, allocation_kind, job_id, internal_type, travel_route, travel_role, standby_context, started_at, ended_at, created_at, updated_at)',
        )
        .eq('organization_id', input.organizationId)
        .eq('user_id', input.userId)
        .lte('started_at', dayEnd)
        .or(`ended_at.is.null,ended_at.gte.${readFrom}`)
        .lte('time_segments.started_at', dayEnd)
        .or(`ended_at.is.null,ended_at.gte.${readFrom}`, { referencedTable: 'time_segments' })
        .order('started_at', { ascending: true })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logReadErrors('readCanonicalClockDay: read failed', error);
    return null;
  }
  const rows = data
    .flatMap((session) => session.time_segments.map((row) => ({ row, segment: toTimeSegmentFact(row) })))
    .sort(
      (left, right) =>
        left.segment.startedAt.localeCompare(right.segment.startedAt) ||
        left.segment.id.localeCompare(right.segment.id),
    );
  // Every segment read here is the caller's own.
  const userByEmployee = new Map(rows.map(({ segment }) => [segment.employeeRecordId, input.userId]));
  return {
    openSession: data.find((session) => session.ended_at === null) ?? null,
    segments: rows.map(({ segment }) => segment),
    entries: projectedTransitionEntries(rows, userByEmployee, {
      from: input.from,
      to: input.dayEnd,
      now: input.now,
    }),
  };
}

/**
 * A job's labels, and whether the caller may clock on it: nobody on a parked, finished or missing job,
 * an employee only while assigned to it.
 */
type ClockJob = { info: ClockJobInfo | null; mayClockOn: boolean };

async function readClockJobInfo(
  admin: AdminClient,
  { orgId: organizationId, userId, isManagerOrAbove }: ActionContext,
  jobId: string,
): Promise<ActionResult<ClockJob>> {
  const { data: job, error: jobError } = await loggedRead(
    'readClockJobInfo: jobs read failed',
    admin
      .from('jobs')
      .select('id, title, description, job_number, status, project_id, client_id, job_assignments(user_id)')
      .eq('organization_id', organizationId)
      .eq('id', jobId)
      .eq('job_assignments.user_id', userId)
      .maybeSingle(),
  );
  if (jobError) return { success: false, error: 'fetch_failed' };
  if (!job) return { success: true, info: null, mayClockOn: false };
  const isOpen = job.status !== 'fertig' && job.status !== 'geparkt';
  // Best effort: the job row fails closed, a failed project or customer name only drops its label.
  const [projectData, clientData] = await Promise.all([
    job.project_id
      ? admin
          .from('projects')
          .select('name')
          .eq('id', job.project_id)
          .eq('organization_id', organizationId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    job.client_id
      ? admin
          .from('clients')
          .select('name')
          .eq('id', job.client_id)
          .eq('organization_id', organizationId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  logReadErrors('readClockJobInfo: project label read failed', projectData.error);
  logReadErrors('readClockJobInfo: customer label read failed', clientData.error);
  return {
    success: true,
    info: {
      id: job.id,
      title: getJobDisplayTitle({ title: job.title, description: job.description }),
      jobNumber: job.job_number,
      status: job.status === 'nicht_bearbeitet' ? 'in_bearbeitung' : job.status,
      projectName: projectData.data?.name ?? null,
      clientName: clientData.data?.name ?? null,
    },
    mayClockOn: isOpen && (isManagerOrAbove || job.job_assignments.length > 0),
  };
}

/**
 * The job context of a running activity and of the one to go on with, each read once. An activity goes
 * on without its job when the caller may not clock on it: the database refuses such a switch, for every
 * role on a parked, finished or missing job (`time_transition_job_unavailable`), for an employee also
 * after a lost assignment (`time_transition_job_not_assigned`). What runs keeps its job.
 */
export async function readClockJobs(
  admin: AdminClient,
  caller: ActionContext,
  activeJobId: string | null,
  resume: TimeActivitySelection | null,
): Promise<ActionResult<Pick<LiveClockState, 'activeJobInfo' | 'resumeActivity' | 'resumeJobInfo'>>> {
  const noJob = { success: true as const, info: null, mayClockOn: true };
  const resumeJobId = resume?.jobId ?? null;
  const activeJob = activeJobId ? await readClockJobInfo(admin, caller, activeJobId) : noJob;
  if (!activeJob.success) return activeJob;
  const resumeJob = !resumeJobId
    ? noJob
    : resumeJobId === activeJobId
      ? activeJob
      : await readClockJobInfo(admin, caller, resumeJobId);
  if (!resumeJob.success) return resumeJob;
  const { info: resumeJobInfo, mayClockOn } = resumeJob;
  return {
    success: true,
    activeJobInfo: activeJob.info,
    ...(resume && !mayClockOn
      ? { resumeActivity: withoutJob(resume), resumeJobInfo: null }
      : { resumeActivity: resume, resumeJobInfo }),
  };
}

/**
 * The live state of the open canonical session, with today's totals
 * (`clockTotalsState`); the running segment counts from its corrected start on the client.
 */
export async function buildCanonicalClockState(
  admin: AdminClient,
  input: {
    caller: ActionContext;
    totals: ClockTotalsState;
    session: OpenSession;
    capture: ClockCapture;
    /** The caller's entries since `readFrom` with the approved corrections, as the week shows them. */
    entries: TimeEntry[];
    readFrom: Date;
    /** The same read from an earlier start; null when it fails. */
    readSince: (from: Date) => Promise<ClockCapture | null>;
    now: Date;
  },
): Promise<ActionResult<{ state: LiveClockState }>> {
  const { caller, session } = input;
  const ownOf = ({ day }: ClockCapture) => day.segments.filter(({ sessionId }) => sessionId === session.id);
  const own = ownOf(input.capture);
  const current = own.findLast((segment) => segment.endedAt === null) ?? null;
  const running = runningActivity(own, input.capture.applications);
  const startedAt = running?.startedAt ?? current?.startedAt ?? session.started_at;
  // What runs is what the approved corrections say; a clock action then goes on from there.
  const activity = running?.selection ?? (current ? toTimeActivitySelection(current) : null);
  const isOnBreak = activity?.kind === 'break';
  let goesOn = isOnBreak ? (running?.before ?? null) : activity;
  const firstRead = own[0]?.startedAt;
  // The activity a break interrupted may have ended before the read: then the whole shift tells it.
  if (isOnBreak && !goesOn && firstRead && Date.parse(session.started_at) < Date.parse(firstRead)) {
    const shift = await input.readSince(new Date(correctionsReadFrom(session.started_at)));
    if (!shift) return { success: false, error: 'fetch_failed' };
    goesOn = runningActivity(ownOf(shift), shift.applications)?.before ?? null;
  }
  const activeJobId = activity?.jobId ?? null;
  const jobs = await readClockJobs(admin, caller, activeJobId, goesOn);
  if (!jobs.success) return jobs;
  // The read does not hold the whole of a shift that began before it.
  const recorded = Date.parse(session.started_at);
  const clockInTime =
    recorded < input.readFrom.getTime()
      ? session.started_at
      : runsWithoutGapSince(input.entries, running?.startedAt ?? session.started_at);
  return {
    success: true,
    state: {
      ...input.totals,
      organizationId: caller.orgId,
      status: isOnBreak ? 'on_break' : 'working',
      isClockedIn: true,
      isOnBreak,
      clockInTime,
      ...(Date.parse(clockInTime) !== recorded ? { recoveryMeasuredFrom: session.started_at } : {}),
      statusStartedAt: startedAt,
      breakStartTime: isOnBreak ? startedAt : null,
      activeJobId,
      activeJobInfo: jobs.activeJobInfo,
      captureModel: 'canonical',
      sessionId: session.id,
      sessionVersion: session.version,
      currentSegmentId: current?.id ?? null,
      currentActivity: activity,
      resumeActivity: jobs.resumeActivity,
      resumeJobInfo: jobs.resumeJobInfo,
      recoveryReason: sessionRecoveryReason(session, input.now),
      legacyOpen: false,
      fetchedAt: input.now.toISOString(),
    },
  };
}

/**
 * Whether an open session needs the recovery the office reviews: the database
 * flagged it, or it has been open longer than the threshold. The clock and the
 * sign-out both end such a session with `recover_end`, never as a normal end.
 */
export function sessionNeedsRecovery(
  session: Pick<OpenSession, 'status' | 'started_at'>,
  now: Date,
): boolean {
  return (
    session.status === 'recovery_required' ||
    now.getTime() - new Date(session.started_at).getTime() > UNUSUALLY_LONG_SESSION_MS
  );
}

function sessionRecoveryReason(session: OpenSession, now: Date): string | null {
  if (session.status === 'recovery_required') return session.recovery_reason;
  return sessionNeedsRecovery(session, now) ? 'unusually_long' : null;
}

export type ClockTotalsState = Pick<
  LiveClockState,
  | 'breakPolicy'
  | 'dayBreakPolicy'
  | 'todayMinutes'
  | 'workMinutes'
  | 'breakMinutes'
  | 'trackedBreakMinutes'
  | 'timelineSegments'
  | 'travelMinutes'
  | 'standbyMinutes'
  | 'uncountedStandbyMinutes'
  | 'standbyCountsAsWorkingTime'
  | 'calloutMinutes'
  | 'internalMinutes'
>;

/**
 * Today's totals of a clock state and the rules they count by, from the day's
 * entries with the approved corrections applied, as the week reads the day:
 * the rule at the day's last entry once clocked out, the current one while
 * the clock runs (`dayBreakPolicy`). The current rule stays beside it for the
 * clock's controls and the next clock action.
 */
export function clockTotalsState(
  dayEntries: TimeEntry[],
  settings: BreakPolicy,
  running: boolean,
  now: Date,
): ClockTotalsState {
  const standbyCountsAsWorkingTime = standbyCountsOn(settings.standbyRules, formatBerlinLocalDate(now));
  const totals = clockDayTotals(dayEntries, standbyCountsAsWorkingTime);
  const dayRule = dayBreakPolicy(settings, dayEntries, running);
  // The state carries no target: its work minutes owe no overtime.
  const breakdown = computeDayBreakdown(
    {
      presenceMinutes: totals.presenceMinutes,
      standbyMinutes: totals.standbyMinutes,
      uncountedStandbyMinutes: totals.uncountedStandbyMinutes,
      trackedBreakMinutes: totals.breakMinutes,
    },
    dayRule,
    undefined,
  );
  return {
    breakPolicy: currentBreakPolicy(settings),
    dayBreakPolicy: running ? null : dayRule,
    todayMinutes: totals.presenceMinutes,
    workMinutes: breakdown.workMinutes,
    breakMinutes: breakdown.breakMinutes,
    trackedBreakMinutes: totals.breakMinutes,
    timelineSegments: totals.timelineSegments,
    travelMinutes: totals.travelMinutes,
    standbyMinutes: totals.standbyMinutes,
    uncountedStandbyMinutes: totals.uncountedStandbyMinutes,
    standbyCountsAsWorkingTime,
    calloutMinutes: totals.calloutMinutes,
    internalMinutes: totals.internalMinutes,
  };
}
