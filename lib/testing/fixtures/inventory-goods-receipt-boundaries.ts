// The real goods-receipt action over the in-memory database: an employee books
// no receipt, and a foreign order, order line or Lager is refused by the one
// database call that names it.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import type { BookGoodsReceiptInput } from '@/lib/inventory/goods-receipt-schemas';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const orderId = '4c19b000-0000-4000-8000-000000000070';
const orderLineId = '4c19b000-0000-4000-8000-000000000071';
const locationId = '4c19b000-0000-4000-8000-000000000030';
const receiptId = '4c19b000-0000-4000-8000-000000000080';
const foreignId = '4c19b000-0000-4000-8000-000000000099';
const world = installActionWorld({});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { bookGoodsReceipt } = await import('@/lib/inventory/goods-receipt-actions');
const input: BookGoodsReceiptInput = {
  orderId,
  operationId: '4c19b000-0000-4000-8000-0000000000f1',
  locationId,
  deliveryNoteNumber: 'LS-1001',
  lines: [{ orderLineId, quantity: 6, unit: 'piece' }],
  expectedReceivedLines: [{ orderLineId, receivedBaseQuantity: 4 }],
};

signInAs(world, 'employee');
await assertRefused(
  world,
  [['book', () => bookGoodsReceipt(input)]],
  { success: false, error: 'not_authorized' },
  'none',
);

signInAs(world, 'buero');
const foreignInputs: Array<[string, BookGoodsReceiptInput, string]> = [
  ['foreign order', { ...input, orderId: foreignId }, 'order_not_found'],
  [
    'foreign order line',
    { ...input, lines: [{ orderLineId: foreignId, quantity: 6, unit: 'piece' }] },
    'order_line_not_found',
  ],
  ['foreign Lager', { ...input, locationId: foreignId }, 'location_not_found'],
];
for (const [label, foreign, code] of foreignInputs) {
  refuseForeignIds(world, new Map([[foreignId, code]]));
  await assertRefused(
    world,
    [[label, () => bookGoodsReceipt(foreign)]],
    { success: false, error: code },
    'one-call',
  );
}

// The office's receipt names its organization, actor, order and one place for every line.
refuseForeignIds(world, new Map(), receiptId);
assert.deepEqual(await bookGoodsReceipt(input), { success: true, receiptId });
const call = world.rpcCalls.at(-1);
assert.equal(call?.name, 'book_goods_receipt');
assert.equal(call?.args.p_organization_id, ORGANIZATION_A);
assert.equal(call?.args.p_actor_id, CALLER_ID);
assert.equal(call?.args.p_order_id, orderId);
assert.equal(call?.args.p_delivery_note_number, 'LS-1001');
assert.deepEqual(call?.args.p_lines, [{ orderLineId, quantity: 6, unit: 'piece', locationId }]);
// The lines the dialog showed reach the call that compares them under the order's lock.
assert.deepEqual(call?.args.p_expected_received_lines, [{ orderLineId, receivedBaseQuantity: 4 }]);

// Straight onto the work: no Lager on any line.
signInAs(world, 'admin');
assert.deepEqual(await bookGoodsReceipt({ ...input, locationId: null, deliveryNoteNumber: '' }), {
  success: true,
  receiptId,
});
assert.equal(world.rpcCalls.at(-1)?.args.p_delivery_note_number, null);
assert.deepEqual(world.rpcCalls.at(-1)?.args.p_lines, [
  { orderLineId, quantity: 6, unit: 'piece', locationId: null },
]);
