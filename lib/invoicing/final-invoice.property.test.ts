import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { finalInvoiceDraftArbitrary, roundHalfAwayFromZero } from '@/lib/testing/invoice-arbitraries';
import { calculateInvoice, taxRateBasisPoints } from './calculate';
import type { InvoiceTax } from './model';

// Property tests (docs/technical/testing.md, "Property tests") of a final invoice
// (docs/features/commercial-and-finance.md, "Schlussrechnung"): the whole work's VAT per rate
// on its own lines, less each deducted instalment's VAT as it was issued, and the remainder stays
// inside EN 16931's tolerance. lib/document-rendering/final-invoice.property.test.ts holds the PDF
// to the e-invoice.

const rateKey = (tax: InvoiceTax): string => `${tax.category}:${taxRateBasisPoints(tax)}`;

describe('A final invoice', () => {
  test('owes per rate the whole work’s VAT less each deducted VAT, on the work’s net less the deducted net', () => {
    fc.assert(
      fc.property(finalInvoiceDraftArbitrary, (draft) => {
        const work = calculateInvoice({ ...draft, deductions: [] });
        const final = calculateInvoice(draft);
        const expected = new Map(work.taxSubtotals.map((row) => [rateKey(row.tax), { ...row }]));
        for (const amount of (draft.deductions ?? []).flatMap((deduction) => deduction.amounts)) {
          const row = expected.get(rateKey(amount.tax)) ?? { tax: amount.tax, basisCents: 0, taxCents: 0 };
          row.basisCents -= amount.basisCents;
          row.taxCents -= amount.taxCents;
          expected.set(rateKey(amount.tax), row);
        }
        expect(new Map(final.taxSubtotals.map((row) => [rateKey(row.tax), row]))).toEqual(expected);
        expect(final.undeducted).toEqual({
          taxSubtotals: work.taxSubtotals,
          lineNetCents: work.totals.lineNetCents,
          taxCents: work.totals.taxCents,
          grossCents: work.totals.grossCents,
        });
        const deducted = (draft.deductions ?? []).flatMap((deduction) => deduction.amounts);
        const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
        expect(final.totals.lineNetCents).toBe(
          work.totals.lineNetCents - sum(deducted.map((row) => row.basisCents)),
        );
        expect(final.totals.taxCents).toBe(work.totals.taxCents - sum(deducted.map((row) => row.taxCents)));
        expect(final.totals.grossCents).toBe(final.totals.lineNetCents + final.totals.taxCents);
      }),
    );
  });

  test('differs per rate from its remaining net times the rate by at most half a cent per rounding, inside BR-CO-17', () => {
    fc.assert(
      fc.property(finalInvoiceDraftArbitrary, (draft) => {
        const final = calculateInvoice(draft);
        for (const row of final.taxSubtotals) {
          const rate = BigInt(taxRateBasisPoints(row.tax));
          const exact = Number(roundHalfAwayFromZero(BigInt(row.basisCents) * rate, BigInt(10_000)));
          // The work's rounding, each instalment's and the remainder's: half a cent each.
          const roundings = 2 + (draft.deductions ?? []).length;
          expect(Math.abs(row.taxCents - exact)).toBeLessThanOrEqual(Math.floor(roundings / 2));
          expect(Math.abs(row.taxCents - exact)).toBeLessThan(100);
        }
      }),
    );
  });
});
