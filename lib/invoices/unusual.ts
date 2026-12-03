import { draftAmounts } from './amounts';
import type { InvoiceDetail } from './types';

// Which submitted invoice stands out in the Admin's release list, and why
// (werk-flow/werkflow-planning#681). Pure: the release list shows the reasons
// and the batch release issues only invoices without one. A new reason needs
// a recorded decision; the list stays short so that a normal day asks the
// Admin for no decision. Unit-tested in unusual.test.ts.

export const UNUSUAL_REASONS = [
  'negative_total',
  'credit_line',
  'undeducted_instalments',
  'correction',
  'other_recipient',
] as const;
export type UnusualReason = (typeof UNUSUAL_REASONS)[number];

export const UNUSUAL_REASON_LABELS: Record<UnusualReason, string> = {
  negative_total: 'Der Gesamtbetrag ist negativ.',
  credit_line: 'Sie enthält eine Gutschrift (negative Menge).',
  undeducted_instalments:
    'Die Schlussrechnung zieht Anzahlungen oder Abschläge des Vorhabens nicht ab, weil sie an einen anderen Empfänger gingen.',
  correction: 'Sie korrigiert eine stornierte Rechnung.',
  other_recipient: 'Der Rechnungsempfänger ist nicht der Kunde.',
};

/** The facts of a draft the rule reads, as the invoice reader answers them. */
export type UnusualFacts = Pick<
  InvoiceDetail,
  'id' | 'kind' | 'lines' | 'deductions' | 'nonDeductibleCount' | 'chain' | 'client' | 'recipient'
>;

/** The gross total a draft would issue with: a Schlussrechnung's is what is left after its deductions. */
export function issuedGrossCentsOf(invoice: Pick<UnusualFacts, 'kind' | 'lines' | 'deductions'>): number {
  const deductions = invoice.kind === 'schlussrechnung' ? invoice.deductions : [];
  return draftAmounts(invoice.lines, deductions).totals.grossCents;
}

/** Why the draft stands out, in the order of UNUSUAL_REASONS; empty when it is unremarkable. */
export function unusualReasonsOf(invoice: UnusualFacts): UnusualReason[] {
  const holds: Record<UnusualReason, boolean> = {
    negative_total: issuedGrossCentsOf(invoice) < 0,
    credit_line: invoice.lines.some((line) => Number(line.quantity) < 0),
    undeducted_instalments: invoice.kind === 'schlussrechnung' && invoice.nonDeductibleCount > 0,
    correction: invoice.chain.some((entry) => entry.id === invoice.id && entry.kind === 'korrektur'),
    other_recipient: invoice.recipient.id !== invoice.client.id,
  };
  return UNUSUAL_REASONS.filter((reason) => holds[reason]);
}
