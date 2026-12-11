import { expect, test } from 'bun:test';
import { exportedColumns } from './columns';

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
