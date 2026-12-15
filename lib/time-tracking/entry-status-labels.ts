import type { TimeEntryStatus } from './types';

/** The word for a Zeiteintrag's state, the same in the Zeiterfassung and the Kalender. */
export const TIME_ENTRY_STATUS_LABELS: Record<TimeEntryStatus, string> = {
  approved: 'Genehmigt',
  pending: 'Ausstehend',
  rejected: 'Abgelehnt',
  pending_delete: 'Löschung ausstehend',
};
