import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';
import { batch, event, target, correctionPreview } from './accounting-handover';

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
const { closeAccountingMonth } = await import('@/lib/accounting/month-actions');
const correction = {
  organizationId: ORGANIZATION_A,
  replacesExportId: batch.id,
  month: target.month,
  fingerprint: correctionPreview(true).fingerprint,
  attemptKey: CALLER_ID,
};
const answers = [
  { state: 'handed_over' },
  { state: 'accepted' },
  { state: 'rejected', reason: 'Konto falsch' },
] as const;
async function expectDenied(organizationId = ORGANIZATION_A) {
  assert.equal(await read(organizationId), 'not_authorized');
  assert.equal((await closeAccountingMonth({ ...correction, organizationId })).success, false);
  for (const answer of answers)
    assert.equal((await recordAccountingAnswer({ ...input, organizationId, ...answer })).success, false);
}
for (const projectIds of [[], [CALLER_ID], null]) {
  world.rpc = ({ name }) => {
    assert.equal(name, 'read_work_lead_scope');
    return { data: { projectIds: projectIds ?? [], jobIds: [] }, error: null };
  };
  signInAs(world, projectIds ? 'employee' : null);
  assert.equal(await refusal(page()), 'redirect:/dashboard');
  await expectDenied();
}
world.callerId = null;
await expectDenied();
signInAs(world, 'admin');
await expectDenied(ORGANIZATION_B);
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
const replaced = { ...row, state: 'replaced', replaces_number: null, replaces_export_id: null };
const old = { ...replaced, export_id: batch.id, number: 3 };
const replacement = { ...row, state: 'draft', replaces_number: 3, replaces_export_id: batch.id };
const next = { ...replacement, export_id: CALLER_ID, number: 7 };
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

// A correction can cover a shorter frozen period even in the current month.
setSystemTime(new Date('2026-01-31T12:00:00Z'));
const frozen = {
  ...batch,
  period_from: '2026-01-03',
  state: 'rejected',
  events: [...batch.events, event('rejected')],
};
const preview = { ...correctionPreview(true), period_from: frozen.period_from };
let comparison: unknown = preview;
let closes = 0;
world.rpc = ({ name, args }) => {
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.equal(args.p_actor_id, CALLER_ID);
  if (name === 'get_accounting_export')
    return args.p_export_id === batch.id
      ? { data, error: null }
      : { data: null, error: { message: missing } };
  assert.equal(args.p_replaces_export_id, batch.id);
  assert.equal(args.p_period_from, frozen.period_from);
  assert.equal(args.p_period_to, frozen.period_to);
  if (name === 'preview_accounting_export') return { data: comparison, error: null };
  assert.equal(name, 'close_accounting_export');
  assert.equal(args.p_shown_fingerprint, preview.fingerprint);
  assert.equal(args.p_attempt_key, CALLER_ID);
  closes++;
  return { data: CALLER_ID, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  closes = 0;
  data = batch;
  assert.deepEqual(await closeAccountingMonth(correction), {
    success: false,
    error: 'accounting_export_not_rejected',
  });
  data = frozen;
  assert.deepEqual(await closeAccountingMonth({ ...correction, replacesExportId: ORGANIZATION_B }), {
    success: false,
    error: missing,
  });
  assert.equal(await read(ORGANIZATION_A, ORGANIZATION_B), 'invalid');
  assert.equal((await closeAccountingMonth({ ...correction, month: '2026-02' })).success, false);
  comparison = { ...preview, changes: null };
  assert.equal(field(await read(), 'correction'), null);
  comparison = { ...correctionPreview(false), period_from: frozen.period_from };
  assert.deepEqual(
    await closeAccountingMonth({ ...correction, fingerprint: correctionPreview(false).fingerprint }),
    { success: false, error: 'unchanged' },
  );
  comparison = preview;
  assert.equal(field(await read(), 'correction', 'fingerprint'), preview.fingerprint);
  assert.deepEqual(await closeAccountingMonth({ ...correction, fingerprint: 'ff'.repeat(32) }), {
    success: false,
    error: 'accounting_export_changed',
  });
  assert.equal(closes, 0);
  const closed = { success: true, month: target.month, export_id: CALLER_ID };
  assert.deepEqual(await closeAccountingMonth(correction), closed);
  data = { ...frozen, state: 'replaced', events: [...frozen.events, event('replaced')] };
  world.tables.accounting_exports = [
    { id: CALLER_ID, created_by: CALLER_ID, organization_id: ORGANIZATION_A, attempt_key: CALLER_ID },
  ];
  comparison = null;
  assert.deepEqual(await closeAccountingMonth(correction), closed);
  assert.equal(closes, 2);
  world.tables.accounting_exports = [];
}
