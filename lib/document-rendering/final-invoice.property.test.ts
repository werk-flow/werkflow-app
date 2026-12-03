import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { calculateInvoice } from '@/lib/invoicing/calculate';
import { toEn16931 } from '@/lib/invoicing/to-en16931';
import { finalInvoiceDraftArbitrary, xmlAmountsOf } from '@/lib/testing/invoice-arbitraries';
import { invoiceDocument } from './invoice-layout';

// Property test (docs/technical/testing.md, "Property tests") of a final invoice's PDF
// (docs/features/commercial-and-finance.md, "Schlussrechnung"): the whole work, each deduction with
// its VAT as issued and the amount due print exactly as its embedded e-invoice states them.

const LETTERHEAD = {
  sender: { name: '', addressLines: [], logo: null },
  footerColumns: [],
  stationery: null,
};

describe('A final invoice', () => {
  test('prints the whole work, each deduction and the remainder exactly as its e-invoice states them', () => {
    fc.assert(
      fc.property(finalInvoiceDraftArbitrary, (draft) => {
        const final = calculateInvoice(draft);
        const xml = toEn16931(final);
        const document = invoiceDocument(final, LETTERHEAD);
        // The e-invoice's lines are the work's lines, then one deduction line per instalment and rate.
        const deductionLines = final.lines.slice(
          final.lines.length - (draft.deductions ?? []).flatMap((d) => d.amounts).length,
        );
        expect(xmlAmountsOf(xml, 'LineTotalAmount').slice(0, -1)).toEqual(
          final.lines.map((line) => line.netCents),
        );
        const printedDeductions = document.sections[1]?.positions.flatMap((position) =>
          position.kind === 'adjustment' ? [position.amountCents] : [],
        );
        expect(printedDeductions ?? []).toEqual(deductionLines.map((line) => line.netCents));
        // The remainder per rate, printed and in the VAT breakdown, and the totals.
        expect(document.totals?.byRate.map((row) => row.vatCents)).toEqual(
          xmlAmountsOf(xml, 'CalculatedAmount'),
        );
        expect(document.totals?.byRate.map((row) => row.netCents)).toEqual(xmlAmountsOf(xml, 'BasisAmount'));
        expect([document.totals?.vatCents]).toEqual(xmlAmountsOf(xml, 'TaxTotalAmount'));
        expect([document.totals?.grossCents]).toEqual(xmlAmountsOf(xml, 'GrandTotalAmount'));
        // The printed whole work's VAT less the deducted VAT is the e-invoice's VAT.
        const deductedTax = (draft.deductions ?? [])
          .flatMap((deduction) => deduction.amounts)
          .reduce((sum, row) => sum + row.taxCents, 0);
        expect(final.undeducted.taxCents - deductedTax).toBe(
          xmlAmountsOf(xml, 'TaxTotalAmount')[0] ?? Number.NaN,
        );
        // Each deducted instalment is a preceding invoice (BG-3).
        expect(xml.match(/<ram:InvoiceReferencedDocument>/g)?.length ?? 0).toBe(
          draft.deductions?.length ?? 0,
        );
      }),
    );
  });
});
