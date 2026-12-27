import {
  compareTimeEntries,
  entryBusinessDate,
  getEffectiveTimeEntries,
  resumesAtBreakEnd,
} from '@werkflow/domain/time-entries';
import type { BreakSession, TimeEntry, ValidationResult, WorkSession } from './types';
import { formatBerlinLocalDate, getLocalDayEnd, isSameLocalDay } from '@werkflow/domain/berlin';
import { calculateBreakSessions, calculateWorkSessions, isToday } from './work-sessions';
import { splitIntoBlocks } from './calendar-blocks';

// A refusal answers a code and the instants it names, never a sentence:
// lib/time-tracking/validation-messages.ts owns the German wording.

/**
 * Check if two timestamps are in the same minute (minute-level overlap)
 * Used to block manual entries at the exact same minute as existing entries.
 * It compares instants: the clock shows each minute of the repeated autumn hour twice.
 */
function checkMinuteOverlap(existingTs: Date, newTs: Date): boolean {
  return Math.floor(existingTs.getTime() / 60_000) === Math.floor(newTs.getTime() / 60_000);
}

/** A break end that also starts the next job belongs to the break of the block before it. */
function breakEndsAtOwnClockOut(
  recorded: readonly TimeEntry[],
  breakEndId: string,
  clockOutId: string,
): boolean {
  return splitIntoBlocks(countingInOrder(recorded)).some(
    (block) =>
      block.endEntry?.id === clockOutId &&
      block.startEntry.id !== breakEndId &&
      block.sourceEntries.some(({ id }) => id === breakEndId),
  );
}

function endsBreakAtClockEntry(left: TimeEntry, right: TimeEntry, recorded: readonly TimeEntry[]): boolean {
  const [end, other] = left.entryType === 'break_end' ? [left, right] : [right, left];
  if (end.entryType !== 'break_end') return false;
  if (other.entryType === 'clock_in') return true;
  if (other.entryType !== 'clock_out') return false;
  // A new break has no recorded end yet. validateManualBreakPair checks the work it interrupts.
  return !recorded.some(({ id }) => id === end.id) || breakEndsAtOwnClockOut(recorded, end.id, other.id);
}

/**
 * Check if a single new entry overlaps (same minute) with any existing entry
 *
 * IMPORTANT: This includes PENDING entries because they take immediate effect
 * and should be treated as "real" for validation purposes.
 */
export function validateSingleEntryNoOverlap(
  existingEntries: TimeEntry[],
  newTimestamp: Date,
  entryBeingUpdated?: TimeEntry,
  recorded: readonly TimeEntry[] = existingEntries,
): ValidationResult {
  // Filter to only active entries (approved or pending, not rejected or pending_delete)
  const activeEntries = existingEntries.filter(
    (e) =>
      e.status !== 'rejected' &&
      e.status !== 'pending_delete' &&
      isSameLocalDay(new Date(e.timestamp), newTimestamp),
  );

  for (const entry of activeEntries) {
    // A corrected time lies where the correction put it, and a time that ends or starts there only touches it.
    if (entryBeingUpdated && entry.correctionApplicationId) continue;
    const existingTs = new Date(entry.timestamp);
    if (checkMinuteOverlap(existingTs, newTimestamp)) {
      if (entryBeingUpdated && endsBreakAtClockEntry(entry, entryBeingUpdated, recorded)) continue;

      return { valid: false, failure: { error: 'entry_minute_taken', at: entry.timestamp } };
    }
  }
  return { valid: true };
}

/** The entries that count on a Berlin date; an end at midnight counts on the day it closes. */
function getActiveDayEntries(entries: TimeEntry[], date: string): TimeEntry[] {
  return entries
    .filter(
      (entry) =>
        entry.status !== 'rejected' && entry.status !== 'pending_delete' && entryBusinessDate(entry) === date,
    )
    .sort(compareTimeEntries);
}

function getWorkSessionEndMs(session: WorkSession): number | null {
  if (!session.clockIn) return null;

  if (session.clockOut) {
    return new Date(session.clockOut.timestamp).getTime();
  }

  const startDate = new Date(session.clockIn.timestamp);
  return isToday(startDate) ? Date.now() : getLocalDayEnd(startDate).getTime();
}

