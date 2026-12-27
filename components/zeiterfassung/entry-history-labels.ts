import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import type { EntryWithProfile } from './entry-history-read';

// The labels of the Verlauf's entry rows (entry-history.tsx).

export const ENTRY_TYPE_LABELS: Readonly<Record<TimeEntryType, string>> = {
  clock_in: 'Einstempeln',
  clock_out: 'Ausstempeln',
  break_start: 'Pause starten',
  break_end: 'Pause beenden',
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
  if (!entry.activityKind) return ENTRY_TYPE_LABELS[entry.entryType];
  // A break end carries the activity that resumes there.
  const kind = entry.entryType === 'break_end' ? 'break' : entry.activityKind;
  const direction = entry.entryType === 'clock_in' || entry.entryType === 'break_start' ? 'Start' : 'Ende';
  return `${activityLabels[kind]} · ${direction}`;
}

/** The entry's person, or „Unbekannt“ when the profile carries no name. */
export function getEntryHistoryDisplayName(entry: EntryWithProfile): string {
  if (entry.firstName || entry.lastName) {
    return `${entry.firstName || ''} ${entry.lastName || ''}`.trim();
  }
  return 'Unbekannt';
}
