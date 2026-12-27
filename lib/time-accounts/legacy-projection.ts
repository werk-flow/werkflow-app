import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { approvedInOrder, timeStartedAt } from './legacy-intervals';

/** A second clock-out at the same instant is no gap. */
function lacksItsStart(end: TimeEntry, previous: TimeEntry | undefined): boolean {
  if (!previous || entryBusinessDate(previous) !== entryBusinessDate(end)) return true;
  return previous.entryType === 'clock_out' && Date.parse(previous.timestamp) !== Date.parse(end.timestamp);
}

/** A midnight end belongs to the day it closes. It never opens time in the next period. */
export function legacyBookingGaps(
  entries: readonly TimeEntry[],
  { startInstant, endInstant }: { startInstant: string; endInstant: string },
): { missingStart: boolean; missingEnd: boolean } {
  const approved = approvedInOrder(entries);
  const start = Date.parse(startInstant);
  const end = Date.parse(endInstant);
  const missingEnd = approved.some((entry, index) => {
    const at = Date.parse(entry.timestamp);
    if (at < start || at >= end) return false;
    if (at === start && entryBusinessDate(entry) < formatBerlinLocalDate(startInstant)) return false;
    return timeStartedAt(approved, index) === 'open';
  });
  const missingStart = approved.some((entry, index) => {
    if (entry.entryType !== 'clock_out') return false;
    const at = Date.parse(entry.timestamp);
    return at > start && at <= end && lacksItsStart(entry, approved[index - 1]);
  });
  return { missingStart, missingEnd };
}
