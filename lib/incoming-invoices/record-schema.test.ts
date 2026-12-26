import { expect, test } from 'bun:test';

import { invoiceRecordSchema, type InvoiceRecord } from './record-schema';
import { buildInvoiceRevision } from './typed-values';

const id = '00000000-0000-0000-0000-000000000001';
const supplier = '00000000-0000-0000-0000-000000000002';
const other = '00000000-0000-0000-0000-000000000003';
const registered_at = '2026-03-03T10:12:34.235678+00:00';
const line = {
  article_number: 'WT-8',
  name: 'Winkel',
  description: null,
  order_number: 'B-10',
  quantity: '-3.0000000000000000001',
  unit: 'H87',
  unit_price_cents: '100.00000000000000001',
  price_quantity: '3.0000000000000000001',
  net_cents: -100,
  tax_category: 'S',
  tax_rate_basis_points: 1900,
};
const taxes = [
  { tax_category: 'S', tax_rate_basis_points: 1900, net_cents: -100, tax_cents: -19 },
  { tax_category: 'Z', tax_rate_basis_points: 0, net_cents: -20, tax_cents: 0 },
];
const revision = {
  kind: 'invoice' as const,
  seller_name: 'Beispielhandel',
  seller_vat_id: null,
  seller_tax_number: 'Muster-7',
  supplier_id: supplier,
  supplier_proposed: true,
  invoice_number: 'R-8',
  issue_date: '2026-03-01',
  due_date: '2026-04-04',
  skonto_until: null,
  service_start: null,
  service_end: null,
  order_number: 'B-10',
  net_cents: -120,
  tax_cents: -19,
  gross_cents: -139,
  prepaid_cents: -5,
  taxes,
  lines: [
    line,
    {
      ...line,
      name: 'Rohr',
      quantity: null,
      unit_price_cents: null,
      net_cents: -20,
      tax_category: 'Z',
      tax_rate_basis_points: 0,
    },
  ],
};
const values = {
  ...revision,
  supplier_name: 'Beispielhandel GmbH',
  value_source: 'structured',
  lines: revision.lines.map((item, index) => ({ ...item, position: index + 1 })),
} satisfies NonNullable<InvoiceRecord['values']>;
const event = {
  event_type: 'registered',
  version: 1,
  state: 'to_check',
  reason: null,
  duplicate_of_ids: [],
  created_at: registered_at,
  actor_name: null,
  value_source: 'structured',
  supplier_proposed: true,
  changed: null,
} satisfies InvoiceRecord['history'][number];
const record = {
  id,
  state: 'to_check',
  version: 2,
  registered_at,
  document: { id: other, name: 'Beispiel.xml', mime_type: null },
  values,
  reading: {
    rule_check: 'failed',
    findings: [
      { kind: 'rule', code: 'BR-99', field: 'lines[0].name' },
      { kind: 'not_kept', code: 'skonto_terms' },
    ],
  },
  duplicates: [
    {
      id: other,
      state: 'rejected',
      registered_at,
      supplier_name: null,
      invoice_number: null,
      gross_cents: null,
      same_file: true,
      same_number: false,
      same_amount: false,
    },
  ],
  approval_refusal: null,
  history: [
    event,
    {
      ...event,
      version: 2,
      event_type: 'reviewed',
      duplicate_of_ids: [other],
      reason: 'Zweite Lieferung',
      changed: { invoice_number: 'R-8', due_date: '2026-04-04', seller_vat_id: null },
    },
  ],
  next_to_check_id: other,
  other_to_check_count: 1,
} satisfies InvoiceRecord;

test('a complete record round-trips through a correction without rounding, changing signs or echoing display keys', () => {
  const parsed = invoiceRecordSchema.parse(record);
  expect(parsed).toEqual(record);
  const edits = {
    invoiceNumber: ' R-9 ',
    seller_tax_number: 'ignore',
    supplier_proposed: false,
    lines: [],
    taxes: [],
    gross_cents: 45,
  };
  expect(buildInvoiceRevision(parsed.values, edits)).toEqual({
    ok: true,
    values: { ...revision, invoice_number: 'R-9' },
  });
  expect(parsed).toEqual(record);
});

