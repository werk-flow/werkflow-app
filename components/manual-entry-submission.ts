import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { isDateInClosedPeriod, type ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import type { ManualEntryInput } from '@/lib/time-tracking/types';
import { describeTimeValidationFailure } from '@/lib/time-tracking/validation-messages';
import {
  formatBerlinLocalDate,
  getBusinessTodayIso,
  getLocalDayEnd,
  resolveBerlinWallTime,
  resolveWallTimeAtOffsetOf,
} from '@werkflow/domain/berlin';
import type { KeptClockEvent } from '@/lib/time-corrections/timeline';
import { isClockTime } from '@/lib/time-corrections/types';
import { toLocalDateString } from '@/lib/utils';
import type { ManualEntryMode } from '@/components/use-manual-entry-form-draft';

// What a press of „Speichern“ in the manual entry form sends: nothing while a
// field is missing or wrong, the manual entries of the day, or own time of an
// earlier day with its reason (manual-entry-past-day.ts).

/**
 * True when the picked calendar date lies before today in Berlin, the day the
 * server refuses an employee's manual entry before.
 */
export function isBeforeToday(date: Date | undefined, todayIso: string = getBusinessTodayIso()): boolean {
  return date !== undefined && toLocalDateString(date) < todayIso;
}

export type ManualEntryFieldErrors = {
  member: string | undefined;
  date: string | undefined;
  clockIn: string | undefined;
  clockOut: string | undefined;
  reason: string | undefined;
};

export const NO_MANUAL_ENTRY_FIELD_ERRORS: ManualEntryFieldErrors = {
  member: undefined,
  date: undefined,
  clockIn: undefined,
  clockOut: undefined,
  reason: undefined,
};

export type ManualEntryFormValues = {
  isAdminOrManager: boolean;
  selectedUserId: string;
  /** The signed-in person: a session their phone kept is their own. */
  currentUserId: string | null;
  entryMode: ManualEntryMode;
  selectedDate: Date | undefined;
  /** `HH:MM`, or '' while the person has not entered the time. */
  clockInTime: string;
  clockOutTime: string;
  /**
   * Own time that goes in as a timeline and waits for an approver, who reads the reason: an employee's
   * earlier day, or a session the phone kept with a break or another change of activity.
   */
  needsReason: boolean;
  reason: string;
  closedPeriods: readonly ClosedTimePeriod[];
  /** The session the phone kept, whose start and end the form opened with: its times tell the two repeated hours apart. */
  keptEvents: readonly KeptClockEvent[] | undefined;
};

/** The first and the last instant of the chosen Berlin day: the recorded time the entries are checked against. */
export type BerlinDayRange = { from: string; to: string };

export type ManualEntrySubmission =
  | { kind: 'invalid'; fieldErrors: ManualEntryFieldErrors }
  | { kind: 'entries'; dateIso: string; entries: ManualEntryInput[]; dayRange: BerlinDayRange }
  | { kind: 'past-day'; dateIso: string; reason: string };

const MISSING_TIME = 'Bitte gib eine Uhrzeit an.';

function needsClockIn(mode: ManualEntryMode): boolean {
  return mode === 'clock_in' || mode === 'both';
}

function needsClockOut(mode: ManualEntryMode): boolean {
  return mode === 'clock_out' || mode === 'both';
}

/** The Berlin day of a picked date; null when it has no start or no end, as with a half-typed year such as 0202. */
function berlinDayRange(dateIso: string): BerlinDayRange | null {
  const start = resolveBerlinWallTime(`${dateIso}T00:00`)?.instant;
  if (!start) return null;
  try {
    return { from: start.toISOString(), to: getLocalDayEnd(start).toISOString() };
  } catch {
    return null;
  }
}

/**
 * The instant of an `HH:MM` on the chosen day: Berlin time, whatever zone the device is in. In the
 * repeated autumn hour a time the phone captured keeps its side, also once corrected; a typed one is
 * the first of the two.
 */
function berlinTimestamp(dateIso: string, clockTime: string, capturedAt: string | undefined): string {
  const local = `${dateIso}T${clockTime}`;
  const instant = capturedAt
    ? resolveWallTimeAtOffsetOf(local, capturedAt)
    : resolveBerlinWallTime(local)?.instant;
  // The form checked the day and the time before it builds entries.
  if (!instant) throw new Error('invalid_wall_time');
  return instant.toISOString();
}

/**
 * When the phone captured the start and the end the form opened with. An end it did not capture follows
 * the start's side of the repeated hour: read as the first of the two, it could lie before that start.
 * Entered for somebody else or for another day, the form's times are typed ones.
 */
function capturedTimes(
  { isAdminOrManager, selectedUserId, currentUserId, keptEvents }: ManualEntryFormValues,
  dateIso: string,
): {
  start: string | undefined;
  end: string | undefined;
} {
  const first = keptEvents?.[0];
  const isOwnTime = !isAdminOrManager || selectedUserId === currentUserId;
  if (!first || !isOwnTime || formatBerlinLocalDate(first.capturedAt) !== dateIso)
    return { start: undefined, end: undefined };
  const start = first.action === 'start' ? first.capturedAt : undefined;
  return { start, end: keptEvents?.findLast(({ action }) => action === 'end')?.capturedAt ?? start };
}

/** The clock-in and clock-out entries the form's mode asks for, on the chosen day. */
function buildManualEntries(values: ManualEntryFormValues, dateIso: string): ManualEntryInput[] {
  const { entryMode, clockInTime, clockOutTime } = values;
  const captured = capturedTimes(values, dateIso);
  const entries: ManualEntryInput[] = [];
  if (needsClockIn(entryMode)) {
    entries.push({ entryType: 'clock_in', timestamp: berlinTimestamp(dateIso, clockInTime, captured.start) });
  }
  if (needsClockOut(entryMode)) {
    entries.push({ entryType: 'clock_out', timestamp: berlinTimestamp(dateIso, clockOutTime, captured.end) });
  }
  return entries;
}

/** Whether the end is not after the start, as instants: across the repeated hour 02:50 to 02:10 is 20 minutes. */
function endsBeforeItStarts(values: ManualEntryFormValues, dateIso: string): boolean {
  if (values.entryMode !== 'both' || !isClockTime(values.clockInTime)) return false;
  const [start, end] = buildManualEntries(values, dateIso);
  return start !== undefined && end !== undefined && end.timestamp <= start.timestamp;
}

/** Every field error of the form, in form order. */
function manualEntryFieldErrors(
  values: ManualEntryFormValues,
  dateIso: string | null,
): ManualEntryFieldErrors {
  const { entryMode, clockInTime, clockOutTime } = values;
  return {
    member:
      values.isAdminOrManager && !values.selectedUserId ? 'Bitte wähle einen Mitarbeiter aus.' : undefined,
    date: !dateIso
      ? 'Bitte wähle ein gültiges Datum.'
      : isDateInClosedPeriod(dateIso, values.closedPeriods)
        ? SHARED_FAILURE_MESSAGES.period_closed
        : undefined,
    // Own time of an earlier day carries a timeline instead (manual-entry-past-day.ts).
    clockIn:
      !values.needsReason && needsClockIn(entryMode) && !isClockTime(clockInTime) ? MISSING_TIME : undefined,
    clockOut:
      values.needsReason || !needsClockOut(entryMode)
        ? undefined
        : !isClockTime(clockOutTime)
          ? MISSING_TIME
          : dateIso && endsBeforeItStarts(values, dateIso)
            ? describeTimeValidationFailure({ error: 'pair_clock_in_not_before_clock_out' })
            : undefined,
    reason: values.needsReason && !values.reason.trim() ? 'Bitte gib einen Grund an.' : undefined,
  };
}

/** The field ids in form order, for focusFirstInvalidField; an earlier day's timeline follows the date. */
export function manualEntryFieldIds(
  errors: ManualEntryFieldErrors,
  timelineErrors: Readonly<Record<string, string | undefined>> = {},
): Record<string, string | undefined> {
  return {
    'manual-entry-member': errors.member,
    'manual-entry-date': errors.date,
    ...timelineErrors,
    clockInTime: errors.clockIn,
    clockOutTime: errors.clockOut,
    'manual-entry-reason': errors.reason,
  };
}

/** What the form sends for its values: nothing while a field error stands. */
export function planManualEntrySubmission(values: ManualEntryFormValues): ManualEntrySubmission {
  const pickedDate = values.selectedDate ? toLocalDateString(values.selectedDate) : null;
  const dayRange = pickedDate ? berlinDayRange(pickedDate) : null;
  const dateIso = dayRange ? pickedDate : null;
  const fieldErrors = manualEntryFieldErrors(values, dateIso);
  if (!dayRange || !dateIso || Object.values(fieldErrors).some(Boolean))
    return { kind: 'invalid', fieldErrors };
  if (values.needsReason) return { kind: 'past-day', dateIso, reason: values.reason.trim() };
  return {
    kind: 'entries',
    dateIso,
    entries: buildManualEntries(values, dateIso),
    dayRange,
  };
}
