import { expect, mock } from 'bun:test';
import { resolve } from 'node:path';

// Run in a child process so replaced framework modules cannot leak into other tests.
// Drives the real createInventoryItem, updateInventoryItem, takeJobMaterial, takeProjectMaterial,
// returnJobMaterial and recordJobMaterialUse against a fake service-role
// client: each save or booking is one database function call with the
// server-resolved organization and actor and the caller's operation id, no
// direct table write follows it, and the function's refusal codes reach the
// caller.
const root = resolve(import.meta.dir, '../../..');
type Row = Record<string, unknown>;
type RpcResult = { data: unknown; error: { code: string; message: string } | null };
type RpcCall = { name: string; args: Row };

const ORG = 'org';
const ACTOR = 'actor';
const ITEM = '00000000-0000-4000-8000-0000000000b1';
const LOCATION = '00000000-0000-4000-8000-0000000000b2';
const CATEGORY = '00000000-0000-4000-8000-0000000000b3';
const JOB = '00000000-0000-4000-8000-0000000000b4';
const FOREIGN_JOB = '00000000-0000-4000-8000-0000000000b5';
const PROJECT = '00000000-0000-4000-8000-0000000000b6';
const OPERATION = '00000000-0000-4000-8000-0000000000b8';

let tables: Record<string, Row[]> = {};
let tableWrites = 0;
let rpcCalls: RpcCall[] = [];
let rpcResult: RpcResult = { data: null, error: null };
let manager = true;

class Query {
  private predicates: Array<(row: Row) => boolean> = [];
  constructor(private table: string) {}
  select(): this {
    return this;
  }
  eq(column: string, value: unknown): this {
    this.predicates.push((row) => row[column] === value);
    return this;
  }
  is(column: string, value: unknown): this {
    return this.eq(column, value);
  }
  insert(): this {
    tableWrites += 1;
    return this;
  }
  update(): this {
    tableWrites += 1;
    return this;
  }
  delete(): this {
    tableWrites += 1;
    return this;
  }
  async maybeSingle() {
    const rows = (tables[this.table] ?? []).filter((row) =>
      this.predicates.every((predicate) => predicate(row)),
    );
    return { data: rows[0] ?? null, error: null };
  }
}

mock.module('server-only', () => ({}));
const revalidated: string[] = [];
mock.module('next/cache', () => ({
  revalidatePath: (path: string) => revalidated.push(path),
  updateTag: () => {},
}));
mock.module(resolve(root, 'lib/data/cached.ts'), () => ({
  CACHE_TAGS: { inventory: () => 'inventory', jobs: () => 'jobs', projects: () => 'projects' },
}));
mock.module(resolve(root, 'lib/jobs/auth.ts'), () => ({
  authenticateAndAuthorize: async () => ({
    success: true,
    context: { orgId: ORG, userId: ACTOR, isManagerOrAbove: manager },
  }),
}));
mock.module(resolve(root, 'lib/supabase/admin.ts'), () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => new Query(table),
    rpc: (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      const outcome = Promise.resolve(rpcResult);
      // A function that returns one row, read as that row.
      const single = async (): Promise<RpcResult> => {
        if (!Array.isArray(rpcResult.data)) return rpcResult;
        const rows: unknown[] = rpcResult.data;
        return { ...rpcResult, data: rows[0] ?? null };
      };
      return Object.assign(outcome, { single });
    },
  }),
}));
const logged: unknown[][] = [];
// Capture the reviewed log sink: only the label and the classification may reach it.
console.error = (...args: unknown[]) => logged.push(args);

const { returnJobMaterial, takeJobMaterial, takeProjectMaterial } = await import('../../inventory/actions');
const { recordJobMaterialUse } = await import('../../inventory/material-use-actions');
const { createInventoryItem, updateInventoryItem } = await import('../../inventory/catalog-actions');

