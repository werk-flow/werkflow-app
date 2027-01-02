// Actual inventory catalog, stock and material actions over the in-memory
// database: a field worker is refused the catalog and its writes before any
// database access and books material only on an own assigned job; a job,
// project, item or material line of another organization is not found before
// any write, and the stock write functions receive the caller's organization.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownJobId = '90000000-0000-4000-8000-000000000001';
const foreignJobId = '90000000-0000-4000-8000-000000000002';
const ownProjectId = '90000000-0000-4000-8000-000000000003';
const foreignProjectId = '90000000-0000-4000-8000-000000000004';
const foreignItemId = '90000000-0000-4000-8000-000000000005';
const foreignLineId = '90000000-0000-4000-8000-000000000006';
const foreignLocationId = '90000000-0000-4000-8000-000000000007';
const ownItemId = '90000000-0000-4000-8000-000000000008';
const ownJobLineId = '90000000-0000-4000-8000-000000000009';
const ownProjectLineId = '90000000-0000-4000-8000-00000000000a';
const ownUsedLineId = '90000000-0000-4000-8000-00000000000b';
const ownCorrectedLineId = '90000000-0000-4000-8000-00000000000c';
const ownLocationId = '90000000-0000-4000-8000-00000000000f';

const world = installActionWorld({
  jobs: [
    { id: ownJobId, organization_id: ORGANIZATION_A, project_id: null },
    { id: foreignJobId, organization_id: ORGANIZATION_B, project_id: foreignProjectId },
  ],
  projects: [
    { id: ownProjectId, organization_id: ORGANIZATION_A },
    { id: foreignProjectId, organization_id: ORGANIZATION_B },
  ],
  job_assignments: [],
  inventory_items: [
    { id: foreignItemId, organization_id: ORGANIZATION_B },
    { id: ownItemId, organization_id: ORGANIZATION_A },
  ],
  inventory_locations: [
    { id: foreignLocationId, organization_id: ORGANIZATION_B },
    { id: ownLocationId, organization_id: ORGANIZATION_A, location_type: 'storage', is_active: true },
  ],
  job_material_lines: [
    {
      id: foreignLineId,
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      project_id: foreignProjectId,
      item_id: foreignItemId,
      taken_quantity: 2,
      returned_quantity: 0,
    },
    // Own lines with taken material: one on an unassigned job, one on the project itself.
    {
      id: ownJobLineId,
      organization_id: ORGANIZATION_A,
      job_id: ownJobId,
      project_id: null,
      item_id: ownItemId,
      taken_quantity: 2,
      used_quantity: 0,
      returned_quantity: 0,
      status: 'taken',
    },
    // A use corrected back to 0: the net quantity is 0, the events stay history.
    {
      id: ownCorrectedLineId,
      organization_id: ORGANIZATION_A,
      job_id: ownJobId,
      project_id: null,
      item_id: ownItemId,
      taken_quantity: 2,
      used_quantity: 0,
      returned_quantity: 0,
      status: 'taken',
    },
    {
      id: ownUsedLineId,
      organization_id: ORGANIZATION_A,
      job_id: ownJobId,
      project_id: null,
      item_id: ownItemId,
      taken_quantity: 2,
      used_quantity: 1,
      returned_quantity: 0,
      status: 'taken',
    },
    {
      id: ownProjectLineId,
      organization_id: ORGANIZATION_A,
      job_id: null,
      project_id: ownProjectId,
      item_id: ownItemId,
      taken_quantity: 2,
      used_quantity: 0,
      returned_quantity: 0,
      status: 'taken',
    },
  ],
  job_material_use_events: [
    {
      id: '90000000-0000-4000-8000-00000000000d',
      organization_id: ORGANIZATION_A,
      job_material_line_id: ownCorrectedLineId,
      quantity: 1,
    },
    {
      id: '90000000-0000-4000-8000-00000000000e',
      organization_id: ORGANIZATION_A,
      job_material_line_id: ownCorrectedLineId,
      quantity: -1,
      corrects_event_id: '90000000-0000-4000-8000-00000000000d',
    },
  ],
});
const {
  getInventoryOverview,
  getInventoryMovementHistory,
  getInventoryLocationOptions,
  createInventoryItem,
  updateInventoryItem,
} = await import('@/lib/inventory/catalog-actions');
const {
  getInventoryPickerPage,
  getInventoryPickerOptionsForJob,
  createInventoryLocation,
  adjustInventoryStock,
  createJobMaterialLine,
  createProjectMaterialLine,
  deleteJobMaterialLine,
  updateJobMaterialLine,
  getJobMaterialLines,
  getProjectMaterialSummary,
  takeJobMaterial,
  takeProjectMaterial,
  returnJobMaterial,
} = await import('@/lib/inventory/actions');
const { recordJobMaterialUse } = await import('@/lib/inventory/material-use-actions');
const { readJobMaterialConsumption } = await import('@/lib/inventory/material-line-reads');
const operationId = '90000000-0000-4000-8000-0000000000aa';
const use = { operationId, quantity: 1, note: null };

