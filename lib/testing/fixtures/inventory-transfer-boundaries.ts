import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, signInAs } from './action-boundary-world';
import { installPageWorld } from './page-render';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const world = await installPageWorld({});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { transferInventoryStock } = await import('@/lib/inventory/transfer-actions');
const input = {
  itemId: '4c150000-0000-4000-8000-000000000020',
  fromLocationId: '4c150000-0000-4000-8000-000000000030',
  toLocationId: '4c150000-0000-4000-8000-000000000031',
  quantity: 3.125,
  note: 'Nachfüllen',
  operationId: '4c150000-0000-4000-8000-0000000000a1',
};
const foreignId = '4c150000-0000-4000-8000-000000000099';
signInAs(world, 'employee');
refuseForeignIds(world, new Map([[foreignId, 'item_not_found']]));
await assertRefused(
  world,
  [['foreign item', () => transferInventoryStock({ ...input, itemId: foreignId })]],
  { success: false, error: 'item_not_found' },
  'one-call',
);
refuseForeignIds(world, new Map([[foreignId, 'location_not_found']]));
await assertRefused(
  world,
  [
    ['foreign source', () => transferInventoryStock({ ...input, fromLocationId: foreignId })],
    ['foreign target', () => transferInventoryStock({ ...input, toLocationId: foreignId })],
  ],
  { success: false, error: 'location_not_found' },
  'one-call',
);
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
assert.equal(world.rpcCalls[0]?.args.p_actor_id, CALLER_ID);
refuseForeignIds(world, new Map(), input.operationId);
for (const role of ['admin', 'buero', 'employee'] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(await transferInventoryStock(input), { success: true, transferId: input.operationId });
  assert.equal(world.rpcCalls.length, 1);
}

// The shared opener never offers a transfer with no active destination.
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { TransferStockButton } = await import('@/components/inventar/inventory-item-row-parts');
const openerProps = {
  item: { id: input.itemId, name: 'Kupferrohr 15 mm', unit: 'meter' },
  fromLocationId: input.fromLocationId,
  locations: [{ id: input.fromLocationId, name: 'Hauptlager', isActive: true }],
};
assert.equal(renderToStaticMarkup(createElement(TransferStockButton, openerProps)), '');
assert.equal(
  renderToStaticMarkup(
    createElement(TransferStockButton, {
      ...openerProps,
      locations: [...openerProps.locations, { id: input.toLocationId, name: 'Fahrzeug 1', isActive: false }],
    }),
  ),
  '',
);
assert.match(
  renderToStaticMarkup(
    createElement(TransferStockButton, {
      ...openerProps,
      locations: [...openerProps.locations, { id: input.toLocationId, name: 'Fahrzeug 1', isActive: true }],
    }),
  ),
  /Umlagern/,
);
