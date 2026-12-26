import { jobActivityIntervals } from '@/lib/time-tracking/activity-intervals';
import { collectJobWorkSessions } from '@/lib/time-tracking/job-work-sessions';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import type { TimeSourceKind } from './billing-types';

// Approved time and travel as sources of a billing step
// (supabase/migrations/20271001190000_bill_approved_time_and_travel_per_billing_step.sql).
// A source is one person's approved time, or travel, on one job: the job time
// reader's closed and approved activities (`jobActivityIntervals`), summed
// and rounded once to thousandths of an hour. A pending, rejected, running or unclosed activity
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

/** The job card pairs the corrected entries. A running booking can have an end at each midnight. */
export function omittedTimeOfJobs(
  jobs: readonly { jobId: string; entries: readonly TimeEntry[] }[],
  openSegmentIds: ReadonlySet<string>,
): { withoutEnd: number; pending: number; jobId: string | null } | null {
  let withoutEnd = 0;
  let pending = 0;
  const affected = new Set<string>();
  for (const { jobId, entries } of jobs) {
    // Day slices share the recorded segment. A legacy booking has only its clock-in id.
    const open = new Set<string>();
    const waiting = new Set<string>();
    for (const { clockIn, clockOut, pendingState } of collectJobWorkSessions(entries, jobId)) {
      if (!SOURCE_KIND_OF[clockIn.activityKind ?? 'work']) continue;
      const running = [clockIn.canonicalSegmentId, clockOut?.canonicalSegmentId].find(
        (id) => id && openSegmentIds.has(id),
      );
      const booking = running ?? clockIn.canonicalSegmentId ?? clockIn.id;
      if (!clockOut || running) open.add(booking);
      else if (pendingState !== 'none') waiting.add(booking);
      else continue;
      affected.add(jobId);
    }
    withoutEnd += open.size;
    pending += waiting.difference(open).size;
  }
  if (!affected.size) return null;
  const [jobId = null] = affected;
  return { withoutEnd, pending, jobId: affected.size === 1 ? jobId : null };
}
