import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { invoiceDraftArbitrary, xmlAmountsOf } from '@/lib/testing/invoice-arbitraries';
import { calculateInvoice } from './calculate';
import { toEn16931 } from './to-en16931';

// Property tests (docs/technical/testing.md, "Property tests"). The e-invoice carries the invoice
// core's amounts (docs/features/commercial-and-finance.md, "Muster-E-Rechnung"): every amount the
// XML states reads back as the cents the core computed, and the sums hold in the XML itself
// (EN 16931 BR-CO-10 to BR-CO-16).

/** The text of every `<ram:{name}>` quantity in document order. */
function quantitiesOf(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<ram:${name} unitCode="[^"]*">([^<]*)</ram:${name}>`, 'g'))].map(
    ([, value = '']) => value,
  );
}

const paidShareArbitrary = fc.double({ min: 0, max: 1, noNaN: true });

describe('An e-invoice', () => {
  test('states every line amount, VAT row and total as the cents the invoice core computed', () => {
    fc.assert(
      fc.property(invoiceDraftArbitrary, paidShareArbitrary, (draft, share) => {
        const gross = calculateInvoice(draft).totals.grossCents;
        const invoice = calculateInvoice({ ...draft, paidCents: Math.floor(Math.max(gross, 0) * share) });
        const xml = toEn16931(invoice);
        const { totals } = invoice;
        expect(xmlAmountsOf(xml, 'LineTotalAmount')).toEqual([
          ...invoice.lines.map((line) => line.netCents),
          totals.lineNetCents,
        ]);
        expect(xmlAmountsOf(xml, 'ChargeAmount')).toEqual(invoice.lines.map((line) => line.unitPriceCents));
        expect(quantitiesOf(xml, 'BasisQuantity')).toEqual(
          invoice.lines.map((line) => String(line.priceQuantity)),
        );
        expect(quantitiesOf(xml, 'BilledQuantity')).toEqual(invoice.lines.map((line) => line.quantity));
        expect(xmlAmountsOf(xml, 'BasisAmount')).toEqual(invoice.taxSubtotals.map((row) => row.basisCents));
        expect(xmlAmountsOf(xml, 'CalculatedAmount')).toEqual(
          invoice.taxSubtotals.map((row) => row.taxCents),
        );
        expect(xmlAmountsOf(xml, 'TaxBasisTotalAmount')).toEqual([totals.lineNetCents]);
        expect(xmlAmountsOf(xml, 'TaxTotalAmount')).toEqual([totals.taxCents]);
        expect(xmlAmountsOf(xml, 'GrandTotalAmount')).toEqual([totals.grossCents]);
        expect(xmlAmountsOf(xml, 'TotalPrepaidAmount')).toEqual(totals.paidCents ? [totals.paidCents] : []);
        expect(xmlAmountsOf(xml, 'DuePayableAmount')).toEqual([totals.dueCents]);
      }),
    );
  });

  test('adds up in itself: lines to the net, VAT rows to the tax, net and tax to the gross, gross minus prepaid to the due', () => {
    fc.assert(
      fc.property(invoiceDraftArbitrary, (draft) => {
        const xml = toEn16931(calculateInvoice(draft));
        const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
        const lineTotals = xmlAmountsOf(xml, 'LineTotalAmount');
        const [net] = lineTotals.splice(-1, 1);
        expect(sum(lineTotals)).toBe(net ?? Number.NaN);
        expect(sum(xmlAmountsOf(xml, 'BasisAmount'))).toBe(net ?? Number.NaN);
        const [tax] = xmlAmountsOf(xml, 'TaxTotalAmount');
        expect(sum(xmlAmountsOf(xml, 'CalculatedAmount'))).toBe(tax ?? Number.NaN);
        const [gross] = xmlAmountsOf(xml, 'GrandTotalAmount');
        expect(gross).toBe((net ?? Number.NaN) + (tax ?? Number.NaN));
        expect(xmlAmountsOf(xml, 'DuePayableAmount')).toEqual([
          (gross ?? Number.NaN) - sum(xmlAmountsOf(xml, 'TotalPrepaidAmount')),
        ]);
      }),
    );
  });
});
