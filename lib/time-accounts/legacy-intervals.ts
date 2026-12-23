import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import { isBreakEndFollowedByClockIn } from '@/lib/time-tracking/transition-pairs';
import type { TimeEntry } from '@/lib/time-tracking/types';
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

/**
 * What becomes of the time an entry starts. The next entry ends it, or it is `open`: its end is
 * missing, and it counts nothing. `none`: the entry starts no time. Two older entries always pair.
 * Where corrected or live time takes part, a clock-in pairs as in the week: it ends no work, only
 * time that runs on as a break within its day. An older break end only hands over to it. A corrected
 * or live one starts work of its own, so hours whose end a correction removed never go unnoticed.
 */
export function timeStartedAt(approved: TimeEntry[], index: number): 'ended' | 'open' | 'none' {
  const [entry, next] = [approved[index], approved[index + 1]];
  if (!entry || entry.entryType === 'clock_out') return 'none';
  if (!next) return 'open';
  if (next.entryType !== 'clock_in' || (isOlderEntry(entry) && isOlderEntry(next))) return 'ended';
  if (activityKindOf(entry) === 'break' && entryBusinessDate(entry) === entryBusinessDate(next))
    return 'ended';
  const losesNoTime =
    Date.parse(entry.timestamp) === Date.parse(next.timestamp) ||
    (isOlderEntry(entry) && isBreakEndFollowedByClockIn(approved, index));
  return losesNoTime ? 'none' : 'open';
}

/**
 * Rebuild effective intervals, including the context preserved by audited corrections. A live
 * segment that runs over midnight has an entry per day; its pieces are one interval again.
 */
export function buildLegacyIntervals(entries: TimeEntry[], employeeRecordId: string): TimeActivityInterval[] {
  const intervals: TimeActivityInterval[] = [];
  const approved = approvedInOrder(entries);
  for (const [index, entry] of approved.entries()) {
    const endedAt = approved[index + 1]?.timestamp;
    if (!endedAt || timeStartedAt(approved, index) !== 'ended') continue;
    if (Date.parse(endedAt) <= Date.parse(entry.timestamp)) continue;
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