function getBreakSessionEndMs(session: BreakSession): number {
  if (session.breakEnd) {
    return new Date(session.breakEnd.timestamp).getTime();
  }

  const startDate = new Date(session.breakStart.timestamp);
  return isToday(startDate) ? Date.now() : getLocalDayEnd(startDate).getTime();
}

function isTimestampInsideWorkWindow(
  sessions: WorkSession[],
  timestamp: Date,
  options?: { includeOpenSessions?: boolean },
): WorkSession | null {
  const targetMs = timestamp.getTime();

  for (const session of sessions) {
    if (!session.clockIn) continue;
    if (!options?.includeOpenSessions && !session.clockOut) continue;

    const startMs = new Date(session.clockIn.timestamp).getTime();
    const endMs = getWorkSessionEndMs(session);
    if (endMs === null) continue;

    if (startMs < targetMs && targetMs < endMs) {
      return session;
    }
  }

  return null;
}

function isTimestampInsideBreakWindow(
  sessions: BreakSession[],
  timestamp: Date,
  options?: { includeOpenSessions?: boolean },
): BreakSession | null {
  const targetMs = timestamp.getTime();

  for (const session of sessions) {
    if (!options?.includeOpenSessions && !session.breakEnd) continue;

    const startMs = new Date(session.breakStart.timestamp).getTime();
    const endMs = getBreakSessionEndMs(session);

    if (startMs < targetMs && targetMs < endMs) {
      return session;
    }
  }

  return null;
}

/** The window a refusal names: its start and its end, or null while it is open. */
type RefusedWindow = { start: string; end: string | null };

function breakWindow(session: BreakSession): RefusedWindow {
  return { start: session.breakStart.timestamp, end: session.breakEnd?.timestamp ?? null };
}

function workWindow(clockIn: TimeEntry, clockOut: TimeEntry | null): RefusedWindow {
  return { start: clockIn.timestamp, end: clockOut?.timestamp ?? null };
}

function validateBreakWindowOverlap(
  breakSessions: BreakSession[],
  newStart: Date,
  newEnd: Date,
): ValidationResult {
  const newStartMs = newStart.getTime();
  const newEndMs = newEnd.getTime();

  for (const session of breakSessions) {
    const startMs = new Date(session.breakStart.timestamp).getTime();
    const endMs = getBreakSessionEndMs(session);

    if (newStartMs < endMs && startMs < newEndMs) {
      return { valid: false, failure: { error: 'pair_overlaps_break', ...breakWindow(session) } };
    }
  }

  return { valid: true };
}

type EntrySequenceState = 'clocked_out' | 'working' | 'on_break';

function deriveSequenceStateAtTimestamp(entries: TimeEntry[], referenceDate: Date): EntrySequenceState {
  const dayEntries = getActiveDayEntries(entries, formatBerlinLocalDate(referenceDate)).filter(
    (entry) => new Date(entry.timestamp).getTime() <= referenceDate.getTime(),
  );

  let state: EntrySequenceState = 'clocked_out';

  for (const entry of dayEntries) {
    switch (entry.entryType) {
      case 'clock_in':
        state = 'working';
        break;
      case 'break_start':
        if (state === 'working') {
          state = 'on_break';
        }
        break;
      case 'break_end':
        if (state !== 'clocked_out') {
          state = 'working';
        }
        break;
      case 'clock_out':
        state = 'clocked_out';
        break;
    }
  }

  return state;
}

/** The entries that count, in the order the day reads them. */
export const countingInOrder = (entries: readonly TimeEntry[]): TimeEntry[] =>
  entries
    .filter((entry) => entry.status !== 'rejected' && entry.status !== 'pending_delete')
    .sort(compareTimeEntries);

/** Whether the clock-in starts new time while the entry before it left time open, whose end is missing. */
const leavesTimeOpen = (previous: TimeEntry | null | undefined, clockIn: TimeEntry): boolean =>
  previous != null && previous.entryType !== 'clock_out' && !resumesAtBreakEnd(previous, clockIn);

