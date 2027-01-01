// The actual field sync route handler (POST /api/field-sync/v1/operations)
// with `material.booking` operations over the in-memory database. The phone
// takes an unplanned article onto a line id it made, then uses and returns on
// that line in the same batch; a resend books nothing twice and answers
// replayed; the same operation id with another quantity is an
// idempotency_conflict. The kind and the web's Server Actions book through one
// core with the same arguments. An unassigned job, a project's own line, a
// foreign line or job, another organization's envelope and a revoked
// membership are refused. A removed line or a changed unit is office_changed,
// more than was taken or is in stock is version_conflict, and each leaves the
// server's state as it was. A read that cannot complete is a retry.
//
// The database functions are modeled here as far as the kind sees them: the
// operation id replays the first booking or refuses other content
// (supabase/tests/job_material_retries.sql), an unplanned take claims its id
// and creates its line under the device's id once
// (supabase/tests/job_material_device_line.sql), and the line and stock rules
// refuse as the functions do.
import assert from 'node:assert/strict';
import { z } from '@/lib/zod';
import { holdsStorableText } from '@werkflow/contracts/storable-text';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const job = '71700000-0000-4000-8000-000000000001';
const unassignedJob = '71700000-0000-4000-8000-000000000002';
const foreignJob = '71700000-0000-4000-8000-000000000003';
const project = '71700000-0000-4000-8000-000000000004';
const item = '71700000-0000-4000-8000-000000000005';
const lager = '71700000-0000-4000-8000-000000000006';
const plannedLine = '71700000-0000-4000-8000-000000000010';
const projectLine = '71700000-0000-4000-8000-000000000011';
const foreignLine = '71700000-0000-4000-8000-000000000012';
const removedLine = '71700000-0000-4000-8000-000000000013';
const unitChangedLine = '71700000-0000-4000-8000-000000000014';
const deviceLine = '71700000-0000-4000-8000-000000000015';
const unassignedRemovedLine = '71700000-0000-4000-8000-000000000016';
const untakenLine = '71700000-0000-4000-8000-000000000017';
const untakenProjectLine = '71700000-0000-4000-8000-000000000018';
const accessToken = 'fixture-access-token';

function line(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    organization_id: ORGANIZATION_A,
    job_id: job,
    project_id: project,
    item_id: item,
    status: 'planned',
    planned_quantity: 5,
    taken_quantity: 0,
    used_quantity: 0,
    returned_quantity: 0,
    is_unplanned: false,
    ...overrides,
  };
}

const world = installActionWorld({
  jobs: [
    { id: job, organization_id: ORGANIZATION_A, project_id: project },
    { id: unassignedJob, organization_id: ORGANIZATION_A, project_id: null },
    { id: foreignJob, organization_id: ORGANIZATION_B, project_id: null },
  ],
  projects: [{ id: project, organization_id: ORGANIZATION_A }],
  job_assignments: [
    {
      id: '71700000-0000-4000-8000-000000000020',
      organization_id: ORGANIZATION_A,
      job_id: job,
      user_id: CALLER_ID,
    },
  ],
  job_material_lines: [
    line(plannedLine),
    line(untakenLine),
    line(projectLine, { job_id: null }),
    line(untakenProjectLine, { job_id: null }),
    line(foreignLine, { organization_id: ORGANIZATION_B, job_id: foreignJob, project_id: null }),
    line(removedLine, { status: 'cancelled', taken_quantity: 2 }),
    line(unitChangedLine, { status: 'taken', taken_quantity: 3, unit_changed: true }),
    line(unassignedRemovedLine, {
      job_id: unassignedJob,
      project_id: null,
      status: 'cancelled',
      taken_quantity: 1,
    }),
  ],
  inventory_movements: [],
  job_material_use_events: [],
});
world.accessTokens = { [accessToken]: CALLER_ID };

// The database functions, as the kind sees them.

const stock = new Map<string, number>([[`${item}:${lager}`, 10]]);
let rpcFailure: string | null = null;

