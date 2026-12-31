import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from './clock-state';
import { liveMinutes, todayRunningSince } from './live-minutes';
import { jobOnClock } from './paused-job';
import { isUncountedStandby } from './standby-working-time';

/** What an accepted transition says about the clock, as far as the echo needs it. */
type ClockEchoResult = {
  outcome: 'active' | 'ended' | 'no_change' | 'recovery_required';
  sessionId: string | null;
  segmentId: string | null;
  version: number | null;
  recoveryReason: string | null;
};

/**
 * Optimistic echo of a successful transition (feedback canon: the user's own
 * clock action reflects in the first frame after the server answers, not
 * after the follow-up read). The result carries ids and the outcome, not a
 * full state, so the echo flips the activity, closes the running segment
 * into today's totals with the same arithmetic the dashboard uses for its
 * live counters, and leaves everything it cannot know (a newly chosen job's
 * title) empty until the refresh reconciles. `at` is when the transition
 * happened: now for an online one, the captured time for one a phone kept
 * without signal (time-outbox.ts).
 */
export function applyTransitionEcho(
  previous: LiveClockState,
  selection: TimeActivitySelection | null,
  result: ClockEchoResult,
  at: Date = new Date(),
): LiveClockState {
  if (result.outcome !== 'active' && result.outcome !== 'ended') return previous;
  const now = at.toISOString();
  const runningSince = previous.isClockedIn
    ? todayRunningSince(previous.statusStartedAt, at.getTime())
    : null;
  const elapsedMinutes = liveMinutes(0, runningSince, at.getTime());
  const wasBreak = previous.status === 'on_break';
  const previousKind = previous.currentActivity?.kind;
  const countIf = (kind: typeof previousKind) => (previousKind === kind ? elapsedMinutes : 0);
  // Standby the day's rule does not count adds to the presence, never to the work.
  const uncountedMinutes = isUncountedStandby(previous.currentActivity, previous.standbyCountsAsWorkingTime)
    ? elapsedMinutes
    : 0;
  const closed: LiveClockState = {
    ...previous,
    todayMinutes: previous.todayMinutes + elapsedMinutes,
    workMinutes: previous.workMinutes + (wasBreak ? 0 : elapsedMinutes - uncountedMinutes),
    breakMinutes: previous.breakMinutes + (wasBreak ? elapsedMinutes : 0),
    trackedBreakMinutes: previous.trackedBreakMinutes + (wasBreak ? elapsedMinutes : 0),
    // After a clock action today's last entry is now: the day counts by the current rule.
    dayBreakPolicy: null,
    travelMinutes: previous.travelMinutes + countIf('travel'),
    standbyMinutes: previous.standbyMinutes + countIf('standby'),
    uncountedStandbyMinutes: previous.uncountedStandbyMinutes + uncountedMinutes,
    calloutMinutes: previous.calloutMinutes + countIf('callout'),
    internalMinutes: previous.internalMinutes + countIf('internal_activity'),
    timelineSegments:
      elapsedMinutes > 0
        ? [...previous.timelineSegments, { type: wasBreak ? 'break' : 'work', minutes: elapsedMinutes }]
        : previous.timelineSegments,
    sessionId: result.sessionId,
    sessionVersion: result.version,
    currentSegmentId: result.segmentId,
    recoveryReason: result.recoveryReason,
    legacyOpen: false,
    fetchedAt: now,
  };
  if (result.outcome === 'ended' || !previous.isClockedIn || previous.sessionId !== result.sessionId)
    delete closed.recoveryMeasuredFrom;
  delete closed.pausedJobId;
  if (result.outcome === 'ended') {
    return {
      ...closed,
      status: 'clocked_out',
      isClockedIn: false,
      isOnBreak: false,
      clockInTime: null,
      statusStartedAt: null,
      breakStartTime: null,
      currentActivity: null,
      resumeActivity: null,
      resumeJobInfo: null,
      activeJobId: null,
      activeJobInfo: null,
    };
  }
  const isBreak = selection?.kind === 'break';
  const pausedJobId = isBreak && !previous.resumeActivity?.jobId ? jobOnClock(previous) : null;
  const jobId = selection?.allocationKind === 'job' ? selection.jobId : null;
  const knownJobs = [previous.activeJobInfo, previous.resumeJobInfo];
  const activeJobInfo = knownJobs.find((job) => job !== null && job.id === jobId) ?? null;
  return {
    ...closed,
    status: isBreak ? 'on_break' : 'working',
    isClockedIn: true,
    isOnBreak: isBreak,
    clockInTime: previous.clockInTime ?? now,
    statusStartedAt: now,
    breakStartTime: isBreak ? now : null,
    currentActivity: selection,
    // A break keeps what it interrupted; any other activity becomes the
    // thing to resume after the next break.
    resumeActivity: isBreak ? previous.resumeActivity : selection,
    resumeJobInfo: isBreak ? previous.resumeJobInfo : activeJobInfo,
    ...(pausedJobId === null ? {} : { pausedJobId }),
    activeJobId: jobId,
    activeJobInfo,
  };
}