/** How many times of the day another clock-in follows without their end. */
const missingEnds = (entries: readonly TimeEntry[]): number =>
  countingInOrder(entries).filter(
    (entry, index, day) => entry.entryType === 'clock_in' && leavesTimeOpen(day[index - 1], entry),
  ).length;

/**
 * Whether the day's entries follow each other in order. `before` is the day as recorded: when ends
 * were missing there already, as many may still be missing, so a change repairs them one at a time
 * and any other change of that day stays possible.
 */
export function validateDayEntrySequence(
  entries: readonly TimeEntry[],
  before: readonly TimeEntry[] = [],
): ValidationResult {
  const sortedEntries = countingInOrder(entries);
  let acceptedMissingEnds = missingEnds(before);

  let state: EntrySequenceState = 'clocked_out';
  let previousEntry: TimeEntry | null = null;

  for (const entry of sortedEntries) {
    const at = entry.timestamp;

    switch (entry.entryType) {
      case 'clock_in':
        if (leavesTimeOpen(previousEntry, entry)) {
          if (acceptedMissingEnds === 0)
            return { valid: false, failure: { error: 'sequence_clock_in_while_open', at } };
          acceptedMissingEnds -= 1;
        }
        state = 'working';
        break;
      case 'break_start':
        if (state !== 'working') {
          return { valid: false, failure: { error: 'sequence_break_start_not_working', at } };
        }
        state = 'on_break';
        break;
      case 'break_end':
        if (state !== 'on_break') {
          return { valid: false, failure: { error: 'sequence_break_end_not_on_break', at } };
        }
        state = 'working';
        break;
      case 'clock_out':
        if (state === 'clocked_out') {
          return { valid: false, failure: { error: 'sequence_clock_out_while_clocked_out', at } };
        }
        state = 'clocked_out';
        break;
    }

    previousEntry = entry;
  }

  return { valid: true };
}

/** A new entry as the day rules read it: one entered by hand, or of a break that the calendar adds. */
type EntryDraft = Pick<TimeEntry, 'entryType' | 'timestamp'>;

function buildSimulatedManualEntry(entry: EntryDraft, index: number): TimeEntry {
  return {
    id: `manual-simulated-${index}`,
    userId: 'manual-simulated-user',
    organizationId: 'manual-simulated-org',
    entryType: entry.entryType,
    timestamp: entry.timestamp,
    isManual: true,
    jobId: null,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: entry.timestamp,
    updatedAt: entry.timestamp,
  };
}

function validateSingleManualEntry(existingEntries: TimeEntry[], newEntry: EntryDraft): ValidationResult {
  const timestamp = new Date(newEntry.timestamp);
  const dayEntries = getActiveDayEntries(existingEntries, formatBerlinLocalDate(timestamp));
  const sortedDayEntries = getEffectiveTimeEntries(dayEntries).filter(
    (entry) => new Date(entry.timestamp).getTime() < timestamp.getTime(),
  );
  const previousEntry = sortedDayEntries.length > 0 ? sortedDayEntries[sortedDayEntries.length - 1] : null;
  const workSessions = calculateWorkSessions(dayEntries);
  const breakSessions = calculateBreakSessions(dayEntries);
  const beforeTimestamp = new Date(timestamp.getTime() - 1);
  const stateBefore = deriveSequenceStateAtTimestamp(dayEntries, beforeTimestamp);

  if (newEntry.entryType === 'clock_in') {
    const startsInsideOpenTime = stateBefore !== 'clocked_out' && !resumesAtBreakEnd(previousEntry, newEntry);
    if (startsInsideOpenTime && stateBefore === 'on_break') {
      return { valid: false, failure: { error: 'clock_in_during_break' } };
    }
    if (startsInsideOpenTime) return { valid: false, failure: { error: 'clock_in_while_working' } };

    const overlappingWorkSession = isTimestampInsideWorkWindow(workSessions, timestamp, {
      includeOpenSessions: true,
    });
    if (overlappingWorkSession?.clockIn) {
      const window = workWindow(overlappingWorkSession.clockIn, overlappingWorkSession.clockOut);
      return { valid: false, failure: { error: 'clock_in_inside_work', ...window } };
    }

    const overlappingBreakSession = isTimestampInsideBreakWindow(breakSessions, timestamp, {
      includeOpenSessions: true,
    });
    if (overlappingBreakSession) {
      return {
        valid: false,
        failure: { error: 'clock_in_inside_break', ...breakWindow(overlappingBreakSession) },
      };
    }
  }

  if (newEntry.entryType === 'clock_out') {
    if (stateBefore === 'clocked_out') {
      return { valid: false, failure: { error: 'clock_out_without_open_time' } };
    }

    const overlappingClosedWorkSession = isTimestampInsideWorkWindow(workSessions, timestamp);
    if (overlappingClosedWorkSession?.clockIn) {
      const window = workWindow(overlappingClosedWorkSession.clockIn, overlappingClosedWorkSession.clockOut);
      return { valid: false, failure: { error: 'clock_out_inside_closed_work', ...window } };
    }

    const overlappingClosedBreakSession = isTimestampInsideBreakWindow(breakSessions, timestamp);
    if (overlappingClosedBreakSession) {
      const window = breakWindow(overlappingClosedBreakSession);
      return { valid: false, failure: { error: 'clock_out_inside_closed_break', ...window } };
    }
  }

  const simulatedEntries = [...dayEntries, buildSimulatedManualEntry(newEntry, 0)];

  return validateDayEntrySequence(simulatedEntries, dayEntries);
}

