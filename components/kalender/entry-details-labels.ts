// German labels and formatters of the calendar entry details dialog.

import type { StatusStates } from '@/components/auftraege/status-classes';
import type { FailureFacts } from '@werkflow/copy/action-messages';
import { calendarRefusalMessage } from '@/lib/calendar/messages';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { TIME_ENTRY_STATUS_LABELS, type TimeEntry, type WorkSession } from '@/lib/time-tracking/types';
import { formatBerlin, formatLocalCalendarDay } from '@/lib/utils';

/** An entry's state in the status map's domain `timeEntry`, with its word. */
export type EntryStatus = { state: StatusStates['timeEntry']; label: string };

export function formatDateTime(date: Date): string {
  return formatBerlin(date, 'weekdayDateTime');
}

/** 03.09.2026: the viewer's calendar day of an entry, as the dialog's date fields show it. */
export function formatEntryDay(date: Date): string;
export function formatEntryDay(date: Date | null | undefined): string | undefined;
export function formatEntryDay(date: Date | null | undefined): string | undefined {
  return date ? formatLocalCalendarDay(date, 'date') : undefined;
}

/** Pass the whole failure: a time rule refusal names its times beside its code. */
export function formatActionError(failure: string | FailureFacts): string {
  const code = typeof failure === 'string' ? failure : failure.error;
  if (code === 'validation_failed') {
    return 'Diese Zeitänderung würde zu einer ungültigen oder überlappenden Arbeitszeit führen.';
  }

  if (code === 'job_not_found') {
    return 'Der Auftrag wurde nicht gefunden.';
  }

  return calendarRefusalMessage(failure) ?? 'Die Änderung konnte nicht gespeichert werden.';
}

export function getEntryStatus(entry?: TimeEntry | null): EntryStatus {
  return entry
    ? { state: entry.status, label: TIME_ENTRY_STATUS_LABELS[entry.status] }
    : { state: 'draft', label: 'Neu' };
}

export function getEntryLabel(entry: TimeEntry, index = 0): string {
  switch (entry.entryType) {
    case 'clock_in':
      return 'Arbeitsbeginn';
    case 'clock_out':
      return 'Arbeitsende';
    case 'break_start':
      return index > 0 ? `Pausenbeginn ${index + 1}` : 'Pausenbeginn';
    case 'break_end':
      return index > 0 ? `Pausenende ${index + 1}` : 'Pausenende';
    default:
      return 'Eintrag';
  }
}

/** `totalWorkMinutes` is the net time the dialog names as „Arbeitszeit gesamt“; the session's own duration counts the breaks. */
export function getEntryDetailsDescription(
  session: WorkSession,
  isOrphan: boolean,
  totalWorkMinutes: number | null,
): string {
  if (isOrphan) {
    if (session.clockIn && !session.clockOut) {
      return 'Einzelner Einstempel-Eintrag (unvollständig)';
    }

    return 'Einzelner Ausstempel-Eintrag (unvollständig)';
  }

  if (session.durationMinutes !== null && totalWorkMinutes !== null) {
    return `Arbeitszeit: ${formatDuration(totalWorkMinutes)}`;
  }

  return 'Aktive Sitzung';
}