const quantityOf = (row: Record<string, unknown>, column: string): number => z.number().parse(row[column]);
const refuse = (message: string) => ({ data: null, error: { code: 'P0001', message } });
const findLine = (lineId: unknown) => tableRows(world, 'job_material_lines').find((row) => row.id === lineId);
const bookedUnder = (table: string, args: Record<string, unknown>) =>
  tableRows(world, table).find(
    (row) => row.organization_id === args.p_organization_id && row.operation_id === args.p_operation_id,
  );

const movementArgs = z.object({
  p_organization_id: z.string(),
  p_actor_id: z.string(),
  p_item_id: z.string(),
  p_location_id: z.string(),
  p_movement_type: z.string(),
  p_quantity_delta: z.number(),
  p_job_material_line_id: z.string().nullable(),
  p_operation_id: z.string().nullable(),
});

function bookMovement(raw: Record<string, unknown>) {
  const args = movementArgs.parse(raw);
  const booked = bookedUnder('inventory_movements', raw);
  if (booked) {
    const same =
      booked.actor_id === args.p_actor_id &&
      booked.item_id === args.p_item_id &&
      booked.location_id === args.p_location_id &&
      booked.movement_type === args.p_movement_type &&
      booked.quantity_delta === args.p_quantity_delta &&
      booked.job_material_line_id === args.p_job_material_line_id;
    return same
      ? {
          data: [{ quantity_before: booked.quantity_before, quantity_after: booked.quantity_after }],
          error: null,
        }
      : refuse('material_idempotency_conflict');
  }
  if (bookedUnder('job_material_use_events', raw)) return refuse('material_idempotency_conflict');
  const bookedLine = findLine(args.p_job_material_line_id);
  const delta = Math.abs(args.p_quantity_delta);
  if (bookedLine) {
    if (bookedLine.item_id !== args.p_item_id) return refuse('material_line_item_changed');
    if (bookedLine.status === 'cancelled' && args.p_movement_type === 'job_take')
      return refuse('material_line_cancelled');
    if (
      args.p_movement_type === 'job_return' &&
      quantityOf(bookedLine, 'returned_quantity') + quantityOf(bookedLine, 'used_quantity') + delta >
        quantityOf(bookedLine, 'taken_quantity')
    )
      return refuse('return_exceeds_taken');
  }
  const key = `${args.p_item_id}:${args.p_location_id}`;
  const before = stock.get(key) ?? 0;
  const after = before + args.p_quantity_delta;
  if (after < 0) return refuse('inventory stock cannot go below zero');
  stock.set(key, after);
  if (bookedLine && args.p_movement_type === 'job_take')
    bookedLine.taken_quantity = quantityOf(bookedLine, 'taken_quantity') + delta;
  if (bookedLine && args.p_movement_type === 'job_return')
    bookedLine.returned_quantity = quantityOf(bookedLine, 'returned_quantity') + delta;
  tableRows(world, 'inventory_movements').push({
    organization_id: args.p_organization_id,
    operation_id: args.p_operation_id,
    actor_id: args.p_actor_id,
    item_id: args.p_item_id,
    location_id: args.p_location_id,
    movement_type: args.p_movement_type,
    quantity_delta: args.p_quantity_delta,
    quantity_before: before,
    quantity_after: after,
    job_material_line_id: args.p_job_material_line_id,
  });
  return { data: [{ quantity_before: before, quantity_after: after }], error: null };
}

const unplannedArgs = z.object({
  p_organization_id: z.string(),
  p_actor_id: z.string(),
  p_job_id: z.string(),
  p_item_id: z.string(),
  p_location_id: z.string(),
  p_quantity: z.number(),
  p_operation_id: z.string(),
  p_line_id: z.string().nullable(),
});
const claims = new Map<string, string>();

