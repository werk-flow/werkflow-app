import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { ISSUE_SNAPSHOT } from '@/lib/testing/invoice-arbitraries';
import { issuedInvoiceArbitrary } from '@/lib/testing/issued-invoice-arbitraries';

import { importLoadingSaxon } from '@/lib/invoicing/fixtures/saxon-import';

// Load Saxon before the renderer, with the same Bun workaround as check-en16931.test.ts.
await importLoadingSaxon(() => import('@/lib/invoicing/check-en16931'));
const { calculatedInvoiceOf } = await import('./original');

// Property tests of the finalized original's amount guard. Database immutability is proved by
// supabase/tests/invoice_issue.sql and supabase/tests/invoice_final.sql. A later rendering either
// agrees with the frozen totals or fails visibly, including a Schlussrechnung and its deductions.
test('a finalized original renders its stored amounts or refuses a changed tax or gross total', () => {
  fc.assert(
    fc.property(issuedInvoiceArbitrary, fc.integer({ min: 1, max: 100_000_000 }), (invoice, difference) => {
      const frozen = structuredClone(invoice);
      const issue = { number: invoice.invoiceNumber, issueDate: invoice.issueDate };
      const calculated = calculatedInvoiceOf(invoice, ISSUE_SNAPSHOT, issue);
      expect(calculated).not.toBeNull();
      expect(calculated?.totals.lineNetCents).toBe(invoice.lineNetCents);
      expect(calculated?.totals.taxCents).toBe(invoice.taxCents);
      expect(calculated?.totals.grossCents).toBe(invoice.grossCents);
      for (const field of ['taxCents', 'grossCents'] as const) {
        for (const sign of [-1, 1]) {
          expect(() =>
            calculatedInvoiceOf(
              { ...invoice, [field]: invoice[field] + sign * difference },
              ISSUE_SNAPSHOT,
              issue,
            ),
          ).toThrow('invoice_totals_mismatch');
        }
      }
      expect(() =>
        calculatedInvoiceOf(
          {
            ...invoice,
            lines: [
              ...invoice.lines,
              {
                name: 'Zusätzliche Position',
                description: '',
                quantity: '1',
                unit: 'piece',
                unitPriceCents: difference,
                priceQuantity: 1,
                taxRateBasisPoints: 0,
                netCents: difference,
                source: null,
              },
            ],
          },
          ISSUE_SNAPSHOT,
          issue,
        ),
      ).toThrow('invoice_totals_mismatch');
      expect(invoice).toEqual(frozen);
    }),
  );
});
