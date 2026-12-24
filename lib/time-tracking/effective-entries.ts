import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeEntry } from './types';
import { isSameLocalDay } from '@werkflow/domain/berlin';

type EffectiveEntryOptions = {
  referenceDate?: Date;
  sameLocalDayOnly?: boolean;
};

/** Whether the entry counts as time: neither a rejected one nor one whose deletion waits for approval. */
export function countsAsTime({ status }: Pick<TimeEntry, 'status'>): boolean {
  return status !== 'rejected' && status !== 'pending_delete';
}

/** Time entries in their canonical order (compareTimeEntries), as a new array. */
export function sortTimeEntries(entries: TimeEntry[]): TimeEntry[] {
  return [...entries].sort(compareTimeEntries);
}

export function getEffectiveTimeEntries(entries: TimeEntry[], options?: EffectiveEntryOptions): TimeEntry[] {
  const referenceDate = options?.referenceDate ?? new Date();

  return sortTimeEntries(
    entries.filter((entry) => {
      if (!countsAsTime(entry)) {
        return false;
      }

      const entryDate = new Date(entry.timestamp);
      if (entryDate.getTime() > referenceDate.getTime()) {
        return false;
      }

      if (options?.sameLocalDayOnly && !isSameLocalDay(entryDate, referenceDate)) {
        return false;
      }

      return true;
    }),
  );
}
