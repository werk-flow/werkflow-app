import { jobActivityIntervals } from '@/lib/time-tracking/activity-intervals';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import type { TimeSourceKind } from './billing-types';

// Approved time and travel as sources of a billing step
// (supabase/migrations/20271001160000_bill_approved_time_and_travel_per_billing_step.sql).
// A source is one person's approved time, or travel, on one job: the job time
// reader's activities (`jobActivityIntervals`, as the job's time card shows
// them) that are closed and approved, summed and then rounded once to
// thousandths of an hour. A pending, rejected, running or unclosed activity
// bills nothing until it is approved and closed, and neither does a day's
// slice of a recorded activity that is still open: its end at midnight is
// display only.

/** Work and call-out bill as time, travel as travel; standby, internal activity and breaks bill nothing. */
const SOURCE_KIND_OF: Partial<Record<TimeSegmentKind, TimeSourceKind>> = {
  work: 'time',
  callout: 'time',
  travel: 'travel',
};

/** One person's approved time or travel on one job, in thousandths of an hour. */
export type ApprovedTime = { kind: TimeSourceKind; jobId: string; userId: string; thousandths: number };

/** A time source's id: its job and person, as save_billing_step takes it. */
export function timeSourceId(jobId: string, userId: string): string {
  return `${jobId}:${userId}`;
}

/**
 * Each person's approved time and travel on the job, from its corrected
 * entries (`getTimeEntriesForJob`), without the slices of the recorded
 * segments in `openSegmentIds`.
 */
export function approvedTimeOfJob(
  jobId: string,
  entries: readonly TimeEntry[],
  now: Date,
  openSegmentIds: ReadonlySet<string> = new Set(),
): ApprovedTime[] {
  const sums = new Map<string, { kind: TimeSourceKind; userId: string; milliseconds: number }>();
  for (const interval of jobActivityIntervals(entries, jobId, now)) {
    const kind = SOURCE_KIND_OF[interval.kind];
    if (!kind || interval.state !== 'closed' || interval.status !== 'approved') continue;
    if ([interval.start, interval.end].some((entry) => openSegmentIds.has(entry.canonicalSegmentId ?? '')))
      continue;
    const key = `${kind}:${interval.userId}`;
    const milliseconds = Date.parse(interval.end.timestamp) - Date.parse(interval.start.timestamp);
    const sum = sums.get(key);
    if (sum) sum.milliseconds += milliseconds;
    else sums.set(key, { kind, userId: interval.userId, milliseconds });
  }
  // An hour is 3 600 000 ms, so a thousandth of an hour is 3 600 ms.
  return [...sums.values()].map(({ kind, userId, milliseconds }) => ({
    kind,
    jobId,
    userId,
    thousandths: Math.round(milliseconds / 3600),
  }));
}
