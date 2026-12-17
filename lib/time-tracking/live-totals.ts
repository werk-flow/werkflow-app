import { liveMinutes } from '@werkflow/domain/live-minutes';
import { todayRunningSince } from './helpers';
import { computeDayBreakdown, type TimeBreakdown } from './settings';
import { isUncountedStandby } from '@werkflow/domain/standby-working-time';
import type { ClockTimelineSegment, LiveClockState } from '@werkflow/domain/clock-state';

export type ZeiterfassungLiveTotals = {
  breakdown: TimeBreakdown;
  workPercentage: number | null;
  ringTimelineSegments: ClockTimelineSegment[] | undefined;
  liveTravelMinutes: number;
  /** Today's standby that is working time: a part of it like travel. */
  liveStandbyMinutes: number;
  /** Today's standby that is no working time (`standby-rule.ts`), shown beside it. */
  liveUncountedStandbyMinutes: number;
  liveCalloutMinutes: number;
  liveInternalMinutes: number;
};

// Today's totals including the still-running activity at `nowMs`, the
// dashboard's one-second tick. Before the client knows the time (null) the
// totals hold the recorded minutes only, like the clock itself.
export function computeZeiterfassungLiveTotals(
  effectiveState: LiveClockState,
  liveTotalMinutes: number,
  todayTargetMinutes: number | undefined,
  nowMs: number | null,
): ZeiterfassungLiveTotals {
  // Today counts a running activity from midnight at the earliest.
  const runningSince =
    nowMs !== null && effectiveState.isClockedIn
      ? todayRunningSince(effectiveState.statusStartedAt, nowMs)
      : null;
  // The minutes of the still-running activity; 0 when nothing runs.
  const currentActivityMinutes = liveMinutes(0, runningSince, nowMs ?? 0);

  const liveTimelineSegments: ClockTimelineSegment[] = (() => {
    const segments = [...(effectiveState.timelineSegments ?? [])];
    if (currentActivityMinutes <= 0) {
      return segments;
    }

    segments.push({
      type: effectiveState.status === 'on_break' ? 'break' : 'work',
      minutes: currentActivityMinutes,
    });
    return segments;
  })();

  // A closed day counts by the rule at its last entry, a running one by the current rule.
  const dayRule = effectiveState.dayBreakPolicy ?? effectiveState.breakPolicy;
  const trackedLiveBreakMinutes = liveMinutes(
    effectiveState.trackedBreakMinutes,
    effectiveState.status === 'on_break' ? runningSince : null,
    nowMs ?? 0,
  );

  const allStandbyMinutes =
    effectiveState.standbyMinutes +
    (effectiveState.currentActivity?.kind === 'standby' ? currentActivityMinutes : 0);
  const liveUncountedStandbyMinutes =
    effectiveState.uncountedStandbyMinutes +
    (isUncountedStandby(effectiveState.currentActivity, effectiveState.standbyCountsAsWorkingTime)
      ? currentActivityMinutes
      : 0);

  const breakdown = computeDayBreakdown(
    {
      presenceMinutes: liveTotalMinutes,
      standbyMinutes: allStandbyMinutes,
      uncountedStandbyMinutes: liveUncountedStandbyMinutes,
      trackedBreakMinutes: trackedLiveBreakMinutes,
    },
    dayRule,
    todayTargetMinutes,
  );
  const liveWorkMinutes = breakdown.workMinutes;
  const workPercentage =
    todayTargetMinutes !== undefined && todayTargetMinutes > 0
      ? Math.min(Math.round((liveWorkMinutes / todayTargetMinutes) * 100), 100)
      : null;
  const ringTimelineSegments = dayRule.breakMode === 'manual' ? liveTimelineSegments : undefined;
  const liveTravelMinutes =
    effectiveState.travelMinutes +
    (effectiveState.currentActivity?.kind === 'travel' ? currentActivityMinutes : 0);
  const liveCalloutMinutes =
    effectiveState.calloutMinutes +
    (effectiveState.currentActivity?.kind === 'callout' ? currentActivityMinutes : 0);
  const liveInternalMinutes =
    effectiveState.internalMinutes +
    (effectiveState.currentActivity?.kind === 'internal_activity' ? currentActivityMinutes : 0);

  return {
    breakdown,
    workPercentage,
    ringTimelineSegments,
    liveTravelMinutes,
    liveStandbyMinutes: allStandbyMinutes - liveUncountedStandbyMinutes,
    liveUncountedStandbyMinutes,
    liveCalloutMinutes,
    liveInternalMinutes,
  };
}
