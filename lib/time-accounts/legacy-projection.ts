import type { TimeEntry } from '@/lib/time-tracking/types';
import { approvedInOrder, timeStartedAt } from './legacy-intervals';

export function hasUnclosedLegacySequence(entries: readonly TimeEntry[]): boolean {
  const approved = approvedInOrder(entries);
  return approved.some((_, index) => timeStartedAt(approved, index) === 'open');
}
