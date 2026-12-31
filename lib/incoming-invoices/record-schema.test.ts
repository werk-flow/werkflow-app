import { expect, test } from 'bun:test';

import { buildInvoiceRevision } from './typed-values';
import { invoiceRecordSchema, type InvoiceRecord } from './record-schema';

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

test('the record preserves signed amounts, precise line values and cleared fields', () => {
  expect(invoiceRecordSchema.parse(record)).toEqual(record);
});

test('correcting a read invoice preserves every tax row and exact decimal line', () => {
  expect(buildInvoiceRevision(invoiceRecordSchema.parse(record).values, { orderNumber: 'B-11' })).toEqual({
    ok: true,
    values: { ...revision, order_number: 'B-11' },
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
