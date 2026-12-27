import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const days = {
  customer_payments_from: null,
  supplier_payments_from: '2026-02-01',
  supplier_invoices_from: null,
};
const hidden = {
  purpose: 'money',
  tax_category: null,
  tax_rate_basis_points: null,
  account_number: '0120',
  tax_key: null,
};
const world = installActionWorld({
  accounting_mapping_versions: [{ organization_id: ORGANIZATION_A, id: 'old', version: 2, ...days }],
  accounting_mapping_accounts: [{ organization_id: ORGANIZATION_A, id: 'a', mapping_id: 'old', ...hidden }],
});
const { saveAccounting } = await import('@/lib/settings/accounting-actions');
const input = {
  organizationId: ORGANIZATION_A,
  version: 2,
  attemptKey: '40000000-0000-4000-8000-000000000001',
  draft: {
    adviser: '1234',
    client: '123',
    length: '4',
    month: '2',
    from: '2026-03-01',
    chart: 'SKR03',
    reversal: 'general_reversal',
    accounts: Array.from({ length: 9 }, () => ({ number: '', key: '' })),
  },
};
signInAs(world, 'employee');
assert.deepEqual(await saveAccounting(input), { success: false, error: 'not_authorized' });
signInAs(world, 'admin');
assert.deepEqual(await saveAccounting({ ...input, organizationId: ORGANIZATION_B }), {
  success: false,
  error: 'not_a_member',
});
assert.equal(world.adminClientRequests, 0);
world.rpc = () => ({ data: 3, error: null });
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await saveAccounting(input), { success: true, version: 3 });
  assert.deepEqual(world.rpcCalls.at(-1), {
    name: 'save_accounting_mapping',
    args: {
      p_organization_id: ORGANIZATION_A,
      p_actor_id: CALLER_ID,
      p_expected_version: 2,
      p_attempt_key: input.attemptKey,
      p_accounts: [hidden],
      p_settings: {
        ...days,
        adviser_number: 1234,
        client_number: 123,
        account_length: 4,
        fiscal_year_start_month: 2,
        customer_invoices_from: '2026-03-01',
        chart: 'SKR03',
        reversal_style: 'general_reversal',
      },
    },
  });
}
world.rpc = () => ({ data: null, error: { message: 'stale_version', code: 'P0001' } });
assert.deepEqual(await saveAccounting(input), { success: false, error: 'stale_version' });

// Start from an empty read, then reload the saved values and change a tax key.
const { readAccounting } = await import('@/lib/settings/accounting-read');
let saved: unknown = {
  version: 0,
  settings: null,
  accounts: [],
  invoice_cases: [],
  saved_by_name: null,
  saved_at: null,
};
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  if (name === 'get_accounting_mapping') return { data: saved, error: null };
  assert.equal(name, 'save_accounting_mapping');
  const version = Number(args.p_expected_version) + 1;
  saved = {
    version,
    settings: args.p_settings,
    accounts: args.p_accounts,
    invoice_cases: [],
    saved_by_name: 'Mara Muster',
    saved_at: '2026-03-01T10:00:00Z',
  };
  return { data: version, error: null };
};
const initial = await readAccounting(CALLER_ID, ORGANIZATION_A);
assert.ok(initial);
assert.equal(initial.version, 0);
const draft = {
  ...input.draft,
  accounts: input.draft.accounts.map((_, i) => ({ number: String(1010 + i), key: '01' })),
};
assert.deepEqual(await saveAccounting({ ...input, version: initial.version, draft }), {
  success: true,
  version: 1,
});
const reload = await readAccounting(CALLER_ID, ORGANIZATION_A);
assert.ok(reload);
assert.deepEqual(reload.draft, draft);
assert.equal(reload.author, 'Mara Muster');
assert.equal(reload.savedAt, '2026-03-01T10:00:00Z');
world.tables.accounting_mapping_versions = [
  { organization_id: ORGANIZATION_A, id: 'first', version: 1, ...days, supplier_payments_from: null },
];
reload.draft.accounts[0] = { number: '0201', key: '02' };
assert.deepEqual(
  await saveAccounting({
    ...input,
    attemptKey: '40000000-0000-4000-8000-000000000003',
    version: reload.version,
    draft: reload.draft,
  }),
  { success: true, version: 2 },
);
assert.deepEqual((await readAccounting(CALLER_ID, ORGANIZATION_A))?.draft, reload.draft);
