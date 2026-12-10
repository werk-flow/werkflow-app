import { calculateInvoice, taxCentsOf, taxRateBasisPoints } from '@/lib/invoicing/calculate';
import type { CalculatedInvoice, InvoiceDeduction, InvoiceParty, InvoiceTax } from '@/lib/invoicing/model';
import { formatGermanDate } from '@/lib/utils';
import { coreAllowanceOf } from './prepayment-skonto';
import {
  INVOICE_KIND_LABELS,
  type InstalmentKind,
  type InvoiceAllowanceEntry,
  type InvoiceDeductionEntry,
  type InvoiceLineValues,
  type InvoiceTaxRate,
  type InvoiceTotals,
} from './types';

// The amounts of a draft come from the one invoice core (lib/invoicing/):
// each line by the shared line rule, VAT per rate on the sum of that rate's
// lines. The editor shows them while the office types; the server computes
// them again from the parsed input and stores what it computed.

// The amounts depend on the lines only; issuing maps the real seller, buyer,
// date and terms (werk-flow/werkflow-planning#457).
const NO_PARTY: InvoiceParty = {
  name: '',
  address: { lines: [''], postalCode: '', city: '', countryCode: 'DE' },
  vatId: null,
  email: null,
};

export type DraftAmounts = Pick<CalculatedInvoice, 'taxSubtotals' | 'undeducted'> & {
  lineNetCents: number[];
  /** A Schlussrechnung's Skonto für Anzahlung per VAT rate; empty without one. */
  allowances: InvoiceAllowanceEntry[];
  /** As stored: `lineNetCents` is the net the VAT is computed on, the lines less any allowance. */
  totals: InvoiceTotals;
};

const NO_DATE = '2000-01-01';

/**
 * The largest line amount a draft takes: ten billion euros. With at most 500
 * lines every sum the core forms stays an exact integer, so no cent is lost
 * between lines that cancel out.
 */
export const MAX_LINE_NET_CENTS = 1_000_000_000_000;

/** A line's VAT as the core models it: a rate, or 0 % as a zero rate. */
export function invoiceTaxOf(taxRateBasisPoints: number): InvoiceTax {
  return taxRateBasisPoints === 0
    ? { category: 'Z' }
    : { category: 'S', rateBasisPoints: taxRateBasisPoints };
}

/**
 * A Schlussrechnung's deductions as the core takes them, one per instalment in
 * their order, each named after the instalment; `sign` -1 negates them, as a
 * Stornorechnung does.
 */
export function coreDeductionsOf(
  entries: readonly InvoiceDeductionEntry[],
  sign: 1 | -1 = 1,
): InvoiceDeduction[] {
  const byInvoice = new Map<string, InvoiceDeduction>();
  for (const entry of entries) {
    const deduction = byInvoice.get(entry.invoiceId) ?? {
      invoice: { number: entry.invoiceNumber, issueDate: entry.issueDate },
      name: `Abzug ${INVOICE_KIND_LABELS[entry.kind]} ${entry.invoiceNumber} vom ${formatGermanDate(entry.issueDate)}`,
      amounts: [],
    };
    deduction.amounts.push({
      tax: invoiceTaxOf(entry.taxRateBasisPoints),
      basisCents: entry.netCents === 0 ? 0 : sign * entry.netCents,
      taxCents: entry.taxCents === 0 ? 0 : sign * entry.taxCents,
    });
    byInvoice.set(entry.invoiceId, deduction);
  }
  return [...byInvoice.values()];
}

/** An issued instalment as a Schlussrechnung draft reads it: per rate the net of its lines, and its VAT. */
export type DeductibleInstalment = {
  invoiceId: string;
  invoiceNumber: string;
  issueDate: string;
  kind: InstalmentKind;
  taxCents: number;
  rates: Array<{ taxRateBasisPoints: InvoiceTaxRate; netCents: number }>;
};

/**
 * What a draft would deduct of each instalment: its VAT split by rate with
 * the core's rule, as the instalment computed it at issue. Throws when the
 * split does not add up to the instalment's stored VAT.
 */
