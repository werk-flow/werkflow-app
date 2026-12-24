import { intervalMinutes, type RecordedInterval } from '@werkflow/domain/activity-intervals';
import type { RecordedEntryStatus } from '@werkflow/domain/time-entries';
import { formatBerlin } from './berlin-labels';

// How the Verlauf and the work pack's „Meine Zeit“ name recorded time, in a package so that the phone app can name it alike.
// Only today's open activity runs; a missing start or end says so.

/** The word for a Zeiteintrag's state, the same in the Zeiterfassung and the Kalender. */
export const TIME_ENTRY_STATUS_LABELS: Record<RecordedEntryStatus, string> = {
  approved: 'Genehmigt',
  pending: 'Ausstehend',
  rejected: 'Abgelehnt',
  pending_delete: 'Löschung ausstehend',
};

/**
 * Format duration in minutes to human-readable string (German)
 * Rounds to nearest minute for display purposes
 */
export function formatDuration(minutes: number): string {
  // Round to nearest minute for display (prevents long decimal numbers)
  const totalMins = Math.round(minutes);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;

  if (hours === 0) {
    return `${mins} Min.`;
  }

  if (mins === 0) {
    return `${hours} Std.`;
  }

  return `${hours} Std. ${mins} Min.`;
}

/** From and to, „seit“ a running start, „ab“ a start whose end is missing, „bis“ an end without a start. */
export function intervalSpanLabel(interval: RecordedInterval): string {
  switch (interval.state) {
    case 'closed':
      return `${formatBerlin(interval.start.timestamp, 'time')}–${formatBerlin(interval.end.timestamp, 'time')}`;
    case 'running':
      return `seit ${formatBerlin(interval.start.timestamp, 'time')}`;
    case 'unclosed':
      return `ab ${formatBerlin(interval.start.timestamp, 'time')}`;
    case 'unopened':
      return `bis ${formatBerlin(interval.end.timestamp, 'time')}`;
  }
}

/** The whole minutes, as the clock shows them (seconds dropped), or why there are none. */
export function intervalDurationLabel(interval: RecordedInterval): string {
  switch (interval.state) {
    case 'closed':
      return formatDuration(Math.floor(intervalMinutes(interval)));
    case 'running':
      return 'läuft';
    case 'unclosed':
      return 'Ende fehlt';
    case 'unopened':
      return 'Beginn fehlt';
  }
}