function reset(result: RpcResult, { isManager = true }: { isManager?: boolean } = {}) {
  tables = {
    jobs: [{ id: JOB, organization_id: ORG, project_id: PROJECT }],
    job_assignments: [],
    projects: [{ id: PROJECT, organization_id: ORG }],
  };
  tableWrites = 0;
  rpcCalls = [];
  rpcResult = result;
  manager = isManager;
  logged.length = 0;
  revalidated.length = 0;
}

const savedRow = {
  id: ITEM,
  organization_id: ORG,
  name: 'Kupferrohr',
  item_type: 'material',
  unit: 'meter',
  is_billable: true,
  global_minimum_stock: 0,
  track_quantity: true,
  track_individual_assets: false,
  is_active: true,
};
const refusal = (message: string): RpcResult => ({ data: null, error: { code: 'P0001', message } });
const createInput = {
  name: ' Kupferrohr ',
  itemType: 'material' as const,
  unit: 'm',
  isBillable: true,
  categoryId: CATEGORY,
  barcode: ' 4006381333931 ',
  initialLocationId: LOCATION,
  initialQuantity: 5,
};

// 1. A create is one save_inventory_item call: the organization and actor come
//    from the server, the item payload carries neither, and the barcode and
//    the first count travel in the same call. No table write follows.
reset({ data: savedRow, error: null });
const created = await createInventoryItem(createInput);
expect(created).toMatchObject({ success: true, item: { id: ITEM, name: 'Kupferrohr' } });
expect(rpcCalls).toHaveLength(1);
expect(rpcCalls[0]).toMatchObject({
  name: 'save_inventory_item',
  args: {
    p_organization_id: ORG,
    p_actor_id: ACTOR,
    p_item_id: null,
    p_barcode: '4006381333931',
    p_initial_location_id: LOCATION,
    p_initial_quantity: 5,
    p_item: { name: 'Kupferrohr', unit: 'meter', category_id: CATEGORY },
  },
});
expect(rpcCalls[0]?.args.p_item).not.toHaveProperty('organization_id');
expect(rpcCalls[0]?.args.p_item).not.toHaveProperty('created_by');
expect(tableWrites).toBe(0);

// 2. Only changed fields reach the write. Only their new values are cleaned.
const openedName = ' Rohr '.repeat(60);
const edit = {
  id: ITEM,
  name: ' Kupferrohr ',
  globalMinimumStock: 7.1254,
  primaryBarcode: ' CODE-B ',
  expected: { name: openedName, globalMinimumStock: 5, primaryBarcode: null },
};
reset({ data: savedRow, error: null });
expect(await updateInventoryItem(edit)).toMatchObject({ success: true, item: { id: ITEM } });
expect(rpcCalls).toEqual([
  {
    name: 'save_inventory_item',
    args: {
      p_organization_id: ORG,
      p_actor_id: ACTOR,
      p_item_id: ITEM,
      p_item: {
        name: 'Kupferrohr',
        global_minimum_stock: 7.125,
        _expected: { name: openedName, global_minimum_stock: 5, primary_barcode: null },
      },
      p_barcode: 'CODE-B',
      p_supplier_name: null,
      p_initial_location_id: null,
      p_initial_quantity: 0,
    },
  },
]);
expect(tableWrites).toBe(0);
expect(revalidated).toEqual(['/inventar']);

reset(refusal('item_changed'));
expect(await updateInventoryItem({ id: ITEM, notes: '', expected: { notes: 'Old' } })).toEqual({
  success: false,
  error: 'item_changed',
});
expect(rpcCalls[0]?.args.p_item).toEqual({ notes: null, _expected: { notes: 'Old' } });
expect(rpcCalls[0]?.args.p_barcode).toBeNull();
expect(revalidated).toEqual(['/inventar']);
expect(logged).toEqual([]);

reset({ data: savedRow, error: null });
const unexpected = { ...edit, expected: { ...edit.expected, supplierId: null } };
expect(await updateInventoryItem(unexpected)).toEqual({ success: false, error: 'invalid_input' });
expect(await updateInventoryItem({ id: ITEM, expected: {} })).toEqual({
  success: false,
  error: 'no_changes',
});
expect(rpcCalls).toEqual([]);

