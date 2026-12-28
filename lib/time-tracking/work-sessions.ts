import type { BreakSession, TimeEntry, WorkSession } from './types';
import { formatBerlinLocalDate, isSameLocalDay } from '@werkflow/domain/berlin';
import { entryBusinessDate } from './closed-period-dates';
import {
  getEffectiveTimeEntries,
  goesOnAsBreak,
  isBreakEndFollowedByClockIn,
} from '@werkflow/domain/time-entries';

// Work and break sessions paired from a person's entries, for the calendar,
// the clock and the week totals; validation.ts checks new entries against them.

/** Whether the instant falls on today's Berlin day; the server runs in UTC. */
export function isToday(date: Date): boolean {
  return isSameLocalDay(date, new Date());
}

/**
 * Helper to determine the pending state of a session
 */
function determinePendingState(
  clockIn: TimeEntry | null,
  clockOut: TimeEntry | null,
): 'none' | 'partial' | 'full' {
  const clockInPending = clockIn?.status === 'pending';
  const clockOutPending = clockOut?.status === 'pending';

  if (!clockIn && !clockOut) return 'none';
  if (!clockIn) return clockOutPending ? 'full' : 'none';
  if (!clockOut) return clockInPending ? 'full' : 'none';

  if (clockInPending && clockOutPending) return 'full';
  if (clockInPending || clockOutPending) return 'partial';
  return 'none';
}

/**
 * The instant a read of a window has to reach: a window that ends on a Berlin
 * day's last instant also holds the events at the next midnight that close
 * that day (`entryBusinessDate`).
 */
export function windowReadEnd(toMs: number): number {
  const endsADay = formatBerlinLocalDate(new Date(toMs)) !== formatBerlinLocalDate(new Date(toMs + 1));
  return endsADay ? toMs + 1 : toMs;
}

/** Whether the entry ends the day before its own date: an end at midnight (`entryBusinessDate`). */
export function closesDayBefore(entry: Pick<TimeEntry, 'entryType' | 'timestamp'>): boolean {
  return entryBusinessDate(entry) !== formatBerlinLocalDate(entry.timestamp);
}

/**
 * Whether an entry belongs to a window, its ends included. An event that
 * closes a day at the next midnight (`entryBusinessDate`) counts at the
 * instant before it: it belongs to a window that ends with that day, never to
 * one that starts with the next.
 */
export function isInEntryWindow(
  entry: Pick<TimeEntry, 'entryType' | 'timestamp'>,
  window: { fromMs: number; toMs: number },
): boolean {
  const instant = Date.parse(entry.timestamp);
  const countedAt = closesDayBefore(entry) ? instant - 1 : instant;
  return countedAt >= window.fromMs && countedAt <= window.toMs;
}

/** Whether an end counts on the same Berlin day as the start it would close. */
function closesOnStartDay(start: TimeEntry, end: TimeEntry): boolean {
  return entryBusinessDate(start) === entryBusinessDate(end);
}

/** Whether the entry at `index` is break (`goesOnAsBreak`) up to the next entry of its day, as the Zeitkonto counts it. */
function runsOnAsBreak(entries: readonly TimeEntry[], index: number): boolean {
  const [entry, next] = [entries[index], entries[index + 1]];
  return (
    entry !== undefined &&
    next !== undefined &&
    goesOnAsBreak(entry) &&
    Date.parse(entry.timestamp) < Date.parse(next.timestamp) &&
    closesOnStartDay(entry, next)
  );
}

/** A work start that no end closes on its own day. */
function unpairedWorkStartSession(startEntry: TimeEntry): WorkSession {
  return {
    clockIn: startEntry,
    clockOut: null,
    durationMinutes: null,
    jobId: startEntry.jobId,
    startEntryType: startEntry.entryType === 'break_end' ? 'break_end' : 'clock_in',
    endEntryType: null,
    isOrphan: true,
    pendingState: determinePendingState(startEntry, null),
  };
}

