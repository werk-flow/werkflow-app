import type { FailureSentence } from '@werkflow/copy/action-messages';
import { INVOICE_CHECK_UNAVAILABLE_MESSAGE } from '@/lib/invoices/types';

// The German sentence of each refusal the invoice actions answer
// (lib/invoices/actions.ts, issue-actions.ts, cancel-actions.ts, release-actions.ts,
// batch-release-actions.ts). Shared codes take their sentence from
// lib/action-messages.ts.
export const INVOICE_FAILURE_MESSAGES = {
  client_not_found: 'Den Kunden gibt es nicht mehr. Wähle einen anderen.',
  client_archived: 'Der Kunde ist archiviert. Stelle ihn zuerst wieder her oder wähle einen anderen.',
  work_not_found: 'Das gewählte Vorhaben gehört nicht zu diesem Kunden. Wähle es neu.',
  invoice_not_found: 'Diese Rechnung gibt es nicht mehr.',
  invoice_not_draft: 'Die Rechnung ist kein Entwurf mehr und lässt sich nicht mehr ändern.',
  stale_version: 'Jemand hat die Rechnung inzwischen geändert. Lade die Seite neu und prüfe die Änderungen.',
  save_failed: 'Die Rechnung konnte nicht gespeichert werden. Bitte versuche es erneut.',
  delete_failed: 'Der Entwurf konnte nicht gelöscht werden. Bitte versuche es erneut.',
  invoice_incomplete: 'Der Rechnung fehlen noch Positionen oder das Leistungsdatum.',
  invoice_work_required:
    'Diese Rechnung hat keinen Auftrag und kein Projekt mehr. Einen Entwurf kannst du löschen, eine ausgestellte Rechnung nur stornieren.',
  invoice_final_issued:
    'Für diesen Auftrag oder dieses Projekt steht schon eine Schlussrechnung. Storniere sie zuerst, wenn noch etwas abzurechnen ist.',
  invoice_other_recipient_instalment: ({ blockingInstalmentNumber }) => {
    const number = typeof blockingInstalmentNumber === 'string' ? ` ${blockingInstalmentNumber}` : '';
    return `Die Abschlagsrechnung${number} wurde für einen anderen Kunden oder Rechnungsempfänger ausgestellt. Prüfe sie, bevor du die Schlussrechnung ausstellst.`;
  },
  invoice_deductions_moved:
    'Inzwischen wurde eine Anzahlung oder ein Abschlag dieses Auftrags ausgestellt oder storniert. Lade die Seite neu und prüfe die Abzüge.',
  invoice_deposit_changed:
    'Die Grundlage für die Anzahlung hat sich inzwischen geändert. Versuche es erneut.',
  invoice_skonto_moved:
    'Das Skonto für Anzahlung dieser Schlussrechnung hat sich inzwischen geändert. Lade die Seite neu und prüfe es.',
  invoice_final_negative: 'Die abgezogenen Anzahlungen und Abschläge übersteigen die Gesamtleistung.',
  invoice_deductions_exceeded: 'Eine Schlussrechnung zieht höchstens 100 Anzahlungen und Abschläge ab.',
  invoice_deducted:
    'Eine Schlussrechnung zieht diese Rechnung ab. Storniere zuerst die Schlussrechnung, dann diese Rechnung.',
  invoice_not_issued: 'Die Rechnung ist noch ein Entwurf.',
  billing_position_invoiced:
    'Eine Position dieser Rechnung steht schon auf einer anderen ausgestellten Rechnung. Entferne sie hier oder storniere die andere Rechnung zuerst.',
  invoice_check_unavailable: INVOICE_CHECK_UNAVAILABLE_MESSAGE,
  issue_failed: 'Die Rechnung konnte nicht ausgestellt werden. Bitte versuche es erneut.',
  invoice_cancelled: 'Die Rechnung ist bereits storniert.',
  invoice_is_storno: 'Eine Stornorechnung lässt sich nicht stornieren.',
  invoice_not_cancellable: 'Eine Gutschrift mit negativem Betrag lässt sich nicht stornieren.',
  invoice_number_moved: 'Gerade wurden mehrere andere Rechnungen ausgestellt. Bitte versuche es noch einmal.',
  invoice_numbers_exhausted: 'Der Nummernkreis ist ausgeschöpft: Es gibt keine weitere Rechnungsnummer.',
  cancel_failed: 'Die Rechnung konnte nicht storniert werden. Bitte versuche es erneut.',
  invoice_submitted:
    'Die Rechnung liegt zur Freigabe vor und lässt sich nicht ändern. Ein Admin gibt sie frei oder zurück.',
  invoice_not_submitted: 'Die Rechnung liegt nicht mehr zur Freigabe vor. Lade die Seite neu.',
  invoice_release_required:
    'Rechnungen brauchen eine Freigabe: Nur Admins stellen Rechnungen aus und stornieren sie. Lade die Seite neu.',
  invoice_release_off:
    'Rechnungen brauchen keine Freigabe mehr. Lade die Seite neu und stelle die Rechnung selbst aus.',
  submit_failed: 'Die Rechnung konnte nicht vorgelegt werden. Bitte versuche es erneut.',
  return_failed: 'Die Rechnung konnte nicht zurückgegeben werden. Bitte versuche es erneut.',
  release_set_changed:
    'Inzwischen wurde eine dieser Rechnungen freigegeben, zurückgegeben oder geändert. Schließe den Dialog, prüfe die Liste und gib erneut frei.',
  invoice_unusual: 'Die Rechnung fällt inzwischen auf. Öffne sie und prüfe, was sich geändert hat.',
  issue_unconfirmed: 'Ob die Rechnung ausgestellt wurde, ist unklar. Öffne sie und prüfe ihren Status.',
  batch_release_failed: 'Die Rechnungen konnten nicht freigegeben werden. Bitte versuche es erneut.',
  batch_release_lost:
    'Die Antwort ist nicht angekommen. Drücke noch einmal „Freigeben“: Schon ausgestellte Rechnungen werden nicht doppelt ausgestellt.',
  original_failed: 'Der Beleg konnte nicht erstellt werden. Bitte versuche es in einem Moment erneut.',
} satisfies Readonly<Record<string, string | FailureSentence>>;