const booking = { operationId, locationId: foreignLocationId, quantity: 1 };
const take = { ...booking, itemId: foreignItemId };
const plan = { operationId, itemId: foreignItemId, plannedQuantity: 2 };
const createArticle = [
  'createInventoryItem',
  () =>
    createInventoryItem({
      initialLocationId: foreignLocationId,
      initialQuantity: 3,
      name: 'Kupferrohr',
      itemType: 'material',
      unit: 'm',
      isBillable: true,
    }),
] as const;
const updateArticle = [
  'updateInventoryItem',
  () => updateInventoryItem({ id: foreignItemId, name: 'Kupferrohr', expected: { name: 'Rohr' } }),
] as const;
const adjust = [
  'adjustInventoryStock',
  () =>
    adjustInventoryStock({ operationId, itemId: foreignItemId, locationId: ownLocationId, quantityDelta: 5 }),
] as const;
const changeForeignLine = [
  'updateJobMaterialLine',
  () =>
    updateJobMaterialLine({ lineId: foreignLineId, plannedQuantity: 3, expected: { plannedQuantity: 2 } }),
] as const;
const deleteForeignLine = ['deleteJobMaterialLine', () => deleteJobMaterialLine(foreignLineId)] as const;
const officeOnly = [
  ['getInventoryOverview', () => getInventoryOverview()],
  ['getInventoryLocationOptions', () => getInventoryLocationOptions()],
  ['getInventoryPickerPage', () => getInventoryPickerPage('Rohr', foreignItemId)],
  [
    'createInventoryLocation',
    () => createInventoryLocation({ name: 'Lager 2', parentLocationId: foreignLocationId }),
  ],
  updateArticle,
  adjust,
  ['createJobMaterialLine', () => createJobMaterialLine({ ...plan, jobId: foreignJobId })],
  ['createProjectMaterialLine', () => createProjectMaterialLine({ ...plan, projectId: foreignProjectId })],
  // The movement history names people and job material: office only.
  ['getInventoryMovementHistory', () => getInventoryMovementHistory({ tab: 'movements' })],
  changeForeignLine,
  deleteForeignLine,
  createArticle,
] as const;

// Field workers are refused the catalog and its writes before the service-role client exists.
signInAs(world, 'employee');
await assertRefused(world, officeOnly, { success: false, error: 'not_authorized' }, 'none');

