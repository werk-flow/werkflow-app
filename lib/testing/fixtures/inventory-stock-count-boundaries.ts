// The stock count actions over the in-memory database: a field worker is
// refused every count action before any database access, and Büro reaches
// another organization's location, article or count only through the one
// database call, which carries the caller's organization and actor and
// refuses the foreign id.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const foreignLocationId = '92000000-0000-4000-8000-000000000001';
const foreignItemId = '92000000-0000-4000-8000-000000000002';
const foreignCountId = '92000000-0000-4000-8000-000000000003';
const ownItemId = '92000000-0000-4000-8000-000000000004';

const world = installActionWorld({});
const {
  addInventoryStockCountArticle,
  bookInventoryStockCount,
  discardInventoryStockCount,
  reviewInventoryStockCount,
  saveInventoryStockCountLine,
  startInventoryStockCount,
} = await import('@/lib/inventory/stock-count-actions');

const start = [
  'startInventoryStockCount',
  () => startInventoryStockCount({ locationId: foreignLocationId }),
] as const;
const saveForeignItem = [
  'saveInventoryStockCountLine',
  () =>
    saveInventoryStockCountLine({
      countId: foreignCountId,
      itemId: foreignItemId,
      counted: 3,
      unit: 'meter',
    }),
] as const;
const addForeignItem = [
  'addInventoryStockCountArticle',
  () => addInventoryStockCountArticle({ countId: foreignCountId, itemId: foreignItemId }),
] as const;
const review = [
  'reviewInventoryStockCount',
  () => reviewInventoryStockCount({ countId: foreignCountId }),
] as const;
const book = [
  'bookInventoryStockCount',
  () => bookInventoryStockCount({ countId: foreignCountId, revision: 2 }),
] as const;
const discard = [
  'discardInventoryStockCount',
  () => discardInventoryStockCount({ countId: foreignCountId }),
] as const;

// A field worker never reaches a count.
signInAs(world, 'employee');
await assertRefused(
  world,
  [start, saveForeignItem, addForeignItem, review, book, discard],
  { success: false, error: 'not_authorized' },
  'none',
);

// Büro: the one call names the caller's organization and actor, and the
// database refuses the foreign location, article and count.
signInAs(world, 'buero');
refuseForeignIds(
  world,
  new Map([
    [foreignLocationId, 'location_not_found'],
    [foreignCountId, 'count_not_found'],
    [foreignItemId, 'item_not_found'],
  ]),
);
await assertRefused(world, [start], { success: false, error: 'location_not_found' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
assert.equal(world.rpcCalls[0]?.args.p_actor_id, CALLER_ID);
await assertRefused(
  world,
  [review, book, discard, addForeignItem],
  { success: false, error: 'count_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [
    [
      'saveInventoryStockCountLine',
      () =>
        saveInventoryStockCountLine({
          countId: '92000000-0000-4000-8000-000000000005',
          itemId: foreignItemId,
          counted: 1,
          unit: 'meter',
        }),
    ],
  ],
  { success: false, error: 'item_not_found' },
  'one-call',
);

// A negative or overlong quantity is refused before the database.
await assertRefused(
  world,
  [
    [
      'saveInventoryStockCountLine',
      () =>
        saveInventoryStockCountLine({
          countId: foreignCountId,
          itemId: ownItemId,
          counted: -1,
          unit: 'meter',
        }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);