function takeUnplanned(raw: Record<string, unknown>) {
  const args = unplannedArgs.parse(raw);
  // The claim: one actor and one take per operation id, else attempt_changed.
  const claimKey = `${args.p_organization_id}:${args.p_operation_id}`;
  const claim = JSON.stringify(raw);
  const claimed = claims.get(claimKey);
  if (claimed !== undefined && claimed !== claim) return refuse('attempt_changed');
  const booked = bookedUnder('inventory_movements', raw);
  if (booked) {
    claims.set(claimKey, claim);
    return booked.job_material_line_id === args.p_line_id
      ? { data: booked.quantity_after, error: null }
      : refuse('material_idempotency_conflict');
  }
  if (args.p_line_id !== null && findLine(args.p_line_id)) return refuse('material_idempotency_conflict');
  const lineId = args.p_line_id ?? '71700000-0000-4000-8000-0000000000ff';
  const lines = tableRows(world, 'job_material_lines');
  lines.push(
    line(lineId, {
      organization_id: args.p_organization_id,
      job_id: args.p_job_id,
      planned_quantity: 0,
      is_unplanned: true,
    }),
  );
  const movement = bookMovement({
    ...raw,
    p_movement_type: 'job_take',
    p_quantity_delta: -args.p_quantity,
    p_job_material_line_id: lineId,
  });
  if (movement.error) {
    lines.splice(
      lines.findIndex((row) => row.id === lineId),
      1,
    );
    return movement;
  }
  claims.set(claimKey, claim);
  const [after] = z.array(z.object({ quantity_after: z.number() })).parse(movement.data);
  return { data: after?.quantity_after, error: null };
}

const useArgs = z.object({
  p_organization_id: z.string(),
  p_actor_id: z.string(),
  p_job_material_line_id: z.string(),
  p_quantity: z.number(),
  p_operation_id: z.string(),
});

function recordUse(raw: Record<string, unknown>) {
  const args = useArgs.parse(raw);
  const usedLine = findLine(args.p_job_material_line_id);
  const booked = bookedUnder('job_material_use_events', raw);
  if (booked) {
    const same =
      booked.actor_id === args.p_actor_id &&
      booked.job_material_line_id === args.p_job_material_line_id &&
      booked.quantity === args.p_quantity;
    return same && usedLine
      ? { data: usedLine.used_quantity, error: null }
      : refuse('material_idempotency_conflict');
  }
  if (bookedUnder('inventory_movements', raw)) return refuse('material_idempotency_conflict');
  if (!usedLine || usedLine.status === 'cancelled') return refuse('material_line_not_found');
  if (
    quantityOf(usedLine, 'used_quantity') + quantityOf(usedLine, 'returned_quantity') + args.p_quantity >
    quantityOf(usedLine, 'taken_quantity')
  )
    return refuse('use_exceeds_taken');
  if (usedLine.unit_changed === true) return refuse('material_unit_changed');
  usedLine.used_quantity = quantityOf(usedLine, 'used_quantity') + args.p_quantity;
  tableRows(world, 'job_material_use_events').push({
    organization_id: args.p_organization_id,
    operation_id: args.p_operation_id,
    actor_id: args.p_actor_id,
    job_material_line_id: args.p_job_material_line_id,
    quantity: args.p_quantity,
  });
  return { data: usedLine.used_quantity, error: null };
}

world.rpc = ({ name, args }) => {
  if (rpcFailure) return refuse(rpcFailure);
  if (!holdsStorableText(args)) return refuse('unsupported Unicode escape sequence');
  if (name === 'record_inventory_movement') return bookMovement(args);
  if (name === 'take_unplanned_inventory_material') return takeUnplanned(args);
  if (name === 'record_job_material_use') return recordUse(args);
  throw new Error(`unexpected database function ${name}`);
};

const { POST } = await import('@/app/api/field-sync/v1/operations/route');
const { takeJobMaterial, takeProjectMaterial, returnJobMaterial } = await import('@/lib/inventory/actions');
const { recordJobMaterialUse } = await import('@/lib/inventory/material-use-actions');

