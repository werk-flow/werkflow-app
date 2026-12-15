import type { TimeEntry, TimeEntryStatus } from '@/lib/time-tracking/types';
import { ENTRY_TYPE_LABELS } from './own-entry-changes';
import type { EntryWithProfile } from './entry-history-read';

// The labels of the Verlauf's entry rows (entry-history.tsx).

export const STATUS_LABELS: Record<TimeEntryStatus, string> = {
  approved: 'Genehmigt',
  pending: 'Ausstehend',
  rejected: 'Abgelehnt',
  pending_delete: 'Löschung ausstehend',
};

export function getEntryTypeLabel(entry: TimeEntry): string {
  const activityLabels = {
    work: 'Arbeit',
    travel: 'Fahrt',
    break: 'Pause',
    standby: 'Bereitschaft',
    callout: 'Notdienst',
    internal_activity: 'Interne Tätigkeit',
  } as const;
  const direction = entry.entryType === 'clock_in' || entry.entryType === 'break_start' ? 'Start' : 'Ende';
  if (entry.activityKind) return `${activityLabels[entry.activityKind]} · ${direction}`;
  return ENTRY_TYPE_LABELS[entry.entryType];
}

/** The entry's person, or „Unbekannt“ when the profile carries no name. */
export function getEntryHistoryDisplayName(entry: EntryWithProfile): string {
  if (entry.firstName || entry.lastName) {
    return `${entry.firstName || ''} ${entry.lastName || ''}`.trim();
  }
  return 'Unbekannt';
}