// A field worker books and reads material only on an own assigned job:
// another organization's job, project or line is not found, and an own
// unassigned job or a project is refused, before any write.
await assertRefused(
  world,
  [
    ['getInventoryPickerOptionsForJob', () => getInventoryPickerOptionsForJob(foreignJobId)],
    ['getJobMaterialLines', () => getJobMaterialLines(foreignJobId)],
    ['takeJobMaterial', () => takeJobMaterial({ ...take, jobId: foreignJobId, lineId: foreignLineId })],
  ],
  { success: false, error: 'job_not_found' },
  'reads',
);
await assertRefused(
  world,
  [
    ['getProjectMaterialSummary', () => getProjectMaterialSummary(foreignProjectId)],
    [
      'takeProjectMaterial',
      () => takeProjectMaterial({ ...take, projectId: foreignProjectId, lineId: foreignLineId }),
    ],
  ],
  { success: false, error: 'project_not_found' },
  'reads',
);
await assertRefused(
  world,
  [
    ['returnJobMaterial', () => returnJobMaterial({ ...booking, lineId: foreignLineId })],
    ['recordJobMaterialUse', () => recordJobMaterialUse({ ...use, lineId: foreignLineId })],
  ],
  { success: false, error: 'line_not_found' },
  'reads',
);
// Use on an own line: the job needs the worker's assignment, a project's own line stays with the office.
await assertRefused(
  world,
  [
    ['recordJobMaterialUse', () => recordJobMaterialUse({ ...use, lineId: ownJobLineId })],
    ['recordJobMaterialUse', () => recordJobMaterialUse({ ...use, lineId: ownProjectLineId })],
  ],
  { success: false, error: 'not_authorized' },
  'reads',
);
// The consumption facts carry purchase costs: a field worker is refused before any database access.
await assertRefused(
  world,
  [
    ['readJobMaterialConsumption', () => readJobMaterialConsumption({ jobId: ownJobId })],
    ['readJobMaterialConsumption', () => readJobMaterialConsumption({ projectId: ownProjectId })],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);
await assertRefused(
  world,
  [
    ['getJobMaterialLines', () => getJobMaterialLines(ownJobId)],
    ['getProjectMaterialSummary', () => getProjectMaterialSummary(ownProjectId)],
  ],
  { success: false, error: 'not_authorized' },
  'reads',
);

// Opening the article list, the locations or the picker only reads: no other
// database function runs and no row changes, for each role that opens them.
const opens = [
  ['getInventoryOverview', () => getInventoryOverview(), ['list_inventory_page']],
  ['getInventoryLocationOptions', () => getInventoryLocationOptions(), []],
  ['getInventoryPickerPage', () => getInventoryPickerPage(), []],
] as const;
const emptyPage = {
  ids: [],
  supportIds: [],
  total: 0,
  locationIds: [],
  locationCounts: {},
  summary: {
    totalItems: 0,
    shortfallItems: 0,
    lowStockItems: 0,
    outOfStockItems: 0,
    plannedQuantity: 0,
    totalOnHand: 0,
    stockedItems: 0,
    plannedItems: 0,
  },
};
const answerNothing = world.rpc;
world.rpc = ({ name }) => ({ data: name === 'list_inventory_page' ? emptyPage : null, error: null });
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  for (const [name, open, readFunctions] of opens) {
    const before = JSON.stringify(world.tables);
    world.rpcCalls.length = 0;
    world.functionCalls.length = 0;
    const answer = await open();
    assert.equal(answer.success, true, `${name} as ${role}: the open failed`);
    assert.deepEqual(
      world.rpcCalls.map((call) => call.name),
      readFunctions,
      `${name} as ${role}: an open called a function beside its reads`,
    );
    assert.equal(JSON.stringify(world.tables), before, `${name} as ${role}: an open changed rows`);
    assert.equal(world.functionCalls.length, 0, `${name} as ${role}: an open invoked a function`);
  }
}
world.rpc = answerNothing;

// Büro does not find another organization's job, project, item, line or parent location.
signInAs(world, 'buero');
await assertRefused(world, [officeOnly[3]], { success: false, error: 'location_not_found' }, 'reads');
await assertRefused(world, [officeOnly[6]], { success: false, error: 'job_not_found' }, 'reads');
await assertRefused(world, [officeOnly[7]], { success: false, error: 'project_not_found' }, 'reads');

// The movement history refuses another organization's Lager before its reader
// runs, and reads an own Lager's history for the caller's organization only.
await assertRefused(
  world,
  [
    [
      'getInventoryMovementHistory',
      () => getInventoryMovementHistory({ tab: 'movements', location: foreignLocationId }),
    ],
  ],
  { success: false, error: 'location_not_found' },
  'reads',
);
world.rpcCalls.length = 0;
await getInventoryMovementHistory({ tab: 'movements', location: ownLocationId });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id]),
  [['list_inventory_movement_page', ORGANIZATION_A]],
);
await assertRefused(
  world,
  [
    ['takeJobMaterial', () => takeJobMaterial({ ...take, jobId: ownJobId, lineId: foreignLineId })],
    [
      'takeProjectMaterial',
      () => takeProjectMaterial({ ...take, projectId: ownProjectId, lineId: foreignLineId }),
    ],
    ['returnJobMaterial', () => returnJobMaterial({ ...booking, lineId: foreignLineId })],
    ['recordJobMaterialUse', () => recordJobMaterialUse({ ...use, lineId: foreignLineId })],
  ],
  { success: false, error: 'line_not_found' },
  'reads',
);
await assertRefused(
  world,
  [['readJobMaterialConsumption', () => readJobMaterialConsumption({ jobId: foreignJobId })]],
  { success: false, error: 'job_not_found' },
  'reads',
);
await assertRefused(
  world,
  [['readJobMaterialConsumption', () => readJobMaterialConsumption({ projectId: foreignProjectId })]],
  { success: false, error: 'project_not_found' },
  'reads',
);

