import { PRICE_QUANTITIES } from '@/lib/inventory/article-price-terms';
import { PURCHASE_ORDER_STATES } from '@/lib/inventory/order-schemas';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int();
const orderState = z.enum(PURCHASE_ORDER_STATES);
const tax = {
  tax_category: z
    .string()
    .regex(/^[A-Z]{1,2}$/)
    .nullable(),
  tax_rate_basis_points: z.number().int().min(0).max(10_000).nullable(),
};

// PostgreSQL numeric::text is plain decimal. Computed quantities can have more
// places than the input file reader takes, for example after a pack conversion.
const decimal = z.string().regex(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/);
function withinMagnitude(value: string, maximum: number): boolean {
  const [whole = '', fraction = ''] = value.replace(/^-/, '').split('.');
  const bound = String(maximum);
  if (whole.length !== bound.length) return whole.length < bound.length;
  return whole < bound || (whole === bound && !/[1-9]/.test(fraction));
}
const statedQuantity = decimal.refine((value) => withinMagnitude(value, 1_000_000_000_000));

const finding = z.enum([
  'more_than_received',
  'more_than_ordered',
  'price_higher',
  'article_not_on_order',
  'order_not_placed',
  'order_line_ambiguous',
  'unit_not_convertible',
  'invoiced_quantity_unknown',
  'received_quantity_unknown',
  'price_unknown',
  'less_than_received',
  'price_lower',
  'no_order',
]);

const comparisonLine = z
  .object({
    line_id: uuidSchema,
    line_position: z.number().int().positive(),
    // Revision of the values compared, never the record version for a write.
    invoice_version: z.number().int().positive(),
    line_name: z.string(),
    line_net_cents: cents.nullable(),
    ...tax,
    stated_quantity: statedQuantity.nullable(),
    stated_unit: z.string().nullable(),
    order_id: uuidSchema.nullable(),
    order_line_id: uuidSchema.nullable(),
    order_state: orderState.nullable(),
    order_number: z.string().nullable(),
    ordered_name: z.string().nullable(),
    counted_in: z.enum(['order_unit', 'base_unit']).nullable(),
    order_unit: z.string().nullable(),
    base_unit: z.string().nullable(),
    ordered_quantity: decimal.nullable(),
    received_quantity: decimal.nullable(),
    invoiced_quantity: decimal.nullable(),
    other_invoice_ids: z.array(uuidSchema).nullable(),
    unit_price_cents: decimal.refine((value) => withinMagnitude(value, Number.MAX_SAFE_INTEGER)).nullable(),
    price_quantity: statedQuantity.refine((value) => !value.startsWith('-') && /[1-9]/.test(value)),
    order_price_cents: cents.nonnegative().nullable(),
    order_price_quantity: z.literal(PRICE_QUANTITIES).nullable(),
    findings: z.array(finding),
    overcharged_quantity: decimal.nullable(),
    overcharged_net_cents: cents.nullable(),
    overcharged_gross_cents: cents.nullable(),
  })
  .refine((line) => {
    const has = (code: z.infer<typeof finding>) => line.findings.includes(code);
    const price = has('price_higher') || has('price_lower');
    const received = has('more_than_received') || has('less_than_received');
    const quantity = has('more_than_ordered') || received;
    if ((price || quantity) && (line.counted_in === null || !line.order_unit)) return false;
    if (has('order_not_placed') && line.order_state !== 'warenkorb' && line.order_state !== 'storniert')
      return false;
    if (price) {
      if (
        line.unit_price_cents === null ||
        line.order_price_cents === null ||
        line.order_price_quantity === null
      )
        return false;
    }
    if (has('more_than_ordered') && line.ordered_quantity === null) return false;
    if (received && line.received_quantity === null) return false;
    if (quantity && line.invoiced_quantity === null) return false;
    return line.counted_in !== 'base_unit' || line.base_unit !== null;
  });

export const supplierInvoiceComparisonSchema = z.object({
  net_cents: cents.nullable(),
  gross_cents: cents.nullable(),
  taxes: z.array(z.object({ ...tax, net_cents: cents, tax_cents: cents.nullable() })).nullable(),
  left_out: z.object({ names: z.array(z.string()), net_cents: cents.nullable() }),
  lines: z.array(comparisonLine),
  other_invoices: z.array(z.object({ id: uuidSchema, invoice_number: z.string().nullable() })),
});

export type SupplierInvoiceComparison = z.infer<typeof supplierInvoiceComparisonSchema>;

export const supplierInvoiceOrdersSchema = z.object({
  total: z.number().int().nonnegative(),
  rows: z.array(
    z.object({
      id: uuidSchema,
      order_number: z.string().nullable(),
      state: orderState,
      ordered_on: z.iso.date(),
      job_id: uuidSchema.nullable(),
      job_number: z.string().nullable(),
      job_title: z.string().nullable(),
      project_id: uuidSchema.nullable(),
      project_number: z.string().nullable(),
      project_name: z.string().nullable(),
      location_name: z.string().nullable(),
    }),
  ),
});

export type SupplierInvoiceOrders = z.infer<typeof supplierInvoiceOrdersSchema>;
