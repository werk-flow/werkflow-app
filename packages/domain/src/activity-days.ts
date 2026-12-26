import {
  intervalAnchor,
  isMomentaryInterval,
  pairActivityIntervals,
  type RecordedInterval,
} from './activity-intervals';
import { entryBusinessDate, type RecordedTimeEntry, type RecordedEntryStatus } from './time-entries';

// A person's own history as days of activities, for the Verlauf. It lives beside
// the pairing so the work pack's first load carries only what „Meine Zeit“ renders.

/** One Berlin day of a person's history: its activities in time order. */
export type RecordedDay<Entry extends RecordedTimeEntry = RecordedTimeEntry> = {
  date: string;
  intervals: RecordedInterval<Entry>[];
};

/**
 * A person's history as days, newest first, each with its activities in time
 * order, momentary taps left out. A status keeps only the activities of that
 * status, so an approved start with a pending end reads as one pending
 * activity, never as two halves.
 */
export function activityDays<Entry extends RecordedTimeEntry>(
  entries: readonly Entry[],
  now = new Date(),
  status?: RecordedEntryStatus,
): RecordedDay<Entry>[] {
  const days = new Map<string, RecordedInterval<Entry>[]>();
  for (const interval of pairActivityIntervals(entries, now)) {
    if (isMomentaryInterval(interval) || (status && interval.status !== status)) continue;
    const date = entryBusinessDate(intervalAnchor(interval));
    const day = days.get(date);
    if (day) day.push(interval);
    else days.set(date, [interval]);
  }
  return [...days]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([date, intervals]) => ({ date, intervals }));
}
