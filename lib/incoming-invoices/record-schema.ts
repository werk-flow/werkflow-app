import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int();
const decimal = z.string().regex(/^-?\d+(?:\.\d+)?$/);
const optionalText = z.string().nullable();
const day = z.iso.date().nullable();
const timestamp = z.iso.datetime({ offset: true });
const state = z.enum(['to_check', 'disputed', 'approved', 'rejected']);
const source = z.enum(['typed', 'structured', 'proposed']);
const category = z.string().regex(/^[A-Z]{1,2}$/);
const rate = z.number().int().min(0).max(10000).nullable();

const line = z.strictObject({
  position: z.number().int().positive(),
  article_number: optionalText,
  name: z.string(),
  description: optionalText,
  order_number: optionalText,
  quantity: decimal.nullable(),
  unit: optionalText,
  unit_price_cents: decimal.nullable(),
  price_quantity: decimal.refine((value) => !value.startsWith('-') && /[1-9]/.test(value)),
  net_cents: cents.nullable(),
  tax_category: category.nullable(),
  tax_rate_basis_points: rate,
});
const tax = z.strictObject({
  tax_category: category,
  tax_rate_basis_points: rate,
  net_cents: cents,
  tax_cents: cents,
});

// History contains only changed scalars. A key set to null records a cleared field.
const scalars = z.strictObject({
  kind: z.enum(['invoice', 'credit_note']),
  seller_name: optionalText,
  seller_vat_id: optionalText,
  seller_tax_number: optionalText,
  supplier_id: uuidSchema.nullable(),
  invoice_number: optionalText,
  issue_date: day,
  due_date: day,
  skonto_until: day,
  service_start: day,
  service_end: day,
  order_number: optionalText,
  net_cents: cents.nullable(),
  tax_cents: cents.nullable(),
  gross_cents: cents.nullable(),
  prepaid_cents: cents.nullable(),
});
const values = scalars.extend({
  supplier_name: optionalText,
  supplier_proposed: z.boolean(),
  value_source: source,
  taxes: z.array(tax),
  lines: z.array(line),
});
const event = z.strictObject({
  event_type: z.enum(['registered', 'reviewed', 'approved', 'disputed', 'rejected', 'reopened']),
  state,
  version: z.number().int().positive(),
  reason: optionalText,
  duplicate_of_ids: z.array(uuidSchema),
  created_at: timestamp,
  actor_name: optionalText,
  value_source: source.nullable(),
  supplier_proposed: z.boolean().nullable(),
  changed: scalars.partial().nullable(),
});
const finding = z.union([
  z.strictObject({
    kind: z.literal('format'),
    code: z.enum([
      'no_structured_data',
      'profile_not_accepted',
      'syntax_not_accepted',
      'document_type_not_accepted',
      'currency_not_accepted',
      'several_embedded_invoices',
      'pdf_unreadable',
      'dtd',
      'malformed',
      'too_large',
      'too_deep',
      'too_many_lines',
    ]),
  }),
  z.strictObject({ kind: z.literal('format'), code: z.literal('value_unreadable'), field: z.string() }),
  z.strictObject({ kind: z.literal('rule'), code: z.string(), field: z.string() }),
  z.strictObject({
    kind: z.literal('amounts'),
    code: z.enum([
      'total_missing',
      'gross_total',
      'net_by_tax_rate',
      'tax_by_tax_rate',
      'line_total',
      'allowance_total',
      'charge_total',
      'net_total',
    ]),
  }),
  z.strictObject({
    kind: z.literal('not_kept'),
    code: z.enum([
      'price_in_another_unit',
      'several_due_dates',
      'several_delivery_dates',
      'rounding_amount',
      'skonto_terms',
    ]),
  }),
]);
const reading = z.strictObject({
  rule_check: z.enum([
    'passed',
    'failed',
    'unavailable',
    'not_checked_ubl',
    'not_checked_too_large',
    'no_data',
  ]),
  findings: z.array(finding),
});
const identity = { id: uuidSchema, state, registered_at: timestamp };
const duplicate = z.strictObject({
  ...identity,
  supplier_name: optionalText,
  invoice_number: optionalText,
  gross_cents: cents.nullable(),
  same_file: z.boolean(),
  same_number: z.boolean(),
  same_amount: z.boolean(),
});

/** get_supplier_invoice returns one snapshot. Reject a changed contract before a correction loses a field. */
export const invoiceRecordSchema = z.strictObject({
  ...identity,
  version: z.number().int().positive(),
  document: z.strictObject({ id: uuidSchema, name: z.string(), mime_type: optionalText }),
  values: values.nullable(),
  reading: reading.nullable(),
  duplicates: z.array(duplicate),
  approval_refusal: z.enum(['decision_not_allowed', 'supplier_missing', 'amounts_do_not_add_up']).nullable(),
  history: z.array(event),
  next_to_check_id: uuidSchema.nullable(),
  other_to_check_count: z.number().int().nonnegative(),
});

export type InvoiceRecord = z.output<typeof invoiceRecordSchema>;
