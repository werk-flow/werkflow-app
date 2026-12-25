import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import { checkAmounts, type StatedSums } from './check-amounts';
import type { SupplierInvoiceValues } from './model';

// Property tests (docs/technical/testing.md, "Property tests"): only a true sum passes, whatever its sign.

const cents = fc.integer({ min: -1_000_000_000, max: 1_000_000_000 });
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Lines, allowances and charges at one rate, with totals that add up. */
const invoiceArbitrary = fc
  .record({
    lines: fc.array(cents, { maxLength: 8 }),
    allowances: fc.array(cents),
    charges: fc.array(cents),
    tax: cents,
  })
  .map(({ lines, allowances, charges, tax }) => {
    const net = sum(lines) - sum(allowances) + sum(charges);
    const values: SupplierInvoiceValues = {
      kind: 'invoice',
      seller_name: null,
      seller_vat_id: null,
      seller_tax_number: null,
      invoice_number: null,
      issue_date: null,
      due_date: null,
      service_start: null,
      service_end: null,
      order_number: null,
      net_cents: net,
      tax_cents: tax,
      gross_cents: net + tax,
      prepaid_cents: null,
      taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: net, tax_cents: tax }],
      lines: [],
    };
    const stated: StatedSums = {
      lineTotalCents: sum(lines),
      allowanceTotalCents: sum(allowances),
      chargeTotalCents: sum(charges),
      allowancesCents: allowances,
      chargesCents: charges,
      countedLinesCents: lines,
    };
    return { values, stated };
  });
const offArbitrary = cents.filter((off) => off !== 0);

describe('The amounts of a received invoice', () => {
  test('pass when every total is the sum of its parts', () => {
    fc.assert(
      fc.property(invoiceArbitrary, ({ values, stated }) => {
        expect(checkAmounts(values, stated)).toEqual([]);
      }),
    );
  });

  test('are found when one total is off by any amount', () => {
    fc.assert(
      fc.property(invoiceArbitrary, offArbitrary, ({ values, stated }, off) => {
        const gross = (values.gross_cents ?? 0) + off;
        expect(checkAmounts({ ...values, gross_cents: gross }, stated)).toEqual(['gross_total']);
        expect(
          checkAmounts(values, { ...stated, lineTotalCents: (stated.lineTotalCents ?? 0) + off }),
        ).toEqual(['line_total', 'net_total']);
        expect(
          checkAmounts(values, { ...stated, countedLinesCents: [...stated.countedLinesCents, off] }),
        ).toEqual(['line_total']);
        expect(checkAmounts(values, { ...stated, countedLinesCents: [null] })).toContain('line_total');
      }),
    );
  });
});
