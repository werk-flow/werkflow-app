// The real „Offene Posten“ page over the in-memory database: who reaches it, whose items it asks for, and what is
// left when one of its two reads fails. That the database refuses an employee and a foreign organization by itself
// is supabase/tests/open_items.sql.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree } from './page-render';

const world = await installPageWorld({});
const NO_FIGURE = { open_cents: 0, overdue_cents: 0, item_count: 0, overdue_count: 0 };
const FIGURES = {
  customer: { open_cents: 1286509, overdue_cents: 483735, item_count: 60, overdue_count: 3 },
  supplier: NO_FIGURE,
};
const ROW = {
  id: '40000000-0000-4000-8000-000000000001',
  number: 'RE-2026-0131',
  kind: 'rechnung',
  status: 'ausgestellt',
  customer_name: 'Gaststätte Alter Hafen',
  recipient_name: null,
  supplier_name: null,
  phone: '0555 01 20 31',
  due_date: '2026-12-04',
  deadline: '2026-12-04',
  days_overdue: 24,
  owed_cents: 476000,
  reducible_cents: 475000,
  skonto_cents: 1000,
  open_cents: 238000,
  credit_cents: 0,
  agreed_skonto: null,
  expected_credit_cents: 0,
  set_off_invoice_count: 0,
};
const broken = new Set<string>();
// 60 items: the second page is the last one.
world.rpc = ({ name, args }) => {
  if (broken.has(name)) return { data: null, error: { code: 'P0001', message: 'not_authorized' } };
  if (name === 'get_open_item_figures') return { data: FIGURES, error: null };
  return { data: { total: 60, has_any: true, rows: Number(args.p_page) > 2 ? [] : [ROW] }, error: null };
};

const refreshed: string[] = [];
mock.module('next/cache', () => ({ revalidatePath: (path: string) => refreshed.push(path) }));
const { default: OpenItemsPage } = await import('@/app/(app)/rechnungen/offene-posten/page');
const { OpenItemsContent } = await import('@/components/rechnungen/open-items-content');
const { readOpenItemFigures, readOpenItemPage } = await import('@/lib/invoices/open-item-reads');
const pageAt = (params: Record<string, string>) => () =>
  OpenItemsPage({ searchParams: Promise.resolve(params) });

async function shownAt(params: Record<string, string>) {
  world.rpcCalls.length = 0;
  const content = (await renderTree(pageAt(params))).find((element) => element.type === OpenItemsContent);
  assert.ok(content, 'the page rendered no list');
  assert.equal(content.key, ORGANIZATION_A, 'retained balances and rows must reset with the organization');
  return content;
}

// An employee, a project lead included, is one role here: no page and no read.
for (const role of ['employee', null] as const) {
  signInAs(world, role);
  world.adminClientRequests = 0;
  assert.match(await refusal(pageAt({})), role ? /^redirect:\/dashboard$/ : /^redirect:/);
  assert.equal(world.adminClientRequests, 0, 'the refused page reached the database');
}

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  // A cookie and an address that name another organization change nothing: the membership decides.
  world.activeOrganizationCookie = ORGANIZATION_B;
  const content = await shownAt({
    bei: 'lieferanten',
    frist: 'ueberfaellig',
    q: ' GS-3 ',
    organisation: ORGANIZATION_B,
  });
  assert.equal(field(content, 'props', 'page'), null, 'a customer row passed as a supplier row');
  assert.deepEqual(world.rpcCalls.find((call) => call.name === 'list_open_item_page')?.args, {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
    p_side: 'supplier',
    p_overdue_only: true,
    p_search: 'GS-3',
    p_page: 1,
    p_page_size: 50,
  });
  assert.deepEqual(world.rpcCalls.find((call) => call.name === 'get_open_item_figures')?.args, {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
  });
}

// The page past the end shows the last one, so a paid last item leaves nobody on an empty page.
const past = await shownAt({ page: '9' });
assert.equal(field(past, 'props', 'page', 'page'), 2);
assert.equal(field(past, 'props', 'page', 'items', '0', 'openCents'), 238000);
assert.equal(field(past, 'props', 'page', 'items', '0', 'reducibleCents'), 475000);
assert.equal(field(past, 'props', 'page', 'items', '0', 'skontoCents'), 1000);
assert.equal(field(past, 'props', 'figures', 'customer', 'openCents'), 1286509);

