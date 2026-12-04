import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { lineAmountCents } from '@/lib/inventory/line-amount';
import { calculateInvoice } from '@/lib/invoicing/calculate';
import { STANDARD_RATE_INVOICE } from '@/lib/invoicing/fixtures/reference-invoices';
import {
  draftLineValuesArbitrary,
  priceCentsArbitrary,
  priceQuantityArbitrary,
  quantityText,
  quantityThousandthsArbitrary,
  roundHalfAwayFromZero,
} from '@/lib/testing/invoice-arbitraries';
import { deductionEntriesOf, draftAmounts } from './amounts';
import { INVOICE_TAX_RATES, type InvoiceLineValues } from './types';

// Property tests (docs/technical/testing.md, "Property tests"). The rule comes from
// docs/features/commercial-and-finance.md, "Invoice drafts": each line amount and the totals (net,
// VAT per rate on the sum of that rate's lines, gross) come from the one invoice core.

const MAX_LINE_NET_CENTS = BigInt(1_000_000_000_000);

/** Lines of up to 500 pieces, which keep a 40-line draft inside the core's exact range. */
const draftLineArbitrary = draftLineValuesArbitrary(
  fc.bigInt({ min: BigInt(-50_000), max: BigInt(500_000) }),
);

const line = (
  thousandths: bigint,
  unitPriceCents: number,
  priceQuantity: InvoiceLineValues['priceQuantity'],
) => ({
  name: 'Position',
  description: '',
  quantity: quantityText(thousandths),
  unit: 'piece',
  unitPriceCents,
  priceQuantity,
  taxRateBasisPoints: 1900 as const,
});

