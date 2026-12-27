// Pure timeline helpers of the calendar entry details dialog: break
// derivation, the editable break draft, default break placement and the
// validation of an edited work block.

import {
  addLocalDays,
  formatBerlinLocalDate,
  formatBerlinLocalDateTime,
  isSameLocalDay,
  resolveWallTimeAtOffsetOf,
} from '@werkflow/domain/berlin';
import { entryBusinessDate } from '@werkflow/domain/time-entries';
import { buildDateFromSegments } from '@/lib/ui/date-segments';
import { toLocalDateString } from '@/lib/utils';
import { sortTimeEntries } from '@/lib/time-tracking/effective-entries';
import { closesDayBefore } from '@/lib/time-tracking/work-sessions';
import type { TimeEntry, TimeEntryType, WorkSessionBreak } from '@/lib/time-tracking/types';
import { validateSingleEntryNoOverlap } from '@/lib/time-tracking/validation';
import { describeTimeValidationFailure } from '@/lib/time-tracking/validation-messages';

export type EditableBreak = {
  key: string;
  breakStartEntry: TimeEntry | null;
  breakEndEntry: TimeEntry | null;
  breakStart: Date;
  breakEnd: Date | null;
  isNew?: boolean;
};

export function deriveBreaksFromEntries(entries: TimeEntry[]): WorkSessionBreak[] {
  const breaks: WorkSessionBreak[] = [];
  let currentBreakStart: TimeEntry | null = null;

  for (const entry of sortTimeEntries(entries)) {
    if (entry.entryType === 'break_start') {
      currentBreakStart = entry;
      continue;
    }

    if (currentBreakStart && (entry.entryType === 'break_end' || entry.entryType === 'clock_out')) {
      breaks.push({
        breakStart: currentBreakStart,
        breakEnd: entry.entryType === 'break_end' ? entry : null,
      });
      currentBreakStart = null;
    }
  }

  if (currentBreakStart) {
    breaks.push({
      breakStart: currentBreakStart,
      breakEnd: null,
    });
  }

  return breaks;
}

export function buildEditableBreaks(breaks: WorkSessionBreak[]): EditableBreak[] {
  return breaks.map((workBreak, index) => ({
    key: `${workBreak.breakStart.id}:${workBreak.breakEnd?.id ?? index}`,
    breakStartEntry: workBreak.breakStart,
    breakEndEntry: workBreak.breakEnd,
    breakStart: new Date(workBreak.breakStart.timestamp),
    breakEnd: workBreak.breakEnd ? new Date(workBreak.breakEnd.timestamp) : null,
  }));
}

/** The part of a break that lies in its block; a break without an end runs until the block's. */
export function getBreakMinutesInBlock(
  { breakStart, breakEnd }: { breakStart: Date; breakEnd: Date | null },
  blockStart: Date | null,
  blockEnd: Date,
): number {
  const start = blockStart && blockStart > breakStart ? blockStart : breakStart;
  const end = breakEnd && breakEnd < blockEnd ? breakEnd : blockEnd;
  return Math.max(0, (end.getTime() - start.getTime()) / 60_000);
}

/** The working minutes the month view and „Eintrag Details“ name for a block: its span without the breaks in it. */
export function getBlockWorkMinutes(
  blockStart: Date,
  blockEnd: Date,
  breaks: Array<{ breakStart: Date; breakEnd: Date | null }>,
): number {
  const breakMinutes = breaks.reduce(
    (total, workBreak) => total + getBreakMinutesInBlock(workBreak, blockStart, blockEnd),
    0,
  );
  return Math.max(0, (blockEnd.getTime() - blockStart.getTime()) / 60_000 - breakMinutes);
}

/**
 * The picked day. A half-typed year such as 0202, which the date field passes on too, keeps the shown
 * year, and the shown day as well when only the year was typed: 0202 has no 29 February to pass on.
 */
export function pickedBlockDay(picked: Date, shown: Date | null): Date | undefined {
  if (!shown || picked.getFullYear() >= 1970) return picked;
  const shownDay = [shown.getDate(), shown.getMonth() + 1] as const;
  const onlyYearTyped =
    buildDateFromSegments(...shownDay, picked.getFullYear())?.getTime() === picked.getTime();
  const [day, month] = onlyYearTyped ? shownDay : [picked.getDate(), picked.getMonth() + 1];
  return buildDateFromSegments(day, month, shown.getFullYear());
}

