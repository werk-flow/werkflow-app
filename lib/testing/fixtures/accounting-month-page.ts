import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  signInAs,
} from '@/lib/testing/fixtures/action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from '@/lib/testing/fixtures/page-render';

setSystemTime(new Date('2026-11-30T23:01:00Z'));
const world = await installPageWorld({});
const { default: Page } = await import('@/app/(app)/rechnungen/(record)/buchhaltung/[monat]/page');
const { readAccountingMonth } = await import('@/lib/accounting/month-read');
const month = '2026-11';
const page =
  (monat = month) =>
  () =>
    Page({ params: Promise.resolve({ monat }) });
for (const role of ['employee', null] as const) {
  signInAs(world, role);
  assert.equal(await refusal(page()), 'redirect:/dashboard');
  assert.equal(await readAccountingMonth(ORGANIZATION_A, month), 'not_authorized');
}
signInAs(world, 'admin');
assert.equal(await readAccountingMonth(ORGANIZATION_B, month), 'not_authorized');
for (const invalid of ['2026-12', '2027-01', '2026-1', '2026-13', '1999-12']) {
  assert.equal(await refusal(page(invalid)), 'notFound');
}
assert.equal(world.adminClientRequests, 0);
const period = { period_from: '2026-11-01', period_to: '2026-11-30' };
const empty = { documents: 0, bookings: 0, debit_cents: 0, credit_cents: 0, open_change_cents: 0 };
const preview = {
  ...period,
  covered_kinds: ['customer_invoice'],
  totals: { customer_invoice: empty },
  sum_cents: 0,
  document_count: 0,
  documents: [],
  findings: [],
  fingerprint: 'ab'.repeat(32),
  replaces_export_id: null,
  changes: null,
};
let answer: unknown = preview;
let listed = '2026-11-01';
world.rpc = ({ name }) => ({
  data:
    name === 'list_accounting_months'
      ? {
          rows: [{ month: listed, state: 'open', finding_count: null, document_count: 1, sum_cents: 100 }],
          next_before: null,
        }
      : answer,
  error: null,
});
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  world.rpcCalls.length = 0;
  const parts = await renderTree(page());
  assert.ok(parts.some((part) => field(part, 'props', 'result') === 'empty'));
  const actor = { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A };
  assert.deepEqual(world.rpcCalls, [
    { name: 'list_accounting_months', args: { ...actor, p_before: '2026-12-01', p_limit: 1 } },
    {
      name: 'preview_accounting_export',
      args: { ...actor, p_period_from: period.period_from, p_period_to: period.period_to, p_tax_splits: [] },
    },
  ]);
}
const read = () => readAccountingMonth(ORGANIZATION_A, month);
answer = { ...preview, covered_kinds: ['customer_payment'], totals: { customer_payment: empty } };
assert.equal(await read(), 'unsupported');
answer = { ...preview, period_from: '2026-11-02' };
assert.equal(await read(), null);
answer = {};
assert.equal(await read(), null);
listed = '2026-10-01';
assert.equal(await read(), 'empty');
assert.equal(world.rpcCalls.at(-1)?.name, 'list_accounting_months');
world.rpc = () => ({ data: null, error: { message: 'not_authorized' } });
assert.equal(await read(), 'not_authorized');
world.rpc = () => ({ data: null, error: { message: 'connection failure' } });
assert.equal(await read(), null);

