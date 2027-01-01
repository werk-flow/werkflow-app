// SQL checks the locked line. Here the real actions must send only edited fields,
// keep their opened values intact and return the database's refusal.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';

const world = installActionWorld({});
const { deleteJobMaterialLine, updateJobMaterialLine } = await import('@/lib/inventory/actions');
signInAs(world, 'buero');
const lineId = '00000000-0000-4000-8000-0000000000a3';
const oldItemId = '00000000-0000-4000-8000-0000000000f1';
const newItemId = '00000000-0000-4000-8000-0000000000f2';
const locationId = '00000000-0000-4000-8000-0000000000b1';
const scope = { p_organization_id: ORGANIZATION_A, p_actor_id: CALLER_ID, p_line_id: lineId };
const correction = { lineId, notes: '  Keller ', expected: { notes: ' Bad ' } };

world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'line_changed' } });
assert.deepEqual(await updateJobMaterialLine(correction), { success: false, error: 'line_changed' });
assert.deepEqual(world.rpcCalls, [
  {
    name: 'update_job_material_line',
    args: { ...scope, p_changes: { notes: 'Keller', _expected: { notes: ' Bad ' } } },
  },
]);
assert.deepEqual(world.revalidations, []);

const unknown = { ...correction, expected: { notes: null, isBillable: true } };
for (const input of [
  unknown,
  { ...correction, expected: {} },
  { ...correction, expected: { itemId: oldItemId } },
  { ...correction, expected: { notes: null, itemId: oldItemId } },
  { ...correction, isBillable: false },
]) {
  assert.deepEqual(await updateJobMaterialLine(input), { success: false, error: 'invalid_input' });
}
assert.deepEqual(await updateJobMaterialLine({ lineId, expected: {} }), {
  success: false,
  error: 'no_changes',
});
assert.equal(world.rpcCalls.length, 1);

world.rpc = () => ({ data: lineId, error: null });
assert.deepEqual(
  await updateJobMaterialLine({
    lineId,
    itemId: newItemId,
    preferredLocationId: null,
    plannedQuantity: 3.1256,
    notes: ' ',
    expected: { itemId: oldItemId, preferredLocationId: locationId, plannedQuantity: 0, notes: null },
  }),
  { success: true, lineId },
);
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'update_job_material_line',
  args: {
    ...scope,
    p_changes: {
      item_id: newItemId,
      preferred_location_id: null,
      planned_quantity: 3.126,
      notes: null,
      _expected: { item_id: oldItemId, preferred_location_id: locationId, planned_quantity: 0, notes: null },
    },
  },
});
assert.deepEqual(world.revalidations, ['/inventar', '/auftraege']);

for (const message of [
  'not_authorized',
  'invalid_input',
  'line_has_movements',
  'item_not_found',
  'location_not_found',
  'material_line_reserved',
  'material_line_ordered',
]) {
  world.rpc = () => ({ data: null, error: { code: 'P0001', message } });
  assert.deepEqual(await updateJobMaterialLine(correction), { success: false, error: message });
}
world.rpc = () => ({ data: null, error: { code: 'XX000', message: 'unexpected' } });
assert.deepEqual(await updateJobMaterialLine(correction), { success: false, error: 'update_failed' });

// A removal is one call that names the caller's organization and actor; its refusal passes on.
world.rpc = () => ({ data: 'deleted', error: null });
assert.deepEqual(await deleteJobMaterialLine(lineId), { success: true });
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'remove_job_material_line',
  args: { p_organization_id: ORGANIZATION_A, p_actor_id: CALLER_ID, p_line_id: lineId },
});
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'material_use_recorded' } });
assert.deepEqual(await deleteJobMaterialLine(lineId), {
  success: false,
  error: 'material_use_recorded',
});
