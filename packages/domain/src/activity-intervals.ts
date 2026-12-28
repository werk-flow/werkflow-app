import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { isSameLocalDay } from './berlin';
import {
  entryBusinessDate,
  getEffectiveTimeEntries,
  goesOnAsBreak,
  isBreakEndFollowedByClockIn,
  sortTimeEntries,
  type RecordedTimeEntry,
  type RecordedEntryStatus,
} from './time-entries';

// Recorded time as activity intervals: each start paired with the next event
// that ends it on its Berlin day (a clock-out, a break start for work, a break
// end for a break, any event for time that goes on as a break), whatever job
// that event names. The job time reader, the work pack's „Meine Zeit“ and the
// Verlauf's days (activity-days.ts) read time through it, and the calendar's
// day hides what `isMomentary` names.

type ActivityKind = TimeActivitySelection['kind'];

type IntervalFacts = {
  id: string;
  userId: string;
  kind: ActivityKind;
  /** The job its start names; a break names none. */
  jobId: string | null;
  /** Pending while one of its events waits for a decision; rejected and pending deletions pair on their own. */
  status: RecordedEntryStatus;
};

/**
 * One activity of one person. `running`: today's start, still open.
 * `unclosed`: a start whose end is missing, on an earlier day or before
 * another start (`supersededBy`). `unopened`: an end without a start.
 */
export type RecordedInterval<Entry extends RecordedTimeEntry = RecordedTimeEntry> =
  | (IntervalFacts & { state: 'closed'; start: Entry; end: Entry })
  | (IntervalFacts & { state: 'running'; start: Entry; end: null })
  | (IntervalFacts & { state: 'unclosed'; start: Entry; end: null; supersededBy: Entry | null })
  | (IntervalFacts & { state: 'unopened'; start: null; end: Entry });

const ONE_MINUTE_MS = 60_000;

function intervalKind(start: RecordedTimeEntry): ActivityKind {
  return start.entryType === 'break_start' ? 'break' : (start.activityKind ?? 'work');
}

function facts(start: RecordedTimeEntry, endId: string, status: RecordedEntryStatus): IntervalFacts {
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
  status: RecordedEntryStatus,
  start: RecordedTimeEntry | null,
  end: RecordedTimeEntry | null,
): RecordedEntryStatus {
  if (status !== 'approved') return status;
  return start?.status === 'pending' || end?.status === 'pending' ? 'pending' : 'approved';
}

/** One person's entries of one status group, in time order, as intervals. */
function pairPersonEntries<Entry extends RecordedTimeEntry>(
  entries: readonly Entry[],
  status: RecordedEntryStatus,
  now: Date,
): RecordedInterval<Entry>[] {
  const intervals: RecordedInterval<Entry>[] = [];
  let open: Entry | null = null;
  // The group the totals count: approved and pending entries, as getEffectiveTimeEntries keeps them.
  // Rejected time and time whose deletion waits never run.
  const counted = status === 'approved';
  /** A counted start without its end: running while it is today's last, else superseded by the next start or the day. */
  const leaveOpen = (start: Entry, supersededBy: Entry | null, dayEnded = false) => {
    const base = { ...facts(start, 'open', pairStatus(status, start, null)), start, end: null };
    if (counted && !supersededBy && !dayEnded && isSameLocalDay(new Date(start.timestamp), now)) {
      intervals.push({ ...base, state: 'running' });
    } else {
      intervals.push({ ...base, state: 'unclosed', supersededBy });
    }
  };
  const close = (start: Entry, end: Entry) => {
    intervals.push({ ...facts(start, end.id, pairStatus(status, start, end)), state: 'closed', start, end });
  };

  for (const [index, entry] of entries.entries()) {
    if (open && entryBusinessDate(open) !== entryBusinessDate(entry)) {
      leaveOpen(open, null, true);
      open = null;
    }
    const onBreak = open?.entryType === 'break_start';
    const wentOnAsBreak = open !== null && goesOnAsBreak(open);
    switch (entry.entryType) {
      case 'clock_in':
        // Only an end event ends work or a break start, as the work sessions behind
        // the totals pair it: such a start before another start lacks its end.
        if (open && wentOnAsBreak) close(open, entry);
        else if (open) leaveOpen(open, entry);
        open = entry;
        break;
      case 'break_start':
        if (open && !onBreak) close(open, entry);
        else if (open) leaveOpen(open, entry);
        open = entry;
        break;
      case 'break_end':
        if (open && (onBreak || wentOnAsBreak)) close(open, entry);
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
export function intervalAnchor<Entry extends RecordedTimeEntry>(interval: RecordedInterval<Entry>): Entry {
  return interval.state === 'unopened' ? interval.end : interval.start;
}

/**
 * The entry a history row acts on: a correction in review, then a pending manual entry, then the anchor.
 * The web knows the correction by its request id and the phone by the request itself.
 */
export function intervalActionEntry<Entry extends RecordedTimeEntry & { isManual: boolean }>(
  interval: RecordedInterval<Entry>,
  inReview: (entry: Entry) => boolean,
): Entry {
  const edges = [interval.start, interval.end].filter((edge) => edge !== null);
  return (
    edges.find(inReview) ??
    edges.find((edge) => edge.status === 'pending' && edge.isManual) ??
    intervalAnchor(interval)
  );
}

/**
 * Each person's entries as activity intervals in time order. Approved and
 * pending entries pair together, as they count; rejected entries and pending
 * deletions each pair among themselves, so they never close counted time.
 */
export function pairActivityIntervals<Entry extends RecordedTimeEntry>(
  entries: readonly Entry[],
  now = new Date(),
): RecordedInterval<Entry>[] {
  const groups = new Map<string, { status: RecordedEntryStatus; entries: Entry[] }>();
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
export function intervalMinutes(interval: Extract<RecordedInterval, { state: 'closed' }>): number {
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

export function isMomentaryInterval(interval: RecordedInterval): boolean {
  return interval.state === 'closed' && isMomentary(interval.start.timestamp, interval.end.timestamp);
}
