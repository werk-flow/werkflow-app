// The article dialog's supplier and price actions over the in-memory
// database: a field worker is refused before any database access; Büro's
// calls carry the caller's organization and actor, never the client's, so a
// foreign article, supplier or reference is refused by the database function
// (supabase/tests/inventory_article_prices.sql proves those refusals); and an
// article's save leaves its suppliers and prices to their own tabs.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownItemId = '94000000-0000-4000-8000-000000000001';
const foreignItemId = '94000000-0000-4000-8000-000000000002';
const foreignSupplierId = '94000000-0000-4000-8000-000000000003';
const foreignReferenceId = '94000000-0000-4000-8000-000000000004';
const ownSupplierId = '94000000-0000-4000-8000-000000000005';
const ownReferenceId = '94000000-0000-4000-8000-000000000006';

const missingItemId = '94000000-0000-4000-8000-000000000007';

const supplierRow = (id: string, organizationId: string, itemId: string) => ({
  id,
  organization_id: organizationId,
  item_id: itemId,
  supplier_id: ownSupplierId,
  supplier_article_number: 'NR-4711',
  purchase_unit: null,
  pack_quantity: 1,
  base_quantity: 1,
  is_preferred: true,
  created_at: '2026-12-01T08:00:00.000Z',
});
const world = installActionWorld({
  inventory_items: [{ id: ownItemId, organization_id: ORGANIZATION_A }],
  inventory_item_suppliers: [
    supplierRow(ownReferenceId, ORGANIZATION_A, ownItemId),
    supplierRow(foreignReferenceId, ORGANIZATION_B, foreignItemId),
  ],
  inventory_item_prices: [],
});
const revalidatedPaths: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidatedPaths.push(path),
  revalidateTag: () => {},
}));

const { addArticlePrice, getArticleTerms, removeArticleSupplier, saveArticleSupplier, upsertInventoryItem } =
  await import('@/lib/inventory/catalog-actions');

const supplierInput = (fields: Partial<Parameters<typeof saveArticleSupplier>[0]> = {}) => ({
  itemId: ownItemId,
  unit: 'meter',
  shown: null,
  shownReferenceIds: [],
  shownPreferredId: null,
  supplierId: ownSupplierId,
  supplierName: null,
  supplierArticleNumber: ' NR-4711 ',
  purchaseUnit: 'roll',
  packQuantity: 1,
  baseQuantity: 50,
  isPreferred: true,
  ...fields,
});
const shown = {
  id: ownReferenceId,
  supplierId: ownSupplierId,
  supplierArticleNumber: ' NR-4711 ',
  purchaseUnit: 'bundle',
  packQuantity: 2,
  baseQuantity: 25,
  isPreferred: false,
};
const removalInput = (referenceId: string) => ({
  referenceId,
  expectedSupplierId: ownSupplierId,
  expectedSupplierArticleNumber: 'NR-4711',
});
const priceInput = (fields: Partial<Parameters<typeof addArticlePrice>[0]> = {}) => ({
  itemId: ownItemId,
  unit: 'meter',
  kind: 'purchase' as const,
  amountCents: 61000,
  priceQuantity: 100 as const,
  validFrom: '2026-12-01',
  ...fields,
});

// A field worker never reaches the database.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['saveArticleSupplier', () => saveArticleSupplier(supplierInput())],
    ['removeArticleSupplier', () => removeArticleSupplier(removalInput(foreignReferenceId))],
    ['addArticlePrice', () => addArticlePrice(priceInput())],
    ['getArticleTerms', () => getArticleTerms(ownItemId)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Inputs the database never sees: a fraction of a cent, an unknown unit, a
// conversion of 0, a reference without supplier. The type refuses a price
// quantity outside 1, 10, 100 and 1000; the SQL test proves the database does too.
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    ['fraction of a cent', () => addArticlePrice(priceInput({ amountCents: 12.5 }))],
    [
      'invalid shown reference',
      () => saveArticleSupplier(supplierInput({ shown: { ...shown, id: 'invalid' } })),
    ],
    ['unknown unit', () => saveArticleSupplier(supplierInput({ purchaseUnit: 'Stange' }))],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);
