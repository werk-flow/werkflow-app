import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { invoicePaymentsOf } from './invoice-payment-history';

const invoice_id = crypto.randomUUID();
const original = {
  id: crypto.randomUUID(),
  invoice_id,
  supplier_invoice_id: null,
  kind: 'payment',
  amount_cents: 200,
  payment_date: '2027-01-01',
  recorded_by_name: null,
  note: null,
  reverses_payment_id: null,
  attempt_key: crypto.randomUUID(),
  recorded_by: crypto.randomUUID(),
};
const later = { ...original, id: crypto.randomUUID(), kind: 'skonto' };
const undo = {
  ...original,
  id: crypto.randomUUID(),
  note: 'Fehler',
  recorded_by_name: 'Mara Muster',
  reverses_payment_id: original.id,
};
const detail = {
  invoice_id,
  paid_cents: 0,
  skonto_cents: 200,
  reduction_cents: 0,
  refunded_cents: 0,
  open_cents: 100,
  credit_cents: 0,
  owed_cents: 300,
  due_date: null,
  days_overdue: 0,
  agreed_skonto: null,
  facts: [original, later, undo],
};

test('only the linked original is reversed, in newest-first history without private ids', () => {
  const result = invoicePaymentsOf(detail, invoice_id);
  expect(result.entries).toEqual([
    {
      id: later.id,
      kind: 'skonto',
      amountCents: 200,
      day: '2027-01-01',
      author: null,
      note: null,
      reversal: null,
    },
    {
      id: original.id,
      kind: 'payment',
      amountCents: 200,
      day: '2027-01-01',
      author: null,
      note: null,
      reversal: { day: '2027-01-01', author: 'Mara Muster', note: 'Fehler' },
    },
  ]);
  expect(() => invoicePaymentsOf(detail, crypto.randomUUID())).toThrow();
  expect(() => invoicePaymentsOf({ ...detail, facts: [undo] }, invoice_id)).toThrow();
  expect(() =>
    invoicePaymentsOf({ ...detail, open_cents: Number.MAX_SAFE_INTEGER + 1 }, invoice_id),
  ).toThrow();
});

test('the reducible amount excludes earlier discounts, regardless of refunds', () => {
  fc.assert(
    fc.property(fc.nat(100000), fc.nat(100000), fc.nat(100000), (rest, skonto, reduction) => {
      expect(
        invoicePaymentsOf(
          {
            ...detail,
            owed_cents: rest + skonto + reduction,
            skonto_cents: skonto,
            reduction_cents: reduction,
          },
          invoice_id,
        ).reducibleCents,
      ).toBe(rest);
    }),
  );
});

test('supplier and customer histories refuse each other’s entries even for matching document ids', () => {
  const supplier = {
    ...detail,
    invoice_id: undefined,
    supplier_invoice_id: invoice_id,
    facts: detail.facts.map((entry) => ({ ...entry, invoice_id: null, supplier_invoice_id: invoice_id })),
  };
  expect(invoicePaymentsOf(supplier, invoice_id, 'supplier')).toEqual(invoicePaymentsOf(detail, invoice_id));
  expect(() => invoicePaymentsOf({ ...supplier, invoice_id }, invoice_id, 'supplier')).toThrow();
  expect(() => invoicePaymentsOf({ ...detail, supplier_invoice_id: invoice_id }, invoice_id)).toThrow();
  expect(() => invoicePaymentsOf({ ...supplier, facts: detail.facts }, invoice_id, 'supplier')).toThrow();
  expect(() => invoicePaymentsOf({ ...detail, facts: supplier.facts }, invoice_id)).toThrow();
  expect(() =>
    invoicePaymentsOf(
      { ...supplier, facts: [{ ...original, supplier_invoice_id: invoice_id }] },
      invoice_id,
      'supplier',
    ),
  ).toThrow();
});
