import { describeFailure, SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';

export const ERROR_MESSAGES = {
  content_required: 'Bitte gib einen Text für den Schritt ein.',
  create_failed: 'Der Schritt konnte nicht erstellt werden.',
  update_failed: 'Der Schritt konnte nicht gespeichert werden.',
  delete_failed: 'Der Schritt konnte nicht gelöscht werden.',
  toggle_failed: 'Der Status konnte nicht geändert werden.',
  instruction_predecessor_incomplete: 'Schließe zuerst alle vorausgehenden Schritte ab.',
  instruction_item_stale_version: 'Der Schritt wurde inzwischen geändert. Die Ansicht wird aktualisiert.',
  reorder_failed: 'Die Reihenfolge der Schritte konnte nicht gespeichert werden.',
  invalid_reorder: 'Die Reihenfolge der Schritte ist nicht mehr aktuell.',
  item_not_found: 'Der Schritt wurde nicht gefunden.',
  job_not_found: 'Der Auftrag wurde nicht gefunden.',
} satisfies Record<string, string>;

export function getJobInstructionErrorMessage(error: string | undefined): string {
  const unexpected = SHARED_FAILURE_MESSAGES.unexpected_error;
  if (!error) return unexpected;
  return describeFailure(error, ERROR_MESSAGES, unexpected);
}

/** A lost answer leaves the outcome open, even when the optimistic row rolls back. */
export function unconfirmedStep(content: string, next: string): string {
  const name = content
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(.{48}).+$/u, '$1…');
  return `Keine Bestätigung für „${name}“. Prüfe den Schritt, sobald du wieder Netz hast. ${next}`;
}
