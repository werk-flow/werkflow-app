import { getEffectiveTimeEntries, isBreakEndFollowedByClockIn } from '@werkflow/domain/time-entries';
import {
  isMomentaryInterval,
  pairActivityIntervals,
  type RecordedInterval,
} from '@werkflow/domain/activity-intervals';
import type { TimeEntry } from './types';

// One job's time among a person's activities. The pairing itself is `@werkflow/domain/activity-intervals`.

export { intervalAnchor, isMomentary } from '@werkflow/domain/activity-intervals';
export type ActivityInterval = RecordedInterval<TimeEntry>;

/** Counted time of the job: no break, no rejected time, no time whose deletion waits. */
function isCountedJobTime(interval: ActivityInterval, jobId: string): boolean {
  return (
    interval.kind !== 'break' &&
    interval.jobId === jobId &&
    interval.status !== 'rejected' &&
    interval.status !== 'pending_delete'
  );
}

/**
 * One job's entries in one person's day: each start of the job with the event
 * that ends it, whatever job that event names; the end of a break that
 * interrupts the job's time; and the start that left the job's time without
 * an end. A clock-out or break start that names no job (as the legacy clock
 * wrote them) still ends the job's time, and a clock-out during the break
 * still ends its day.
 */
export function jobIntervalEntries(dayEntries: readonly TimeEntry[], jobId: string, now: Date): TimeEntry[] {
  // A break's end that resumes the job also starts its next stretch: keep it once.
  const entries = new Map<string, TimeEntry>();
  let jobTimeEndId: string | null = null;
  for (const interval of pairActivityIntervals(dayEntries, now)) {
    if (isCountedJobTime(interval, jobId)) {
      jobTimeEndId = null;
      // A break end whose time ends at once starts no work for the job it names.
      const { start } = interval;
      if (start?.entryType === 'break_end' && isEmptyInterval(interval) && !entries.has(start.id)) continue;
      // The start that superseded the job's open time keeps it unclosed when the job's entries pair again.
      const supersededBy = interval.state === 'unclosed' ? interval.supersededBy : null;
      for (const entry of [interval.start, interval.end, supersededBy])
        if (entry) entries.set(entry.id, entry);
      jobTimeEndId = interval.end?.id ?? null;
    } else if (interval.kind === 'break' && interval.start?.id === jobTimeEndId && interval.end) {
      entries.set(interval.end.id, interval.end);
    }
  }
  // A kept break end that hands over to a clock-in keeps that clock-in too, so
  // pairing the job's entries again starts no work at the break end.
  const counted = getEffectiveTimeEntries([...dayEntries], { referenceDate: now });
  for (const [index, entry] of counted.entries()) {
    const next = counted[index + 1];
    if (
      next &&
      next.userId === entry.userId &&
      entries.has(entry.id) &&
      isBreakEndFollowedByClockIn(counted, index)
    ) {
      entries.set(next.id, next);
    }
  }
  return [...entries.values()];
}

/** Whether an interval has no length: a correction can move a start onto its end. */
const isEmptyInterval = (interval: ActivityInterval): boolean =>
  interval.state === 'closed' && Date.parse(interval.start.timestamp) === Date.parse(interval.end.timestamp);

/**
 * The job's time before a break that no work followed: it ends with that break, and a clock-out ends
 * the break, so the job's time ends where the day does (`recordedVisitWindow`). Null for other time.
 * The next interval in time order may be another one: time whose deletion waits lies among them.
 */
function lastBreakOf(
  work: ActivityInterval,
  intervals: readonly ActivityInterval[],
): ActivityInterval | null {
  if (work.state !== 'closed') return null;
  const pause = intervals.find(({ kind, start }) => kind === 'break' && start?.id === work.end.id);
  if (!pause || isEmptyInterval(pause)) return null;
  return pause.end === null || pause.end.entryType === 'clock_out' ? pause : null;
}

/**
 * One job's time in one person's day as start and end pairs, the form a recorded segment of the job
 * has: each counted time of the job with the instant that ends it. An end that another activity sets
 * is the job's own here, so nothing of another job is among them; a break is there only as the end
 * of the day (`lastBreakOf`). Time without its end keeps its start alone; the start that superseded
 * it names no job. An end that only the midnight of running time sets keeps the id of that live
 * segment, one of `runningIds`, so a reader that leaves out running time leaves the pair out.
 */
export function jobTimePairs(
  dayEntries: readonly TimeEntry[],
  jobId: string,
  now: Date,
  runningIds: ReadonlySet<string>,
): TimeEntry[] {
  const intervals = pairActivityIntervals(dayEntries, now);
  return intervals.flatMap((interval) => {
    if (!isCountedJobTime(interval, jobId) || isEmptyInterval(interval)) return [];
    const { status } = interval;
    if (interval.state === 'unopened') return [{ ...interval.end, status }];
    const start: TimeEntry = { ...interval.start, status, entryType: 'clock_in' };
    // A prefix, because a correction may name its facts `a` and `a:end`.
    const at = (role: string, timestamp: string): TimeEntry => ({
      ...start,
      id: `job-${role}:${start.id}`,
      isRunning: undefined,
      timestamp,
    });
    if (interval.state === 'closed') {
      const { end } = interval;
      const lastBreak = lastBreakOf(interval, intervals);
      if (lastBreak) {
        const pause: TimeEntry = { ...at('break', end.timestamp), entryType: 'break_start' };
        if (!lastBreak.end) return [start, pause];
        return [start, pause, { ...at('end', lastBreak.end.timestamp), entryType: 'clock_out' }];
      }
      const namesNoOther = end.jobId === jobId || (end.jobId === null && end.entryType === 'clock_out');
      const own = namesNoOther ? end : at('end', end.timestamp);
      const isCutOnly = end.entryType === 'clock_out' && runningIds.has(end.canonicalSegmentId ?? '');
      const { canonicalSegmentId } = isCutOnly ? end : own;
      return [start, { ...own, canonicalSegmentId, status, entryType: 'clock_out' }];
    }
    // A correction of running work keeps its segment id but loses the running marker.
    if (runningIds.has(start.canonicalSegmentId ?? '')) start.isRunning = true;
    const next = interval.state === 'unclosed' ? interval.supersededBy : null;
    if (!next || next.jobId === jobId) return [start];
    const marker = { ...at('superseded', next.timestamp), jobId: null };
    return [start, { ...marker, canonicalSegmentId: undefined, activitySelection: undefined }];
  });
}

/** One job's activities of one person, oldest first, without breaks and momentary taps. */
export function jobActivityIntervals(
  entries: readonly TimeEntry[],
  jobId: string,
  now = new Date(),
): ActivityInterval[] {
  return pairActivityIntervals(entries, now).filter(
    (interval) => isCountedJobTime(interval, jobId) && !isMomentaryInterval(interval),
  );
}
