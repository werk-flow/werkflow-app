import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { finalInvoiceDraftArbitrary, roundHalfAwayFromZero } from '@/lib/testing/invoice-arbitraries';
import { STANDARD_RATE_INVOICE } from './fixtures/reference-invoices';
import { calculateInvoice, taxRateBasisPoints } from './calculate';
import type { InvoiceTax } from './model';

// Property tests (docs/technical/testing.md, "Property tests") of a final invoice
// (docs/features/commercial-and-finance.md, "Schlussrechnung"): the whole work's VAT per rate
// on its own lines after any Skonto für Anzahlung, less each deducted instalment's VAT as it was issued,
// and the remainder stays
// inside EN 16931's tolerance. lib/document-rendering/final-invoice.property.test.ts holds the PDF
// to the e-invoice.

const rateKey = (tax: InvoiceTax): string => `${tax.category}:${taxRateBasisPoints(tax)}`;

describe('A final invoice', () => {
  test('matches the guard’s SQL numeric round(sum_net * basis_points / 10000) for signed nets and rates', () => {
    // The unit runner has no database. Mirror PostgreSQL's exact numeric quotient and half-away-from-zero
    // round with the shared BigInt quotient/remainder oracle, never JavaScript's Math.round.
    // guard_final_invoice applies this expression after grouping by category and rate, not per line.
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }), { minLength: 1, maxLength: 30 }),
        fc.integer({ min: 0, max: 9999 }),
        (nets, rate) => {
          const tax: InvoiceTax = rate === 0 ? { category: 'Z' } : { category: 'S', rateBasisPoints: rate };
          const invoice = calculateInvoice({
            ...STANDARD_RATE_INVOICE,
            lines: nets.map((net, index) => ({
              id: String(index + 1),
              name: 'Leistung',
              description: '',
              quantity: net < 0 ? '-1' : '1',
              unitCode: 'C62',
              unitPriceCents: Math.abs(net),
              priceQuantity: 1,
              tax,
            })),
          });
          const sumNet = nets.reduce((sum, net) => sum + BigInt(net), BigInt(0));
          const sqlTax = Number(roundHalfAwayFromZero(sumNet * BigInt(rate), BigInt(10_000)));
          expect(invoice.totals.taxCents).toBe(sqlTax);
        },
      ),
      {
        examples: [
          [[50], 1900],
          [[-50], 1900],
          [[2, 2], 1900],
          [[-2, -2], 1900],
          [[50, -50], 700],
        ],
      },
    );
  });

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
          allowanceCents: work.totals.allowanceCents,
          taxBasisCents: work.totals.taxBasisCents,
          taxCents: work.totals.taxCents,
          grossCents: work.totals.grossCents,
        });
        const deducted = (draft.deductions ?? []).flatMap((deduction) => deduction.amounts);
        const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
        expect(final.totals.lineNetCents).toBe(
          work.totals.lineNetCents - sum(deducted.map((row) => row.basisCents)),
        );
        expect(final.totals.taxCents).toBe(work.totals.taxCents - sum(deducted.map((row) => row.taxCents)));
        expect(final.totals.grossCents).toBe(final.totals.taxBasisCents + final.totals.taxCents);
      }),
    );
  });

  test('takes the Skonto per rate on the whole work’s net, rounded once, and taxes the reduced net', () => {
    fc.assert(
      fc.property(finalInvoiceDraftArbitrary, (draft) => {
        const final = calculateInvoice(draft);
        const work = calculateInvoice({ ...draft, deductions: [], allowance: null });
        const percent = BigInt(draft.allowance?.percentBasisPoints ?? 0);
        const expected = work.taxSubtotals
          .filter((row) => draft.allowance && row.basisCents !== 0)
          .map((row) => ({
            key: rateKey(row.tax),
            basisCents: row.basisCents,
            amountCents: Number(roundHalfAwayFromZero(BigInt(row.basisCents) * percent, BigInt(10_000))),
          }));
        expect(
          final.allowances.map((row) => ({
            key: rateKey(row.tax),
            basisCents: row.basisCents,
            amountCents: row.amountCents,
          })),
        ).toEqual(expected);
        for (const row of final.undeducted.taxSubtotals) {
          const allowed = expected.find((entry) => entry.key === rateKey(row.tax))?.amountCents ?? 0;
          const net =
            (work.taxSubtotals.find((entry) => rateKey(entry.tax) === rateKey(row.tax))?.basisCents ?? 0) -
            allowed;
          expect(row.basisCents).toBe(net);
          expect(row.taxCents).toBe(
            Number(roundHalfAwayFromZero(BigInt(net) * BigInt(taxRateBasisPoints(row.tax)), BigInt(10_000))),
          );
        }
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
