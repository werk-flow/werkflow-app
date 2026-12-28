import 'server-only';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { getOwnEmployeeRecordId } from '@/lib/data/cached';
import { readOrganizationSettings } from './organization-settings-read';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { toTimeEntries, type TimeEntry } from './types';
import { enteredTimeThatCounts, type EnteredClock } from '@/lib/time-corrections/entered-time';
import { loadPersonCorrections } from '@/lib/time-corrections/person-corrections';
import { correctedEntriesInWindow, correctionsReadFrom } from '@/lib/time-corrections/projection';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import {
  buildCanonicalClockState,
  type ClockCapture,
  clockTotalsState,
  readCanonicalClockDay,
  readClockJobs,
  type ClockTotalsState,
} from './canonical-clock-state';
import { createActivitySelection } from './segments';
import { getDayBounds, getUserEntriesForDay } from './action-access';
import { isInEntryWindow, runsWithoutGapSince } from './work-sessions';

// The one read of a person's clock state. It checks no access: the caller
// passes the context it established (the clock's Server Action, the phone's clock read).

const selection = (entry?: TimeEntry) =>
  entry?.activitySelection ?? createActivitySelection(entry?.activityKind ?? 'work', entry?.jobId);

/**
 * The clock state without an open canonical session: a running legacy event
 * stream, or nothing running. Today's totals keep the minutes of both capture
 * models, so a clock-out never resets the day to zero.
 */
async function buildLegacyClockState(
  admin: AdminClient,
  input: {
    caller: ActionContext;
    legacy: EnteredClock;
    totals: ClockTotalsState;
    now: Date;
  },
): Promise<ActionResult<{ state: LiveClockState }>> {
  const { caller, legacy } = input;
  const { legacyOpen, currentState, entries, running } = legacy;
  const clockInTime = running ? runsWithoutGapSince(entries, running.timestamp) : null;
  const activity = currentState.isOnBreak
    ? createActivitySelection('break')
    : running
      ? selection(running)
      : null;
  const interrupted =
    currentState.isOnBreak && clockInTime
      ? entries.findLast(
          ({ timestamp, entryType, activityKind }) =>
            Date.parse(timestamp) >= Date.parse(clockInTime) &&
            (entryType === 'clock_in' || entryType === 'break_end') &&
            activityKind !== 'break',
        )
      : undefined;
  const goesOn = currentState.isOnBreak ? selection(interrupted) : activity;
  const activeJobId = activity?.jobId ?? null;
  const jobs = await readClockJobs(admin, caller, activeJobId, goesOn);
  if (!jobs.success) return jobs;
  return {
    success: true,
    state: {
      ...input.totals,
      organizationId: caller.orgId,
      status: currentState.status,
      isClockedIn: currentState.isClockedIn,
      isOnBreak: currentState.isOnBreak,
      clockInTime,
      statusStartedAt: currentState.statusStartedAt,
      breakStartTime: currentState.breakStartTime,
      activeJobId,
      activeJobInfo: jobs.activeJobInfo,
      captureModel: legacyOpen ? 'legacy' : 'none',
      sessionId: null,
      sessionVersion: null,
      currentSegmentId: null,
      currentActivity: activity,
      resumeActivity: jobs.resumeActivity,
      resumeJobInfo: jobs.resumeJobInfo,
      recoveryReason: null,
      legacyOpen,
      fetchedAt: input.now.toISOString(),
    },
  };
}

/**
 * The approved corrections of the caller since `from`, as the week reads them, with
 * only the facts of the caller's effective employee record
 * (`loadPersonCorrections`); null when a read fails.
 */
async function readTodaysCorrections(
  admin: AdminClient,
  input: { organizationId: string; userId: string; from: Date; dayEnd: Date },
): Promise<TimeCorrectionApplicationProjection[] | null> {
  try {
    return await loadPersonCorrections(admin, {
      organizationId: input.organizationId,
      userId: input.userId,
      employeeRecordId: getOwnEmployeeRecordId(input.userId, input.organizationId),
      from: input.from.toISOString(),
      to: input.dayEnd.toISOString(),
    });
  } catch (error) {
    logReadFailure('getCurrentClockState: approved corrections read failed', error);
    return null;
  }
}

/** The caller's current clock state in the context's organization, together with active job info. */
export async function readCurrentClockState(
  caller: ActionContext,
): Promise<{ success: true; state: LiveClockState } | ActionFailure> {
  const { orgId: organizationId, userId } = caller;
  const admin = createSupabaseAdminClient();
  const now = new Date();
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  // The evening before counts too: a shift over midnight goes on from it.
  const readFrom = new Date(correctionsReadFrom(dayStart.toISOString()));
  const readSince = async (from: Date): Promise<ClockCapture | null> => {
    const [day, applications] = await Promise.all([
      readCanonicalClockDay(admin, { organizationId, userId, from, dayEnd, now }),
      readTodaysCorrections(admin, { organizationId, userId, from, dayEnd }),
    ]);
    return day && applications && { day, applications };
  };
  const [capture, todayRows, settings] = await Promise.all([
    readSince(readFrom),
    getUserEntriesForDay(admin, userId, organizationId, now),
    readOrganizationSettings(organizationId),
  ]);
  if (!capture || !todayRows || !settings) return { success: false, error: 'fetch_failed' };
  const { day: canonicalDay, applications } = capture;

  const legacyEntries = toTimeEntries(todayRows);
  const entered = enteredTimeThatCounts({ organizationId, userId }, [{ applications }]);
  const legacy = entered.clock(legacyEntries, now);
  // The records the week reads, the caller's own only: a reassignment's facts
  // name the person who now holds the time.
  const entries = correctedEntriesInWindow(
    [...legacyEntries, ...canonicalDay.entries],
    applications,
    organizationId,
    { fromMs: readFrom.getTime(), toMs: dayEnd.getTime() },
  ).filter((entry) => entry.userId === userId);
  // Today's closed minutes. The running activity comes from the open session or legacy stream below.
  const dayEntries = entries.filter((entry) =>
    isInEntryWindow(entry, { fromMs: dayStart.getTime(), toMs: dayEnd.getTime() }),
  );
  const running = canonicalDay.openSession !== null || legacy.currentState.isClockedIn;
  const totals = clockTotalsState(dayEntries, settings, running, now);
  const result = canonicalDay.openSession
    ? await buildCanonicalClockState(admin, {
        caller,
        totals,
        session: canonicalDay.openSession,
        capture,
        entries,
        readFrom,
        readSince,
        now,
      })
    : await buildLegacyClockState(admin, { caller, legacy, totals, now });
  return result.success ? { success: true, state: result.state } : result;
}
