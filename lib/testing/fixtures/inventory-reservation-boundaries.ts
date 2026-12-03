// The real reservation action and the job material read over the in-memory
// database: an employee reserves nothing and reads no reservation, a foreign
// line or Lager is refused by the one database call, and a refusal at a limit
// names what is still possible.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const jobId = '4c180000-0000-4000-8000-000000000050';
const itemId = '4c180000-0000-4000-8000-000000000020';
const lineId = '4c180000-0000-4000-8000-0000000000a1';
const lagerId = '4c180000-0000-4000-8000-000000000030';
const foreignId = '4c180000-0000-4000-8000-000000000099';
const world = installActionWorld({
  jobs: [{ id: jobId, organization_id: ORGANIZATION_A, project_id: null }],
  job_assignments: [{ organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID }],
  inventory_items: [
    {
      id: itemId,
      organization_id: ORGANIZATION_A,
      item_type: 'material',
      name: 'Pressfitting 15 mm',
      unit: 'piece',
    },
  ],
  job_material_lines: [
    {
      id: lineId,
      organization_id: ORGANIZATION_A,
      job_id: jobId,
      project_id: null,
      item_id: itemId,
      planned_quantity: 6,
      taken_quantity: 0,
      used_quantity: 0,
      returned_quantity: 0,
      billable_quantity: 0,
      is_billable: true,
      is_unplanned: false,
      status: 'planned',
      created_at: '2026-12-01T08:00:00Z',
    },
  ],
  inventory_stock_levels: [
    {
      id: '4c180000-0000-4000-8000-000000000060',
      organization_id: ORGANIZATION_A,
      item_id: itemId,
      location_id: lagerId,
      quantity_on_hand: 0.3,
    },
  ],
  inventory_reservations: [
    {
      id: '4c180000-0000-4000-8000-000000000070',
      organization_id: ORGANIZATION_A,
      job_material_line_id: lineId,
      item_id: itemId,
      location_id: lagerId,
      quantity: 0.1,
    },
    // Another job's line holds as much at the same Lager.
    {
      id: '4c180000-0000-4000-8000-000000000071',
      organization_id: ORGANIZATION_A,
      job_material_line_id: '4c180000-0000-4000-8000-0000000000b1',
      item_id: itemId,
      location_id: lagerId,
      quantity: 0.1,
    },
  ],
  inventory_reservation_events: [
    {
      id: '4c180000-0000-4000-8000-000000000080',
      organization_id: ORGANIZATION_A,
      job_material_line_id: lineId,
      kind: 'shortened',
      created_at: '2026-12-02T08:00:00Z',
    },
  ],
});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { setJobMaterialReservation } = await import('@/lib/inventory/reservation-actions');
const { getJobMaterialLines } = await import('@/lib/inventory/actions');
const input = { lineId, itemId, locationId: lagerId, quantity: 4 };

// The latest decisive change of the line was a take for other work.
world.rpc = ({ name }) =>
  name === 'list_shortened_material_lines' ? { data: [lineId], error: null } : { data: null, error: null };
signInAs(world, 'employee');
await assertRefused(
  world,
  [['reserve', () => setJobMaterialReservation(input)]],
  { success: false, error: 'not_authorized' },
  'none',
);
// An assigned employee reads the line's stock net of others' holds, but no reservation of it.
const employeeLines = await getJobMaterialLines(jobId);
assert.ok(employeeLines.success);
assert.deepEqual(
  employeeLines.lines.map(({ reservations, reservationShortened, stockByPlace, availableQuantity }) => ({
    reservations,
    reservationShortened,
    stockByPlace,
    availableQuantity,
  })),
  // 0,3 on hand, 0,1 held by another line: exactly 0,2, never 0,19999999999999998.
  [{ reservations: [], reservationShortened: false, stockByPlace: [], availableQuantity: 0.2 }],
);
assert.equal(
  world.rpcCalls.some((call) => call.name === 'list_shortened_material_lines'),
  false,
  'an employee read must not read the reservation history',
);

signInAs(world, 'buero');
const officeLines = await getJobMaterialLines(jobId);
assert.ok(officeLines.success);
assert.deepEqual(officeLines.lines[0]?.reservations, [{ locationId: lagerId, quantity: 0.1 }]);
assert.equal(officeLines.lines[0]?.reservationShortened, true);
assert.deepEqual(officeLines.lines[0]?.stockByPlace, [
  { locationId: lagerId, onHand: 0.3, reservedByOthers: 0.1 },
]);

refuseForeignIds(world, new Map([[foreignId, 'line_not_found']]));
await assertRefused(
  world,
  [['foreign line', () => setJobMaterialReservation({ ...input, lineId: foreignId })]],
  { success: false, error: 'line_not_found' },
  'one-call',
);
refuseForeignIds(world, new Map([[foreignId, 'location_not_found']]));
await assertRefused(
  world,
  [['foreign Lager', () => setJobMaterialReservation({ ...input, locationId: foreignId })]],
  { success: false, error: 'location_not_found' },
  'one-call',
);
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
assert.equal(world.rpcCalls[0]?.args.p_actor_id, CALLER_ID);

// A competing reservation got there first: the answer names the 2 pieces still free.
world.rpc = () => ({
  data: null,
  error: { code: 'P0001', message: 'reservation_exceeds_stock', details: '2.000' },
});
assert.deepEqual(await setJobMaterialReservation(input), {
  success: true,
  status: 'limited',
  limit: 'stock',
  possibleQuantity: 2,
});
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  refuseForeignIds(world, new Map(), 4);
  assert.deepEqual(await setJobMaterialReservation(input), { success: true, status: 'saved', quantity: 4 });
}
