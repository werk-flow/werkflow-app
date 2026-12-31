import { isSameLocalDay } from './berlin';
import type { LiveClockState } from './clock-state';
import { getNonNegativeElapsedMs } from './live-minutes';

// What time does to a clock nobody has read again: a phone keeps one for a start without signal
// (decision record 0010, the amendment "the clock a phone keeps").

/**
 * A session open longer than this is unusually long: live capture asks for its
 * recovery, and a time correction refuses open time over midnight beyond it.
 * The database's segment transition holds the same 24 hours.
 */
export const UNUSUALLY_LONG_SESSION_MS = 24 * 60 * 60 * 1000;

/** The clock with the totals of the Berlin day `at` falls on: a new day starts them at zero. */
export function onDayOf(state: LiveClockState, at: Date): LiveClockState {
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

/** When the running shift was recorded to begin. An approved correction can show another start. */
export const recordedStart = (state: LiveClockState): string | null =>
  state.recoveryMeasuredFrom ?? state.clockInTime;

/**
 * A kept clock as it stands at `now`. On a later Berlin day its closed minutes are none of today's; the
 * running activity counts from midnight by `todayRunningSince`. A session the server would no longer go
 * on with needs its recovery here too. Until one of both happens it is `state` itself.
 */
export function keptClockAt(state: LiveClockState, now: Date): LiveClockState {
  const today = Date.parse(state.fetchedAt) < now.getTime() ? onDayOf(state, now) : state;
  const tooLong =
    state.isClockedIn &&
    !state.legacyOpen &&
    getNonNegativeElapsedMs(recordedStart(state), now.getTime()) > UNUSUALLY_LONG_SESSION_MS;
  return tooLong && state.recoveryReason === null ? { ...today, recoveryReason: 'unusually_long' } : today;
}
