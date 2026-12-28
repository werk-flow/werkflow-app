import { expect, test } from 'bun:test';
import { exportedColumns } from './columns';

test('a column added after the build keeps its database name beside labeled columns', () => {
  expect(exportedColumns('documents', ['id', 'brand_new_column', 'display_name'])).toEqual([
    { column: 'id', label: 'ID' },
    { column: 'brand_new_column', label: 'brand_new_column' },
    { column: 'display_name', label: 'Anzeigename' },
  ]);
});

test('unknown columns never inherit a table-specific label', () => {
  expect(exportedColumns('inventory_goods_receipts', ['constructor', '__proto__', 'order_id'])).toEqual([
    { column: 'constructor', label: 'constructor' },
    { column: '__proto__', label: '__proto__' },
    { column: 'order_id', label: 'Bestellung (ID)' },
  ]);
});

test('unknown columns do not change the secret and retired column exclusions', () => {
  expect(exportedColumns('organizations', ['unique_code', 'brand_new_column'])).toEqual([
    { column: 'brand_new_column', label: 'brand_new_column' },
  ]);
  expect(exportedColumns('organization_invites', ['brand_new_column', 'invite_code'])).toEqual([
    { column: 'brand_new_column', label: 'brand_new_column' },
  ]);
  expect(exportedColumns('invoice_settings', ['number_prefix', 'brand_new_column'])).toEqual([
    { column: 'brand_new_column', label: 'brand_new_column' },
  ]);
});

test('a wholesaler order’s receipts and lines name the order, not a job scope', () => {
  expect(exportedColumns('inventory_goods_receipts', ['order_id'])).toEqual([
    { column: 'order_id', label: 'Bestellung (ID)' },
  ]);
  expect(exportedColumns('inventory_goods_receipt_lines', ['order_line_id'])).toEqual([
    { column: 'order_line_id', label: 'Bestellposition (ID)' },
  ]);
  expect(exportedColumns('inventory_purchase_order_lines', ['order_id'])).toEqual([
    { column: 'order_id', label: 'Bestellung (ID)' },
  ]);
  expect(exportedColumns('order_lines', ['order_id'])).toEqual([
    { column: 'order_id', label: 'Auftragsumfang (ID)' },
  ]);
});

test('the empty Realtime filter column stays out of the membership-based profiles export', () => {
  expect(exportedColumns('profiles', ['id', 'organization_id'])).toEqual([{ column: 'id', label: 'ID' }]);
});
