import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import { goesOnAsBreak, resumesAtBreakEnd } from '@werkflow/domain/time-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { breakEndAfterClockIn } from '@/lib/time-tracking/work-sessions';
import type { TimeActivityInterval } from './types';

/** A clock entry from before live capture, neither a correction's fact nor a live segment's entry. */
const isOlderEntry = (entry: TimeEntry): boolean =>
  !entry.canonicalSegmentId && !entry.id.startsWith('correction:');

/** The interval's source: a correction's fact, a live segment, or an older entry of the employee record. */
function sourceIdOf(entry: TimeEntry, employeeRecordId: string): string {
  if (isOlderEntry(entry)) return `legacy:${employeeRecordId}:${entry.id}`;
  return entry.id.startsWith('correction:') ? entry.id : `segment:${entry.canonicalSegmentId}`;
}

const activityKindOf = (entry: TimeEntry) =>
  entry.entryType === 'break_start' ? 'break' : (entry.activityKind ?? 'work');

export const approvedInOrder = (entries: readonly TimeEntry[]): TimeEntry[] =>
  entries.filter(({ status }) => status === 'approved').sort(compareTimeEntries);

/** Whether the next entry ends the time an entry starts, as the week pairs them: on its Berlin day only. */
function isEndedBy(entry: TimeEntry, next: TimeEntry): boolean {
  if (entryBusinessDate(entry) !== entryBusinessDate(next)) return false;
  if (next.entryType === 'clock_out' || goesOnAsBreak(entry)) return true;
  return next.entryType === (entry.entryType === 'break_start' ? 'break_end' : 'break_start');
}

/**
 * `ended` means the next entry ends the time. An interrupted break carries its own later end.
 * `open` means its end is missing and it counts nothing. `none` starts no time of its own.
 * Entries pair as in the week: a break start or clock-out ends work, a break end or clock-out ends a
 * break, and time that goes on as a break also ends at the next start of its day. So hours never go
 * unnoticed when an end or a break start is missing, waits, was refused or was removed by a correction.
 */
export function timeStartedAt(
  approved: readonly TimeEntry[],
  index: number,
): 'ended' | 'open' | 'none' | { breakEnd: TimeEntry } {
  const [entry, next] = [approved[index], approved[index + 1]];
  if (!entry || entry.entryType === 'clock_out') return 'none';
  if (!next) return 'open';
  if (isEndedBy(entry, next)) return 'ended';
  if (entry.entryType === 'break_start' && next.entryType === 'clock_in') {
    const breakEnd = breakEndAfterClockIn(approved, entry, index + 1);
    return breakEnd ? { breakEnd } : 'open';
  }
  if (resumesAtBreakEnd(entry, next)) return 'none';
  return Date.parse(entry.timestamp) === Date.parse(next.timestamp) ? 'none' : 'open';
}

/**
 * Rebuild effective intervals, including the context preserved by audited corrections. A live
 * segment that runs over midnight has an entry per day; its pieces are one interval again.
 */
export function buildLegacyIntervals(
  entries: readonly TimeEntry[],
  employeeRecordId: string,
): TimeActivityInterval[] {
  const intervals: TimeActivityInterval[] = [];
  const approved = approvedInOrder(entries);
  for (const [index, entry] of approved.entries()) {
    const time = timeStartedAt(approved, index);
    if (time === 'open' || time === 'none') continue;
    const endedAt = time === 'ended' ? approved[index + 1]?.timestamp : time.breakEnd.timestamp;
    if (!endedAt || Date.parse(endedAt) <= Date.parse(entry.timestamp)) continue;
    const sourceId = sourceIdOf(entry, employeeRecordId);
    const previous = intervals.at(-1);
    if (previous?.sourceId === sourceId && previous.endedAt === entry.timestamp) {
      previous.endedAt = endedAt;
      continue;
    }
    const activity = entry.activitySelection;
    intervals.push({
      sourceId,
      startedAt: entry.timestamp,
      endedAt,
      activityKind: activityKindOf(entry),
      allocationKind: activity?.allocationKind ?? (entry.jobId ? 'job' : 'unallocated'),
      jobId: entry.jobId ?? undefined,
      ...(activity?.kind === 'travel'
        ? { travelRoute: activity.travelRoute, travelRole: activity.travelRole }
        : {}),
      ...(activity?.kind === 'standby' ? { standbyContext: activity.standbyContext } : {}),
    });
  }
  return intervals;
}
