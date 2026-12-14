import { describe, expect, mock, test } from 'bun:test';

import type { PurchaseOrderLine } from '@/lib/inventory/order-schemas';

// The doubts a proposed goods receipt line shows on its card (werk-flow/werkflow-planning#544):
// every unit that is not the order's, and every quantity the PDF's text prints otherwise.
mock.module('server-only', () => ({}));
const { proposedLine } = await import('./receipt-lines');

/** 4 Stangen of 5 m ordered: the order's own unit is not the base unit. */
const pipe: PurchaseOrderLine = {
  id: 'line-1',
  position: 1,
  supplierArticleNumber: 'GC-15015',
  shortText: 'Kupferrohr 15 mm',
  itemId: 'item-1',
  quantity: 4,
  unit: 'rod',
  unitText: 'Stange',
  baseQuantity: 20,
  baseUnit: 'meter',
  receivedBaseQuantity: 0,
  priceCents: null,
  priceQuantity: 1,
};
const printed = (menge: number, einheit = 'Stange') => [['GC-15015', String(menge), einheit]];

describe('proposedLine', () => {
  test("a unit that is neither the order's nor the base unit is marked, also when the order has its own", () => {
    const line = proposedLine({ artikelnummer: 'GC-15015', menge: 2, einheit: 'VE' }, pipe, null);
    expect(line?.marks).toEqual(['Die Einheit „VE“ passt nicht zur Bestellung. Prüf die Einheit.']);
    const own = proposedLine({ artikelnummer: 'GC-15015', menge: 2, einheit: 'Stange' }, pipe, printed(2));
    expect(own?.marks).toEqual([]);
    expect(own?.unit).toBe('bestellt');
  });

  test('a second row with the article in the PDF text is a doubt, even where its quantity matches', () => {
    const rows = [['GC-15015', '2', 'x', 'Stange'], ...printed(500)];
    const line = proposedLine({ artikelnummer: 'GC-15015', menge: 500, einheit: 'Stange' }, pipe, rows);
    expect(line?.marks).toContain(
      'Die Artikelnummer steht mehrmals im Text des PDFs. Prüf die Menge am Lieferschein.',
    );
  });

  test('a PDF that prints many quantities keeps every mark within the card limits', () => {
    const rows = Array.from({ length: 60 }, (_, index) => printed(index + 1)[0] ?? []);
    const line = proposedLine({ artikelnummer: 'GC-15015', menge: 0.5, einheit: 'Stange' }, pipe, rows);
    expect(line?.marks).toContain('Im Text des PDFs steht 1 und 2 und 3 und weitere Stange, nicht 0,5.');
    expect(line?.marks.length).toBeLessThanOrEqual(5);
    expect(line?.marks.every((mark) => mark.length <= 300)).toBe(true);
  });

  test("an order line's long number and text are shortened to the card's 300 characters", () => {
    const long = { ...pipe, supplierArticleNumber: 'A'.repeat(200), shortText: 'B'.repeat(500) };
    const line = proposedLine({ artikelnummer: 'GC-15015', menge: 2, einheit: 'Stange' }, long, null);
    expect(line?.label.length).toBe(300);
  });
});
