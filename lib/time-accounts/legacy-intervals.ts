import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { TimeActivityInterval } from './types';

/** The interval's source: a correction's fact, a live segment, or an older entry of the employee record. */
function sourceIdOf(entry: TimeEntry, employeeRecordId: string): string {
  if (entry.id.startsWith('correction:')) return entry.id;
  return entry.canonicalSegmentId
    ? `segment:${entry.canonicalSegmentId}`
    : `legacy:${employeeRecordId}:${entry.id}`;
}

/**
 * Whether the entry begins corrected or live time of its own. As in the week, such a clock-in never
 * ends what was open before it: an older start without its end stays without one, and an older break
 * end that hands over to it starts no work.
 */
export function beginsSeparateTime(entry: TimeEntry): boolean {
  return (
    entry.entryType === 'clock_in' &&
    (entry.canonicalSegmentId !== undefined || entry.id.startsWith('correction:'))
  );
}

/**
 * Rebuild effective intervals, including the context preserved by audited corrections. A live
 * segment that runs over midnight has an entry per day; its pieces are one interval again.
 */
export function buildLegacyIntervals(entries: TimeEntry[], employeeRecordId: string): TimeActivityInterval[] {
  const intervals: TimeActivityInterval[] = [];
  let active: Omit<TimeActivityInterval, 'endedAt'> | null = null;
  for (const entry of [...entries].sort(compareTimeEntries)) {
    if (entry.status !== 'approved') continue;
    if (beginsSeparateTime(entry)) active = null;
    if (active && Date.parse(entry.timestamp) > Date.parse(active.startedAt)) {
      const previous = intervals.at(-1);
      if (previous?.sourceId === active.sourceId && previous.endedAt === active.startedAt)
        previous.endedAt = entry.timestamp;
      else intervals.push({ ...active, endedAt: entry.timestamp });
    }
    if (entry.entryType === 'clock_out') {
      active = null;
      continue;
    }
    const activity = entry.activitySelection;
    active = {
      sourceId: sourceIdOf(entry, employeeRecordId),
      startedAt: entry.timestamp,
      activityKind: entry.entryType === 'break_start' ? 'break' : (entry.activityKind ?? 'work'),
      allocationKind: activity?.allocationKind ?? (entry.jobId ? 'job' : 'unallocated'),
      jobId: entry.jobId ?? undefined,
      ...(activity?.kind === 'travel'
        ? { travelRoute: activity.travelRoute, travelRole: activity.travelRole }
        : {}),
      ...(activity?.kind === 'standby' ? { standbyContext: activity.standbyContext } : {}),
    };
  }
  return intervals;
}