await assertRefused(
  world,
  [['conversion of 0', () => saveArticleSupplier(supplierInput({ baseQuantity: 0 }))]],
  { success: false, error: 'invalid_conversion' },
  'none',
);
await assertRefused(
  world,
  [['no supplier', () => saveArticleSupplier(supplierInput({ supplierId: null, supplierName: '  ' }))]],
  { success: false, error: 'supplier_required' },
  'none',
);

// The open article's terms by id: another organization's article answers as one that does not exist.
world.rpc = () => ({ data: [], error: null });
const termsOf = async (itemId: string) => {
  const result = await getArticleTerms(itemId);
  assert.ok(result.success && result.terms.status === 'loaded');
  return result.terms.byItem;
};
assert.deepEqual(
  (await termsOf(ownItemId))[ownItemId]?.suppliers.map(({ id }) => id),
  [ownReferenceId],
);
assert.deepEqual(await termsOf(foreignItemId), {});
assert.deepEqual(await getArticleTerms(foreignItemId), await getArticleTerms(missingItemId));
assert.ok(world.rpcCalls.length > 0);
for (const call of world.rpcCalls) assert.equal(call.args.p_organization_id, ORGANIZATION_A);
world.rpcCalls.length = 0;

// Another organization's article, supplier or reference is refused by the
// function, because the action passes the caller's organization and actor.
refuseForeignIds(
  world,
  new Map([
    [foreignItemId, 'item_not_found'],
    [foreignSupplierId, 'supplier_not_found'],
    [foreignReferenceId, 'supplier_reference_not_found'],
  ]),
  'saved-id',
);
await assertRefused(
  world,
  [
    ['saveArticleSupplier', () => saveArticleSupplier(supplierInput({ itemId: foreignItemId }))],
    ['addArticlePrice', () => addArticlePrice(priceInput({ itemId: foreignItemId }))],
  ],
  { success: false, error: 'item_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [['saveArticleSupplier', () => saveArticleSupplier(supplierInput({ supplierId: foreignSupplierId }))]],
  { success: false, error: 'supplier_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [
    ['removeArticleSupplier', () => removeArticleSupplier(removalInput(foreignReferenceId))],
    [
      'saveArticleSupplier',
      () => saveArticleSupplier(supplierInput({ shown: { ...shown, id: foreignReferenceId } })),
    ],
  ],
  { success: false, error: 'supplier_reference_not_found' },
  'one-call',
);

// The removal names the supplier and number the dialog showed. The database refuses a reference that
// changed meanwhile, and the answer brings the current references with it.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'supplier_reference_changed' } });
revalidatedPaths.length = 0;
await assertRefused(
  world,
  [['removeArticleSupplier', () => removeArticleSupplier(removalInput(ownReferenceId))]],
  { success: false, error: 'supplier_reference_changed' },
  'one-call',
);
assert.deepEqual(revalidatedPaths, ['/inventar']);
revalidatedPaths.length = 0;
await assertRefused(
  world,
  [
    [
      'saveArticleSupplier',
      () => saveArticleSupplier(supplierInput({ shown, shownPreferredId: foreignReferenceId })),
    ],
  ],
  { success: false, error: 'supplier_reference_changed' },
  'one-call',
);
assert.deepEqual(revalidatedPaths, ['/inventar']);
const edit = world.rpcCalls[0]?.args;
assert.equal(edit?.p_reference_id, ownReferenceId);
assert.equal(edit?.p_expected_supplier_id, ownSupplierId);
assert.equal(edit?.p_expected_supplier_article_number, ' NR-4711 ');
assert.equal(edit?.p_expected_purchase_unit, 'bundle');
assert.equal(edit?.p_expected_pack_quantity, 2);
assert.equal(edit?.p_expected_base_quantity, 25);
assert.equal(edit?.p_expected_is_preferred, false);
assert.equal(edit?.p_shown_preferred_id, foreignReferenceId);
world.rpc = () => ({ data: null, error: null });
world.rpcCalls.length = 0;
assert.deepEqual(await removeArticleSupplier(removalInput(ownReferenceId)), { success: true });
const removal = world.rpcCalls.find((call) => call.name === 'remove_shown_inventory_item_supplier');
assert.deepEqual(removal?.args, {
  p_organization_id: ORGANIZATION_A,
  p_actor_id: CALLER_ID,
  p_reference_id: ownReferenceId,
  p_expected_supplier_id: ownSupplierId,
  p_expected_supplier_article_number: 'NR-4711',
});
// A stored number may carry outer spaces beyond its 200 characters. It reaches the database as shown.
const spacedNumber = ` ${'4'.repeat(200)}`;
world.rpcCalls.length = 0;
assert.deepEqual(
  await removeArticleSupplier({
    ...removalInput(ownReferenceId),
    expectedSupplierArticleNumber: spacedNumber,
  }),
  { success: true },
);
const spacedRemoval = world.rpcCalls.find((call) => call.name === 'remove_shown_inventory_item_supplier');
assert.equal(spacedRemoval?.args.p_expected_supplier_article_number, spacedNumber);
world.rpc = () => ({ data: 'saved-id', error: null });

// An accepted save passes the caller's organization and actor and the values as the database keeps them.
world.rpcCalls.length = 0;
assert.deepEqual(await saveArticleSupplier(supplierInput({ packQuantity: 1.23456 })), {
  success: true,
  referenceId: 'saved-id',
});
assert.deepEqual(world.rpcCalls[0], {
  name: 'save_shown_inventory_item_supplier',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_actor_id: CALLER_ID,
    p_item_id: ownItemId,
    p_unit: 'meter',
    p_reference_id: null,
    p_expected_supplier_id: null,
    p_expected_supplier_article_number: null,
    p_expected_purchase_unit: null,
    p_expected_pack_quantity: null,
    p_expected_base_quantity: null,
    p_expected_is_preferred: null,
    p_shown_reference_ids: [],
    p_shown_preferred_id: null,
    p_supplier_id: ownSupplierId,
    p_supplier_name: null,
    p_supplier_article_number: 'NR-4711',
    p_purchase_unit: 'roll',
    p_pack_quantity: 1.235,
    p_base_quantity: 50,
    p_is_preferred: true,
  },
});
// Bought in the base unit, the conversion is 1 = 1 whatever the form held.
world.rpcCalls.length = 0;
await saveArticleSupplier(supplierInput({ purchaseUnit: null, packQuantity: 3, baseQuantity: 7 }));
assert.equal(world.rpcCalls[0]?.args.p_pack_quantity, 1);
assert.equal(world.rpcCalls[0]?.args.p_base_quantity, 1);
world.rpcCalls.length = 0;
assert.deepEqual(await addArticlePrice(priceInput()), { success: true, priceId: 'saved-id' });
assert.deepEqual(world.rpcCalls[0]?.args, {
  p_organization_id: ORGANIZATION_A,
  p_actor_id: CALLER_ID,
  p_item_id: ownItemId,
  p_unit: 'meter',
  p_kind: 'purchase',
  p_amount_cents: 61000,
  p_price_quantity: 100,
  p_valid_from: '2026-12-01',
});

// Saving an existing article sends no supplier and no price: they change only in their tabs.
world.rpc = () => ({
  data: { id: ownItemId, organization_id: ORGANIZATION_A, item_type: 'material', unit: 'meter' },
  error: null,
});
world.rpcCalls.length = 0;
await upsertInventoryItem({
  id: ownItemId,
  name: 'Kupferrohr 15 mm',
  itemType: 'material',
  unit: 'meter',
  isBillable: true,
  supplierId: foreignSupplierId,
  supplierName: 'Großhandel Nordrohr',
  supplierArticleNumber: 'NR-1',
  purchasePriceCents: 1,
  salePriceCents: 2,
});
const savedItem = world.rpcCalls.find((call) => call.name === 'save_inventory_item')?.args.p_item;
assert.ok(savedItem && typeof savedItem === 'object', 'save_inventory_item received the item');
for (const key of ['supplier_id', 'supplier_article_number', 'purchase_price_cents', 'sale_price_cents']) {
  assert.ok(!Object.hasOwn(savedItem, key), `an existing article's save must not send ${key}`);
}
assert.equal(world.rpcCalls.find((call) => call.name === 'save_inventory_item')?.args.p_supplier_name, null);