// Each read fails alone.
broken.add('get_open_item_figures');
const withoutFigures = await shownAt({});
assert.equal(field(withoutFigures, 'props', 'figures'), null);
assert.equal(field(withoutFigures, 'props', 'page', 'total'), 60);
broken.clear();
broken.add('list_open_item_page');
const withoutList = await shownAt({});
assert.equal(field(withoutList, 'props', 'page'), null);
assert.equal(field(withoutList, 'props', 'figures', 'customer', 'itemCount'), 60);

// A refusal of the database is a failed read, never „Keine offenen Posten“.
broken.add('get_open_item_figures');
const query = { side: 'customer', overdueOnly: false, search: '', page: 1 } as const;
await assert.rejects(readOpenItemPage(CALLER_ID, ORGANIZATION_B, query), /open_item_page_read_failed/);
await assert.rejects(readOpenItemFigures(CALLER_ID, ORGANIZATION_B), /open_item_figures_read_failed/);

const { recordOpenItemPayment } = await import('@/lib/invoices/open-item-actions');
const payment = {
  invoiceId: ROW.id,
  side: 'customer',
  kind: 'payment',
  expectedBalanceCents: 102,
  day: '2026-12-28',
  amountCents: 100,
  attemptKey: ORGANIZATION_A,
} as const;
const refund = { ...payment, kind: 'refund', expectedBalanceCents: -101 } as const;
const writes = [
  ['record_open_item_payment', 'customer', () => recordOpenItemPayment(payment)],
  ['record_open_item_payment', 'supplier', () => recordOpenItemPayment({ ...refund, side: 'supplier' })],
  [
    'record_payment_with_rest',
    'customer',
    () => recordOpenItemPayment({ ...payment, kind: 'skonto', expectedOpenCents: 102 }),
  ],
] as const;
signInAs(world, 'employee');
world.adminClientRequests = 0;
for (const [, , write] of writes)
  assert.deepEqual(await write(), { success: false, error: 'not_authorized' });
assert.equal(world.adminClientRequests, 0);

for (const role of ['buero', 'admin'] as const) {
  signInAs(world, role);
  world.rpc = ({ args }) => {
    assert.equal(args.p_actor_id, CALLER_ID);
    assert.equal(args.p_organization_id, ORGANIZATION_A);
    assert.equal(args.p_invoice_id ?? args.p_supplier_invoice_id, ROW.id);
    return {
      data: null,
      error: {
        code: 'P0001',
        message: args.p_invoice_id ? 'invoice_not_found' : 'supplier_invoice_not_found',
      },
    };
  };
  for (const [name, side, write] of writes) {
    const result = await write();
    assert.deepEqual(result, {
      success: false,
      error: side === 'customer' ? 'invoice_not_found' : 'supplier_invoice_not_found',
    });
    assert.equal(world.rpcCalls.at(-1)?.name, name);
  }
}

assert.equal(refreshed.length, 0);
world.rpc = () => ({ data: ROW.id, error: null });
for (const [, side, write] of writes) {
  refreshed.length = 0;
  assert.deepEqual(
    await write(),
    side === 'supplier' ? { success: true, entryId: ROW.id } : { success: true },
  );
  assert.deepEqual(refreshed, [
    '/rechnungen/offene-posten',
    (side === 'supplier' ? '/rechnungen/eingang/' : '/rechnungen/') + ROW.id,
  ]);
}

