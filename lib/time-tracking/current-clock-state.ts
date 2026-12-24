import 'server-only';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { getOwnEmployeeRecordId } from '@/lib/data/cached';
import { readOrganizationSettings } from './organization-settings-read';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { toTimeEntries } from './types';
import { deriveCurrentClockState } from './helpers';
import { loadPersonCorrections } from '@/lib/time-corrections/person-corrections';
import { correctedEntriesInWindow, correctionsReadFrom } from '@/lib/time-corrections/projection';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import {
  buildCanonicalClockState,
  clockTotalsState,
  readCanonicalClockDay,
  readClockJobs,
  type ClockTotalsState,
} from './canonical-clock-state';
import { createActivitySelection } from './segments';
import { getDayBounds, getUserEntriesForDay } from './action-access';

// The one read of a person's clock state. It checks no access: the caller
// passes the user and organization it established (the clock's Server Action).

type LegacyClockState = ReturnType<typeof deriveCurrentClockState>;

/** The activity a legacy event stream is in: a break, work on its job, or unallocated work. */
function getLegacyCurrentActivity(currentState: LegacyClockState): TimeActivitySelection | null {
  if (!currentState.isClockedIn) return null;
  if (currentState.isOnBreak) return { kind: 'break', allocationKind: 'none' };
  return currentState.activeJobId
    ? { kind: 'work', allocationKind: 'job', jobId: currentState.activeJobId }
    : { kind: 'work', allocationKind: 'unallocated', jobId: null };
}

/**
 * The clock state without an open canonical session: a running legacy event
 * stream, or nothing running. Today's totals keep the minutes of both capture
 * models, so a clock-out never resets the day to zero.
 */
async function buildLegacyClockState(
  admin: AdminClient,
  input: {
    organizationId: string;
    currentState: LegacyClockState;
    totals: ClockTotalsState;
    now: Date;
  },
): Promise<ActionResult<{ state: LiveClockState }>> {
  const { organizationId, currentState } = input;
  // Legacy events know only work and breaks, so the resumable activity is
  // work on the job the break interrupted (or unallocated work).
  const resumeActivity: TimeActivitySelection | null = currentState.isClockedIn
    ? createActivitySelection('work', currentState.resumeJobId)
    : null;
  const jobs = await readClockJobs(admin, organizationId, currentState.activeJobId, currentState.resumeJobId);
  if (!jobs.success) return jobs;
  return {
    success: true,
    state: {
      ...input.totals,
      organizationId,
      status: currentState.status,
      isClockedIn: currentState.isClockedIn,
      isOnBreak: currentState.isOnBreak,
      clockInTime: currentState.clockInTime,
      statusStartedAt: currentState.statusStartedAt,
      breakStartTime: currentState.breakStartTime,
      activeJobId: currentState.activeJobId,
      activeJobInfo: jobs.activeJobInfo,
      captureModel: currentState.isClockedIn ? 'legacy' : 'none',
      sessionId: null,
      sessionVersion: null,
      currentSegmentId: null,
      currentActivity: getLegacyCurrentActivity(currentState),
      resumeActivity,
      resumeJobInfo: jobs.resumeJobInfo,
      recoveryReason: null,
      legacyOpen: currentState.isClockedIn,
      fetchedAt: input.now.toISOString(),
    },
  };
}

/**
 * The approved corrections of the caller's day, as the week reads them, with
 * only the facts of the caller's effective employee record
 * (`loadPersonCorrections`); null when a read fails.
 */
async function readTodaysCorrections(
  admin: AdminClient,
  input: { organizationId: string; userId: string; dayStart: Date; dayEnd: Date },
): Promise<TimeCorrectionApplicationProjection[] | null> {
  try {
    return await loadPersonCorrections(admin, {
      organizationId: input.organizationId,
      userId: input.userId,
      employeeRecordId: getOwnEmployeeRecordId(input.userId, input.organizationId),
      from: correctionsReadFrom(input.dayStart.toISOString()),
      to: input.dayEnd.toISOString(),
    });
  } catch (error) {
    logReadFailure('getCurrentClockState: approved corrections read failed', error);
    return null;
  }
}

/** The person's current clock state in the organization, together with active job info. */
export async function readCurrentClockState(input: {
  organizationId: string;
  userId: string;
}): Promise<{ success: true; state: LiveClockState } | ActionFailure> {
  const { organizationId, userId } = input;
  const admin = createSupabaseAdminClient();
  const now = new Date();
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const [canonicalDay, todayRows, settings, applications] = await Promise.all([
    readCanonicalClockDay(admin, { organizationId, userId, dayStart, dayEnd, now }),
    getUserEntriesForDay(admin, userId, organizationId, now),
    readOrganizationSettings(organizationId),
    readTodaysCorrections(admin, { organizationId, userId, dayStart, dayEnd }),
  ]);
  if (!canonicalDay || !todayRows || !settings || !applications) {
    return { success: false, error: 'fetch_failed' };
  }

  const legacyEntries = toTimeEntries(todayRows);
  const legacyState = deriveCurrentClockState(legacyEntries);
  // Today's closed minutes from the records the week reads, the caller's
  // own only: a reassignment's facts name the person who now holds the
  // time. The running activity comes from the open session or legacy stream below.
  const dayEntries = correctedEntriesInWindow(
    [...legacyEntries, ...canonicalDay.entries],
    applications,
    organizationId,
    { fromMs: dayStart.getTime(), toMs: dayEnd.getTime() },
  ).filter((entry) => entry.userId === userId);
  const running = canonicalDay.openSession !== null || legacyState.isClockedIn;
  const totals = clockTotalsState(dayEntries, settings, running, now);
  const result = canonicalDay.openSession
    ? await buildCanonicalClockState(admin, {
        organizationId,
        totals,
        session: canonicalDay.openSession,
        day: canonicalDay,
        applications,
        now,
      })
    : await buildLegacyClockState(admin, { organizationId, currentState: legacyState, totals, now });
  return result.success ? { success: true, state: result.state } : result;
}