/**
 * Check if a new time window (clock_in + clock_out pair) overlaps with any existing session
 * A pair must exist entirely outside existing work windows
 */
function checkWindowOverlap(
  existingSessions: WorkSession[],
  newClockIn: Date,
  newClockOut: Date,
): ValidationResult {
  const newStart = newClockIn.getTime();
  const newEnd = newClockOut.getTime();

  for (const session of existingSessions) {
    // Skip orphan sessions (they don't have a window)
    if (!session.clockIn) continue;

    const sessionStart = new Date(session.clockIn.timestamp).getTime();
    // Current-day open sessions extend to now.
    // Older unclosed sessions are clamped to the end of their own day so they
    // cannot spill into later dates.
    const sessionEnd = session.clockOut
      ? new Date(session.clockOut.timestamp).getTime()
      : isToday(new Date(session.clockIn.timestamp))
        ? Date.now()
        : getLocalDayEnd(new Date(session.clockIn.timestamp)).getTime();

    // Check for any overlap between [newStart, newEnd] and [sessionStart, sessionEnd]
    // Two intervals [a, b] and [c, d] overlap if a < d AND c < b
    if (newStart < sessionEnd && sessionStart < newEnd) {
      return {
        valid: false,
        failure: { error: 'pair_overlaps_work', ...workWindow(session.clockIn, session.clockOut) },
      };
    }
  }

  return { valid: true };
}

/**
 * Validate a pair of manual entries (clock_in and clock_out together)
 * - clock_in must be before clock_out
 * - The pair must not overlap with any existing work session
 */
