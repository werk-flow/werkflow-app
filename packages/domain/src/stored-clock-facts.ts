import type { LiveClockState } from './clock-state';
import type { StoredClockFacts } from './stored-clock';

// The writing half of the stored clock (stored-clock.ts), without Zod: the
// web page that keeps a clock action without signal carries it
// (lib/field-sync/device/unsent-mark.ts).

/** A break rule as a phone stores it, field by field. */
function storedBreakPolicy(policy: LiveClockState['breakPolicy']): StoredClockFacts['breakPolicy'] {
  return {
    breakMode: policy.breakMode,
    autoBreakThresholdMinutes: policy.autoBreakThresholdMinutes,
    autoBreakDurationMinutes: policy.autoBreakDurationMinutes,
    secondStep: policy.secondStep
      ? {
          thresholdMinutes: policy.secondStep.thresholdMinutes,
          durationMinutes: policy.secondStep.durationMinutes,
        }
      : null,
  };
}

/** The live clock as a phone stores it, field by field: a new live field is never stored by accident. */
export function storedClockFacts(live: LiveClockState): StoredClockFacts {
  return {
    organizationId: live.organizationId,
    breakPolicy: storedBreakPolicy(live.breakPolicy),
    dayBreakPolicy: live.dayBreakPolicy && storedBreakPolicy(live.dayBreakPolicy),
    status: live.status,
    isClockedIn: live.isClockedIn,
    isOnBreak: live.isOnBreak,
    clockInTime: live.clockInTime,
    statusStartedAt: live.statusStartedAt,
    breakStartTime: live.breakStartTime,
    todayMinutes: live.todayMinutes,
    workMinutes: live.workMinutes,
    breakMinutes: live.breakMinutes,
    trackedBreakMinutes: live.trackedBreakMinutes,
    standbyMinutes: live.standbyMinutes,
    uncountedStandbyMinutes: live.uncountedStandbyMinutes,
    standbyCountsAsWorkingTime: live.standbyCountsAsWorkingTime,
    travelMinutes: live.travelMinutes,
    calloutMinutes: live.calloutMinutes,
    internalMinutes: live.internalMinutes,
    timelineSegments: live.timelineSegments.map(({ type, minutes }) => ({ type, minutes })),
    activeJobId: live.activeJobId,
    captureModel: live.captureModel,
    sessionId: live.sessionId,
    sessionVersion: live.sessionVersion,
    currentSegmentId: live.currentSegmentId,
    currentActivity: live.currentActivity,
    resumeActivity: live.resumeActivity,
    ...('pausedJobId' in live ? { pausedJobId: live.pausedJobId } : {}),
    ...('recoveryMeasuredFrom' in live ? { recoveryMeasuredFrom: live.recoveryMeasuredFrom } : {}),
    recoveryReason: live.recoveryReason,
    legacyOpen: live.legacyOpen,
    fetchedAt: live.fetchedAt,
  };
}