// A project lead still has employee rights. The RPC, not a client id, decides customer ownership.
const { readMonthPartners, saveMonthNumbers, closeAccountingMonth } = await import(
  '@/lib/accounting/month-actions'
);
const { saveCustomerNumber } = await import('@/lib/settings/customer-number-actions');
const clientId = '40110000-0000-4000-8000-000000000001';
const attemptKey = '40110000-0000-4000-8000-000000000002';
const export_id = '40110000-0000-4000-8000-000000000003';
const number = { clientId, version: 0, number: '10007' };
const close = { organizationId: ORGANIZATION_A, attemptKey, month, fingerprint: preview.fingerprint };
const inputs = { organizationId: ORGANIZATION_A, attemptKey, numbers: [number] };
const details = {
  holder_kind: 'company' as const,
  name: null,
  first_name: null,
  street: null,
  address_addition: null,
  postal_code: null,
  city: null,
  country_code: null,
  vat_id: null,
};
const actions = (organizationId: string) => [
  () => readMonthPartners({ organizationId, clientIds: [clientId] }),
  () => saveMonthNumbers({ ...inputs, organizationId }),
  () => saveCustomerNumber({ ...number, organizationId, attemptKey, details: null }),
  () =>
    saveCustomerNumber({ ...number, organizationId, attemptKey, details: { ...details, name: 'Hof GmbH' } }),
  () => closeAccountingMonth({ ...close, organizationId }),
];
world.tables.employee_records = [{ id: 'lead', user_id: CALLER_ID, organization_id: ORGANIZATION_A }];
world.tables.work_leads = [
  { employee_record_id: 'lead', project_id: 'project', organization_id: ORGANIZATION_A, ended_at: null },
];
world.rpcCalls.length = 0;
const requests = world.adminClientRequests;
for (const role of ['employee', null, 'admin'] as const) {
  signInAs(world, role);
  for (const action of actions(role === 'admin' ? ORGANIZATION_B : ORGANIZATION_A)) {
    assert.equal((await action()).success, false);
  }
}
for (const [role, organizationId, error] of [
  ['employee', ORGANIZATION_A, 'not_authorized'],
  ['admin', ORGANIZATION_B, 'not_a_member'],
] as const) {
  signInAs(world, role);
  const refused = { success: false, error };
  assert.deepEqual(await readMonthPartners({ organizationId, clientIds: [clientId] }), refused);
  assert.deepEqual(await saveMonthNumbers({ ...inputs, organizationId }), refused);
}
for (const invalid of ['2026-12', '2027-01', '2026-1', '2026-13', '1999-12']) {
  assert.deepEqual(await closeAccountingMonth({ ...close, month: invalid }), {
    success: false,
    error: 'invalid_input',
  });
}
assert.equal(world.adminClientRequests, requests);
const foreignClient = '40110000-0000-4000-8000-000000000004';
world.tables.clients = [{ id: clientId, organization_id: ORGANIZATION_B }];
world.rpc = ({ name, args }) => {
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.equal(args.p_actor_id, CALLER_ID);
  if (name === 'propose_accounting_numbers') assert.deepEqual(args.p_client_ids, [clientId]);
  else if (name === 'save_accounting_numbers')
    assert.equal(field(args, 'p_numbers', '0', 'client_id'), clientId);
  else if (name === 'save_accounting_partner_account') assert.equal(args.p_client_id, clientId);
  else assert.equal(name, 'get_accounting_mapping');
  return { data: null, error: { message: 'invalid_input', code: 'P0001' } };
};
for (const action of actions(ORGANIZATION_A).slice(0, -1)) {
  assert.deepEqual(await action(), { success: false, error: 'invalid_input' });
}
world.tables.clients = [{ id: clientId, organization_id: ORGANIZATION_A }];
const partner = { client_id: clientId, supplier_id: null, name: 'Hof GmbH', account_number: number.number };
const ready = {
  ...preview,
  document_count: 1,
  sum_cents: 100,
  totals: {
    customer_invoice: { ...empty, documents: 1, bookings: 1, debit_cents: 100, open_change_cents: 100 },
  },
  documents: [
    {
      kind: 'customer_invoice',
      source_id: clientId,
      invoice_id: clientId,
      invoice_kind: 'rechnung',
      document_date: period.period_from,
      document_number: 'RE-1',
      is_reversal: false,
      sum_cents: 100,
      partner,
      bookings: [
        {
          purpose: 'revenue',
          tax_category: 'S',
          tax_rate_basis_points: 1900,
          contra_account_number: '8400',
          tax_key: null,
          side: 'debit',
          amount_cents: 100,
          problems: [],
        },
      ],
    },
  ],
};
const actor = { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A };
const proposal = {
  client_id: clientId,
  name: partner.name,
  documents: 0,
  account: null,
  proposed_number: number.number,
};
let taken = false;
let commitDuringPreview = false;
const committed = {
  id: export_id,
  created_by: CALLER_ID,
  organization_id: ORGANIZATION_A,
  attempt_key: attemptKey,
};
let closeError: { message: string; code?: string } | null = null;
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  if (name === 'get_accounting_mapping') return { data: { settings: { account_length: 4 } }, error: null };
  if (name === 'propose_accounting_numbers') return { data: [proposal], error: null };
  if (name === 'save_accounting_numbers')
    return taken
      ? { data: null, error: { message: 'account_number_taken', details: '["10007","10008"]' } }
      : { data: [{ client_id: clientId, account_number: number.number, version: 1 }], error: null };
  if (name === 'preview_accounting_export') {
    if (answer === null) return { data: null, error: { message: 'connection failure' } };
    if (commitDuringPreview) {
      world.tables.accounting_exports = [committed];
      return { data: null, error: { message: 'accounting_export_empty' } };
    }
    return { data: answer, error: null };
  }
  assert.equal(name, 'close_accounting_export');
  return closeError ? { data: null, error: closeError } : { data: export_id, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await readMonthPartners({ organizationId: ORGANIZATION_A, clientIds: [clientId] }), {
    success: true,
    rows: [proposal],
    length: 4,
  });
  assert.equal((await saveMonthNumbers(inputs)).success, true);
  assert.deepEqual(world.rpcCalls.at(-1)?.args, {
    ...actor,
    p_attempt_key: attemptKey,
    p_numbers: [{ client_id: clientId, expected_version: 0, account_number: '10007' }],
  });
  world.rpcCalls.length = 0;
  answer = {
    ...ready,
    covered_kinds: ['customer_invoice', 'supplier_payment'],
    totals: { ...ready.totals, supplier_payment: empty },
  };
  assert.deepEqual(await closeAccountingMonth(close), {
    success: false,
    error: 'accounting_export_kind_not_supported',
  });
  const monthPath = '/rechnungen/buchhaltung/' + month;
  world.revalidations.length = 0;
  answer = { ...ready, fingerprint: 'bc'.repeat(32) };
  assert.deepEqual(await closeAccountingMonth(close), { success: false, error: 'accounting_export_changed' });
  assert.ok(world.rpcCalls.every((c) => c.name === 'preview_accounting_export'));
  assert.deepEqual(world.revalidations, [monthPath]);
  answer = ready;
  world.revalidations.length = 0;
  closeError = { message: 'accounting_export_blocked', code: 'P0001' };
  assert.deepEqual(await closeAccountingMonth(close), { success: false, error: 'accounting_export_blocked' });
  assert.deepEqual(world.revalidations, [monthPath]);
  world.revalidations.length = 0;
  closeError = { message: 'constraint violation', code: '23514' };
  assert.deepEqual(await closeAccountingMonth(close), { success: false, error: 'close_failed' });
  closeError = null;
  const closed = { success: true, month, export_id };
  assert.deepEqual(await closeAccountingMonth(close), closed);
  assert.deepEqual(world.rpcCalls.at(-1), {
    name: 'close_accounting_export',
    args: {
      ...actor,
      p_attempt_key: attemptKey,
      p_period_from: period.period_from,
      p_period_to: period.period_to,
      p_tax_splits: [],
      p_shown_fingerprint: close.fingerprint,
    },
  });
  assert.ok(world.revalidations.includes('/rechnungen/buchhaltung'));
  // A failed preview on retry cannot settle the first close. Its commit may still arrive.
  world.revalidations.length = 0;
  closeError = { message: 'connection failure' };
  assert.deepEqual(await closeAccountingMonth(close), { success: false, error: 'update_failed' });
  answer = null;
  assert.deepEqual(await closeAccountingMonth(close), { success: false, error: 'update_failed' });
  assert.deepEqual(world.revalidations, []);
  closeError = null;
  answer = ready;
  // A lost-response retry can see the first close commit between its two reads.
  commitDuringPreview = true;
  world.rpcCalls.length = 0;
  assert.deepEqual(await closeAccountingMonth(close), closed);
  assert.deepEqual(
    world.rpcCalls.map((c) => c.name),
    ['preview_accounting_export', 'close_accounting_export'],
  );
  commitDuringPreview = false;
  world.rpcCalls.length = 0;
  answer = null;
  assert.deepEqual(await closeAccountingMonth(close), closed);
  assert.deepEqual(
    world.rpcCalls.map((c) => c.name),
    ['close_accounting_export'],
  );
  world.tables.accounting_exports = [];
}
taken = true;
assert.deepEqual(await saveMonthNumbers(inputs), {
  success: false,
  error: 'account_number_taken',
  taken: ['10007', '10008'],
});