// Requests.

let nextId = 0;
function id(): string {
  nextId += 1;
  return `71700000-0000-4000-8000-2000000${String(nextId).padStart(5, '0')}`;
}

function operation(payload: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  return {
    operationId: id(),
    kind: 'material.booking',
    capturedAt: '2026-10-21T07:00:00.000Z',
    sentAt: '2026-10-21T08:00:00.000Z',
    organizationId: ORGANIZATION_A,
    payload,
    ...overrides,
  };
}
const take = (overrides: Record<string, unknown> = {}) => ({
  action: 'take',
  jobId: job,
  lineId: plannedLine,
  itemId: item,
  newLine: false,
  locationId: lager,
  quantity: 1,
  note: null,
  ...overrides,
});
const usage = (overrides: Record<string, unknown> = {}) => ({
  action: 'use',
  lineId: deviceLine,
  itemId: item,
  quantity: 1,
  note: null,
  ...overrides,
});
const giveBack = (overrides: Record<string, unknown> = {}) => ({
  action: 'return',
  lineId: deviceLine,
  itemId: item,
  locationId: lager,
  quantity: 1,
  note: null,
  ...overrides,
});

function cookieRequest(body: unknown): Request {
  return new Request('http://localhost/api/field-sync/v1/operations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: 'http://localhost',
    },
    body: JSON.stringify(body),
  });
}

