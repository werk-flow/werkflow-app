import { draftAmounts } from './amounts';
import { allowancePercentOf } from './prepayment-skonto';
import { MAX_DEDUCTED_INSTALMENTS, type InvoiceDetail } from './types';

// Which submitted invoice stands out in the Admin's release list, and why
// (werk-flow/werkflow-planning#681). Pure: the release list shows the reasons
// and the batch release issues only invoices without one. A new reason needs
// a recorded decision; the list stays short so that a normal day asks the
// Admin for no decision. Unit-tested in unusual.test.ts.
// Deduction overflow stands out because the reader cannot supply a complete total.

const UNUSUAL_REASONS = [
  'negative_total',
  'credit_line',
  'undeducted_instalments',
  'too_many_instalments',
  'correction',
  'other_recipient',
] as const;
export type UnusualReason = (typeof UNUSUAL_REASONS)[number];

/** The facts of a draft the rule reads, as the invoice reader answers them. */
export type UnusualFacts = Pick<
  InvoiceDetail,
  | 'id'
  | 'kind'
  | 'lines'
  | 'deductions'
  | 'allowances'
  | 'deductibleCount'
  | 'nonDeductibleCount'
  | 'chain'
  | 'client'
  | 'recipient'
>;

/** Gross after Skonto and deductions, or null when the reader could not supply all deductions. */
export function issuedGrossCentsOf(
  invoice: Pick<UnusualFacts, 'kind' | 'lines' | 'deductions' | 'allowances' | 'deductibleCount'>,
): number | null {
  if (invoice.kind !== 'schlussrechnung') return draftAmounts(invoice.lines).totals.grossCents;
  if (invoice.deductibleCount > MAX_DEDUCTED_INSTALMENTS) return null;
  return draftAmounts(invoice.lines, invoice.deductions, allowancePercentOf(invoice.allowances)).totals
    .grossCents;
}

/** Why the draft stands out, in the order of UNUSUAL_REASONS; empty when it is unremarkable. */
export function unusualReasonsOf(invoice: UnusualFacts): UnusualReason[] {
  const grossCents = issuedGrossCentsOf(invoice);
  const holds: Record<UnusualReason, boolean> = {
    negative_total: grossCents !== null && grossCents < 0,
    credit_line: invoice.lines.some((line) => Number(line.quantity) < 0),
    undeducted_instalments: invoice.kind === 'schlussrechnung' && invoice.nonDeductibleCount > 0,
    too_many_instalments: grossCents === null,
    correction: invoice.chain.some((entry) => entry.id === invoice.id && entry.kind === 'korrektur'),
    other_recipient: invoice.recipient.id !== invoice.client.id,
  };
  return UNUSUAL_REASONS.filter((reason) => holds[reason]);
}
