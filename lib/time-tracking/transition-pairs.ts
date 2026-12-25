import type { TimeEntry } from './types';

const MINUTE_MS = 60_000;

/**
 * Whether a clock-in goes on with the work a break end resumed, instead of starting new time: it
 * lies at the break end or less than a minute after it, also across midnight. The former clock wrote
 * it a millisecond after the break end. Any later clock-in leaves the work before it without an end.
 */
export function resumesAtBreakEnd(
  previous: Pick<TimeEntry, 'entryType' | 'timestamp'> | null | undefined,
  entry: Pick<TimeEntry, 'entryType' | 'timestamp'>,
): boolean {
  if (previous?.entryType !== 'break_end' || entry.entryType !== 'clock_in') return false;
  const distance = Date.parse(entry.timestamp) - Date.parse(previous.timestamp);
  return distance >= 0 && distance < MINUTE_MS;
}

/** Whether the break end at the index hands over to the clock-in after it (`resumesAtBreakEnd`). */
export function isBreakEndFollowedByClockIn(entries: readonly TimeEntry[], index: number): boolean {
  const next = entries[index + 1];
  return next !== undefined && resumesAtBreakEnd(entries[index], next);
}