// 3. The function's refusals reach the caller as their code, unlogged; the
//    ledger's refusals keep their existing codes; anything else is save_failed
//    with only the classification logged.
for (const [result, expected] of [
  [refusal('category_not_found'), 'category_not_found'],
  [refusal('barcode_taken'), 'barcode_taken'],
  [refusal('supplier_not_found'), 'supplier_not_found'],
  [refusal('item_not_found'), 'item_not_found'],
  [refusal('not_authorized'), 'not_authorized'],
  [refusal('inventory item is not available for stock movement'), 'movement_failed'],
  [{ data: null, error: { code: '23505', message: 'duplicate key Artikel 4711' } }, 'save_failed'],
] as const) {
  reset(result);
  expect(await createInventoryItem(createInput)).toEqual({ success: false, error: expected });
  expect(tableWrites).toBe(0);
  expect(JSON.stringify(logged)).not.toContain('4711');
}
expect(logged).toEqual([['createInventoryItem: save_inventory_item failed', { code: '23505' }]]);

// 4. An employee never reaches the function.
reset({ data: savedRow, error: null }, { isManager: false });
expect(await createInventoryItem(createInput)).toEqual({ success: false, error: 'not_authorized' });
expect(rpcCalls).toEqual([]);

// 4b. A create that carries its dialog's key is one create_inventory_item_once
//     call with the same values. An edit rejects the key, a malformed one never
//     reaches the database, and a changed repeat is refused by its code.
reset({ data: savedRow, error: null });
await createInventoryItem(createInput);
const keyless = rpcCalls[0]?.args;
reset({ data: savedRow, error: null });
expect(await createInventoryItem({ ...createInput, attemptKey: OPERATION })).toMatchObject({
  success: true,
  item: { id: ITEM, name: 'Kupferrohr' },
});
// The keyed call names no article: its other values are the keyless call's.
expect(rpcCalls.map(({ name }) => name)).toEqual(['create_inventory_item_once']);
expect(keyless).toEqual({ ...rpcCalls[0]?.args, p_item_id: null, p_attempt_key: undefined });
expect(rpcCalls[0]?.args).toMatchObject({ p_attempt_key: OPERATION });
expect(rpcCalls[0]?.args).not.toHaveProperty('p_item_id');
expect(tableWrites).toBe(0);

reset({ data: savedRow, error: null });
const keyedEdit = { ...edit, attemptKey: OPERATION };
expect(await updateInventoryItem(keyedEdit)).toEqual({ success: false, error: 'invalid_input' });
const createWithId = { ...createInput, id: ITEM };
expect(await createInventoryItem(createWithId)).toEqual({ success: false, error: 'invalid_input' });
expect(rpcCalls).toEqual([]);

reset({ data: savedRow, error: null });
expect(await createInventoryItem({ ...createInput, attemptKey: 'no-uuid' })).toEqual({
  success: false,
  error: 'invalid_input',
});
expect(rpcCalls).toEqual([]);

reset(refusal('attempt_changed'));
expect(await createInventoryItem({ ...createInput, attemptKey: OPERATION })).toEqual({
  success: false,
  error: 'attempt_changed',
});
expect(logged).toEqual([]);

reset({ data: savedRow, error: null }, { isManager: false });
expect(await createInventoryItem({ ...createInput, attemptKey: OPERATION })).toEqual({
  success: false,
  error: 'not_authorized',
});
expect(rpcCalls).toEqual([]);

