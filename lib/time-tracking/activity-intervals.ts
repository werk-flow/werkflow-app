import { isSameLocalDay } from '@werkflow/domain/berlin';
import { getEffectiveTimeEntries, sortTimeEntries } from './effective-entries';
import { isBreakEndFollowedByClockIn } from './transition-pairs';
import { entryBusinessDate } from './closed-period-dates';
import type { TimeEntry, TimeEntryStatus, TimeSegmentKind } from './types';

// Recorded time as activity intervals: each start paired with the next event
// that ends it on its Berlin day (a clock-out, a break start for work, a break
// end for a break), whatever job that event names. The job time
// reader, the work pack's „Meine Zeit“ and the Verlauf's days (activity-days.ts)
// read time through it, and the calendar's day hides what `isMomentary` names.

type IntervalFacts = {
  id: string;
  userId: string;
  kind: TimeSegmentKind;
  /** The job its start names; a break names none. */
  jobId: string | null;
  /** Pending while one of its events waits for a decision; rejected and pending deletions pair on their own. */
  status: TimeEntryStatus;
};

/**
 * One activity of one person. `running`: today's start, still open.
 * `unclosed`: a start whose end is missing, on an earlier day or before
 * another start (`supersededBy`). `unopened`: an end without a start.
 */
export type ActivityInterval =
  | (IntervalFacts & { state: 'closed'; start: TimeEntry; end: TimeEntry })
  | (IntervalFacts & { state: 'running'; start: TimeEntry; end: null })
  | (IntervalFacts & { state: 'unclosed'; start: TimeEntry; end: null; supersededBy: TimeEntry | null })
  | (IntervalFacts & { state: 'unopened'; start: null; end: TimeEntry });

const ONE_MINUTE_MS = 60_000;

function intervalKind(start: TimeEntry): TimeSegmentKind {
  return start.entryType === 'break_start' ? 'break' : (start.activityKind ?? 'work');
}

function facts(start: TimeEntry, endId: string, status: TimeEntryStatus): IntervalFacts {
  const kind = intervalKind(start);
  return {
    id: `${start.id}:${endId}`,
    userId: start.userId,
    kind,
    jobId: kind === 'break' ? null : start.jobId,
    status,
  };
}

/** Counted time is pending while either event waits; a rejected or pending deletion keeps its own status. */
function pairStatus(
  status: TimeEntryStatus,
  start: TimeEntry | null,
  end: TimeEntry | null,
): TimeEntryStatus {
  if (status !== 'approved') return status;
  return start?.status === 'pending' || end?.status === 'pending' ? 'pending' : 'approved';
}

/** One person's entries of one status group, in time order, as intervals. */
function pairPersonEntries(entries: TimeEntry[], status: TimeEntryStatus, now: Date): ActivityInterval[] {
  const intervals: ActivityInterval[] = [];
  let open: TimeEntry | null = null;
  // The group the totals count: approved and pending entries, as getEffectiveTimeEntries keeps them.
  // Rejected time and time whose deletion waits never run.
  const counted = status === 'approved';
  /** A counted start without its end: running while it is today's last, else superseded by the next start or the day. */
  const leaveOpen = (start: TimeEntry, supersededBy: TimeEntry | null, dayEnded = false) => {
    const base = { ...facts(start, 'open', pairStatus(status, start, null)), start, end: null };
    if (counted && !supersededBy && !dayEnded && isSameLocalDay(new Date(start.timestamp), now)) {
      intervals.push({ ...base, state: 'running' });
    } else {
      intervals.push({ ...base, state: 'unclosed', supersededBy });
    }
  };
  const close = (start: TimeEntry, end: TimeEntry) => {
    intervals.push({ ...facts(start, end.id, pairStatus(status, start, end)), state: 'closed', start, end });
  };

  for (const [index, entry] of entries.entries()) {
    if (open && entryBusinessDate(open) !== entryBusinessDate(entry)) {
      leaveOpen(open, null, true);
      open = null;
    }
    const onBreak = open?.entryType === 'break_start';
    switch (entry.entryType) {
      case 'clock_in':
        // Only an end event ends time, as the work sessions behind the totals
        // pair it: a start before another start lacks its end.
        if (open) leaveOpen(open, entry);
        open = entry;
        break;
      case 'break_start':
        if (open && !onBreak) close(open, entry);
        else if (open) leaveOpen(open, entry);
        open = entry;
        break;
      case 'break_end':
        if (open && onBreak) close(open, entry);
        else if (open) leaveOpen(open, entry);
        // A break end that a clock-in follows hands over to that clock-in.
        open = isBreakEndFollowedByClockIn(entries, index) ? null : entry;
        break;
      case 'clock_out':
        if (open) close(open, entry);
        else {
          intervals.push({
            id: `none:${entry.id}`,
            userId: entry.userId,
            kind: entry.activityKind ?? 'work',
            jobId: entry.jobId,
            status: pairStatus(status, null, entry),
            state: 'unopened',
            start: null,
            end: entry,
          });
        }
        open = null;
        break;
    }
  }
  if (open) leaveOpen(open, null);
  return intervals;
}

/** The instant an interval starts at, or its end when the start is missing. */
export function intervalAnchor(interval: ActivityInterval): TimeEntry {
  return interval.start ?? interval.end;
}

/**
 * Each person's entries as activity intervals in time order. Approved and
 * pending entries pair together, as they count; rejected entries and pending
 * deletions each pair among themselves, so they never close counted time.
 */
export function pairActivityIntervals(entries: readonly TimeEntry[], now = new Date()): ActivityInterval[] {
  const groups = new Map<string, { status: TimeEntryStatus; entries: TimeEntry[] }>();
  for (const entry of entries) {
    const status =
      entry.status === 'rejected' || entry.status === 'pending_delete' ? entry.status : 'approved';
    const key = `${entry.userId}:${status}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { status, entries: [entry] });
  }
  return [...groups.values()]
    .flatMap(({ status, entries: groupEntries }) =>
      pairPersonEntries(
        status === 'approved'
          ? getEffectiveTimeEntries(groupEntries, { referenceDate: now })
          : sortTimeEntries(groupEntries),
        status,
        now,
      ),
    )
    .sort(
      (left, right) =>
        Date.parse(intervalAnchor(left).timestamp) - Date.parse(intervalAnchor(right).timestamp) ||
        left.id.localeCompare(right.id),
    );
}

/** The minutes of a closed interval; the views say „läuft“, „Ende fehlt“ or „Beginn fehlt“ for the others. */
export function intervalMinutes(interval: Extract<ActivityInterval, { state: 'closed' }>): number {
  return (Date.parse(interval.end.timestamp) - Date.parse(interval.start.timestamp)) / ONE_MINUTE_MS;
}

/**
 * A closed span shorter than a minute: an activity tapped through, which a view
 * in minutes would show as „08:15–08:15“. Views hide it; the day totals and the
 * time account still count it.
 */
export function isMomentary(start: string, end: string | null): boolean {
  return end !== null && Date.parse(end) - Date.parse(start) < ONE_MINUTE_MS;
}

export function isMomentaryInterval(interval: ActivityInterval): boolean {
  return interval.state === 'closed' && isMomentary(interval.start.timestamp, interval.end.timestamp);
}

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