/**
 * Calculate work sessions from a sorted list of entries
 * Sessions are formed by pairing clock_in with the next clock_out
 *
 * IMPORTANT: This now includes PENDING and PENDING_DELETE entries because they take
 * "immediate effect" in the new optimistic approval model. Each session tracks its pendingState.
 * pending_delete entries are shown with hatched styling in the calendar.
 *
 * Handles orphan entries:
 * - Unpaired clock_out (no preceding clock_in) → orphan
 * - Only today's running start stays open, or the last unpaired start without a running marker.
 *
 * Time that `runsOnAsBreak` is no work session; `calculateBreakSessions` counts it.
 */
export function calculateWorkSessions(entries: TimeEntry[]): WorkSession[] {
  const activeEntries = getEffectiveTimeEntries(entries);

  const sessions: WorkSession[] = [];
  let currentWorkStart: TimeEntry | null = null;
  let onBreak = false;

  // A manual shift may still have its end ahead. Prefer the start the clock says is running.
  let open: WorkSession | undefined;
  const pushUnpairedWorkStart = (start: TimeEntry) => {
    const session = unpairedWorkStartSession(start);
    sessions.push(session);
    if (isToday(new Date(start.timestamp)) && (start.isRunning || !open?.clockIn?.isRunning)) open = session;
  };

  for (let index = 0; index < activeEntries.length; index += 1) {
    const entry = activeEntries[index];
    if (!entry) continue;
    if (currentWorkStart && !closesOnStartDay(currentWorkStart, entry)) {
      sessions.push(unpairedWorkStartSession(currentWorkStart));
      currentWorkStart = null;
    }

    const endsBreak = onBreak;
    onBreak = runsOnAsBreak(activeEntries, index);
    if (onBreak) {
      if (currentWorkStart) pushUnpairedWorkStart(currentWorkStart);
      currentWorkStart = null;
      continue;
    }

    const startsWork =
      entry.entryType === 'clock_in' ||
      (entry.entryType === 'break_end' && !isBreakEndFollowedByClockIn(activeEntries, index));

    if (startsWork) {
      if (currentWorkStart) {
        pushUnpairedWorkStart(currentWorkStart);
      }
      currentWorkStart = entry;
    } else if (entry.entryType === 'clock_out' || entry.entryType === 'break_start') {
      // A start of another day was left unpaired above.
      if (currentWorkStart) {
        const startTime = new Date(currentWorkStart.timestamp).getTime();
        const endTime = new Date(entry.timestamp).getTime();
        const durationMinutes = (endTime - startTime) / 60000;

        sessions.push({
          clockIn: currentWorkStart,
          clockOut: entry,
          durationMinutes,
          jobId: currentWorkStart.jobId,
          startEntryType: currentWorkStart.entryType === 'break_end' ? 'break_end' : 'clock_in',
          endEntryType: entry.entryType === 'break_start' ? 'break_start' : 'clock_out',
          pendingState: determinePendingState(currentWorkStart, entry),
        });
        currentWorkStart = null;
      } else if (entry.entryType === 'clock_out' && !endsBreak) {
        sessions.push({
          clockIn: null,
          clockOut: entry,
          durationMinutes: null,
          jobId: entry.jobId,
          startEntryType: null,
          endEntryType: 'clock_out',
          isOrphan: true,
          pendingState: determinePendingState(null, entry),
        });
      }
    }
  }

  if (currentWorkStart) {
    pushUnpairedWorkStart(currentWorkStart);
  }

  if (open) open.isOrphan = false;
  return sessions;
}

