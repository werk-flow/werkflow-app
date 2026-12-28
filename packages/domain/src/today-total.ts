import type { LiveClockState } from './clock-state';
import { onDayOf } from './kept-clock';
import { getNonNegativeElapsedMs, todayRunningSince } from './live-minutes';

/**
 * Today's recorded time at `now` in milliseconds, breaks included: what `clock` holds of today, and
 * what has run since. A clock from an earlier day holds nothing of today but what still runs.
 */
export function todayTotalMs(clock: LiveClockState, now: Date): number {
  const { todayMinutes, isClockedIn, statusStartedAt } = onDayOf(clock, now);
  const since = isClockedIn ? todayRunningSince(statusStartedAt, now.getTime()) : null;
  return todayMinutes * 60_000 + getNonNegativeElapsedMs(since, now.getTime());
}
