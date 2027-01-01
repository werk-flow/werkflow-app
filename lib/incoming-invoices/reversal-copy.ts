import { formatScreenEuroCents as money } from '@/lib/document-rendering/format';
import type { SupplierPayments } from './payment-read';
import type { InvoiceReversals } from './reversal-read';
import { invoiceRefusalText } from './write-refusals';

const things = {
  order: 'die Zuordnung der Bestellung',
  assignment: 'die Zuordnung der Gutschrift',
  setOff: 'die Verrechnung',
};
type Kind = keyof typeof things;
/** What the office opened. A refresh behind the dialog changes none of it. */
export type ReversalTarget = { kind: Kind; entryId: string; otherId?: string; description: string };

export const reversalTitle = (kind: Kind): string => things[kind].replace('die ', '') + ' zurücknehmen';
export const reversalDone = (kind: Kind): string =>
  things[kind].replace('die', 'Die') + ' ist zurückgenommen.';

/** The entry cannot be taken back any more: it is gone, or somebody has already done it. */
export const unavailableEntries: ReadonlySet<string> = new Set([
  'link_not_found',
  'entry_not_found',
  'expected_credit_not_found',
  'set_off_not_found',
]);
export function reversalFailure(kind: Kind, code: string, uncertain: boolean): string {
  if (unavailableEntries.has(code)) return 'Dieser Eintrag ist nicht verfügbar.';
  const retry = uncertain
    ? 'Es ist unklar, ob ' + things[kind] + ' zurückgenommen wurde. Versuche es mit denselben Angaben erneut.'
    : 'WerkFlow konnte ' + things[kind] + ' nicht zurücknehmen. Versuche es erneut.';
  return code === 'unexpected_error' ? retry : invoiceRefusalText(code, retry);
}

const numbered = (number: string | null) => number ?? 'ohne Nummer';

export function orderReversal(
  link: InvoiceReversals['order_links'][number],
  invoiceNumber: string | null,
  compared: boolean,
): ReversalTarget {
  const invoice = 'Rechnung ' + numbered(invoiceNumber);
  const order = 'Bestellung ' + numbered(link.order_number);
  return {
    kind: 'order',
    entryId: link.id,
    description: compared
      ? 'WerkFlow vergleicht ' + invoice + ' neu, diesmal ohne die manuelle Zuordnung zu ' + order + '.'
      : order + ' ist danach der ' + invoice + ' nicht mehr manuell zugeordnet.',
  };
}

export function assignmentReversal(
  row: InvoiceReversals['assignments'][number],
  otherId: string,
): ReversalTarget {
  const note = 'Gutschrift ' + numbered(row.credit_note_number);
  return {
    kind: 'assignment',
    entryId: row.id,
    otherId,
    description: `Für Rechnung ${numbered(row.invoice_number)} erwartest du die ${money(row.amount_cents)} aus ${note} wieder und bestehende Verrechnungen bleiben erhalten.`,
  };
}

export function setOffReversal(
  row: SupplierPayments['offsets'][number],
  documentNumber: string | null,
  owedCents: number,
): ReversalTarget {
  const own = numbered(documentNumber);
  const other = numbered(row.other_document_number);
  // An invoice with a negative total is the credit, so the kinds alone do not tell the two apart.
  const [invoice, note] = owedCents < 0 ? [other, own] : [own, other];
  return {
    kind: 'setOff',
    entryId: row.id,
    otherId: row.other_document_id,
    description: `WerkFlow berechnet die offenen Beträge von Rechnung ${invoice} und Gutschrift ${note} ohne die Verrechnung über ${money(row.amount_cents)} neu.`,
  };
}