describe('A draft’s amounts', () => {
  test('are the invoice core’s amounts for the same lines', () => {
    fc.assert(
      fc.property(fc.array(draftLineArbitrary, { minLength: 1, maxLength: 40 }), (lines) => {
        const amounts = draftAmounts(lines);
        const core = calculateInvoice({
          ...STANDARD_RATE_INVOICE,
          lines: lines.map((draftLine, index) => ({
            id: String(index + 1),
            name: draftLine.name,
            description: draftLine.description,
            quantity: draftLine.quantity,
            unitCode: draftLine.unit,
            unitPriceCents: draftLine.unitPriceCents,
            priceQuantity: draftLine.priceQuantity,
            tax:
              draftLine.taxRateBasisPoints === 0
                ? { category: 'Z' }
                : { category: 'S', rateBasisPoints: draftLine.taxRateBasisPoints },
          })),
        });
        expect(amounts.lineNetCents).toEqual(core.lines.map((coreLine) => coreLine.netCents));
        expect(amounts.taxSubtotals).toEqual(core.taxSubtotals);
        expect(amounts.totals).toEqual({
          lineNetCents: core.totals.lineNetCents,
          taxCents: core.totals.taxCents,
          grossCents: core.totals.grossCents,
        });
      }),
    );
  });

  test('a final invoice plus its issued partials equals the whole work to the cent at every VAT rate', () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(draftLineArbitrary, { minLength: 1, maxLength: 8 }), {
          minLength: 2,
          maxLength: 6,
        }),
        (groups) => {
          const whole = draftAmounts(groups.flat());
          const partials = groups.slice(0, -1).map((lines) => draftAmounts(lines));
          const deductions = deductionEntriesOf(
            partials.map((amounts, index) => ({
              invoiceId: `partial-${index}`,
              invoiceNumber: `RE-2037-${index + 1}`,
              issueDate: '2037-11-01',
              kind: index % 2 === 0 ? 'anzahlungsrechnung' : 'abschlagsrechnung',
              taxCents: amounts.totals.taxCents,
              rates: amounts.taxSubtotals.map((row) => {
                const rate = row.tax.category === 'S' ? row.tax.rateBasisPoints : 0;
                const taxRateBasisPoints = INVOICE_TAX_RATES.find((allowed) => allowed === rate);
                if (taxRateBasisPoints === undefined) throw new Error('an invoice uses an allowed VAT rate');
                return { taxRateBasisPoints, netCents: row.basisCents };
              }),
            })),
          );
          const final = draftAmounts(groups.flat(), deductions);
          expect(final.undeducted).toEqual(whole.undeducted);
          for (const field of ['lineNetCents', 'taxCents', 'grossCents'] as const) {
            expect(final.totals[field] + partials.reduce((sum, part) => sum + part.totals[field], 0)).toBe(
              whole.totals[field],
            );
          }
          for (const rate of INVOICE_TAX_RATES) {
            const rows = (amounts: typeof whole) =>
              amounts.taxSubtotals.filter(
                (row) => (row.tax.category === 'S' ? row.tax.rateBasisPoints : 0) === rate,
              );
            for (const field of ['basisCents', 'taxCents'] as const) {
              const sum = (amounts: typeof whole) =>
                rows(amounts).reduce((total, row) => total + row[field], 0);
              expect(sum(final) + partials.reduce((total, part) => total + sum(part), 0)).toBe(sum(whole));
            }
          }
        },
      ),
      {
        // A 2-cent partial rounds VAT to zero; the 4-cent whole owes one cent.
        examples: [[[[line(BigInt(1000), 2, 1)], [line(BigInt(1000), 2, 1)]]]],
      },
    );
  });

  test('refuses to reconstruct deductions whose per-rate VAT differs from the frozen invoice', () => {
    fc.assert(
      fc.property(
        fc.array(draftLineArbitrary, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 1, max: 100_000 }),
        (lines, difference) => {
          const amounts = draftAmounts(lines);
          const rates = INVOICE_TAX_RATES.map((taxRateBasisPoints) => ({
            taxRateBasisPoints,
            netCents: amounts.taxSubtotals
              .filter(
                (row) => (row.tax.category === 'S' ? row.tax.rateBasisPoints : 0) === taxRateBasisPoints,
              )
              .reduce((sum, row) => sum + row.basisCents, 0),
          }));
          const instalment = {
            invoiceId: 'partial',
            invoiceNumber: 'RE-2037-001',
            issueDate: '2037-11-01',
            kind: 'abschlagsrechnung' as const,
            rates,
            taxCents: amounts.totals.taxCents,
          };
          for (const sign of [-1, 1]) {
            const mismatched = { ...instalment, taxCents: instalment.taxCents + sign * difference };
            const offsetting = {
              ...instalment,
              invoiceId: 'second-partial',
              invoiceNumber: 'RE-2037-002',
              taxCents: instalment.taxCents - sign * difference,
            };
            for (const entries of [[mismatched], [mismatched, offsetting]]) {
              expect(() => deductionEntriesOf(entries)).toThrow(
                'An instalment’s VAT per rate does not add up to its stored VAT.',
              );
            }
          }
        },
      ),
      { examples: [[[line(BigInt(1000), 100, 1)], 1]] },
    );
  });

  test('total zero without lines', () => {
    expect(draftAmounts([]).totals).toEqual({ lineNetCents: 0, taxCents: 0, grossCents: 0 });
  });

  test('take a line up to ten billion euros and refuse one a cent beyond', () => {
    fc.assert(
      fc.property(
        quantityThousandthsArbitrary,
        priceCentsArbitrary,
        priceQuantityArbitrary,
        (thousandths, unitPriceCents, priceQuantity) => {
          const exact = roundHalfAwayFromZero(
            thousandths * BigInt(unitPriceCents),
            BigInt(priceQuantity) * BigInt(1000),
          );
          const draftLine = line(thousandths, unitPriceCents, priceQuantity);
          if (exact > MAX_LINE_NET_CENTS || exact < -MAX_LINE_NET_CENTS)
            expect(() => draftAmounts([draftLine])).toThrow(RangeError);
          else
            expect(draftAmounts([draftLine]).lineNetCents).toEqual([
              lineAmountCents(draftLine.quantity, unitPriceCents, priceQuantity),
            ]);
        },
      ),
      {
        examples: [
          [BigInt(10_000_000), 100_000_000, 1],
          [BigInt(999_000_999_002), 1001, 1],
          [BigInt(-10_000_000), 100_000_000, 1],
          [BigInt(-999_000_999_002), 1001, 1],
        ],
      },
    );
  });

  // known bug: werk-flow/werkflow-planning#520 the VAT product of one rate passes the safe-integer range
  test.failing('total three lines of ten billion euros at 19 %, which the save accepts', () => {
    const atTheCap = line(BigInt(10_000_000), 100_000_000, 1);
    expect(draftAmounts([atTheCap, atTheCap, atTheCap]).totals.grossCents).toBe(3_570_000_000_000);
  });
});