function validateManualPair(
  existingEntries: TimeEntry[],
  clockInTimestamp: Date,
  clockOutTimestamp: Date,
): ValidationResult {
  // Validate clock_in is before clock_out
  if (clockInTimestamp.getTime() >= clockOutTimestamp.getTime()) {
    return { valid: false, failure: { error: 'pair_clock_in_not_before_clock_out' } };
  }

  // Check minute-level overlap for both timestamps
  const clockInOverlap = validateSingleEntryNoOverlap(existingEntries, clockInTimestamp);
  if (!clockInOverlap.valid) {
    return clockInOverlap;
  }

  const clockOutOverlap = validateSingleEntryNoOverlap(existingEntries, clockOutTimestamp);
  if (!clockOutOverlap.valid) {
    return clockOutOverlap;
  }

  // Calculate existing work sessions and check window overlap
  const existingSessions = calculateWorkSessions(existingEntries);
  const windowOverlap = checkWindowOverlap(existingSessions, clockInTimestamp, clockOutTimestamp);
  if (!windowOverlap.valid) {
    return windowOverlap;
  }

  const existingBreakSessions = calculateBreakSessions(existingEntries);
  const breakOverlap = validateBreakWindowOverlap(existingBreakSessions, clockInTimestamp, clockOutTimestamp);
  if (!breakOverlap.valid) {
    return breakOverlap;
  }

  const beforeClockIn = new Date(clockInTimestamp.getTime() - 1);
  const stateBeforeClockIn = deriveSequenceStateAtTimestamp(existingEntries, beforeClockIn);
  if (stateBeforeClockIn === 'on_break') {
    return { valid: false, failure: { error: 'pair_start_during_break' } };
  }
  if (stateBeforeClockIn !== 'clocked_out') {
    return { valid: false, failure: { error: 'pair_start_while_working' } };
  }

  const dayEntries = getActiveDayEntries(existingEntries, formatBerlinLocalDate(clockInTimestamp));
  const simulatedEntries = [
    ...dayEntries,
    buildSimulatedManualEntry({ entryType: 'clock_in', timestamp: clockInTimestamp.toISOString() }, 0),
    buildSimulatedManualEntry({ entryType: 'clock_out', timestamp: clockOutTimestamp.toISOString() }, 1),
  ];

  const sequenceValidation = validateDayEntrySequence(simulatedEntries, dayEntries);
  if (!sequenceValidation.valid) {
    return sequenceValidation;
  }

  return { valid: true };
}

function validateManualBreakPair(
  existingEntries: TimeEntry[],
  breakStartTimestamp: Date,
  breakEndTimestamp: Date,
): ValidationResult {
  if (breakStartTimestamp.getTime() >= breakEndTimestamp.getTime()) {
    return { valid: false, failure: { error: 'break_start_not_before_end' } };
  }

  const breakStartOverlap = validateSingleEntryNoOverlap(existingEntries, breakStartTimestamp);
  if (!breakStartOverlap.valid) {
    return breakStartOverlap;
  }

  // A new break may end at the clock-out of the block it interrupts.
  const block = splitIntoBlocks(countingInOrder(existingEntries)).find(
    ({ start, end }) =>
      end &&
      Date.parse(start) < breakStartTimestamp.getTime() &&
      breakStartTimestamp.getTime() < Date.parse(end),
  );
  const breakEndOverlap = validateSingleEntryNoOverlap(
    existingEntries.filter((entry) => entry.entryType !== 'clock_out' || entry !== block?.endEntry),
    breakEndTimestamp,
  );
  if (!breakEndOverlap.valid) {
    return breakEndOverlap;
  }

  const dayEntries = getActiveDayEntries(existingEntries, formatBerlinLocalDate(breakStartTimestamp));
  const simulatedEntries = [
    ...dayEntries,
    buildSimulatedManualEntry({ entryType: 'break_start', timestamp: breakStartTimestamp.toISOString() }, 0),
    buildSimulatedManualEntry({ entryType: 'break_end', timestamp: breakEndTimestamp.toISOString() }, 1),
  ];

  return validateDayEntrySequence(simulatedEntries, dayEntries);
}

/**
 * Validate manual entries before submission
 * This is the main validation function that checks all rules
 *
 * New simplified logic:
 * - Single clock_in or clock_out entries are allowed
 * - They will automatically pair with existing entries on the same day
 * - Only validates:
 *   1. Valid date/time
 *   2. Not in the future
 *   3. No minute-level overlap with existing entries
 *   4. For pairs: clock_in must be before clock_out, no window overlap
 */