/**
 * The time on the picked day, with its Berlin wall time and its seconds. A
 * repeated autumn time takes the UTC offset of the recorded one, by default
 * the time itself. On its own day the time stays as it is, and back on the
 * recorded day and minute it is the recorded instant. Month drag already
 * supplies a civil date, so only the dialog supplies an entry type.
 */
export function applyDatePart(
  time: Date,
  picked: Date,
  recordedAt: Date | string = time,
  entryType?: TimeEntryType,
): Date {
  const pickedDay = toLocalDateString(picked);
  const closing = entryType && closesDayBefore({ entryType, timestamp: time.toISOString() });
  const day = closing ? addLocalDays(pickedDay, 1) : pickedDay;
  const wallTime = formatBerlinLocalDateTime(time);
  if (wallTime.slice(0, 10) === day) return time;
  const movedWallTime = `${day}T${wallTime.slice(11)}`;
  if (movedWallTime === formatBerlinLocalDateTime(recordedAt)) {
    const recorded = new Date(recordedAt);
    // 00:00 and 00:00:30 show the same minute but can close different days.
    if (!entryType || entryBusinessDate({ entryType, timestamp: recorded.toISOString() }) === pickedDay)
      return recorded;
  }
  const moved = resolveWallTimeAtOffsetOf(movedWallTime, recordedAt);
  return moved ? new Date(moved.getTime() + (time.getTime() % 60_000)) : time;
}

export function moveBreakToDay(workBreak: EditableBreak, picked: Date): EditableBreak {
  const { breakStart, breakEnd, breakStartEntry, breakEndEntry } = workBreak;
  return {
    ...workBreak,
    breakStart: applyDatePart(breakStart, picked, breakStartEntry?.timestamp, 'break_start'),
    breakEnd: breakEnd && applyDatePart(breakEnd, picked, breakEndEntry?.timestamp, 'break_end'),
  };
}

function buildDefaultBreakRange(start: Date, end: Date) {
  const totalMinutes = Math.max(1, (end.getTime() - start.getTime()) / 60000);
  const desiredBreakMinutes = Math.min(30, Math.max(5, Math.floor(totalMinutes / 3)));
  const centerMs = start.getTime() + (end.getTime() - start.getTime()) / 2;
  const breakStart = new Date(centerMs - desiredBreakMinutes * 30000);
  const breakEnd = new Date(breakStart.getTime() + desiredBreakMinutes * 60000);

  if (breakStart <= start) {
    breakStart.setTime(start.getTime() + 5 * 60000);
    breakEnd.setTime(Math.min(end.getTime() - 5 * 60000, breakStart.getTime() + desiredBreakMinutes * 60000));
  }

  if (breakEnd >= end) {
    breakEnd.setTime(end.getTime() - 5 * 60000);
    breakStart.setTime(
      Math.max(start.getTime() + 5 * 60000, breakEnd.getTime() - desiredBreakMinutes * 60000),
    );
  }

  return { breakStart, breakEnd };
}

/** The single new break a block without breaks gets, centered in the block. */
export function buildNewEditableBreak(start: Date, end: Date): EditableBreak {
  const { breakStart, breakEnd } = buildDefaultBreakRange(start, end);

  return {
    key: `new-break-${Date.now()}`,
    breakStartEntry: null,
    breakEndEntry: null,
    breakStart,
    breakEnd,
    isNew: true,
  };
}

export function buildDraftEntry(
  key: string,
  entryType: TimeEntry['entryType'],
  timestamp: Date,
  userId?: string,
  organizationId?: string | null,
): TimeEntry {
  const isoTimestamp = timestamp.toISOString();

  return {
    id: key,
    userId: userId ?? '',
    organizationId: organizationId ?? '',
    entryType,
    timestamp: isoTimestamp,
    isManual: true,
    jobId: null,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: isoTimestamp,
    updatedAt: isoTimestamp,
  };
}

type EntryTimelineDraft = {
  editedClockIn: Date | null;
  editedClockOut: Date | null;
  displayedBreaks: EditableBreak[];
  clockInDate: Date | null;
  clockOutDate: Date | null;
  isClockedOut: boolean;
  dayEntries?: readonly TimeEntry[];
  clockOutId?: string | undefined;
};

