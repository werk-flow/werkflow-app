import { calculateWorkSessions, runsWithoutGapSince } from './work-sessions';
import { liveMinutes } from '@werkflow/domain/live-minutes';
import {
  calculateBreakMinutes,
  calculateBreakSessions,
  calculateTotalMinutes,
  deriveCurrentClockState,
} from './helpers';
import type { BreakPolicyValues } from '@werkflow/domain/clock-state';
import { computeDayBreakdown, type BreakPolicy, type TimeBreakdown } from './settings';
import { standbyCountsOn, startsUncountedStandby, uncountedStandbySessionMinutes } from './standby-rule';
import type { TimeEntry, WorkSession } from './types';
import { dayBreakPolicy } from './weekly';

// One member's day for the office's live views (the Mitarbeiter list and
// detail), from that member's entries of today, split by the same day rule
// as the week (`computeDayBreakdown`).

export type MemberStatus = {
  status: 'clocked_out' | 'working' | 'on_break';
  isClockedIn: boolean;
  isOnBreak: boolean;
  isPending: boolean;
  clockInTime: string | null;
  statusStartedAt: string | null;
  todayMinutes: number;
  /** Today's closed standby, part of `todayMinutes`; the running activity is not in it. */
  standbyMinutes: number;
  /** Whether the running activity is standby: its minutes grow the standby too. Never during a break. */
  isOnStandby: boolean;
  /** Today's closed standby that is no working time (`standby-rule.ts`); part of `standbyMinutes`. */
  uncountedStandbyMinutes: number;
  /** Whether the running standby is no working time: its minutes grow the uncounted standby too. */
  isOnUncountedStandby: boolean;
  /** Today's closed tracked break, part of `todayMinutes`; only a manual rule deducts it. */
  trackedBreakMinutes: number;
  /** The rule the day counts by (`dayBreakPolicy`): the current one while the clock runs. */
  breakPolicy: BreakPolicyValues;
};

/** The member's most recent clock-in that still counts: pending included, rejected and pending_delete excluded. */
function latestClockInEntry(memberEntries: TimeEntry[]): TimeEntry | undefined {
  return memberEntries
    .filter((e) => e.entryType === 'clock_in' && e.status !== 'rejected' && e.status !== 'pending_delete')
    .sort((a, b) => {
      const diff = new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
      if (diff !== 0) return diff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })[0];
}

/** A member without a status has recorded nothing today. */
const NO_TIME: TimeBreakdown = { workMinutes: 0, breakMinutes: 0, overtimeMinutes: 0 };

/**
 * One member's status on a Berlin day (`localDate`), from that member's
 * entries of the day. Only the shift start can reach into the evening before.
 * The list passes null to skip that calculation.
 */
export function memberStatusOf(
  memberEntries: TimeEntry[],
  settings: BreakPolicy,
  localDate: string,
  shiftEntries: TimeEntry[] | null = memberEntries,
): MemberStatus {
  const currentState = deriveCurrentClockState(memberEntries, new Date(), 'member');
  const breakPolicy = dayBreakPolicy(settings, memberEntries, currentState.isClockedIn);
  const workSessions = calculateWorkSessions(memberEntries);
  const breakSessions = calculateBreakSessions(memberEntries);
  const isStandby = (session: WorkSession) => session.clockIn?.activityKind === 'standby';
  const trackedWorkMinutes = calculateTotalMinutes(workSessions);
  const standbyMinutes = calculateTotalMinutes(workSessions.filter(isStandby));
  const trackedBreakMinutes = calculateBreakMinutes(breakSessions);
  const todayMinutes = trackedWorkMinutes + trackedBreakMinutes;
  // The latest open session is the running one; an earlier unpaired start does not run.
  const runningSession = workSessions.findLast((session) => session.clockOut === null && !session.isOrphan);
  const runningActivity = currentState.status === 'working' ? runningSession : undefined;
  const ruleCountsStandby = standbyCountsOn(settings.standbyRules, localDate);

  return {
    status: currentState.status,
    isClockedIn: currentState.isClockedIn,
    isOnBreak: currentState.isOnBreak,
    isPending: currentState.isClockedIn && latestClockInEntry(memberEntries)?.status === 'pending',
    clockInTime:
      shiftEntries && currentState.isClockedIn && currentState.statusStartedAt
        ? runsWithoutGapSince(shiftEntries, currentState.statusStartedAt)
        : null,
    statusStartedAt: currentState.statusStartedAt,
    todayMinutes,
    standbyMinutes,
    isOnStandby: runningActivity !== undefined && isStandby(runningActivity),
    uncountedStandbyMinutes: uncountedStandbySessionMinutes(workSessions, ruleCountsStandby),
    isOnUncountedStandby:
      runningActivity !== undefined && startsUncountedStandby(runningActivity.clockIn, ruleCountsStandby),
    trackedBreakMinutes,
    breakPolicy,
  };
}

/**
 * A member's day at `nowMs`: the recorded minutes and the running activity,
 * split under the status's rule as the week splits the day. A running
 * standby grows the standby, a running break the tracked break, which only a
 * manual rule deducts. An unknown target (`undefined`) owes no overtime.
 * Before the client knows the time (`nowMs` null) the day holds the recorded
 * minutes only.
 */
export function memberLiveDay(
  status: MemberStatus | undefined,
  targetMinutes: number | undefined,
  nowMs: number | null,
): { presenceMinutes: number; breakdown: TimeBreakdown } {
  if (!status) return { presenceMinutes: 0, breakdown: NO_TIME };
  const runningSince = nowMs !== null && status.isClockedIn ? status.statusStartedAt : null;
  const runningAs = (running: boolean) => (running ? runningSince : null);
  const atMs = nowMs ?? 0;
  const presenceMinutes = liveMinutes(status.todayMinutes, runningSince, atMs);
  const breakdown = computeDayBreakdown(
    {
      presenceMinutes,
      standbyMinutes: liveMinutes(status.standbyMinutes, runningAs(status.isOnStandby), atMs),
      uncountedStandbyMinutes: liveMinutes(
        status.uncountedStandbyMinutes,
        runningAs(status.isOnUncountedStandby),
        atMs,
      ),
      trackedBreakMinutes: liveMinutes(
        status.trackedBreakMinutes,
        runningAs(status.status === 'on_break'),
        atMs,
      ),
    },
    status.breakPolicy,
    targetMinutes,
  );
  return { presenceMinutes, breakdown };
}