test('a supplier choice replaces the proposal without changing the stated seller or requiring absent values', () => {
  const saved = invoiceRecordSchema.parse({ ...record, values: { ...values, issue_date: null } }).values;
  expect(buildInvoiceRevision(saved, { supplier: { id: other } })).toEqual({
    ok: true,
    values: { ...revision, issue_date: null, supplier_id: other, supplier_proposed: false },
  });
  const named = buildInvoiceRevision(saved, { supplier: { name: ' Neu GmbH ' } });
  expect(named).toMatchObject({
    ok: true,
    values: { supplier_name: 'Neu GmbH', seller_name: 'Beispielhandel', supplier_proposed: false },
  });
  if (named.ok) expect(named.values).not.toHaveProperty('supplier_id');
  const matched = buildInvoiceRevision(saved, { supplier: { matchVat: true } });
  expect(matched).toMatchObject({ ok: true });
  if (matched.ok) expect(matched.values).not.toHaveProperty('supplier_id');
  expect(buildInvoiceRevision(saved, { supplier: { id: null } })).toMatchObject({
    ok: true,
    values: { supplier_id: null, supplier_proposed: false },
  });
});

test('a scan may have no values, reading, actor, proposal, source or next invoice', () => {
  const scan = {
    ...record,
    values: null,
    reading: null,
    approval_refusal: 'supplier_missing',
    history: [{ ...event, supplier_proposed: null, value_source: null }],
    next_to_check_id: null,
    other_to_check_count: 0,
  } satisfies InvoiceRecord;
  expect(invoiceRecordSchema.parse(scan)).toEqual(scan);
});

test('a malformed nested row or an unknown key fails the entire read', () => {
  for (const bad of [
    { values: { ...values, lines: [...values.lines, { ...line, position: 3, quantity: 1 }] } },
    { values: { ...values, lines: [{ ...line, position: 1, price_quantity: '1e2' }] } },
    { values: { ...values, lines: [{ ...line, position: 1, unit_price_cents: 1.5 }] } },
    { values: { ...values, taxes: [...taxes, { ...taxes[0], tax_cents: 0.1 }] } },
    { values: { ...values, gross_cents: Number.MAX_SAFE_INTEGER + 1 } },
    { values: { ...values, future_field: true } },
    { reading: { rule_check: 'passed', findings: [{ kind: 'amounts', code: 'prepaid_amount' }] } },
    { history: [{ ...event, changed: { lines: [] } }] },
    { duplicates: [...record.duplicates, {}] },
  ])
    expect(invoiceRecordSchema.safeParse({ ...record, ...bad }).success).toBe(false);
});

test('a change cannot replace an unsupported breakdown or turn a negative invoice into a negative credit note', () => {
  const saved = invoiceRecordSchema.parse(record).values;
  expect(buildInvoiceRevision(saved, { amounts: { gross: '1,39', rate: '19' } })).toMatchObject({
    ok: false,
    errors: { rate: 'Diese Steueraufteilung lässt sich hier nicht ändern. Lass die Beträge unverändert.' },
  });
  expect(buildInvoiceRevision(saved, { kind: 'credit_note' })).toMatchObject({
    ok: false,
    errors: { gross: 'Trage den Betrag ohne Minus ein.' },
  });
});

test('a change to another field keeps a printed cent even when the form knows the rate', () => {
  const printed = {
    ...values,
    net_cents: 9999,
    tax_cents: 1901,
    gross_cents: 11900,
    prepaid_cents: null,
    lines: [],
    taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 9999, tax_cents: 1901 }],
  };
  const saved = invoiceRecordSchema.parse({ ...record, values: printed }).values;
  expect(
    buildInvoiceRevision(saved, {
      orderNumber: '',
      sellerVatId: ' TEST ',
      dueDate: '',
      serviceStart: '1.2.2024',
      serviceEnd: '1.2.2024',
      prepaid: '1,23',
    }),
  ).toMatchObject({
    ok: true,
    values: {
      net_cents: 9999,
      tax_cents: 1901,
      taxes: printed.taxes,
      order_number: null,
      seller_vat_id: 'TEST',
      due_date: null,
      service_start: '2024-02-01',
      service_end: '2024-02-01',
      prepaid_cents: 123,
    },
  });
});
