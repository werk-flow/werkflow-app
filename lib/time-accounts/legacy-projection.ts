import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { approvedInOrder, timeStartedAt } from './legacy-intervals';

type Period = { startInstant: string; endInstant: string };

/**
 * Whether time that starts in the period lacks its end: a missing clock-out, or a start that a
 * missing or removed entry left behind (`timeStartedAt`). An evening before the period counts there.
 */
export function hasUnclosedLegacySequence(
  entries: readonly TimeEntry[],
  { startInstant, endInstant }: Period,
): boolean {
  return approvedInOrder(entries).some((entry, index, approved) => {
    const at = Date.parse(entry.timestamp);
    if (at < Date.parse(startInstant) || at >= Date.parse(endInstant)) return false;
    return timeStartedAt(approved, index) === 'open';
  });
}

/** Whether a clock-out ends nothing: no time of its Berlin day runs into it. A second one at the same instant is no gap. */
function lacksItsStart(end: TimeEntry, previous: TimeEntry | undefined): boolean {
  if (end.entryType !== 'clock_out') return false;
  if (!previous || entryBusinessDate(previous) !== entryBusinessDate(end)) return true;
  return previous.entryType === 'clock_out' && Date.parse(previous.timestamp) !== Date.parse(end.timestamp);
}

/** Whether a clock-out on a day of the period has no start on that day; one at the last midnight closes the last day. */
export function hasClockOutWithoutStart(
  entries: readonly TimeEntry[],
  { startInstant, endInstant }: Period,
): boolean {
  return approvedInOrder(entries).some((entry, index, approved) => {
    const at = Date.parse(entry.timestamp);
    if (at <= Date.parse(startInstant) || at > Date.parse(endInstant)) return false;
    return lacksItsStart(entry, approved[index - 1]);
  });
}