const unaddressed = {
  ...proposal,
  proposed_number: null,
  account: {
    version: 1,
    account_number: '10007',
    ...details,
  },
};
world.rpc = ({ name }) => ({
  data: name === 'get_accounting_mapping' ? { settings: { account_length: 4 } } : [unaddressed],
  error: null,
});
const issuedAddress = {
  lines: ['Hafen 1', 'Haus 2', 'West'],
  postalCode: '24103',
  city: 'Kiel',
  countryCode: 'DE',
};
const issued = {
  id: export_id,
  organization_id: ORGANIZATION_A,
  recipient_client_id: clientId,
  issue_snapshot: { buyer: { name: partner.name, address: issuedAddress } },
};
const readAddress = () =>
  readMonthPartners({ organizationId: ORGANIZATION_A, clientIds: [clientId], invoiceId: issued.id });
for (const invoice of [
  { ...issued, organization_id: ORGANIZATION_B },
  { ...issued, recipient_client_id: foreignClient },
]) {
  world.tables.invoices = [invoice];
  assert.deepEqual(await readAddress(), { success: false, error: 'invalid_input' });
}
world.tables.invoices = [issued];
assert.deepEqual(await readAddress(), {
  success: true,
  rows: [unaddressed],
  length: 4,
  address: {
    street: 'Hafen 1',
    address_addition: 'Haus 2, West',
    postal_code: '24103',
    city: 'Kiel',
    country_code: 'DE',
  },
});
