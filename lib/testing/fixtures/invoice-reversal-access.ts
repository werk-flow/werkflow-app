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

const invoiceId = '10710000-0000-4000-8000-000000000010';
const foreignInvoice = '10710000-0000-4000-8000-000000000011';
const entryId = '10710000-0000-4000-8000-000000000020';
const elsewhere = '10710000-0000-4000-8000-000000000021';
const otherId = '10710000-0000-4000-8000-000000000030';
const reversalId = '10710000-0000-4000-8000-000000000040';
const base = {
  organizationId: ORGANIZATION_A,
  invoiceId,
  entryId,
  otherId,
  reason: ' Falsch ',
  attemptKey: crypto.randomUUID(),
};
const kinds = {
  order: ['unlink_supplier_invoice_order', 'p_link_id', 'link_not_found'],
  assignment: ['reverse_expected_supplier_credit_entry', 'p_entry_id', 'entry_not_found'],
  setOff: ['reverse_supplier_credit_set_off', 'p_set_off_id', 'set_off_not_found'],
} as const;
const names = ['order', 'assignment', 'setOff'] as const;

const world = installActionWorld({
  employee_records: [{ id: CALLER_ID, user_id: CALLER_ID, organization_id: ORGANIZATION_A }],
});
const { reverseInvoiceEntry } = await import('@/lib/incoming-invoices/reversal-actions');
const { readInvoiceReversals } = await import('@/lib/incoming-invoices/reversal-read');
const calls = (input: object = {}) =>
  names.map((kind) => [kind, () => reverseInvoiceEntry({ ...base, kind, ...input })] as const);
const refused = (error: string) => ({ success: false, error });
const readNothing = async (id = invoiceId) => assert.equal(await readInvoiceReversals(id), null);

// Nobody but the office reaches the database, a project lead included.
signInAs(world, 'employee');
world.adminClientRequests = 0;
await readNothing();
await assertRefused(world, calls(), refused('not_authorized'), 'none');
world.tables.work_leads = [
  { employee_record_id: CALLER_ID, project_id: invoiceId, organization_id: ORGANIZATION_A, ended_at: null },
];
await readNothing();
await assertRefused(world, calls(), refused('not_authorized'), 'none');
world.memberships = [];
await readNothing();
await assertRefused(world, calls(), refused('no_active_org'), 'none');
world.callerId = null;
await readNothing();
await assertRefused(world, calls(), refused('not_authenticated'), 'none');
assert.equal(world.adminClientRequests, 0);

const recorded = { recorded_at: '2026-12-27T10:00:00+00:00', recorded_by_name: 'Mara Muster' };
const answer = {
  reopen_blocker: { code: 'credit_still_expected' },
  order_links: [{ ...recorded, id: entryId, order_number: null, reversal: null }],
  assignments: [
    {
      ...recorded,
      id: entryId,
      amount_cents: 14637,
      expected_credit_id: entryId,
      expected_at: recorded.recorded_at,
      expected_reason: 'Preis',
      supplier_invoice_id: invoiceId,
      invoice_number: 'NL-1',
      credit_note_id: otherId,
      credit_note_number: null,
      reversal: { ...recorded, id: reversalId, reason: 'Falsch' },
    },
  ],
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(world, calls({ organizationId: ORGANIZATION_B }), refused('not_authorized'), 'none');
  refuseForeignIds(world, new Map([[foreignInvoice, 'supplier_invoice_not_found']]), answer);
  await readNothing(foreignInvoice);
  assert.deepEqual(await readInvoiceReversals(invoiceId), answer);
  for (const kind of names) {
    const [name, target, missing] = kinds[kind];
    const input = { ...base, kind };
    refuseForeignIds(
      world,
      new Map([
        [foreignInvoice, missing],
        [elsewhere, missing],
      ]),
      reversalId,
    );
    // Another organization's document and an entry of another document answer alike.
    for (const foreign of [{ invoiceId: foreignInvoice }, { entryId: elsewhere }])
      assert.deepEqual(await reverseInvoiceEntry({ ...input, ...foreign }), refused(missing));
    world.rpcCalls.length = 0;
    world.revalidations.length = 0;
    assert.deepEqual(await reverseInvoiceEntry(input), { success: true, id: reversalId });
    assert.deepEqual(world.rpcCalls, [
      {
        name,
        args: {
          p_actor_id: CALLER_ID,
          p_organization_id: ORGANIZATION_A,
          p_attempt_key: base.attemptKey,
          p_supplier_invoice_id: invoiceId,
          p_reason: 'Falsch',
          [target]: entryId,
        },
      },
    ]);
    for (const page of ['eingang/' + invoiceId, 'eingang/' + otherId, 'eingang', 'offene-posten'])
      assert.ok(world.revalidations.includes('/rechnungen/' + page), page + ' stays outdated');
  }
}
await assertRefused(world, calls({ reason: '  ' }), refused('reason_required'), 'none');
for (const broken of [{ entryId: 'x' }, { attemptKey: null }, { kind: 'payment' }, { version: 1 }])
  await assertRefused(world, calls(broken), refused('invalid_input'), 'none');

// A raised error wrote nothing. Without one the answer stays open, and the page repeats the same attempt.
const logged = spyOn(console, 'error').mockImplementation(() => {});
for (const [error, code] of [
  [{ code: 'P0001', message: 'attempt_changed' }, 'attempt_changed'],
  [{ code: 'P0001', message: 'read_committed_required' }, 'save_failed'],
  [{ code: '57014', message: 'canceling statement due to statement timeout' }, 'unconfirmed'],
  [{ code: '', message: 'TypeError: fetch failed' }, 'unconfirmed'],
] as const) {
  world.rpc = () => ({ data: null, error });
  await assertRefused(world, calls(), refused(code), 'one-call');
}
world.rpc = () => ({ data: null, error: null });
await assertRefused(world, calls(), refused('unconfirmed'), 'one-call');
world.rpc = () => ({ data: { ...answer, assignments: [{}] }, error: null });
await readNothing();
mock.module('@/lib/data/cached', () => ({
  getUserWithMemberships: async () => {
    throw new Error('identity_failed');
  },
}));
await readNothing();
await assert.rejects(reverseInvoiceEntry({ ...base, kind: 'order' }), /identity_failed/);
assert.ok(logged.mock.calls.length > 0);