// 5. An unplanned job take is one take_unplanned_inventory_material call; the
//    function reads the job's project itself. A refused take writes no line
//    and deletes nothing.
const takeInput = { operationId: OPERATION, jobId: JOB, itemId: ITEM, locationId: LOCATION, quantity: 2 };
reset({ data: 3, error: null });
expect(await takeJobMaterial(takeInput)).toEqual({ success: true, quantityAfter: 3 });
expect(rpcCalls).toEqual([
  {
    name: 'take_unplanned_inventory_material',
    args: {
      p_organization_id: ORG,
      p_actor_id: ACTOR,
      p_job_id: JOB,
      p_project_id: null,
      p_item_id: ITEM,
      p_location_id: LOCATION,
      p_quantity: 2,
      p_reason: 'Für Auftrag entnommen',
      p_notes: null,
      p_operation_id: OPERATION,
    },
  },
]);
expect(tableWrites).toBe(0);

reset(refusal('inventory stock cannot go below zero'));
expect(await takeJobMaterial(takeInput)).toEqual({ success: false, error: 'stock_would_go_negative' });
expect(tableWrites).toBe(0);

reset(refusal('location_not_found'));
expect(await takeJobMaterial(takeInput)).toEqual({ success: false, error: 'location_not_found' });

// 6. A foreign job never reaches the function; an unassigned employee neither,
//    an assigned one does.
reset({ data: 3, error: null });
expect(await takeJobMaterial({ ...takeInput, jobId: FOREIGN_JOB })).toEqual({
  success: false,
  error: 'job_not_found',
});
reset({ data: 3, error: null }, { isManager: false });
expect(await takeJobMaterial(takeInput)).toEqual({ success: false, error: 'not_authorized' });
expect(rpcCalls).toEqual([]);
reset({ data: 1, error: null }, { isManager: false });
tables.job_assignments = [{ id: 'assignment', organization_id: ORG, job_id: JOB, user_id: ACTOR }];
expect(await takeJobMaterial({ ...takeInput, reason: 'Nachgekauft' })).toEqual({
  success: true,
  quantityAfter: 1,
});
expect(rpcCalls[0]?.args).toMatchObject({ p_reason: 'Nachgekauft', p_notes: 'Nachgekauft' });

// 7. An unplanned project take names only the project.
reset({ data: 4, error: null });
expect(
  await takeProjectMaterial({
    operationId: OPERATION,
    projectId: PROJECT,
    itemId: ITEM,
    locationId: LOCATION,
    quantity: 1,
  }),
).toEqual({
  success: true,
  quantityAfter: 4,
});
expect(rpcCalls[0]?.args).toMatchObject({
  p_job_id: null,
  p_project_id: PROJECT,
  p_reason: 'Für Projekt entnommen',
});
expect(tableWrites).toBe(0);

// 8. A return the function refuses under the line's lock reaches the caller as
//    its code, even after the server's own check of the line passed.
const LINE = '00000000-0000-4000-8000-0000000000b7';
const returnInput = { operationId: OPERATION, lineId: LINE, locationId: LOCATION, quantity: 2 };
reset(refusal('return_exceeds_taken'));
tables.job_material_lines = [
  { id: LINE, organization_id: ORG, job_id: JOB, item_id: ITEM, taken_quantity: 4, returned_quantity: 1 },
];
expect(await returnJobMaterial(returnInput)).toEqual({ success: false, error: 'return_exceeds_taken' });
expect(rpcCalls).toHaveLength(1);
expect(logged).toEqual([]);

// 8b. A retried return reaches the function under its operation id, also when
//     the line already shows the first return as nothing left open: the
//     function answers the repeat with the first movement's result.
reset({ data: [{ movement_id: 'movement', quantity_before: 0, quantity_after: 0.2 }], error: null });
tables.job_material_lines = [
  {
    id: LINE,
    organization_id: ORG,
    job_id: JOB,
    item_id: ITEM,
    taken_quantity: 0.3,
    used_quantity: 0.1,
    returned_quantity: 0.2,
  },
];
expect(await returnJobMaterial({ ...returnInput, quantity: 0.2 })).toEqual({
  success: true,
  quantityAfter: 0.2,
});
expect(rpcCalls).toEqual([
  {
    name: 'record_inventory_movement',
    args: expect.objectContaining({
      p_movement_type: 'job_return',
      p_quantity_delta: 0.2,
      p_job_material_line_id: LINE,
      p_operation_id: OPERATION,
    }),
  } satisfies Record<string, unknown>,
]);