function bearerRequest(body: unknown): Request {
  return new Request('http://localhost/api/field-sync/v1/operations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
}

const resultsSchema = z.object({ results: z.array(z.unknown()) });

async function sendAll(request: Request): Promise<unknown[]> {
  const response = await POST(request);
  assert.equal(response.status, 200);
  return resultsSchema.parse(await response.json()).results;
}

/** The one result of an operation through both authentications; they must agree. */
async function viaBoth(op: Record<string, unknown>): Promise<unknown> {
  const [viaCookie] = await sendAll(cookieRequest({ operations: [op] }));
  // The bearer request carries no session: a signed-out cookie must not matter.
  world.callerId = null;
  const [viaBearer] = await sendAll(bearerRequest({ operations: [op] }));
  world.callerId = CALLER_ID;
  assert.deepEqual(viaBearer, viaCookie, 'bearer and cookie reach different results');
  return viaCookie;
}

/** What the server holds: stock, lines, movements and use events. */
function serverState(): string {
  return JSON.stringify({
    stock: [...stock],
    lines: tableRows(world, 'job_material_lines'),
    movements: tableRows(world, 'inventory_movements'),
    uses: tableRows(world, 'job_material_use_events'),
  });
}

const forbidden = { outcome: 'rejected', code: 'forbidden' };
const notFound = { outcome: 'rejected', code: 'not_found' };
const officeChanged = { outcome: 'conflict', code: 'office_changed' };
const stateMoved = { outcome: 'conflict', code: 'version_conflict' };
const idempotencyConflict = { outcome: 'rejected', code: 'idempotency_conflict' };

// 1. An unplanned take onto the device's line id, then a use and a return on
//    that line, in one batch: each booked, in the sent order. The answer
//    carries no price or cost.
signInAs(world, 'employee');
const batch = [
  operation(take({ lineId: deviceLine, itemId: item, newLine: true, quantity: 4, note: 'Nachgekauft' })),
  operation(usage({ quantity: 2 })),
  operation(giveBack({ quantity: 1 })),
];
assert.deepEqual(
  await sendAll(bearerRequest({ operations: batch })),
  batch.map((op) => ({ operationId: op.operationId, outcome: 'accepted', code: 'accepted' })),
);
const takeCall = world.rpcCalls.find((call) => call.name === 'take_unplanned_inventory_material');
assert.ok(takeCall);
assert.equal(takeCall.args.p_organization_id, ORGANIZATION_A);
assert.equal(takeCall.args.p_actor_id, CALLER_ID);
assert.equal(takeCall.args.p_line_id, deviceLine);
assert.equal(takeCall.args.p_operation_id, batch[0]?.operationId);
const bookedLine = findLine(deviceLine);
assert.ok(bookedLine);
assert.deepEqual(
  [
    bookedLine.taken_quantity,
    bookedLine.used_quantity,
    bookedLine.returned_quantity,
    stock.get(`${item}:${lager}`),
  ],
  [4, 2, 1, 7],
);

// 2. A resend after a lost answer books nothing twice and answers replayed,
//    whatever its send time; the same id with another quantity is no resend.
const booked = serverState();
assert.deepEqual(
  await sendAll(
    cookieRequest({ operations: batch.map((op) => ({ ...op, sentAt: '2026-10-21T09:00:00.000Z' })) }),
  ),
  batch.map((op) => ({ operationId: op.operationId, outcome: 'replayed', code: 'replayed' })),
);
for (const [index, payload] of [
  [0, take({ lineId: deviceLine, itemId: item, newLine: true, quantity: 3, note: 'Nachgekauft' })],
  [1, usage({ quantity: 1 })],
  [1, usage({ itemId: id() })],
  [2, giveBack({ quantity: 2 })],
] as const) {
  const resent = { ...batch[index], payload };
  assert.deepEqual(await viaBoth(resent), { operationId: resent.operationId, ...idempotencyConflict });
}
assert.equal(serverState(), booked, 'a resend or a reused id changed the server');

// 3. The web's actions and the kind book through one core: the same
//    arguments for the same input, apart from the operation id.
const webBookings = [
  {
    payload: take({ quantity: 2, note: 'Vorrat' }),
    web: (operationId: string) =>
      takeJobMaterial({
        operationId,
        jobId: job,
        lineId: plannedLine,
        itemId: item,
        locationId: lager,
        quantity: 2,
        reason: 'Vorrat',
      }),
  },
  {
    payload: usage({ lineId: plannedLine, quantity: 1, note: 'Heizkörper' }),
    web: (operationId: string) =>
      recordJobMaterialUse({ operationId, lineId: plannedLine, quantity: 1, note: 'Heizkörper' }),
  },
  {
    payload: giveBack({ lineId: plannedLine, quantity: 1 }),
    web: (operationId: string) =>
      returnJobMaterial({ operationId, lineId: plannedLine, locationId: lager, quantity: 1, reason: null }),
  },
];
for (const { payload, web } of webBookings) {
  const phone = operation(payload);
  world.rpcCalls.length = 0;
  assert.deepEqual(await sendAll(bearerRequest({ operations: [phone] })), [
    { operationId: phone.operationId, outcome: 'accepted', code: 'accepted' },
  ]);
  const [phoneCall] = world.rpcCalls;
  world.rpcCalls.length = 0;
  assert.equal((await web(id())).success, true);
  const [webCall] = world.rpcCalls;
  assert.ok(phoneCall && webCall);
  assert.deepEqual(
    { ...webCall, args: { ...webCall.args, p_operation_id: phone.operationId } },
    phoneCall,
    'the web and the phone book different calls for the same input',
  );
}

// 3b. A web take books the article the person saw, on a job's and on a
//     project's own line. After the office replaced the article of a line that
//     nothing was taken for, the take is refused and books nothing.
signInAs(world, 'buero');
const replacement = '71700000-0000-4000-8000-000000000007';
stock.set(`${replacement}:${lager}`, 10);
const shownTake = { itemId: item, locationId: lager, quantity: 1 };
const takeOnJob = (lineId: string, operationId: string) =>
  takeJobMaterial({ ...shownTake, operationId, jobId: job, lineId });
const takeOnProject = (lineId: string, operationId: string) =>
  takeProjectMaterial({ ...shownTake, operationId, projectId: project, lineId });
for (const [lineId, bookTake] of [
  [untakenLine, takeOnJob],
  [untakenProjectLine, takeOnProject],
] as const) {
  const shownLine = findLine(lineId);
  assert.ok(shownLine);
  shownLine.item_id = replacement;
  const afterReplacement = serverState();
  assert.deepEqual(await bookTake(lineId, id()), { success: false, error: 'line_changed' });
  assert.equal(serverState(), afterReplacement, 'a refused take changed the server');
  shownLine.item_id = item;
}

// A guard no real order of events reaches, because a line with movements keeps
// its article: a repeat answers from its booking before the article is compared.
for (const [lineId, bookTake] of [
  [plannedLine, takeOnJob],
  [projectLine, takeOnProject],
] as const) {
  const shownLine = findLine(lineId);
  assert.ok(shownLine);
  const bookedId = id();
  const firstAnswer = await bookTake(lineId, bookedId);
  assert.equal(firstAnswer.success, true);
  shownLine.item_id = replacement;
  const afterBooking = serverState();
  assert.deepEqual(await bookTake(lineId, bookedId), firstAnswer, 'a repeat lost the first answer');
  assert.equal(serverState(), afterBooking, 'a repeated take changed the server');
  shownLine.item_id = item;
}
signInAs(world, 'employee');

// 4. Refusals before the database: a job the employee is not assigned to, a
//    project's own line, which stays with the office, and ids the
//    organization does not hold. Nothing reaches a database function.
world.rpcCalls.length = 0;
const beforeRefusals = serverState();
for (const [payload, expected] of [
  [take({ jobId: unassignedJob, lineId: id(), itemId: item, newLine: true }), forbidden],
  [usage({ lineId: projectLine }), forbidden],
  // The assignment comes before the line's state: no office_changed for a stranger.
  [usage({ lineId: unassignedRemovedLine }), forbidden],
  [giveBack({ lineId: projectLine }), forbidden],
  [take({ lineId: projectLine }), notFound],
  [usage({ lineId: foreignLine }), notFound],
  [giveBack({ lineId: foreignLine }), notFound],
  [take({ lineId: foreignLine }), notFound],
  [take({ jobId: foreignJob, lineId: id(), itemId: item, newLine: true }), notFound],
] as const) {
  const refused = operation(payload);
  assert.deepEqual(
    await viaBoth(refused),
    { operationId: refused.operationId, ...expected },
    JSON.stringify(payload),
  );
}
assert.equal(world.rpcCalls.length, 0, 'a refused booking reached a database function');

// 5. Server state wins: a line the office removed, whose article it replaced
//    since the device read it, or whose unit changed is office_changed; a use or return beyond what was taken and a take beyond
//    the stock are version_conflict; a device line id that names an existing
//    line is an idempotency_conflict. None changes the server.
for (const [payload, expected] of [
  [take({ lineId: removedLine }), officeChanged],
  [take({ itemId: id() }), officeChanged],
  [usage({ itemId: id() }), officeChanged],
  [giveBack({ itemId: id() }), officeChanged],
  [usage({ lineId: removedLine }), officeChanged],
  [usage({ lineId: unitChangedLine }), officeChanged],
  [usage({ quantity: 5 }), stateMoved],
  [giveBack({ quantity: 5 }), stateMoved],
  [take({ quantity: 50 }), stateMoved],
  [take({ lineId: plannedLine, itemId: item, newLine: true }), idempotencyConflict],
  [take({ lineId: foreignLine, itemId: item, newLine: true }), idempotencyConflict],
] as const) {
  const conflicted = operation(payload);
  assert.deepEqual(
    await viaBoth(conflicted),
    { operationId: conflicted.operationId, ...expected },
    JSON.stringify(payload),
  );
}
assert.equal(serverState(), beforeRefusals, 'a refused or conflicted booking changed the server');

// A phone use on a line that took nothing never reaches the use function:
// that line's article may still change before the function would book it.
world.rpcCalls.length = 0;
const untaken = operation(usage({ lineId: untakenLine }));
assert.deepEqual(await viaBoth(untaken), { operationId: untaken.operationId, ...stateMoved });
assert.equal(
  world.rpcCalls.filter((call) => call.name === 'record_job_material_use').length,
  0,
  'a use on a line that took nothing reached the use function',
);

// 6. The envelope's organization is a hint, never a switch; a payload outside
//    the contract is invalid; a revoked membership refuses the whole request.
const foreignEnvelope = operation(take(), { organizationId: ORGANIZATION_B });
assert.deepEqual(await viaBoth(foreignEnvelope), {
  operationId: foreignEnvelope.operationId,
  outcome: 'rejected',
  code: 'organization_mismatch',
});
for (const payload of [
  take({ quantity: 0 }),
  take({ quantity: 1_000_000_000 }),
  take({ price: 100 }),
  usage({ locationId: lager }),
  giveBack({ action: 'correct' }),
]) {
  const refused = operation(payload);
  assert.deepEqual(await viaBoth(refused), {
    operationId: refused.operationId,
    outcome: 'rejected',
    code: 'invalid',
  });
}
// A note Postgres cannot hold is refused before the database, and the booking behind it goes on.
for (const note of ['Rohr\u0000neu', 'Rohr neu \ud83d', '\udc00 Rohr neu']) {
  for (const payload of [take({ note }), usage({ note }), giveBack({ note })]) {
    const unstorable = operation(payload);
    const behind = operation(take({ note: 'Rohr neu 😀' }));
    const line = findLine(plannedLine);
    const before = { stock: stock.get(`${item}:${lager}`), taken: line?.taken_quantity };
    assert.deepEqual(await sendAll(bearerRequest({ operations: [unstorable, behind] })), [
      { operationId: unstorable.operationId, outcome: 'rejected', code: 'invalid' },
      { operationId: behind.operationId, outcome: 'accepted', code: 'accepted' },
    ]);
    // Only the booking behind it counts. Put its piece back for the cases below.
    assert.equal(stock.get(`${item}:${lager}`), Number(before.stock) - 1);
    stock.set(`${item}:${lager}`, Number(before.stock));
    assert.ok(line);
    line.taken_quantity = before.taken;
    tableRows(world, 'inventory_movements').pop();
  }
}
world.memberships = [];
for (const request of [
  cookieRequest({ operations: [operation(take())] }),
  bearerRequest({ operations: [operation(take())] }),
]) {
  const revoked = await POST(request);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), forbidden);
}
signInAs(world, 'employee');
assert.equal(serverState(), beforeRefusals);

