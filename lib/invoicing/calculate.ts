// The arithmetic of the invoice core, per EN 16931: each line amount is
// rounded once by the shared line rule, VAT is computed per category and rate
// on the sum of that rate's line amounts (BR-CO-17), and the totals are sums
// of those (BR-CO-10 to BR-CO-16). Integer cents throughout.

import { addLocalDays } from '@/lib/date-time/berlin';
import { lineAmountCents } from '@/lib/inventory/line-amount';

import type {
  CalculatedInvoice,
  InvoiceAllowance,
  InvoiceAllowanceRow,
  InvoiceDeduction,
  InvoiceDraft,
  InvoicePayment,
  InvoiceTax,
  InvoiceTaxSubtotal,
} from './model';

/** The rate in basis points: zero for a zero rate and an exemption. */
export function taxRateBasisPoints(tax: InvoiceTax): number {
  return tax.category === 'S' ? tax.rateBasisPoints : 0;
}

/**
 * What an invoice's balance asks of the buyer: an amount `due`, nothing
 * because a recorded payment settled it (`paid`), nothing at all (`zero`), or
 * a `credit` such as a Storno. Only `paid` says that a payment was made.
 */
export function balanceOf({
  paidCents,
  dueCents,
}: CalculatedInvoice['totals']): 'due' | 'paid' | 'zero' | 'credit' {
  if (dueCents > 0) return 'due';
  if (dueCents < 0) return 'credit';
  return paidCents > 0 ? 'paid' : 'zero';
}

/**
 * basis × rate ÷ 10 000, rounded half away from zero; the basis may be
 * negative. The product is exact at any size; a result beyond the safe
 * integer range is refused.
 */
export function taxCentsOf(basisCents: number, rateBasisPoints: number): number {
  if (!Number.isSafeInteger(basisCents) || !Number.isSafeInteger(rateBasisPoints)) {
    throw new RangeError('The tax basis is too large.');
  }
  const exact =
    (BigInt(Math.abs(basisCents)) * BigInt(rateBasisPoints) * BigInt(2) + BigInt(10_000)) / BigInt(20_000);
  const rounded = Number(exact);
  if (!Number.isSafeInteger(rounded)) throw new RangeError('The tax basis is too large.');
  // A negative basis whose tax rounds to nothing owes 0, never -0.
  return basisCents < 0 && rounded > 0 ? -rounded : rounded;
}

/** a + b, refused when the sum leaves the safe integer range, where a cent could be lost. */
function safeSum(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('An invoice sum exceeds the safe integer range.');
  return sum;
}

/** One breakdown row per category and rate; an exemption keeps one reason. */
function taxKey(tax: InvoiceTax): string {
  return `${tax.category}:${taxRateBasisPoints(tax)}`;
}

/** The draft's payment: its `payment`, or its payee as a credit transfer. */
function paymentOf({ payee, payment }: Pick<InvoiceDraft, 'payee' | 'payment'>): InvoicePayment | null {
  if (payee && payment) throw new RangeError('A draft names a payee or a payment, not both.');
  if (payee) return { kind: 'credit-transfer', payee };
  return payment ?? null;
}

/** The VAT row of `tax` in `rows`, added when missing; an exemption keeps one reason. */
function rowOf(rows: Map<string, InvoiceTaxSubtotal>, tax: InvoiceTax): InvoiceTaxSubtotal {
  const key = taxKey(tax);
  const row = rows.get(key);
  if (!row) {
    const added = { tax, basisCents: 0, taxCents: 0 };
    rows.set(key, added);
    return added;
  }
  if (row.tax.category === 'E' && tax.category === 'E' && row.tax.exemptionReason !== tax.exemptionReason) {
    throw new RangeError('All exempt lines of one invoice share one exemption reason.');
  }
  return row;
}

/** `19 %`, `7,5 %`, or `steuerfrei`. */
function taxLabel(tax: InvoiceTax): string {
  if (tax.category === 'E') return 'steuerfrei';
  return `${String(taxRateBasisPoints(tax) / 100).replace('.', ',')} %`;
}

/**
 * The deduction lines of one deducted invoice: one per VAT row, its net
 * subtracted at a price of the net's magnitude (a price is never negative,
 * BR-27), named after the invoice and, with several rows, the rate.
 */
function deductionLines(deduction: InvoiceDeduction, firstId: number): CalculatedInvoice['lines'] {
  return deduction.amounts.map((amount, index) => ({
    id: `A${firstId + index}`,
    name: deduction.amounts.length > 1 ? `${deduction.name}, ${taxLabel(amount.tax)}` : deduction.name,
    description: '',
    quantity: amount.basisCents < 0 ? '1' : '-1',
    unitCode: 'C62',
    unitPriceCents: Math.abs(amount.basisCents),
    priceQuantity: 1,
    tax: amount.tax,
    netCents: amount.basisCents === 0 ? 0 : -amount.basisCents,
  }));
}

/**
 * The allowance on each VAT row of the own lines whose net is not zero: that
 * net times the percentage, rounded half away from zero once per row, as a
 * line is. The rows are the whole work's before any deduction.
 */
