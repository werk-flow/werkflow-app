// The real IDS basket actions and reader over the in-memory database: an
// employee takes over, discards and reads no basket, another organization's
// basket is refused, and the takeover sends the database only the basket and
// the decisions, never a quantity, price, article number or target.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import type { TakeOverIdsBasketInput } from '@/lib/ids/basket-schemas';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const basketId = 'c20c0000-0000-4000-8000-000000000001';
const itemId = 'c20c0000-0000-4000-8000-000000000020';
const orderId = 'c20c0000-0000-4000-8000-000000000070';
const foreignId = 'c20c0000-0000-4000-8000-000000000099';
const world = installActionWorld({
  // The foreign basket exists, so a read or takeover that lost its organization filter would find it.
  inventory_ids_baskets: [
    { id: basketId, organization_id: ORGANIZATION_A, wholesaler_key: 'nordrohr' },
    { id: foreignId, organization_id: ORGANIZATION_B, wholesaler_key: 'nordrohr', state: 'empfangen' },
  ],
});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { discardIdsBasket, takeOverIdsBasket } = await import('@/lib/ids/basket-actions');
const { readIdsBasketTakeover } = await import('@/lib/ids/basket-reads');
const input: TakeOverIdsBasketInput = {
  basketId,
  decisions: [
    { position: 1, choice: 'item', itemId, baseUnit: 'meter' },
    { position: 2, choice: 'skip' },
  ],
};

signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['take over', () => takeOverIdsBasket(input)],
    ['discard', () => discardIdsBasket(basketId)],
    ['read', () => readIdsBasketTakeover(basketId)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

signInAs(world, 'buero');
// The organization-scoped read finds no foreign basket, so nothing is written.
await assertRefused(
  world,
  [
    ['foreign take over', () => takeOverIdsBasket({ ...input, basketId: foreignId })],
    ['foreign read', () => readIdsBasketTakeover(foreignId)],
  ],
  { success: false, error: 'basket_not_found' },
  'reads',
);
refuseForeignIds(world, new Map([[foreignId, 'basket_not_found']]));
await assertRefused(
  world,
  [['foreign discard', () => discardIdsBasket(foreignId)]],
  { success: false, error: 'basket_not_found' },
  'one-call',
);
refuseForeignIds(world, new Map([[foreignId, 'item_not_found']]));
await assertRefused(
  world,
  [
    [
      'foreign article',
      () =>
        takeOverIdsBasket({
          basketId,
          decisions: [
            { position: 1, choice: 'item', itemId: foreignId, baseUnit: 'meter' },
            { position: 2, choice: 'skip' },
          ],
        }),
    ],
  ],
  { success: false, error: 'item_not_found' },
  'one-call',
);

// A quantity, price or organization the browser adds is refused before the database.
const tampered = {
  ...input,
  organizationId: foreignId,
  decisions: input.decisions.map((decision) => ({ ...decision, quantity: '999', netPrice: '0.01' })),
};
await assertRefused(
  world,
  [['tampered decisions', () => takeOverIdsBasket(tampered)]],
  { success: false, error: 'invalid_input' },
  'none',
);

// A line refusal carries the basket position the database names in its detail.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'unit_changed', details: '2' } });
assert.deepEqual(await takeOverIdsBasket(input), { success: false, error: 'unit_changed', position: 2 });

signInAs(world, 'admin');
refuseForeignIds(world, new Map(), orderId);
assert.deepEqual(await takeOverIdsBasket(input), { success: true, orderId });
const call = world.rpcCalls.at(-1);
assert.equal(call?.name, 'take_over_ids_basket');
assert.deepEqual(Object.keys(call?.args ?? {}).toSorted(), [
  'p_actor_id',
  'p_basket_id',
  'p_decisions',
  'p_net_price',
  'p_organization_id',
  'p_unit_codes',
]);
assert.equal(call?.args.p_organization_id, ORGANIZATION_A);
assert.equal(call?.args.p_actor_id, CALLER_ID);
assert.equal(call?.args.p_basket_id, basketId);
assert.deepEqual(call?.args.p_decisions, input.decisions);
assert.equal(call?.args.p_net_price, 'line_total');

refuseForeignIds(world, new Map());
assert.deepEqual(await discardIdsBasket(basketId), { success: true });
assert.equal(world.rpcCalls.at(-1)?.args.p_basket_id, basketId);
