import type { TimeEntry } from '@/lib/time-tracking/types';

export function hasUnclosedLegacySequence(entries: readonly TimeEntry[]): boolean {
  let active = false;
  for (const entry of [...entries].sort(
    (left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp),
  )) {
    if (entry.status !== 'approved') continue;
    if (['clock_in', 'break_start', 'break_end'].includes(entry.entryType)) {
      active = true;
    }
    if (entry.entryType === 'clock_out') active = false;
  }
  return active;
}
