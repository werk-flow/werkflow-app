import { isSameLocalDay } from './berlin';
import type { LiveClockState } from './clock-state';
import { getNonNegativeElapsedMs, todayRunningSince } from './live-minutes';

/** The clock with the totals of the Berlin day `at` falls on: a new day starts them at zero. */
export function clockOnDayOf(state: LiveClockState, at: Date): LiveClockState {
  if (isSameLocalDay(new Date(state.fetchedAt), at)) return state;
  return {
    ...state,
    todayMinutes: 0,
    workMinutes: 0,
    breakMinutes: 0,
    trackedBreakMinutes: 0,
    travelMinutes: 0,
    standbyMinutes: 0,
    uncountedStandbyMinutes: 0,
    calloutMinutes: 0,
    internalMinutes: 0,
    timelineSegments: [],
  };
}

/**
 * Today's recorded time at `now` in milliseconds, breaks included: what `clock` holds of today, and
 * what has run since. A clock from an earlier day holds nothing of today but what still runs.
 */
export function todayTotalMs(clock: LiveClockState, now: Date): number {
  const { todayMinutes, isClockedIn, statusStartedAt } = clockOnDayOf(clock, now);
  const since = isClockedIn ? todayRunningSince(statusStartedAt, now.getTime()) : null;
  return todayMinutes * 60_000 + getNonNegativeElapsedMs(since, now.getTime());
}
