import type { SupplierInvoiceComparison } from '@/lib/incoming-invoices/comparison-read';

type Line = SupplierInvoiceComparison['lines'][number];

export function comparedLine(changes: Partial<Line> = {}): Line {
  return {
    line_id: '41270000-0000-4000-8000-000000000001',
    line_position: 1,
    invoice_version: 2,
    line_name: 'Ventil',
    line_net_cents: 54300,
    tax_category: 'S',
    tax_rate_basis_points: 1900,
    stated_quantity: '2',
    stated_unit: 'H87',
    order_id: '41270000-0000-4000-8000-000000000002',
    order_line_id: '41270000-0000-4000-8000-000000000003',
    order_state: 'geliefert',
    order_number: 'B-71',
    ordered_name: 'Ventil DN 15',
    counted_in: 'base_unit',
    order_unit: 'Stück',
    base_unit: 'piece',
    ordered_quantity: '2',
    received_quantity: '2',
    invoiced_quantity: '2',
    other_invoice_ids: [],
    unit_price_cents: '27150',
    price_quantity: '1',
    order_price_cents: 27150,
    order_price_quantity: 1,
    findings: [],
    overcharged_quantity: '0',
    overcharged_net_cents: 0,
    overcharged_gross_cents: 0,
    ...changes,
  };
}

export const unmatchedLine = comparedLine({
  order_id: null,
  order_line_id: null,
  order_state: null,
  order_number: null,
  ordered_name: null,
  counted_in: null,
  order_unit: null,
  base_unit: null,
  ordered_quantity: null,
  received_quantity: null,
  invoiced_quantity: null,
  other_invoice_ids: null,
  order_price_cents: null,
  order_price_quantity: null,
  findings: ['no_order'],
  overcharged_quantity: null,
  overcharged_net_cents: null,
  overcharged_gross_cents: null,
});

export const comparisonFixture: SupplierInvoiceComparison = {
  net_cents: 0,
  gross_cents: 0,
  taxes: [],
  left_out: { names: [], net_cents: 0 },
  lines: [comparedLine()],
  other_invoices: [],
};
