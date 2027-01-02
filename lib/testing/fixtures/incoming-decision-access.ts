import assert from 'node:assert/strict';
import { mock, spyOn } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const invoiceId = '10630000-0000-4000-8000-000000000010';
const foreign = '10630000-0000-4000-8000-000000000011';
const base = { organizationId: ORGANIZATION_A, invoiceId, version: 2, attemptKey: crypto.randomUUID() };
const world = installActionWorld({
  employee_records: [{ id: CALLER_ID, user_id: CALLER_ID, organization_id: ORGANIZATION_A }],
});
const { decideIncomingInvoice, saveSkontoDay } = await import('@/lib/incoming-invoices/decision-actions');
const calls = (input = base) =>
  [
    ['decision', () => decideIncomingInvoice({ ...input, decision: 'reject', reason: 'Falsch' })],
    ['Skonto', () => saveSkontoDay({ ...input, day: '2027-01-03' })],
  ] as const;
const denied = { success: false, error: 'not_authorized' };
signInAs(world, 'employee');
await assertRefused(world, calls(), denied, 'none');
world.tables.work_leads = [
  { employee_record_id: CALLER_ID, project_id: invoiceId, organization_id: ORGANIZATION_A, ended_at: null },
];
await assertRefused(world, calls(), denied, 'none');
world.memberships = [];
await assertRefused(world, calls(), { success: false, error: 'no_active_org' }, 'none');
world.callerId = null;
await assertRefused(world, calls(), { success: false, error: 'not_authenticated' }, 'none');
refuseForeignIds(world, new Map([[foreign, 'supplier_invoice_not_found']]), 3);
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(world, calls({ ...base, organizationId: ORGANIZATION_B }), denied, 'none');
  await assertRefused(
    world,
    calls({ ...base, invoiceId: foreign }),
    { success: false, error: 'supplier_invoice_not_found' },
    'one-call',
  );
  for (const [name, call] of calls()) {
    world.rpcCalls.length = 0;
    assert.deepEqual(await call(), { success: true, version: 3 });
    assert.deepEqual(world.rpcCalls, [
      {
        name: name === 'decision' ? 'decide_supplier_invoice' : 'set_supplier_invoice_skonto_day',
        args: {
          p_actor_id: CALLER_ID,
          p_organization_id: ORGANIZATION_A,
          p_supplier_invoice_id: invoiceId,
          p_expected_version: 2,
          p_attempt_key: base.attemptKey,
          ...(name === 'decision'
            ? { p_decision: 'reject', p_reason: 'Falsch' }
            : { p_skonto_until: '2027-01-03' }),
        },
      },
    ]);
  }
}
await assertRefused(
  world,
  [
    ...calls({ ...base, version: 0 }),
    ...calls({ ...base, invoiceId: 'broken' }),
    ['invalid day', () => saveSkontoDay({ ...base, day: '2027-02-29' })],
    ['unknown action', () => decideIncomingInvoice({ ...base, decision: 'pay' })],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);
await assertRefused(
  world,
  [['empty reason', () => decideIncomingInvoice({ ...base, decision: 'reopen', reason: '  ' })]],
  { success: false, error: 'reason_required' },
  'none',
);
for (const error of [
  'credit_still_expected',
  'credit_note_in_use',
  'supplier_invoice_set_off',
  'stale_version',
]) {
  world.rpc = () => ({ data: null, error: { code: 'P0001', message: error } });
  assert.deepEqual(await decideIncomingInvoice({ ...base, decision: 'reopen', reason: 'Falsch' }), {
    success: false,
    error,
  });
}
world.rpc = () => ({ data: 5, error: null });
const unconfirmed = { success: false, error: 'unconfirmed' };
await assertRefused(world, calls(), unconfirmed, 'one-call');
const logged = spyOn(console, 'error').mockImplementation(() => {});
world.rpc = () => {
  throw new Error('connection lost');
};
await assertRefused(world, calls(), unconfirmed, 'one-call');
world.rpc = () => ({ data: base.version + 1, error: null });
mock.module('next/cache', () => ({
  revalidatePath: () => {
    throw new Error('refresh failed');
  },
}));
await assertRefused(world, calls(), unconfirmed, 'one-call');
assert.equal(logged.mock.calls.length, 2 * calls().length);
logged.mockClear();
mock.module('@/lib/data/cached', () => ({
  getUserWithMemberships: async () => {
    throw new Error('identity_failed');
  },
}));
await assertRefused(world, calls(), { success: false, error: 'unexpected_error' }, 'none');
assert.equal(logged.mock.calls.length, calls().length);
