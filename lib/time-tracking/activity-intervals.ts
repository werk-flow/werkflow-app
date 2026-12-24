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