// 9. A take sends the article the person saw, also when the server's own read
//    finds another on the line; the function's refusal reaches the caller as
//    line_changed, unlogged.
const SHOWN_ITEM = '00000000-0000-4000-8000-0000000000b9';
reset(refusal('material_line_item_changed'));
tables.job_material_lines = [
  { id: LINE, organization_id: ORG, job_id: JOB, item_id: ITEM, taken_quantity: 0, returned_quantity: 0 },
];
expect(
  await takeJobMaterial({
    operationId: OPERATION,
    jobId: JOB,
    lineId: LINE,
    itemId: SHOWN_ITEM,
    locationId: LOCATION,
    quantity: 1,
  }),
).toEqual({
  success: false,
  error: 'line_changed',
});
expect(rpcCalls).toEqual([
  {
    name: 'record_inventory_movement',
    args: expect.objectContaining({ p_item_id: SHOWN_ITEM, p_job_material_line_id: LINE }),
  } satisfies Record<string, unknown>,
]);
expect(logged).toEqual([]);

// 10. Every press of one dialog sends the same operation id, and the function's
//     answer to a repeat is the action's answer: a take on a planned line, a
//     use and a return each name the id; an id the function refuses as booked
//     with other content reaches the caller as material_idempotency_conflict,
//     unlogged.
const lineTake = { ...takeInput, lineId: LINE, quantity: 1 };
const useInput = { operationId: OPERATION, lineId: LINE, quantity: 1, note: null };
reset({ data: [{ movement_id: 'movement', quantity_before: 5, quantity_after: 4 }], error: null });
tables.job_material_lines = [
  { id: LINE, organization_id: ORG, job_id: JOB, item_id: ITEM, taken_quantity: 0, returned_quantity: 0 },
];
expect(await takeJobMaterial(lineTake)).toEqual({ success: true, quantityAfter: 4 });
expect(await takeJobMaterial(lineTake)).toEqual({ success: true, quantityAfter: 4 });
expect(rpcCalls.map((call) => [call.name, call.args.p_operation_id])).toEqual([
  ['record_inventory_movement', OPERATION],
  ['record_inventory_movement', OPERATION],
]);

reset({ data: 1, error: null });
tables.job_material_lines = [
  { id: LINE, organization_id: ORG, job_id: JOB, project_id: PROJECT, status: 'taken' },
];
expect(await recordJobMaterialUse(useInput)).toEqual({ success: true, usedQuantity: 1 });
expect(rpcCalls).toEqual([
  {
    name: 'record_job_material_use',
    args: expect.objectContaining({ p_job_material_line_id: LINE, p_quantity: 1, p_operation_id: OPERATION }),
  } satisfies Record<string, unknown>,
]);
expect(await recordJobMaterialUse({ ...useInput, operationId: 'not-a-uuid' })).toEqual({
  success: false,
  error: 'invalid_input',
});

for (const book of [
  () => takeJobMaterial(lineTake),
  () => takeJobMaterial(takeInput),
  () => returnJobMaterial(returnInput),
  () => recordJobMaterialUse(useInput),
]) {
  reset(refusal('material_idempotency_conflict'));
  tables.job_material_lines = [
    {
      id: LINE,
      organization_id: ORG,
      job_id: JOB,
      project_id: PROJECT,
      item_id: ITEM,
      status: 'taken',
      taken_quantity: 4,
      used_quantity: 0,
      returned_quantity: 0,
    },
  ];
  expect(await book()).toEqual({ success: false, error: 'material_idempotency_conflict' });
  expect(rpcCalls).toHaveLength(1);
  expect(tableWrites).toBe(0);
  expect(logged).toEqual([]);
}
