import { expect, test } from 'bun:test';
import { exportedColumns } from './columns';

test('the customer export includes the invoice mailbox and preferred delivery', () => {
  expect(exportedColumns('clients', ['invoice_email', 'invoice_delivery'])).toEqual([
    { column: 'invoice_email', label: 'Rechnungs-E-Mail' },
    { column: 'invoice_delivery', label: 'Rechnungsversand' },
  ]);
});
