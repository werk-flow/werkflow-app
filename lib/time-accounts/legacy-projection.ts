import { isBreakEndFollowedByClockIn } from '@/lib/time-tracking/transition-pairs';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { beginsSeparateTime } from './legacy-intervals';

export function hasUnclosedLegacySequence(entries: readonly TimeEntry[]): boolean {
  const approved = entries
    .filter(({ status }) => status === 'approved')
    .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
  let active = false;
  for (const [index, entry] of approved.entries()) {
    if (active && beginsSeparateTime(entry) && !isBreakEndFollowedByClockIn(approved, index - 1)) return true;
    active = entry.entryType !== 'clock_out';
  }
  return active;
}