// The page showed 102 open or 101 credit, and a colleague's entry left less. The database gets what the page showed,
// its refusal reaches the dialog with the amounts of now, held ones of a disputed supplier invoice included, and a
// write without the shown amount never starts.
for (const side of ['customer', 'supplier'] as const) {
  const now =
    side === 'customer'
      ? { invoice_id: ROW.id, open_cents: 40 }
      : { supplier_invoice_id: ROW.id, open_cents: 0, held_cents: 0, held_credit_cents: 30 };
  for (const input of [payment, refund]) {
    world.rpc = ({ name, args }) => {
      if (name === 'record_open_item_payment') {
        assert.equal(args.p_kind, input.kind);
        assert.equal(args.p_expected_balance_cents, input.kind === 'payment' ? 102 : -101);
        return { data: null, error: { code: 'P0001', message: 'open_amount_changed' } };
      }
      assert.equal(name, side === 'customer' ? 'get_invoice_payments' : 'get_supplier_invoice_payments');
      assert.equal(args.p_organization_id, ORGANIZATION_A);
      return { data: { ...ROW, ...now, reduction_cents: 0 }, error: null };
    };
    assert.deepEqual(await recordOpenItemPayment({ ...input, side }), {
      success: false,
      error: 'open_amount_changed',
      balance: {
        openCents: side === 'customer' ? 40 : 0,
        creditCents: side === 'customer' ? 0 : 30,
        reducibleCents: 475000,
        skontoCents: 1000,
      },
    });
    world.rpcCalls.length = 0;
    const outdated: object = { ...input, side, expectedBalanceCents: undefined };
    assert.deepEqual(await Reflect.apply(recordOpenItemPayment, null, [outdated]), {
      success: false,
      error: 'invalid_input',
    });
    assert.equal(world.rpcCalls.length, 0);
  }
}
world.rpc = () => ({ data: ROW.id, error: null });

// Both sides share the database writer, but this action may reverse only a receipt on its customer invoice.
const { reverseInvoicePayment } = await import('@/lib/invoices/reverse-payment-action');
const undo = {
  invoiceId: ROW.id,
  paymentId: crypto.randomUUID(),
  attemptKey: crypto.randomUUID(),
  reason: 'Falsche Rechnung',
  day: payment.day,
};
const original = {
  id: undo.paymentId,
  invoice_id: ROW.id,
  supplier_invoice_id: null,
  organization_id: ORGANIZATION_A,
  reverses_payment_id: null,
};
world.tables.invoice_payments = [original];
world.rpcCalls.length = 0;
world.adminClientRequests = 0;
signInAs(world, 'employee');
assert.deepEqual(await reverseInvoicePayment(undo), { success: false, error: 'not_authorized' });
world.callerId = null;
assert.deepEqual(await reverseInvoicePayment(undo), { success: false, error: 'not_authenticated' });
signInAs(world, 'admin');
assert.deepEqual(await reverseInvoicePayment({ ...undo, reason: '   ' }), {
  success: false,
  error: 'invalid_input',
});
assert.equal(world.adminClientRequests, 0);
for (const patch of [
  { organization_id: ORGANIZATION_B },
  { invoice_id: crypto.randomUUID() },
  { id: crypto.randomUUID() },
  { invoice_id: null, supplier_invoice_id: ROW.id },
  { reverses_payment_id: crypto.randomUUID() },
]) {
  world.tables.invoice_payments = [{ ...original, ...patch }];
  assert.deepEqual(await reverseInvoicePayment(undo), { success: false, error: 'invoice_not_found' });
}
assert.equal(world.rpcCalls.length, 0);
world.tables.invoice_payments = [
  original,
  { ...original, id: crypto.randomUUID(), reverses_payment_id: original.id },
];
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  refreshed.length = 0;
  assert.deepEqual(await reverseInvoicePayment(undo), { success: true });
  assert.deepEqual(world.rpcCalls.at(-1), {
    name: 'reverse_invoice_payment',
    args: {
      p_actor_id: CALLER_ID,
      p_organization_id: ORGANIZATION_A,
      p_attempt_key: undo.attemptKey,
      p_payment_id: undo.paymentId,
      p_payment_date: undo.day,
      p_reason: undo.reason,
    },
  });
  assert.deepEqual(refreshed, ['/rechnungen/offene-posten', '/rechnungen/' + ROW.id]);
}
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'payment_not_reversible' } });
refreshed.length = 0;
assert.deepEqual(await reverseInvoicePayment({ ...undo, attemptKey: crypto.randomUUID() }), {
  success: false,
  error: 'payment_not_reversible',
});
assert.deepEqual(refreshed, ['/rechnungen/offene-posten', '/rechnungen/' + ROW.id]);
const { readSupplierPayments } = await import('@/lib/incoming-invoices/payment-read');
const { setOffCredit, listSetOffInvoices } = await import('@/lib/invoices/open-item-actions');
const supplierUndo = { ...undo, side: 'supplier' } as const;
const offset = {
  attemptKey: payment.attemptKey,
  invoiceId: payment.invoiceId,
  amountCents: payment.amountCents,
  creditNoteId: crypto.randomUUID(),
  expectedCreditCents: 103,
  expectedOpenCents: 102,
};
const supplierPath = '/rechnungen/eingang/' + ROW.id;
world.tables.employee_records = [{ id: CALLER_ID, user_id: CALLER_ID, organization_id: ORGANIZATION_A }];
world.tables.work_leads = [
  { organization_id: ORGANIZATION_A, project_id: CALLER_ID, employee_record_id: CALLER_ID, ended_at: null },
];
signInAs(world, 'employee');
world.adminClientRequests = 0;
assert.equal(await readSupplierPayments(ROW.id), null);
for (const operation of [
  () => listSetOffInvoices(ROW.id),
  () => recordOpenItemPayment({ ...payment, side: 'supplier' }),
  () => setOffCredit(offset),
  () => reverseInvoicePayment(supplierUndo),
])
  assert.deepEqual(await operation(), { success: false, error: 'not_authorized' });