export function deductionEntriesOf(instalments: readonly DeductibleInstalment[]): InvoiceDeductionEntry[] {
  return instalments.flatMap(({ rates, taxCents, ...instalment }) => {
    const entries = rates.map((rate) => ({
      ...instalment,
      ...rate,
      taxCents: taxCentsOf(rate.netCents, rate.taxRateBasisPoints),
    }));
    if (entries.reduce((sum, entry) => sum + entry.taxCents, 0) !== taxCents) {
      throw new RangeError('An instalment’s VAT per rate does not add up to its stored VAT.');
    }
    return entries;
  });
}

/**
 * Every amount of a draft's lines, and of a Schlussrechnung after its Skonto
 * für Anzahlung (`skontoBasisPoints`) and its deductions: `undeducted` is
 * then the whole work after the Skonto, `totals` what is left to pay. A draft
 * without lines totals zero. Throws a RangeError on a line the line rule
 * refuses or above the largest line amount.
 */
export function draftAmounts(
  lines: readonly InvoiceLineValues[],
  deductions: readonly InvoiceDeductionEntry[] = [],
  skontoBasisPoints: number | null = null,
): DraftAmounts {
  if (lines.length === 0) {
    const totals = { lineNetCents: 0, taxCents: 0, grossCents: 0 };
    return {
      lineNetCents: [],
      allowances: [],
      taxSubtotals: [],
      totals,
      undeducted: { ...totals, allowanceCents: 0, taxBasisCents: 0, taxSubtotals: [] },
    };
  }
  const calculated = calculateInvoice({
    typeCode: '380',
    number: '',
    issueDate: NO_DATE,
    currency: 'EUR',
    seller: { ...NO_PARTY, taxNumber: null, legalRegistrationId: null },
    buyer: NO_PARTY,
    deliverTo: null,
    delivery: { kind: 'date', date: NO_DATE },
    buyerReference: null,
    orderReference: null,
    precedingInvoice: null,
    paymentTerms: { dueInDays: 0, discount: null },
    payee: null,
    notes: [],
    deductions: coreDeductionsOf(deductions),
    allowance: coreAllowanceOf(skontoBasisPoints),
    lines: lines.map((line, index) => ({
      id: String(index + 1),
      name: line.name,
      description: line.description,
      quantity: line.quantity,
      // Not written anywhere: issuing maps the unit to its UN/ECE code.
      unitCode: line.unit,
      unitPriceCents: line.unitPriceCents,
      priceQuantity: line.priceQuantity,
      tax: invoiceTaxOf(line.taxRateBasisPoints),
    })),
  });
  // The office's own lines; a deduction line sums an issued instalment's lines.
  if (calculated.lines.slice(0, lines.length).some((line) => Math.abs(line.netCents) > MAX_LINE_NET_CENTS)) {
    throw new RangeError('A line amount exceeds ten billion euros.');
  }
  return {
    lineNetCents: calculated.lines.slice(0, lines.length).map((line) => line.netCents),
    allowances: calculated.allowances.map((allowance) => ({
      taxRateBasisPoints: taxRateBasisPoints(allowance.tax),
      percentBasisPoints: allowance.percentBasisPoints,
      basisCents: allowance.basisCents,
      amountCents: allowance.amountCents,
    })),
    taxSubtotals: calculated.taxSubtotals,
    undeducted: calculated.undeducted,
    totals: {
      lineNetCents: calculated.totals.taxBasisCents,
      taxCents: calculated.totals.taxCents,
      grossCents: calculated.totals.grossCents,
    },
  };
}

/** The amounts as `draftAmounts` gives them, or null for a line the line rule refuses: the office's input to fix. */
export function draftAmountsOrNull(...args: Parameters<typeof draftAmounts>): DraftAmounts | null {
  try {
    return draftAmounts(...args);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** The lines as the database stores them: each with its VAT category and the amount the server computed. */
export function storedDraftLines<Line extends InvoiceLineValues>(
  lines: readonly Line[],
  amounts: DraftAmounts,
): Array<Line & { taxCategory: 'S' | 'Z'; netCents: number }> {
  return lines.map((line, index) => {
    const taxCategory: 'S' | 'Z' = line.taxRateBasisPoints === 0 ? 'Z' : 'S';
    return { ...line, taxCategory, netCents: amounts.lineNetCents[index] ?? 0 };
  });
}
