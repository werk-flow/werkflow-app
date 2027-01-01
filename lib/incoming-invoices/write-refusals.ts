import { describeFailure } from '@werkflow/copy/action-messages';
import { invoiceAmountMismatch } from './finding-text';
import type { InvoiceRecord } from './record-schema';
import type { InvoiceReversals } from './reversal-read';

const decided =
  'Der aktuelle Stand lässt diese Änderung nicht zu. Lade die Rechnung neu und prüfe den Status.';
const unconfirmed =
  'WerkFlow konnte den Vorgang nicht bestätigen. Prüfe den aktuellen Stand und versuche es erneut.';
const refusals = {
  supplier_invoice_duplicate:
    'Diese Rechnung gibt es schon. Sieh sie dir an. Wenn du beide brauchst, gib einen Grund an.',
  stale_version: 'Jemand hat die Rechnung geändert. Vergleiche deine Eingaben mit der neuen Fassung.',
  attempt_changed: 'Diese Eingaben weichen vom ersten Versuch ab. Prüfe, was gespeichert ist.',
  supplier_invoice_decided: decided,
  decision_not_allowed: decided,
  supplier_not_found: 'Der Lieferant wurde nicht gefunden. Wähle ihn erneut aus.',
  supplier_invoice_not_found: 'Die Rechnung wurde nicht gefunden. Öffne die Liste der Eingangsrechnungen.',
  reason_required: 'Der Grund fehlt. Gib ihn bitte an.',
  invalid_input: 'Die Angaben sind unvollständig oder ungültig. Prüfe die markierten Felder.',
  not_authenticated: 'Melde dich erneut an.',
  no_active_org: 'Wähle deine Organisation.',
  not_authorized: 'Nur Admin und Büro dürfen Rechnungen prüfen. Wende dich an dein Büro.',
  supplier_missing: 'Der Lieferant fehlt. Ordne ihn zu.',
  amounts_do_not_add_up: invoiceAmountMismatch,
  credit_still_expected:
    'Zu dieser Rechnung wird noch eine Gutschrift erwartet oder es wurde bereits eine zugeordnet.',
  credit_note_in_use: 'Diese Gutschrift ist einer Rechnung zugeordnet.',
  supplier_invoice_set_off: 'Die Gutschrift wurde schon verrechnet.',
} satisfies Record<NonNullable<InvoiceRecord['approval_refusal']>, string> & Record<string, string>;

export function invoiceRefusalText(code: string, fallback: string = unconfirmed): string {
  return describeFailure(code, refusals, fallback);
}

const blockers = new Set(['credit_still_expected', 'credit_note_in_use', 'supplier_invoice_set_off']);
export const isReopeningRefusal = (code: string): boolean => blockers.has(code);

/** The first step that lets a document reopen. None while the page does not offer it. */
export function reopeningStep(
  { reopen_blocker: blocker, assignments }: InvoiceReversals,
  offered: { takeBack: boolean; giveUp: boolean; setOff: boolean },
): string | null {
  switch (blocker?.code) {
    case undefined:
      return null;
    case 'credit_still_expected':
      if (assignments.some((row) => !row.reversal))
        return offered.takeBack
          ? 'Nimm unter „Erwartete Gutschrift“ zuerst die Zuordnung der Gutschrift zurück.'
          : null;
      return offered.giveUp ? 'Wähle unter „Erwartete Gutschrift“ zuerst „Nicht mehr erwarten“.' : null;
    case 'credit_note_in_use':
      return 'Nimm unter „Erwartete Gutschrift“ zuerst die Zuordnung zur Rechnung zurück.';
    case 'supplier_invoice_set_off':
      return offered.setOff ? 'Nimm unter „Zahlungen“ zuerst die Verrechnung zurück.' : null;
  }
}