export function validateManualEntries(
  existingEntries: TimeEntry[],
  newEntries: EntryDraft[],
  options?: { allowFutureTimestamps?: boolean },
): ValidationResult {
  const [firstEntry] = newEntries;
  if (!firstEntry) {
    return { valid: false, failure: { error: 'manual_entries_missing' } };
  }

  const allowFutureTimestamps = options?.allowFutureTimestamps ?? false;

  // Validate timestamps are valid dates and, unless explicitly allowed, not in the future
  for (const entry of newEntries) {
    const ts = new Date(entry.timestamp);
    if (isNaN(ts.getTime())) {
      return { valid: false, failure: { error: 'manual_timestamp_invalid' } };
    }

    // Only admins may create future-dated manual entries.
    if (!allowFutureTimestamps && ts.getTime() > Date.now()) {
      return { valid: false, failure: { error: 'manual_entry_in_future' } };
    }
  }

  const firstEntryDate = new Date(firstEntry.timestamp);
  const allOnSameDay = newEntries.every((entry) => isSameLocalDay(new Date(entry.timestamp), firstEntryDate));

  if (!allOnSameDay) {
    return { valid: false, failure: { error: 'manual_entries_span_days' } };
  }

  const dayEntries = existingEntries.filter((entry) =>
    isSameLocalDay(new Date(entry.timestamp), firstEntryDate),
  );

  // Check if it's a pair (clock_in + clock_out)
  if (newEntries.length === 2) {
    const clockIn = newEntries.find((e) => e.entryType === 'clock_in');
    const clockOut = newEntries.find((e) => e.entryType === 'clock_out');
    const breakStart = newEntries.find((e) => e.entryType === 'break_start');
    const breakEnd = newEntries.find((e) => e.entryType === 'break_end');

    if (clockIn && clockOut) {
      return validateManualPair(dayEntries, new Date(clockIn.timestamp), new Date(clockOut.timestamp));
    }

    if (breakStart && breakEnd) {
      return validateManualBreakPair(
        dayEntries,
        new Date(breakStart.timestamp),
        new Date(breakEnd.timestamp),
      );
    }
  }

  // For single entries - just check minute-level overlap
  for (const entry of newEntries) {
    const ts = new Date(entry.timestamp);
    const overlapResult = validateSingleEntryNoOverlap(dayEntries, ts);
    if (!overlapResult.valid) {
      return overlapResult;
    }

    const sequenceResult = validateSingleManualEntry(dayEntries, entry);
    if (!sequenceResult.valid) {
      return sequenceResult;
    }
  }

  return { valid: true };
}

/**
 * A job can only be attached to entries that start a work block.
 * Standalone clock_out entries never own a job.
 */
export function validateManualEntryJobOwnership(
  newEntries: Array<EntryDraft & { jobId?: string | null }>,
): ValidationResult {
  const invalidClockOut = newEntries.find((entry) => entry.entryType === 'clock_out' && !!entry.jobId);

  if (invalidClockOut) {
    return { valid: false, failure: { error: 'job_on_clock_out' } };
  }

  return { valid: true };
}

/**
 * Check if a timestamp update would create an overlap
 */
export function validateTimestampUpdate(
  existingEntries: TimeEntry[],
  entryId: string,
  newTimestamp: Date,
  recorded: readonly TimeEntry[] = existingEntries,
): ValidationResult {
  // Find the entry being updated
  const entryBeingUpdated = existingEntries.find((e) => e.id === entryId);
  if (!entryBeingUpdated) {
    return { valid: false, failure: { error: 'edited_entry_missing' } };
  }

  const relevantEntries = existingEntries.filter(
    (entry) => entry.id !== entryId && isSameLocalDay(new Date(entry.timestamp), newTimestamp),
  );

  // Check minute-level overlap with other entries (excluding the current session)
  const overlapResult = validateSingleEntryNoOverlap(
    relevantEntries,
    newTimestamp,
    entryBeingUpdated,
    recorded,
  );
  if (!overlapResult.valid) {
    return overlapResult;
  }

  // Cannot update to future timestamp
  if (newTimestamp.getTime() > Date.now()) {
    return { valid: false, failure: { error: 'edited_timestamp_in_future' } };
  }

  const simulatedEntries = existingEntries.map((entry) =>
    entry.id === entryId
      ? {
          ...entry,
          timestamp: newTimestamp.toISOString(),
        }
      : entry,
  );

  const affectedDates = new Set([
    entryBusinessDate(entryBeingUpdated),
    entryBusinessDate({ ...entryBeingUpdated, timestamp: newTimestamp.toISOString() }),
  ]);

  for (const date of affectedDates) {
    const sequenceResult = validateDayEntrySequence(
      getActiveDayEntries(simulatedEntries, date),
      getActiveDayEntries(existingEntries, date),
    );

    if (!sequenceResult.valid) {
      return sequenceResult;
    }
  }

  return { valid: true };
}