// A manual shift can start inside a live break. A resume belongs to the next activity,
// while a break end at clock-out or at another break belongs to the break itself.
export function breakEndAfterClockIn(
  entries: readonly TimeEntry[],
  start: TimeEntry,
  clockInIndex: number,
): TimeEntry | null {
  if (!start.canonicalSegmentId) return null;
  for (let i = clockInIndex + 1; i < entries.length; i += 1) {
    const end = entries[i];
    if (!end || !closesOnStartDay(start, end)) break;
    if (end.entryType !== 'break_end') continue;
    if ((end.endedBreakSegmentId ?? end.canonicalSegmentId) === start.canonicalSegmentId) return end;
  }
  return null;
}

export function calculateBreakSessions(entries: TimeEntry[]): BreakSession[] {
  const activeEntries = getEffectiveTimeEntries(entries);

  const sessions: BreakSession[] = [];
  let currentBreakStart: TimeEntry | null = null;
  let onBreak = false;

  const pushBreak = (breakStart: TimeEntry, breakEnd: TimeEntry | null, isOpen = false) => {
    sessions.push({
      breakStart,
      breakEnd,
      durationMinutes: breakEnd
        ? (Date.parse(breakEnd.timestamp) - Date.parse(breakStart.timestamp)) / 60_000
        : null,
      isOpen,
      pendingState: determinePendingState(breakStart, breakEnd),
    });
  };

  for (const [index, entry] of activeEntries.entries()) {
    if (currentBreakStart && !closesOnStartDay(currentBreakStart, entry)) {
      pushBreak(currentBreakStart, null);
      currentBreakStart = null;
    } else if (currentBreakStart && entry.entryType === 'clock_in' && !onBreak) {
      pushBreak(currentBreakStart, breakEndAfterClockIn(activeEntries, currentBreakStart, index));
      currentBreakStart = null;
    }

    const ranOn = onBreak;
    onBreak = runsOnAsBreak(activeEntries, index);
    if (onBreak) {
      currentBreakStart ??= entry;
      continue;
    }

    if (currentBreakStart && (ranOn || entry.entryType === 'break_end' || entry.entryType === 'clock_out')) {
      pushBreak(currentBreakStart, entry);
      currentBreakStart = null;
    }

    if (entry.entryType === 'break_start') {
      if (currentBreakStart) pushBreak(currentBreakStart, null, true);
      currentBreakStart = entry;
    }
  }

  if (currentBreakStart) pushBreak(currentBreakStart, null, true);

  return sessions;
}

/** Only a closed or still-running break occupies time. A superseded start has no window. */
export function breakWindows(entries: TimeEntry[]): BreakSession[] {
  return calculateBreakSessions(entries).filter(({ breakEnd, isOpen }) => breakEnd !== null || isOpen);
}

/**
 * Since when the work or break that runs has gone on without a gap. `startedAt` is its own start, for
 * a read in the instant of a switch: what runs has no length yet, and `entries` leave it out.
 */
export function runsWithoutGapSince(entries: TimeEntry[], startedAt: string): string {
  const intervals = (source: TimeEntry[]) => [
    ...calculateWorkSessions(source).map(({ clockIn, clockOut }) => ({ start: clockIn, end: clockOut })),
    ...breakWindows(source).map(({ breakStart, breakEnd }) => ({
      start: breakStart,
      end: breakEnd,
    })),
  ];
  // A manual shift inside live work can separate a clocked start from its end in the week's order.
  // Pair the clock's own entries too, keeping adjacent manual time in the chain.
  const clock = entries.filter(
    (entry) => entry.canonicalSegmentId || (entry.correctionApplicationId && !entry.isManual),
  );
  const spans = intervals(entries);
  if (clock.length && clock.length < entries.length) spans.push(...intervals(clock));
  // A correction can join consecutive breaks into one window around the running start.
  return spans
    .flatMap(({ start, end }) =>
      start && end ? [{ from: start.timestamp, until: Date.parse(end.timestamp) }] : [],
    )
    .sort((left, right) => right.until - left.until)
    .reduce((since, { from, until }) => {
      const at = Date.parse(since);
      return Date.parse(from) < at && at <= until ? from : since;
    }, startedAt);
}