// 7. A read that cannot complete is a retry, never a refusal, and the rest of the batch waits.
for (const table of ['inventory_movements', 'job_material_lines', 'job_assignments']) {
  world.failingTables.add(table);
  const unread = operation(usage());
  const waiting = operation(take());
  assert.deepEqual(await sendAll(cookieRequest({ operations: [unread, waiting] })), [
    { operationId: unread.operationId, outcome: 'retry', code: 'unavailable' },
    { operationId: waiting.operationId, outcome: 'retry', code: 'unavailable' },
  ]);
  world.failingTables.delete(table);
}

// 8. The database functions' refusals keep their outcome class.
for (const [message, payload, expected] of [
  ['inventory item is not available for stock movement', take(), officeChanged],
  ['inventory location is not available for stock movement', take(), officeChanged],
  ['material_line_item_changed', take(), officeChanged],
  ['attempt_changed', take({ lineId: id(), itemId: item, newLine: true }), idempotencyConflict],
  ['not_authorized', take({ lineId: id(), itemId: item, newLine: true }), forbidden],
  ['material_line_not_found', usage(), notFound],
  ['connection reset', giveBack(), { outcome: 'retry', code: 'unavailable' }],
] as const) {
  rpcFailure = message;
  const refused = operation(payload);
  assert.deepEqual(await viaBoth(refused), { operationId: refused.operationId, ...expected }, message);
}
rpcFailure = null;
assert.equal(serverState(), beforeRefusals);
