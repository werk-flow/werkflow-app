import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import { calculateInvoice } from '@/lib/invoicing/calculate';
import { toEn16931 } from '@/lib/invoicing/to-en16931';
import { invoiceDraftArbitrary } from '@/lib/testing/invoice-arbitraries';

import { readInvoiceXml } from './read-invoice';

// Property tests (docs/technical/testing.md, "Property tests"): a received invoice keeps every
// amount as its document states it.

const read = (xml: string) => readInvoiceXml(new TextEncoder().encode(xml));

describe('A received invoice', () => {
  test('reads back every amount and rate the invoice core wrote, and its sums hold', () => {
    fc.assert(
      fc.property(invoiceDraftArbitrary, (draft) => {
        const invoice = calculateInvoice(draft);
        const { values, findings } = read(toEn16931(invoice));
        expect(findings).toEqual([]);
        expect([values.net_cents, values.tax_cents, values.gross_cents]).toEqual([
          invoice.totals.taxBasisCents,
          invoice.totals.taxCents,
          invoice.totals.grossCents,
        ]);
        expect(values.lines.map((line) => line.net_cents)).toEqual(
          invoice.lines.map((line) => line.netCents),
        );
        expect(values.lines.map((line) => Number(line.unit_price_cents))).toEqual(
          invoice.lines.map((line) => line.unitPriceCents),
        );
        expect(values.taxes.map((row) => [row.net_cents, row.tax_cents])).toEqual(
          invoice.taxSubtotals.map((row) => [row.basisCents, row.taxCents]),
        );
      }),
    );
  });
});