function endsOnDay(entryType: 'clock_out' | 'break_end', end: Date, day: string): boolean {
  return entryBusinessDate({ entryType, timestamp: end.toISOString() }) === day;
}

/**
 * Returns the German message of the first violated rule, or null when valid. A break that the person
 * clocked out of ends with the work, at the clock-out as edited.
 */
export function validateEntryDetailsTimeline({
  editedClockIn,
  editedClockOut,
  displayedBreaks,
  clockInDate,
  clockOutDate,
  isClockedOut,
  dayEntries = [],
  clockOutId,
}: EntryTimelineDraft): string | null {
  const referenceDay =
    editedClockIn ?? editedClockOut ?? displayedBreaks[0]?.breakStart ?? clockInDate ?? clockOutDate;

  const now = Date.now();

  if (editedClockIn && editedClockIn.getTime() > now) {
    return 'Arbeitsbeginn kann nicht in der Zukunft liegen.';
  }

  if (editedClockOut && editedClockOut.getTime() > now) {
    return 'Arbeitsende kann nicht in der Zukunft liegen.';
  }

  if (editedClockIn && editedClockOut && editedClockOut <= editedClockIn) {
    return 'Das Arbeitsende muss nach dem Arbeitsbeginn liegen.';
  }

  if (!referenceDay) {
    return null;
  }

  const day = formatBerlinLocalDate(referenceDay);
  const recorded = dayEntries.filter((entry) => !entry.isProvisionalCorrection);
  const sortedBreaks = [...displayedBreaks].sort((a, b) => a.breakStart.getTime() - b.breakStart.getTime());

  let previousBreakEnd: Date | null = null;

  for (const [index, workBreak] of sortedBreaks.entries()) {
    if (workBreak.breakStart.getTime() > now) {
      return 'Pausenbeginn kann nicht in der Zukunft liegen.';
    }

    if (!isSameLocalDay(workBreak.breakStart, referenceDay)) {
      return 'Pausenzeiten müssen innerhalb desselben Tages liegen.';
    }

    const breakEnd = workBreak.breakEnd ?? (isClockedOut ? editedClockOut : null);
    if (!breakEnd) {
      return 'Bitte gib für die Pause auch ein Pausenende an.';
    }

    if (breakEnd.getTime() > now) {
      return 'Pausenende kann nicht in der Zukunft liegen.';
    }

    if (!endsOnDay('break_end', breakEnd, day)) {
      return 'Pausenzeiten müssen innerhalb desselben Tages liegen.';
    }

    if (editedClockIn && workBreak.breakStart <= editedClockIn) {
      return 'Der Pausenbeginn muss nach dem Arbeitsbeginn liegen.';
    }

    if (!workBreak.breakEnd && workBreak.breakStart >= breakEnd) {
      return 'Der Pausenbeginn muss vor dem Arbeitsende liegen.';
    }

    if (breakEnd <= workBreak.breakStart) {
      return 'Das Pausenende muss nach dem Pausenbeginn liegen.';
    }

    if (editedClockOut && breakEnd > editedClockOut) {
      return 'Die Pause darf nicht nach dem Arbeitsende enden.';
    }

    const end = workBreak.breakEndEntry;
    if (end && workBreak.breakEnd && Date.parse(end.timestamp) !== breakEnd.getTime()) {
      const clockOuts = recorded
        .filter((entry) => entry.entryType === 'clock_out')
        .map((entry) =>
          entry.id === clockOutId && editedClockOut
            ? { ...entry, timestamp: editedClockOut.toISOString() }
            : entry,
        );
      const overlap = validateSingleEntryNoOverlap(clockOuts, breakEnd, end, recorded);
      if (!overlap.valid) return describeTimeValidationFailure(overlap.failure);
    }

    if (previousBreakEnd && workBreak.breakStart <= previousBreakEnd) {
      return `Pausen dürfen sich nicht überschneiden (Pause ${index + 1}).`;
    }

    previousBreakEnd = breakEnd;
  }

  if (editedClockIn && editedClockOut && !endsOnDay('clock_out', editedClockOut, day))
    return describeTimeValidationFailure({ error: 'manual_entries_span_days' });

  return null;
}
