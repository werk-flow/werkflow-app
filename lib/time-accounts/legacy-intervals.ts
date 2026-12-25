import type { RecordedEntry } from '@/lib/time-corrections/corrected-sessions';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import { resumesAtBreakEnd } from '@/lib/time-tracking/transition-pairs';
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

export const approvedInOrder = (entries: readonly RecordedEntry[]): RecordedEntry[] =>
  entries.filter(({ status }) => status === 'approved').sort(compareTimeEntries);

/** A clock-in or break end that carries the activity "break" goes on as a break without a break start. */
const goesOnAsBreak = (entry: TimeEntry): boolean =>
  entry.activityKind === 'break' && (entry.entryType === 'clock_in' || entry.entryType === 'break_end');

const isOnOneDay = (entry: TimeEntry, next: TimeEntry): boolean =>
  entryBusinessDate(entry) === entryBusinessDate(next);

/** Whether the next entry ends the time an entry starts, as the week pairs them. */
function isEndedBy(entry: TimeEntry, next: TimeEntry): boolean {
  if (next.entryType === 'clock_out') return true;
  if (entry.entryType === 'break_start') return next.entryType === 'break_end';
  if (!goesOnAsBreak(entry)) return next.entryType === 'break_start';
  return next.entryType !== 'clock_in' || isOnOneDay(entry, next);
}

/**
 * What becomes of the time an entry starts. The next entry ends it, or it is `open`: its end is
 * missing, and it counts nothing. `none`: the entry starts no time, or a clock-in goes on with it.
 * Entries pair as in the week, but also over midnight, where the week counts no older time
 * (werk-flow/werkflow-planning#1212): a break start or clock-out ends work, a break end or clock-out
 * ends a break, and time that goes on as a break also ends at the next start of its day. One the
 * clock wrote to end older time (`isHandOver`) pairs on its day only. So hours never go unnoticed
 * when an end or a break start is missing, waits, was refused or was removed by a correction.
 */
export function timeStartedAt(approved: readonly RecordedEntry[], index: number): 'ended' | 'open' | 'none' {
  const [entry, next] = [approved[index], approved[index + 1]];
  if (!entry || entry.entryType === 'clock_out') return 'none';
  if (!next) return 'open';
  if (resumesAtBreakEnd(entry, next)) return 'none';
  const hasHandOver = entry.isHandOver || next.isHandOver;
  if (isEndedBy(entry, next) && (!hasHandOver || isOnOneDay(entry, next))) return 'ended';
  return Date.parse(entry.timestamp) === Date.parse(next.timestamp) ? 'none' : 'open';
}

/**
 * Rebuild effective intervals, including the context preserved by audited corrections. A live
 * segment that runs over midnight has an entry per day; its pieces are one interval again.
 */
export function buildLegacyIntervals(
  entries: readonly RecordedEntry[],
  employeeRecordId: string,
): TimeActivityInterval[] {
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