function allowanceRows(
  allowance: InvoiceAllowance | null,
  rows: readonly InvoiceTaxSubtotal[],
): InvoiceAllowanceRow[] {
  if (!allowance) return [];
  const { percentBasisPoints } = allowance;
  if (!Number.isInteger(percentBasisPoints) || percentBasisPoints < 1 || percentBasisPoints > 10000) {
    throw new RangeError('An allowance lies between 0.01 and 100 percent.');
  }
  return rows
    .filter((row) => row.basisCents !== 0)
    .map((row) => ({
      ...allowance,
      tax: row.tax,
      basisCents: row.basisCents,
      amountCents: taxCentsOf(row.basisCents, percentBasisPoints),
    }));
}

/**
 * Every amount of the draft, computed. A draft without lines, with a bad
 * quantity, with a sum beyond the safe integer range, with both a payee and
 * a payment, or with a paid amount that is negative, not whole cents or above
 * the gross throws a RangeError.
 *
 * An allowance comes off each VAT row of the own lines (BG-20), and that
 * row's VAT is computed on the reduced net (BR-S-08).
 *
 * A final invoice's deductions follow its lines as deduction lines. Its VAT
 * per row is the whole work's, computed on its own lines after the allowance, less each deducted
 * invoice's VAT as issued, so the printed whole work, the deductions and the
 * remainder agree to the cent. That remainder may differ by a few cents from
 * its basis times the rate, which EN 16931 tolerates up to one unit (BR-CO-17).
 */
export function calculateInvoice(draft: InvoiceDraft): CalculatedInvoice {
  const {
    payee,
    payment: draftPayment,
    paidCents = 0,
    deductions = [],
    allowance = null,
    lines: draftLines,
    ...rest
  } = draft;
  if (draftLines.length === 0) throw new RangeError('An invoice has at least one line.');
  const payment = paymentOf({ payee, payment: draftPayment });
  const ownLines = draftLines.map((line) => ({
    ...line,
    netCents: lineAmountCents(line.quantity, line.unitPriceCents, line.priceQuantity),
  }));

  const workRows = new Map<string, InvoiceTaxSubtotal>();
  for (const line of ownLines) {
    const row = rowOf(workRows, line.tax);
    row.basisCents = safeSum(row.basisCents, line.netCents);
  }
  const allowances = allowanceRows(allowance, [...workRows.values()]);
  const work = [...workRows.values()].map((row) => {
    const allowed = allowances.find((entry) => taxKey(entry.tax) === taxKey(row.tax))?.amountCents ?? 0;
    const basisCents = safeSum(row.basisCents, -allowed);
    return { tax: row.tax, basisCents, taxCents: taxCentsOf(basisCents, taxRateBasisPoints(row.tax)) };
  });

  const rows = new Map(work.map((row) => [taxKey(row.tax), { ...row }]));
  let nextDeductionId = 1;
  const deducted: CalculatedInvoice['lines'] = [];
  for (const deduction of deductions) {
    deducted.push(...deductionLines(deduction, nextDeductionId));
    nextDeductionId += deduction.amounts.length;
    for (const amount of deduction.amounts) {
      const row = rowOf(rows, amount.tax);
      row.basisCents = safeSum(row.basisCents, -amount.basisCents);
      row.taxCents = safeSum(row.taxCents, -amount.taxCents);
    }
  }
  const taxSubtotals = [...rows.values()];
  const lines = [...ownLines, ...deducted];

  const sumOf = (cents: readonly number[]) => cents.reduce((sum, value) => safeSum(sum, value), 0);
  const ownNetCents = sumOf(ownLines.map((line) => line.netCents));
  const ownTaxCents = sumOf(work.map((row) => row.taxCents));
  const allowanceCents = sumOf(allowances.map((entry) => entry.amountCents));
  const lineNetCents = sumOf(lines.map((line) => line.netCents));
  const taxBasisCents = safeSum(lineNetCents, -allowanceCents);
  const taxCents = sumOf(taxSubtotals.map((row) => row.taxCents));
  const grossCents = safeSum(taxBasisCents, taxCents);
  if (!Number.isSafeInteger(paidCents) || paidCents < 0 || paidCents > Math.max(grossCents, 0)) {
    throw new RangeError('The paid amount lies between zero and the gross amount.');
  }
  return {
    ...rest,
    payment,
    lines,
    deductions,
    allowances,
    dueDate: addLocalDays(draft.issueDate, draft.paymentTerms.dueInDays),
    undeducted: {
      taxSubtotals: work,
      lineNetCents: ownNetCents,
      allowanceCents,
      taxBasisCents: safeSum(ownNetCents, -allowanceCents),
      taxCents: ownTaxCents,
      grossCents: safeSum(safeSum(ownNetCents, -allowanceCents), ownTaxCents),
    },
    taxSubtotals,
    totals: {
      lineNetCents,
      allowanceCents,
      taxBasisCents,
      taxCents,
      grossCents,
      paidCents,
      dueCents: grossCents - paidCents,
    },
  };
}
