import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TransferStockButton } from '@/components/inventar/inventory-item-row-parts';

test('a stock transfer opener requires another active destination', () => {
  const props = {
    item: { id: 'item', name: 'Kupferrohr 15 mm', unit: 'meter' },
    fromLocationId: 'source',
    locations: [{ id: 'source', name: 'Hauptlager', isActive: true }],
  };
  expect(renderToStaticMarkup(<TransferStockButton {...props} />)).toBe('');
  expect(
    renderToStaticMarkup(
      <TransferStockButton
        {...props}
        locations={[...props.locations, { id: 'target', name: 'Fahrzeug 1', isActive: false }]}
      />,
    ),
  ).toBe('');
  expect(
    renderToStaticMarkup(
      <TransferStockButton
        {...props}
        locations={[...props.locations, { id: 'target', name: 'Fahrzeug 1', isActive: true }]}
      />,
    ),
  ).toContain('Umlagern');
});
