import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { comparedLine, comparisonFixture } from './supplier-invoice-comparison';
import { tradeUnitCodeTable } from '@/lib/inventory/trade-unit-codes';

const world = installActionWorld({
  employee_records: [{ id: CALLER_ID, user_id: CALLER_ID, organization_id: ORGANIZATION_A }],
  work_leads: [
    { organization_id: ORGANIZATION_A, project_id: CALLER_ID, employee_record_id: CALLER_ID, ended_at: null },
  ],
});
const reader = await import('@/lib/incoming-invoices/comparison-server');
const { linkSupplierInvoiceOrder } = await import('@/lib/incoming-invoices/order-link-actions');
const invoiceId = comparedLine().line_id;
const orderId = '41270000-0000-4000-8000-000000000002';
const link = (invoice = invoiceId, order = orderId) =>
  linkSupplierInvoiceOrder({ invoiceId: invoice, orderId: order, attemptKey: CALLER_ID });
const options = (supplierInvoiceId = invoiceId, organizationId = ORGANIZATION_A) =>
  reader.readInvoiceOrderOptions({
    kind: 'supplier-invoice-orders',
    supplierInvoiceId,
    organizationId,
    query: 'B-',
    offset: 50,
  });
const refuseAll = async (id = invoiceId) => {
  assert.equal(await reader.readInvoiceComparison(id), null);
  assert.equal((await options(id)).success, false);
  assert.equal((await link(id)).success, false);
};
signInAs(world, 'employee');
await refuseAll();
world.memberships = [];
await refuseAll();
assert.equal(world.adminClientRequests, 0);
const refused = (message: string) => ({ data: null, error: { code: 'P0001', message } });
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  if (args.p_supplier_invoice_id !== invoiceId) return refused('supplier_invoice_not_found');
  if (name === 'get_supplier_invoice_comparison') {
    assert.deepEqual(args.p_unit_codes, tradeUnitCodeTable());
    return { data: comparisonFixture, error: null };
  }
  if (name === 'list_orders_for_supplier_invoice') {
    assert.equal(args.p_search, 'B-');
    assert.equal(args.p_page, 2);
    return {
      data: {
        total: 101,
        rows: ['warenkorb', 'storniert'].map((state, i) => ({
          id: i ? orderId : CALLER_ID,
          state,
          order_number: 'B-' + i,
          ordered_on: '2026-12-01',
          job_id: CALLER_ID,
          job_number: 'A-1',
          job_title: 'Bad',
          project_id: null,
          project_number: null,
          project_name: null,
          location_name: null,
        })),
      },
      error: null,
    };
  }
  assert.equal(name, 'link_supplier_invoice_order');
  assert.equal(args.p_attempt_key, CALLER_ID);
  if (args.p_order_id !== orderId)
    return refused(args.p_order_id === ORGANIZATION_B ? 'order_not_found' : 'supplier_mismatch');
  return { data: CALLER_ID, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  await refuseAll(ORGANIZATION_B);
  assert.equal((await options(invoiceId, ORGANIZATION_B)).success, false);
  assert.deepEqual(await reader.readInvoiceComparison(invoiceId), comparisonFixture);
  const page = await options();
  assert.ok(page.success && page.hasMore);
  for (const word of ['Warenkorb', 'Storniert', '01.12.2026', 'A-1', 'Bad', 'B-0'])
    assert.ok(JSON.stringify(page.options).includes(word));
  assert.equal((await link()).success, true);
  assert.deepEqual(await link(invoiceId, ORGANIZATION_B), { success: false, error: 'order_not_found' });
  assert.deepEqual(await link(invoiceId, CALLER_ID), { success: false, error: 'supplier_mismatch' });
}
world.rpc = () => ({ data: {}, error: null });
await refuseAll();

