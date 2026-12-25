import type { TimeEntry } from '@/lib/time-tracking/types';
import { approvedInOrder, timeStartedAt } from './legacy-intervals';

/**
 * Whether the end of some time before `endInstant` is missing. Work that goes on after a break at
 * that instant starts there, so its end is the next period's.
 */
export function hasUnclosedLegacySequence(entries: readonly TimeEntry[], endInstant: string): boolean {
  const approved = approvedInOrder(entries);
  return approved.some(
    (entry, index) =>
      Date.parse(entry.timestamp) < Date.parse(endInstant) && timeStartedAt(approved, index) === 'open',
  );
}
