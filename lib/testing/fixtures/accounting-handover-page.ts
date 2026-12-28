import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';
import { batch, event, target } from './accounting-handover';

setSystemTime(new Date('2026-12-01T10:00:00Z'));
const world = await installPageWorld({});
const { default: Page } = await import('@/app/(app)/rechnungen/(record)/buchhaltung/[monat]/page');
const { readAccountingHandover } = await import('@/lib/accounting/handover-read');
const { recordAccountingAnswer } = await import('@/lib/accounting/handover-actions');
const page =
  (stapel: string | string[] = batch.id) =>
  () =>
    Page({ params: Promise.resolve({ monat: target.month }), searchParams: Promise.resolve({ stapel }) });
const input = { organizationId: ORGANIZATION_A, exportId: batch.id, attemptKey: CALLER_ID };
const read = (org = ORGANIZATION_A, id = batch.id, month = target.month) =>
  readAccountingHandover(org, month, id);
const answers = [
  { state: 'handed_over' },
  { state: 'accepted' },
  { state: 'rejected', reason: 'Konto falsch' },
] as const;
for (const [role, projectIds] of [
  ['employee', []],
  ['employee', [CALLER_ID]],
  [null, []],
] as const) {
  world.rpc = ({ name }) => {
    assert.equal(name, 'read_work_lead_scope');
    return { data: { projectIds, jobIds: [] }, error: null };
  };
  signInAs(world, role);
  assert.equal(await refusal(page()), 'redirect:/dashboard');
  assert.equal(await read(), 'not_authorized');
  for (const answer of answers)
    assert.equal((await recordAccountingAnswer({ ...input, ...answer })).success, false);
}
world.callerId = null;
assert.equal(await read(), 'not_authorized');
for (const answer of answers)
  assert.equal((await recordAccountingAnswer({ ...input, ...answer })).success, false);
signInAs(world, 'admin');
assert.equal(await read(ORGANIZATION_B), 'not_authorized');
for (const answer of answers)
  assert.equal(
    (await recordAccountingAnswer({ ...input, ...answer, organizationId: ORGANIZATION_B })).success,
    false,
  );
for (const value of ['', 'bad', [batch.id, batch.id]]) assert.equal(await refusal(page(value)), 'notFound');
assert.deepEqual(await recordAccountingAnswer({ ...input, state: 'rejected', reason: ' \t ' }), {
  success: false,
  error: 'reason_required',
});
assert.equal(world.adminClientRequests, 0);
const missing = 'accounting_export_not_found';
let data: unknown = batch;
let rows: unknown[] = [];
world.rpc = ({ name, args }) => {
  if (name === 'list_accounting_months') return { data: { rows, next_before: null }, error: null };
  if (args.p_export_id !== batch.id || args.p_organization_id !== ORGANIZATION_A)
    return { data: null, error: { message: missing } };
  return { data: name === 'get_accounting_export' ? data : null, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const parts = await renderTree(page());
  assert.ok(parts.some((part) => field(part, 'props', 'result', 'id') === batch.id));
  const actor = { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A, p_export_id: batch.id };
  assert.deepEqual(world.rpcCalls.at(-1), { name: 'get_accounting_export', args: actor });
  assert.equal(await read(ORGANIZATION_A, ORGANIZATION_B), 'invalid');
  assert.equal(await read(ORGANIZATION_A, batch.id, '2026-02'), 'invalid');
  for (const answer of answers) {
    assert.deepEqual(await recordAccountingAnswer({ ...input, ...answer, exportId: ORGANIZATION_B }), {
      success: false,
      error: missing,
    });
    assert.deepEqual(await recordAccountingAnswer({ ...input, ...answer }), { success: true });
    assert.deepEqual(world.rpcCalls.at(-1), {
      name: 'record_accounting_export_state',
      args: {
        ...actor,
        p_attempt_key: CALLER_ID,
        p_state: answer.state,
        p_reason: 'reason' in answer ? answer.reason : null,
      },
    });
  }
}
data = { ...batch, state: 'replaced', events: [...batch.events, event('rejected'), event('replaced')] };
assert.equal(await read(), null);
const row = {
  month: batch.period_from,
  period_from: batch.period_from,
  period_to: batch.period_to,
  state_at: batch.created_at,
  document_count: 5,
  sum_cents: 136262,
};
const old = {
  ...row,
  export_id: batch.id,
  number: 3,
  state: 'replaced',
  replaces_number: null,
  replaces_export_id: null,
};
const next = {
  ...row,
  export_id: CALLER_ID,
  number: 7,
  state: 'draft',
  replaces_number: 3,
  replaces_export_id: batch.id,
};
rows = [next, old];
assert.deepEqual(field(await read(), 'successor'), { id: CALLER_ID, number: 7 });
assert.equal(world.rpcCalls.at(-1)?.args.p_before, '2026-02-01');
rows = [{ ...next, month: '2025-12-01' }, old];
assert.equal(await read(), null);
data = { ...batch, replaces_export_id: CALLER_ID };
rows = [
  { ...old, export_id: CALLER_ID, number: 1 },
  { ...next, export_id: batch.id, number: 3, replaces_number: 1, replaces_export_id: CALLER_ID },
];
assert.deepEqual(field(await read(), 'predecessor'), { id: CALLER_ID, number: 1 });