const { invoiceCreditReads } = await import('@/lib/incoming-invoices/credit-reads');
const { writeInvoiceCredit, readApprovedNotes } = await import('@/lib/incoming-invoices/credit-actions');
const attemptKey = crypto.randomUUID();
const otherSupplier = crypto.randomUUID();
const target = { organizationId: ORGANIZATION_A, invoiceId, attemptKey };
const assign = {
  ...target,
  kind: 'assign',
  expectedId: orderId,
  noteId: CALLER_ID,
  version: 2,
  approve: true,
  open: 100,
  covered: 90,
  setOff: 0,
};
const creditReads = (
  organizationId: string,
  id: string,
  kind: 'invoice' | 'credit_note',
  state: 'approved' | 'to_check',
  gross_cents = 100,
) => invoiceCreditReads(organizationId, { id, state, approval_refusal: null, values: { kind, gross_cents } });
const creditCalls = async (id = invoiceId, organizationId = ORGANIZATION_A) => {
  const base = { ...target, invoiceId: id, organizationId };
  return [
    await creditReads(organizationId, id, 'invoice', 'approved').credits,
    await creditReads(organizationId, id, 'credit_note', 'to_check').credits,
    (await readApprovedNotes({ organizationId, expectedId: id })).success,
    (await writeInvoiceCredit({ ...base, kind: 'expect', version: 1, gross: 100, reason: 'Preis' })).success,
    (await writeInvoiceCredit({ ...base, kind: 'giveUp', expectedId: id, open: 100, reason: 'Ersatz' }))
      .success,
    (await writeInvoiceCredit({ ...assign, organizationId, noteId: id })).success,
    (await writeInvoiceCredit({ ...assign, organizationId, expectedId: id })).success,
  ];
};
const denied = [null, null, false, false, false, false, false];
signInAs(world, 'employee');
world.adminClientRequests = 0;
assert.deepEqual(await creditCalls(), denied);
const notAuthorized = { success: false, error: 'not_authorized' };
const expected = { organizationId: ORGANIZATION_A, expectedId: orderId };
assert.deepEqual(await readApprovedNotes(expected), notAuthorized);
assert.deepEqual(await writeInvoiceCredit(assign), notAuthorized);
world.memberships = [];
assert.deepEqual(await creditCalls(), denied);
assert.equal(world.adminClientRequests, 0);
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  if (Object.values(args).includes(ORGANIZATION_B)) return refused('expected_credit_not_found');
  if (args.p_credit_note_id === otherSupplier) return refused('supplier_mismatch');
  if (name === 'get_expected_credits_for_note')
    return { data: { credit_cents: 100, unassigned_cents: 100, expected_credits: [] }, error: null };
  if (name === 'list_expected_supplier_credits' || name === 'get_credit_notes_for_expected_credit')
    return { data: [], error: null };
  assert.equal(args.p_attempt_key, attemptKey);
  if (name === 'settle_expected_supplier_credit') assert.equal(args.p_kind, 'given_up');
  else assert.equal(args.p_approve, true);
  if (name === 'assign_supplier_credit_note')
    assert.deepEqual(
      [args.p_expected_open_cents, args.p_expected_covered_cents, args.p_expected_set_off_cents],
      [100, 90, 0],
    );
  return { data: CALLER_ID, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await creditCalls(invoiceId, ORGANIZATION_B), denied);
  assert.deepEqual(await creditCalls(ORGANIZATION_B), denied);
  const notFound = { success: false, error: 'expected_credit_not_found' };
  assert.deepEqual(await readApprovedNotes({ ...expected, expectedId: ORGANIZATION_B }), notFound);
  assert.deepEqual(await writeInvoiceCredit({ ...assign, expectedId: ORGANIZATION_B }), notFound);
  assert.deepEqual(await creditCalls(), [
    [],
    { credit_cents: 100, unassigned_cents: 100, expected_credits: [] },
    true,
    true,
    true,
    true,
    true,
  ]);
  assert.deepEqual(await writeInvoiceCredit({ ...assign, noteId: otherSupplier }), {
    success: false,
    error: 'supplier_mismatch',
  });
}

world.tables.supplier_expected_credits = [
  { id: orderId, organization_id: ORGANIZATION_A, recorded_by: CALLER_ID },
  { id: otherSupplier, organization_id: ORGANIZATION_B, recorded_by: ORGANIZATION_B },
];
world.tables.profiles = [
  { id: CALLER_ID, first_name: 'Kim', last_name: 'Muster' },
  { id: ORGANIZATION_B, first_name: 'Fremd' },
];
world.rpc = () => ({
  data: [orderId, otherSupplier].map((expected_credit_id) => ({
    expected_credit_id,
    supplier_invoice_id: invoiceId,
    invoice_number: 'N',
    open_cents: 90,
    reason: 'Preis',
    recorded_at: '2026-12-28T10:00:00Z',
    received_cents: 0,
  })),
  error: null,
});
const named = await creditReads(ORGANIZATION_A, invoiceId, 'invoice', 'approved').credits;
assert.ok(Array.isArray(named));
assert.deepEqual(
  named.map((row) => row.actor_name),
  ['Kim Muster', null],
);

// guard_supplier_invoice_credits refuses to reopen a document whose credit is open, received or assigned.
const reopens = (kind: 'invoice' | 'credit_note', gross?: number) =>
  creditReads(ORGANIZATION_A, invoiceId, kind, 'approved', gross).canReopen;
for (const [open_cents, received_cents, allowed] of [
  [90, 0, false],
  [0, 90, false],
  [0, 0, true],
] as const) {
  world.rpc = ({ name }) => {
    assert.equal(name, 'list_expected_supplier_credits');
    return {
      data: [
        {
          expected_credit_id: orderId,
          supplier_invoice_id: invoiceId,
          invoice_number: 'N',
          reason: 'Preis',
          recorded_at: '2026-12-28T10:00:00Z',
          open_cents,
          received_cents,
        },
      ],
      error: null,
    };
  };
  assert.equal(await reopens('invoice'), allowed);
  // A credit note below zero is an amount owed, so it can expect a credit itself.
  assert.equal(await reopens('credit_note', -100), allowed);
  const shown = await creditReads(ORGANIZATION_A, invoiceId, 'invoice', 'approved').credits;
  assert.equal(Array.isArray(shown) && shown.length, open_cents ? 1 : 0);
}
for (const [unassigned_cents, allowed] of [
  [100, true],
  [40, false],
  [0, false],
] as const) {
  world.rpc = ({ name }) => {
    assert.equal(name, 'get_expected_credits_for_note');
    return { data: { credit_cents: 0, unassigned_cents, expected_credits: [] }, error: null };
  };
  assert.equal(await reopens('credit_note'), allowed);
  assert.equal(await reopens('invoice', -100), allowed);
  assert.deepEqual(await creditReads(ORGANIZATION_A, invoiceId, 'credit_note', 'approved').credits, []);
}
world.rpc = () => ({
  data: { credit_cents: null, unassigned_cents: null, expected_credits: [] },
  error: null,
});
assert.equal(await reopens('credit_note', 0), true);
assert.equal(await reopens('credit_note'), false);
world.rpc = () => refused('unavailable');
assert.equal(await reopens('invoice'), false);
for (const gross of [0, 100]) {
  assert.equal(await reopens('credit_note', gross), false);
  assert.equal(await creditReads(ORGANIZATION_A, invoiceId, 'credit_note', 'approved', gross).credits, null);
}