assert.equal(world.adminClientRequests, 0);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  world.tables.invoice_payments = [original];
  assert.deepEqual(await reverseInvoicePayment(supplierUndo), { success: false, error: 'invoice_not_found' });
  const supplierEntry = { ...original, invoice_id: null, supplier_invoice_id: ROW.id };
  for (const patch of [{ organization_id: ORGANIZATION_B }, { supplier_invoice_id: crypto.randomUUID() }]) {
    world.tables.invoice_payments = [{ ...supplierEntry, ...patch }];
    assert.deepEqual(await reverseInvoicePayment(supplierUndo), {
      success: false,
      error: 'invoice_not_found',
    });
  }
  world.tables.invoice_payments = [supplierEntry];
  world.rpc = ({ name, args }) => {
    assert.equal(args.p_actor_id, CALLER_ID);
    assert.equal(args.p_organization_id, ORGANIZATION_A);
    if (name === 'get_supplier_invoice_payments')
      return {
        data: {
          ...ROW,
          state: 'approved',
          supplier_invoice_id: ROW.id,
          paid_cents: 0,
          refunded_cents: 0,
          reduction_cents: 0,
          facts: [],
          set_off_cents: 0,
          set_offs: [],
        },
        error: null,
      };
    if (name === 'list_set_off_invoices')
      return {
        data:
          args.p_credit_note_id === offset.creditNoteId
            ? [{ supplier_invoice_id: ROW.id, invoice_number: 'NL-1', due_date: null, open_cents: 100 }]
            : [],
        error: null,
      };
    if (name === 'set_off_shown_supplier_credit' && args.p_credit_note_id !== offset.creditNoteId)
      return { data: null, error: { code: 'P0001', message: 'supplier_invoice_not_found' } };
    if (name === 'set_off_shown_supplier_credit' && args.p_supplier_invoice_id !== ROW.id)
      return { data: null, error: { code: 'P0001', message: 'supplier_mismatch' } };
    return { data: ROW.id, error: null };
  };
  assert.equal((await readSupplierPayments(ROW.id))?.openCents, ROW.open_cents);
  assert.equal(await readSupplierPayments(ORGANIZATION_B), null);
  assert.equal((await listSetOffInvoices(offset.creditNoteId)).success, true);
  assert.equal((await listSetOffInvoices(ORGANIZATION_B)).success, false);
  assert.deepEqual(await setOffCredit({ ...offset, creditNoteId: ORGANIZATION_B }), {
    success: false,
    error: 'supplier_invoice_not_found',
  });
  assert.deepEqual(await setOffCredit({ ...offset, invoiceId: ORGANIZATION_B }), {
    success: false,
    error: 'supplier_mismatch',
  });
  refreshed.length = 0;
  assert.deepEqual(await setOffCredit(offset), { success: true, entryId: ROW.id });
  assert.deepEqual(refreshed, [
    '/rechnungen/offene-posten',
    supplierPath,
    '/rechnungen/eingang/' + offset.creditNoteId,
  ]);
  refreshed.length = 0;
  assert.deepEqual(await reverseInvoicePayment(supplierUndo), {
    success: true,
    entryId: supplierUndo.paymentId,
  });
  assert.deepEqual(refreshed, ['/rechnungen/offene-posten', supplierPath]);
  // A refused set-off answers what is left on both documents, with what is held while one is checked.
  world.rpc = ({ name, args }) => {
    if (name === 'set_off_shown_supplier_credit') {
      assert.equal(args.p_expected_credit_cents, 103);
      assert.equal(args.p_expected_open_cents, 102);
      return { data: null, error: { code: 'P0001', message: 'open_amount_changed' } };
    }
    assert.equal(name, 'get_supplier_invoice_payments');
    assert.equal(args.p_organization_id, ORGANIZATION_A);
    const left =
      args.p_supplier_invoice_id === offset.creditNoteId
        ? { open_cents: 0, credit_cents: 20, held_credit_cents: 5, held_cents: 0 }
        : { open_cents: 30, credit_cents: 0, held_credit_cents: 0, held_cents: 7 };
    return { data: { ...ROW, ...left, reduction_cents: 0 }, error: null };
  };
  refreshed.length = 0;
  assert.deepEqual(await setOffCredit(offset), {
    success: false,
    error: 'open_amount_changed',
    amounts: { creditCents: 25, openCents: 37 },
  });
  assert.deepEqual(refreshed, [
    '/rechnungen/offene-posten',
    supplierPath,
    '/rechnungen/eingang/' + offset.creditNoteId,
  ]);
  world.rpcCalls.length = 0;
  for (const shown of ['expectedCreditCents', 'expectedOpenCents'])
    assert.deepEqual(await Reflect.apply(setOffCredit, null, [{ ...offset, [shown]: undefined }]), {
      success: false,
      error: 'invalid_input',
    });
  assert.equal(world.rpcCalls.length, 0);
  // Without both amounts of now the refusal stands alone, and the form keeps the ones it has.
  world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'open_amount_changed' } });
  assert.deepEqual(await setOffCredit(offset), { success: false, error: 'open_amount_changed' });
  world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'attempt_changed' } });
  for (const write of [
    () => recordOpenItemPayment({ ...payment, side: 'supplier' }),
    () => reverseInvoicePayment(supplierUndo),
    () => setOffCredit(offset),
  ]) {
    refreshed.length = 0;
    assert.deepEqual(await write(), { success: false, error: 'attempt_changed' });
    assert.deepEqual(refreshed.slice(0, 2), ['/rechnungen/offene-posten', supplierPath]);
  }
  for (const error of ['supplier_invoice_not_payable', 'open_amount_changed', 'set_off_exceeds_open']) {
    world.rpc = () => ({ data: null, error: { code: 'P0001', message: error } });
    refreshed.length = 0;
    const result =
      error === 'set_off_exceeds_open'
        ? await setOffCredit(offset)
        : await recordOpenItemPayment({
            ...payment,
            side: 'supplier',
            kind: 'skonto',
            expectedOpenCents: 102,
          });
    assert.deepEqual(result, { success: false, error });
    assert.deepEqual(refreshed, [
      '/rechnungen/offene-posten',
      supplierPath,
      ...(error === 'set_off_exceeds_open' ? ['/rechnungen/eingang/' + offset.creditNoteId] : []),
    ]);
  }
}
const verified = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...verified,
  getUserWithMemberships: async () => {
    throw new Error('identity_unavailable');
  },
}));
world.adminClientRequests = 0;
for (const write of [() => reverseInvoicePayment(undo), () => recordOpenItemPayment(payment)]) {
  assert.deepEqual(await write(), { success: false, error: 'unexpected_error' });
}
assert.equal(world.adminClientRequests, 0);
