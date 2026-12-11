// The real order actions and readers over the in-memory database: an employee
// records, cancels and reads no order, and a foreign supplier, job, Lager,
// article or order is refused by the one database call that names it.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import type { CreatePurchaseOrderInput } from '@/lib/inventory/order-schemas';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const jobId = '4c190000-0000-4000-8000-000000000050';
const itemId = '4c190000-0000-4000-8000-000000000020';
const supplierId = '4c190000-0000-4000-8000-000000000060';
const orderId = '4c190000-0000-4000-8000-000000000070';
const foreignId = '4c190000-0000-4000-8000-000000000099';
const world = installActionWorld({
  jobs: [{ id: jobId, organization_id: ORGANIZATION_A, project_id: null }],
  inventory_items: [
    {
      id: itemId,
      organization_id: ORGANIZATION_A,
      item_type: 'material',
      name: 'Kupferrohr 15 mm',
      unit: 'meter',
    },
  ],
});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { createPurchaseOrder, cancelPurchaseOrder } = await import('@/lib/inventory/order-actions');
const { readPurchaseOrder, readPurchaseOrderPage } = await import('@/lib/inventory/order-reads');
const input: CreatePurchaseOrderInput = {
  operationId: '4c190000-0000-4000-8000-0000000000f1',
  supplierId,
  target: { kind: 'job', id: jobId },
  supplierOrderNumber: '4711-AB',
  kommission: 'Bad EG',
  lines: [{ itemId, quantity: 25, unit: 'meter' }],
};

signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['record', () => createPurchaseOrder(input)],
    ['cancel', () => cancelPurchaseOrder(orderId)],
    ['read', () => readPurchaseOrder(orderId)],
    ['list', () => readPurchaseOrderPage({ orderState: 'all', supplier: 'all' }, 1)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

signInAs(world, 'buero');
const foreignInputs: Array<[string, CreatePurchaseOrderInput, string]> = [
  ['foreign supplier', { ...input, supplierId: foreignId }, 'supplier_not_found'],
  ['foreign job', { ...input, target: { kind: 'job', id: foreignId } }, 'job_not_found'],
  ['foreign Lager', { ...input, target: { kind: 'location', id: foreignId } }, 'location_not_found'],
  [
    'foreign article',
    { ...input, lines: [{ itemId: foreignId, quantity: 1, unit: 'piece' }] },
    'item_not_found',
  ],
];
for (const [label, foreign, code] of foreignInputs) {
  refuseForeignIds(world, new Map([[foreignId, code]]));
  await assertRefused(
    world,
    [[label, () => createPurchaseOrder(foreign)]],
    { success: false, error: code },
    'one-call',
  );
}
refuseForeignIds(world, new Map([[foreignId, 'order_not_found']]));
await assertRefused(
  world,
  [['foreign order', () => cancelPurchaseOrder(foreignId)]],
  { success: false, error: 'order_not_found' },
  'one-call',
);

// An article with a unit outside the list is refused before any database call.
await assertRefused(
  world,
  [['legacy unit', () => createPurchaseOrder({ ...input, lines: [{ itemId, quantity: 5, unit: 'Stk.' }] })]],
  { success: false, error: 'unit_unknown' },
  'none',
);

// The office's order names its organization, actor, target and the unit the dialog showed.
refuseForeignIds(world, new Map(), orderId);
assert.deepEqual(await createPurchaseOrder(input), { success: true, orderId });
const call = world.rpcCalls.at(-1);
assert.equal(call?.name, 'create_purchase_order');
assert.equal(call?.args.p_organization_id, ORGANIZATION_A);
assert.equal(call?.args.p_actor_id, CALLER_ID);
assert.equal(call?.args.p_job_id, jobId);
assert.equal(call?.args.p_location_id, null);
assert.equal(call?.args.p_state, 'bestellt');
assert.deepEqual(call?.args.p_lines, [
  { itemId, quantity: 25, unit: 'meter', unitText: 'Meter', baseUnit: 'meter' },
]);

signInAs(world, 'admin');
refuseForeignIds(world, new Map(), 'storniert');
assert.deepEqual(await cancelPurchaseOrder(orderId), { success: true });
assert.equal(world.rpcCalls.at(-1)?.args.p_order_id, orderId);

// A receipt history that cannot be read, such as one grown past its read bound, fails alone:
// the order still opens, and its history says it failed instead of showing none.
world.tables.inventory_purchase_orders = [
  {
    id: orderId,
    organization_id: ORGANIZATION_A,
    state: 'teilweise_geliefert',
    supplier_order_number: null,
    kommission: null,
    created_at: '2037-03-02T08:00:00Z',
    created_by: CALLER_ID,
    cancelled_at: null,
    cancelled_by: null,
    supplier: { name: 'Großhandel Nordrohr' },
    job: { id: jobId, job_number: null, title: 'Bad EG' },
    project: null,
    location: null,
  },
];
world.failingTables.add('inventory_goods_receipt_lines');
const withoutHistory = await readPurchaseOrder(orderId);
world.failingTables.delete('inventory_goods_receipt_lines');
assert.equal(withoutHistory.success, true, 'a failed receipt history must not hide the order');
assert.equal(withoutHistory.success && withoutHistory.order.receipts, null);
const withHistory = await readPurchaseOrder(orderId);
assert.deepEqual(withHistory.success && withHistory.order.receipts, []);