// Both calls must name the caller's organization when a foreign line is refused.
refuseForeignIds(world, new Map([[foreignLineId, 'line_not_found']]));
await assertRefused(
  world,
  [changeForeignLine, deleteForeignLine],
  { success: false, error: 'line_not_found' },
  'one-call',
);

// A line with recorded use stays on its job: remove_job_material_line refuses
// it in its one call, under the caller's organization and actor.
refuseForeignIds(
  world,
  new Map([
    [ownUsedLineId, 'material_use_recorded'],
    [ownCorrectedLineId, 'material_use_recorded'],
  ]),
);
await assertRefused(
  world,
  [
    ['deleteJobMaterialLine', () => deleteJobMaterialLine(ownUsedLineId)],
    ['deleteJobMaterialLine', () => deleteJobMaterialLine(ownCorrectedLineId)],
  ],
  { success: false, error: 'material_use_recorded' },
  'one-call',
);

// The stock write functions refuse another organization's item because the
// action passes the caller's organization; one call each.
refuseForeignIds(world, new Map([[foreignLocationId, 'location_not_found']]));
await assertRefused(world, [createArticle], { success: false, error: 'location_not_found' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
refuseForeignIds(world, new Map([[foreignItemId, 'item_not_found']]));
await assertRefused(world, [updateArticle], { success: false, error: 'item_not_found' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
await assertRefused(world, [adjust], { success: false, error: 'movement_failed' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
// A take names the article the person saw. Another organization's article on an
// own line reaches the function as sent, under the caller's organization, and is refused.
for (const [name, bookTake] of [
  ['takeJobMaterial', () => takeJobMaterial({ ...take, jobId: ownJobId, lineId: ownJobLineId })],
  [
    'takeProjectMaterial',
    () => takeProjectMaterial({ ...take, projectId: ownProjectId, lineId: ownProjectLineId }),
  ],
] as const) {
  await assertRefused(world, [[name, bookTake]], { success: false, error: 'movement_failed' }, 'one-call');
  assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(world.rpcCalls[0]?.args.p_item_id, foreignItemId);
}
for (const fields of [{}, { operationId: 'invalid' }, { operationId, sourceKind: 'order_line' }]) {
  const input = { itemId: ownItemId, plannedQuantity: 2, ...fields };
  await assertRefused(
    world,
    [
      [
        'createJobMaterialLine',
        () => Reflect.apply(createJobMaterialLine, null, [{ ...input, jobId: ownJobId }]),
      ],
      [
        'createProjectMaterialLine',
        () => Reflect.apply(createProjectMaterialLine, null, [{ ...input, projectId: ownProjectId }]),
      ],
    ],
    { success: false, error: 'invalid_input' },
    'none',
  );
}

// plan_job_material checks the article inside the caller's organization.
await assertRefused(
  world,
  [
    ['createJobMaterialLine', () => createJobMaterialLine({ ...plan, jobId: ownJobId })],
    ['createProjectMaterialLine', () => createProjectMaterialLine({ ...plan, projectId: ownProjectId })],
  ],
  { success: false, error: 'item_not_found' },
  'one-call',
);
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);

// The dialog's id reaches the ledger. An older tab can still omit it.
const adjustment = { itemId: ownItemId, locationId: ownLocationId, quantityDelta: 5 };
world.rpcCalls.length = 0;
refuseForeignIds(world, new Map(), [{ quantity_after: 7 }]);
for (const input of [{ ...adjustment, operationId }, adjustment]) {
  assert.deepEqual(await adjustInventoryStock(input), { success: true, quantityAfter: 7 });
}
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [name, args.p_operation_id]),
  [
    ['record_inventory_movement', operationId],
    ['record_inventory_movement', null],
  ],
);
await assertRefused(
  world,
  [['adjustInventoryStock', () => adjustInventoryStock({ ...adjustment, operationId: 'invalid' })]],
  { success: false, error: 'invalid_input' },
  'none',
);
