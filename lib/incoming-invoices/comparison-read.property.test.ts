import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  comparedLine,
  comparisonFixture,
  unmatchedLine,
} from '@/lib/testing/fixtures/supplier-invoice-comparison';
import {
  supplierInvoiceComparisonSchema,
  supplierInvoiceOrdersSchema,
  type SupplierInvoiceOrders,
} from './comparison-read';

test('safe cent amounts and decimal text survive the read unchanged, down to fractions of a cent', () => {
  fc.assert(
    fc.property(fc.maxSafeInteger(), fc.integer({ min: 1, max: 999999 }), (amount, digits) => {
      const decimal = `100.00000000000000000000${digits}`;
      const line = comparedLine({
        unit_price_cents: decimal,
        price_quantity: decimal,
        stated_quantity: decimal,
        ordered_quantity: decimal,
        received_quantity: decimal,
        invoiced_quantity: decimal,
        overcharged_quantity: decimal,
        line_net_cents: amount,
        overcharged_net_cents: amount,
        overcharged_gross_cents: amount,
      });
      const data = { ...comparisonFixture, lines: [line], net_cents: amount, gross_cents: amount };
      expect(supplierInvoiceComparisonSchema.parse(data)).toEqual(data);
    }),
  );
});

test('the server owns grouped tax, including the cent that rounding two lines separately would add', () => {
  const taxed = { tax_category: 'S', tax_rate_basis_points: 1900 };
  const line = comparedLine({ overcharged_net_cents: 13, overcharged_gross_cents: 15 });
  const data = {
    ...comparisonFixture,
    net_cents: 126,
    gross_cents: 138,
    taxes: [
      { ...taxed, net_cents: 26, tax_cents: 5 },
      { ...taxed, tax_rate_basis_points: 700, net_cents: 100, tax_cents: 7 },
    ],
    lines: [
      line,
      { ...line, line_position: 2 },
      comparedLine({
        line_position: 3,
        tax_rate_basis_points: 700,
        overcharged_net_cents: 100,
        overcharged_gross_cents: 107,
      }),
    ],
  };
  expect(supplierInvoiceComparisonSchema.parse(data)).toEqual(data);
});

test('an unmatched line and unknown totals, rates and invoice numbers stay null', () => {
  const data = {
    ...comparisonFixture,
    net_cents: null,
    gross_cents: null,
    taxes: null,
    left_out: { names: ['Ventil'], net_cents: null },
    lines: [{ ...unmatchedLine, line_net_cents: null }],
    other_invoices: [{ id: '41270000-0000-4000-8000-000000000007', invoice_number: null }],
  };
  expect(supplierInvoiceComparisonSchema.parse(data)).toEqual(data);
  const partial = {
    ...data,
    net_cents: 1,
    taxes: [{ tax_category: null, tax_rate_basis_points: null, net_cents: 1, tax_cents: null }],
  };
  expect(supplierInvoiceComparisonSchema.parse(partial)).toEqual(partial);
});

test('unsafe or malformed cents anywhere fail the whole read', () => {
  const tax = { tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 12300, tax_cents: 2337 };
  for (const value of [Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1, 0.01, '12', NaN, Infinity]) {
    for (const patch of [
      { net_cents: value },
      { gross_cents: value },
      { taxes: [{ ...tax, tax_cents: value }] },
      { left_out: { names: [], net_cents: value } },
      { lines: [{ ...comparedLine(), order_price_cents: value }] },
      { lines: [{ ...comparedLine(), overcharged_net_cents: value }] },
    ]) {
      expect(supplierInvoiceComparisonSchema.safeParse({ ...comparisonFixture, ...patch }).success).toBe(
        false,
      );
    }
  }
});

test('only exact SQL decimals, positive price bases and understood findings are accepted', () => {
  for (const value of [1, '1e2', '1.', ' 1', '1,20', 'NaN', '9007199254740991.1', '-9007199254740992']) {
    const lines = [{ ...comparedLine(), unit_price_cents: value }];
    expect(supplierInvoiceComparisonSchema.safeParse({ ...comparisonFixture, lines }).success).toBe(false);
  }
  for (const patch of [
    { price_quantity: '0.00' },
    { price_quantity: '-1' },
    { price_quantity: null },
    { order_price_quantity: 2 },
    { stated_quantity: 1 },
    { findings: ['unknown'] },
    { findings: ['order_not_placed'] },
    { findings: ['price_lower'], unit_price_cents: null },
    { findings: ['more_than_received'], received_quantity: null },
  ]) {
    expect(
      supplierInvoiceComparisonSchema.safeParse({
        ...comparisonFixture,
        lines: [{ ...comparedLine(), ...patch }],
      }).success,
    ).toBe(false);
  }
});

test('the order page keeps the Berlin date, targets, nullable order number, states and total beyond the page', () => {
  const row: SupplierInvoiceOrders['rows'][number] = {
    id: '41270000-0000-4000-8000-000000000004',
    state: 'warenkorb',
    ordered_on: '2026-04-15',
    order_number: null,
    job_id: null,
    job_number: null,
    job_title: null,
    project_id: null,
    project_number: null,
    project_name: null,
    location_name: 'Werkstatt',
  };
  const data: SupplierInvoiceOrders = {
    total: 3,
    rows: [
      row,
      {
        ...row,
        id: '41270000-0000-4000-8000-000000000005',
        state: 'storniert',
        order_number: 'B-07',
        location_name: null,
        job_id: '41270000-0000-4000-8000-000000000006',
        job_number: 'A-7',
        job_title: 'Bad',
      },
    ],
  };
  expect(supplierInvoiceOrdersSchema.parse(data)).toEqual(data);
  expect(supplierInvoiceOrdersSchema.parse({ total: 0, rows: [] })).toEqual({ total: 0, rows: [] });
  for (const patch of [{ state: 'unknown' }, { id: '7' }, { ordered_on: '2026-02-30' }]) {
    expect(supplierInvoiceOrdersSchema.safeParse({ total: 1, rows: [{ ...row, ...patch }] }).success).toBe(
      false,
    );
  }
});
