// The real invoice actions and pages over the in-memory database: a field
// worker is refused before any database access, another organization's
// customer or draft is refused by the one database function each action
// calls, the office's write carries its own organization, actor and the
// amounts the server computed, and the pages read only the caller's
// organization. supabase/tests/invoice_drafts.sql proves the functions'
// refusals, grants and history.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';
import { field, installPageWorld, refusal, renderTree } from './page-render';

const ownClientId = '97000000-0000-4000-8000-000000000001';
const foreignClientId = '97000000-0000-4000-8000-000000000009';
const ownJobId = '97100000-0000-4000-8000-000000000001';
const foreignJobId = '97100000-0000-4000-8000-000000000009';
const ownInvoiceId = '98000000-0000-4000-8000-000000000001';
const foreignInvoiceId = '98000000-0000-4000-8000-000000000009';
const attemptKey = '99000000-0000-4000-8000-000000000001';

const world = await installPageWorld({ invoices: [], invoice_lines: [], invoice_events: [] });
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));

const { createInvoice, deleteInvoiceDraft, saveInvoiceDraft } = await import('@/lib/invoices/actions');
const { default: InvoicesPage } = await import('@/app/(app)/rechnungen/(page)/page');
const { default: InvoicePage } = await import('@/app/(app)/rechnungen/[invoiceId]/page');

const terms = {
  serviceStart: null,
  serviceEnd: null,
  paymentDueDays: 14,
  discountDays: null,
  discountBasisPoints: null,
  orderReference: '',
  buyerReference: '',
  openingText: '',
  closingText: '',
};
const lines = [
  {
    name: 'Monteurstunde',
    description: '',
    quantity: '1.5',
    unit: 'hour',
    unitPriceCents: 7200,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
  },
  {
    name: 'Gutschrift',
    description: '',
    quantity: '-1',
    unit: 'flat_rate',
    unitPriceCents: 4500,
    priceQuantity: 1,
    taxRateBasisPoints: 0,
  },
] as const;
const save = (invoiceId: string) =>
  saveInvoiceDraft({ invoiceId, expectedVersion: 1, attemptKey, terms, lines: [...lines] });
const remove = (invoiceId: string) => deleteInvoiceDraft({ invoiceId, expectedVersion: 1, attemptKey });

// A field worker neither writes an invoice nor opens a page of them.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['createInvoice', () => createInvoice({ attemptKey, clientId: ownClientId, work: null })],
    [
      'createInvoice Abschlagsrechnung',
      () =>
        createInvoice({
          attemptKey,
          clientId: ownClientId,
          work: { kind: 'job', id: ownJobId },
          kind: 'abschlagsrechnung',
        }),
    ],
    ['saveInvoiceDraft', () => save(ownInvoiceId)],
    ['deleteInvoiceDraft', () => remove(ownInvoiceId)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);
world.adminClientRequests = 0;
assert.equal(await refusal(() => InvoicesPage({ searchParams: Promise.resolve({}) })), 'redirect:/dashboard');
assert.equal(
  await refusal(() => InvoicePage({ params: Promise.resolve({ invoiceId: ownInvoiceId }) })),
  'redirect:/dashboard',
);
assert.equal(world.adminClientRequests, 0, 'a refused page reached the database');

// Another organization's customer or draft is refused by the one function call, with its code.
signInAs(world, 'buero');
refuseForeignIds(
  world,
  new Map([
    [foreignClientId, 'client_not_found'],
    [foreignInvoiceId, 'invoice_not_found'],
    [foreignJobId, 'work_not_found'],
  ]),
  ownInvoiceId,
);
await assertRefused(
  world,
  [
    [
      'createInvoice foreign customer',
      () => createInvoice({ attemptKey, clientId: foreignClientId, work: null }),
    ],
  ],
  { success: false, error: 'client_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [
    ['saveInvoiceDraft foreign draft', () => save(foreignInvoiceId)],
    ['deleteInvoiceDraft foreign draft', () => remove(foreignInvoiceId)],
  ],
  { success: false, error: 'invoice_not_found' },
  'one-call',
);

const ownProjectId = '97100000-0000-4000-8000-000000000002';
const deposit = (kind: 'job' | 'project', id: string) =>
  createInvoice({ attemptKey, clientId: ownClientId, work: { kind, id }, kind: 'anzahlungsrechnung' });
const tier = { prepaymentShareBasisPoints: 3000, skontoBasisPoints: 300 };
const pricedPosition = {
  kind: 'free',
  number: '1.1',
  name: 'Montage',
  description: '',
  quantity: '1',
  unit: 'flat_rate',
  unitLabel: 'Pauschale',
  unitPriceCents: 10001,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  amountCents: 10001,
};
const acceptedOrder = {
  id: ownJobId,
  offerId: ownJobId,
  offerNumber: 'ANG-2037-001',
  revision: 1,
  acceptedByName: 'Erika Musterfrau',
  acceptedOn: '2037-11-01',
  scope: [{ number: '1', title: 'Montage', netCents: 10001, positions: [pricedPosition] }],
  netCents: 10001,
  taxCents: 1900,
  grossCents: 11901,
  convertedAt: '2037-11-01T10:00:00Z',
  convertedBy: null,
  changes: [],
  rateChanges: [],
};

signInAs(world, 'employee');
await assertRefused(
  world,
  [['createInvoice deposit prefill', () => deposit('job', ownJobId)]],
  { success: false, error: 'not_authorized' },
  'none',
);
let chosenTier: typeof tier | null = tier;
let earlierDraft: string | null = null;
let scopeChanged = false;
world.rpc = ({ name, args }) => {
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  switch (name) {
    case 'get_invoice_created_by_attempt':
      return { data: earlierDraft, error: null };
    case 'get_work_skonto_terms':
      return {
        data:
          args.p_work_id === foreignJobId
            ? null
            : { orders: [{ tiers: [tier], chosenTier }], chargingBasis: null },
        error: null,
      };
    case 'get_work_orders':
      return { data: [acceptedOrder], error: null };
    case 'get_work_extras':
      return { data: [], error: null };
    case 'create_prefilled_deposit_invoice':
      if (earlierDraft && args.p_work_id !== ownJobId)
        return { data: null, error: { code: 'P0001', message: 'attempt_changed' } };
      if (scopeChanged) return { data: null, error: { code: 'P0001', message: 'invoice_deposit_changed' } };
      return { data: ownInvoiceId, error: null };
    default:
      throw new Error(`Unexpected RPC: ${name}`);
  }
};

let prefilled: unknown;
for (const [role, workKind, workId] of [
  ['admin', 'job', ownJobId],
  ['buero', 'project', ownProjectId],
] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(await deposit(workKind, workId), { success: true, invoiceId: ownInvoiceId });
  const call = world.rpcCalls.at(-1);
  assert.equal(call?.name, 'create_prefilled_deposit_invoice');
  if (workKind === 'job') prefilled = call?.args.p_lines;
  assert.equal(call?.args.p_actor_id, CALLER_ID);
  assert.equal(call?.args.p_work_kind, workKind);
  assert.equal(call?.args.p_work_id, workId);
  assert.deepEqual(call?.args.p_expected_scope, { chosenTier: tier, sourceIds: [acceptedOrder.id] });
  assert.deepEqual(call?.args.p_totals, { lineNetCents: 3001, taxCents: 570, grossCents: 3571 });
  assert.deepEqual(call?.args.p_lines, [
    {
      name: 'Anzahlung 30 % gemäß Angebot ANG-2037-001',
      description: '',
      quantity: '1',
      unit: 'flat_rate',
      unitPriceCents: 3001,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      taxCategory: 'S',
      netCents: 3001,
    },
  ]);
}
world.rpcCalls.length = 0;
assert.deepEqual(await deposit('job', foreignJobId), { success: false, error: 'work_not_found' });
assert.deepEqual(
  world.rpcCalls.map(({ name }) => name),
  ['get_invoice_created_by_attempt', 'get_work_skonto_terms'],
);

scopeChanged = true;
assert.deepEqual(await deposit('job', ownJobId), { success: false, error: 'invoice_deposit_changed' });
scopeChanged = false;

chosenTier = null;
world.rpcCalls.length = 0;
assert.deepEqual(await deposit('job', ownJobId), { success: true, invoiceId: ownInvoiceId });
assert.deepEqual(
  world.rpcCalls.map(({ name }) => name),
  ['get_invoice_created_by_attempt', 'get_work_skonto_terms', 'create_prefilled_deposit_invoice'],
);

assert.equal(world.rpcCalls.at(-1)?.args.p_expected_scope, null);
assert.deepEqual(world.rpcCalls.at(-1)?.args.p_lines, []);

earlierDraft = ownInvoiceId;
world.rpcCalls.length = 0;
assert.deepEqual(await deposit('job', ownJobId), { success: true, invoiceId: ownInvoiceId });
assert.deepEqual(
  world.rpcCalls.map(({ name }) => name),
  ['get_invoice_created_by_attempt', 'create_prefilled_deposit_invoice'],
);
assert.deepEqual(await deposit('project', ownProjectId), { success: false, error: 'attempt_changed' });

// A bad id, a unit outside the list, a fourth decimal or an instalment without an Auftrag or Projekt
// never reaches the database.
await assertRefused(
  world,
  [
    [
      'createInvoice bad customer id',
      () => createInvoice({ attemptKey, clientId: 'not-a-uuid', work: null }),
    ],
    [
      'createInvoice Abschlagsrechnung without work',
      () => createInvoice({ attemptKey, clientId: ownClientId, work: null, kind: 'abschlagsrechnung' }),
    ],
    [
      'createInvoice Anzahlungsrechnung for a Servicefall',
      () =>
        createInvoice({
          attemptKey,
          clientId: ownClientId,
          work: { kind: 'service_case', id: ownJobId },
          kind: 'anzahlungsrechnung',
        }),
    ],
    [
      'saveInvoiceDraft unknown unit',
      () =>
        saveInvoiceDraft({
          invoiceId: ownInvoiceId,
          expectedVersion: 1,
          attemptKey,
          terms,
          lines: [{ ...lines[0], unit: 'barrel' }],
        }),
    ],
    [
      'saveInvoiceDraft four decimals',
      () =>
        saveInvoiceDraft({
          invoiceId: ownInvoiceId,
          expectedVersion: 1,
          attemptKey,
          terms,
          lines: [{ ...lines[0], quantity: '1.0001' }],
        }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Büro writes in its own organization, as itself, with the amounts the server computed.
world.rpcCalls.length = 0;
world.rpc = ({ name }) => ({
  data: name === 'save_invoice_draft' ? 2 : name === 'create_invoice' ? ownInvoiceId : null,
  error: null,
});
assert.deepEqual(await createInvoice({ attemptKey, clientId: ownClientId, work: null }), {
  success: true,
  invoiceId: ownInvoiceId,
});
assert.equal(world.rpcCalls[0]?.args.p_kind, 'rechnung', 'a create without a kind is a plain Rechnung');
assert.deepEqual(await save(ownInvoiceId), { success: true, version: 2 });
assert.deepEqual(await remove(ownInvoiceId), { success: true });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_actor_id]),
  [
    ['create_invoice', ORGANIZATION_A, CALLER_ID],
    ['save_invoice_draft', ORGANIZATION_A, CALLER_ID],
    ['delete_invoice_draft', ORGANIZATION_A, CALLER_ID],
  ],
);
const saved = world.rpcCalls[1]?.args;
// 1,5 × 72,00 € at 19 % and a credit of 45,00 € at 0 %: 63,00 € net, 20,52 € VAT.
assert.deepEqual(saved?.p_totals, { lineNetCents: 6300, taxCents: 2052, grossCents: 8352 });
assert.deepEqual(Array.isArray(saved?.p_lines) ? saved.p_lines.map((line: unknown) => line) : null, [
  { ...lines[0], source: null, taxCategory: 'S', netCents: 10800 },
  { ...lines[1], source: null, taxCategory: 'Z', netCents: -4500 },
]);

// The pages read only the caller's organization.
world.rpc = ({ name }) =>
  name === 'list_invoice_page'
    ? { data: { total: 0, waitingCount: 0, hasAny: false, rows: [] }, error: null }
    : { data: null, error: null };
world.rpcCalls.length = 0;
await renderTree(() => InvoicesPage({ searchParams: Promise.resolve({}) }));
await renderTree(() => InvoicesPage({ searchParams: Promise.resolve({ kunde: foreignClientId }) }));
await renderTree(() => InvoicePage({ params: Promise.resolve({ invoiceId: foreignInvoiceId }) }));
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_client_id]),
  [
    ['list_invoice_page', ORGANIZATION_A, undefined],
    // The function looks for a foreign customer's invoices only inside the caller's organization.
    ['list_invoice_page', ORGANIZATION_A, foreignClientId],
    ['get_invoice_with_billing_positions', ORGANIZATION_A, undefined],
  ],
);

const { InvoiceDraft } = await import('@/components/rechnungen/invoice-draft');
const { InvoiceEditor } = await import('@/components/rechnungen/invoice-editor-lazy');
assert.ok(Array.isArray(prefilled));
const depositLines: unknown[] = prefilled;
for (const [role, stored] of [
  ['admin', []],
  ['admin', depositLines],
  ['buero', []],
  ['buero', depositLines],
] as const) {
  signInAs(world, role);
  const draft = { id: ownInvoiceId, invoiceNumber: null, issueDate: null, status: 'entwurf' };
  const client = { id: ownClientId, name: 'Erika Muster' };
  world.rpc = ({ name }) => {
    if (name === 'get_invoice_release')
      return { data: { required: false, waitingCount: 0, submission: null, returned: null }, error: null };
    assert.equal(name, 'get_invoice_with_billing_positions');
    return {
      data: {
        ...draft,
        ...terms,
        kind: 'anzahlungsrechnung',
        version: 1,
        client,
        recipient: { ...client, address: null },
        work: { kind: 'job', id: ownJobId, number: 'AUF-2037-1', title: 'Montage' },
        lines: stored,
        lineSources: stored.map(() => null),
        lineNetCents: stored.length ? 3001 : 0,
        taxCents: stored.length ? 570 : 0,
        grossCents: stored.length ? 3571 : 0,
        issueSnapshot: null,
        original: null,
        cancels: null,
        cancellationReason: null,
        chain: [{ ...draft, kind: 'rechnung' }],
        instalmentCount: 0,
        instalments: [],
        deductions: [],
        nonDeductibleCount: 0,
        nonDeductible: [],
        deductibleCount: 0,
        deductible: [],
        prepaymentSkontoRemoved: false,
        allowances: [],
      },
      error: null,
    };
  };
  const page = await renderTree(() => InvoicePage({ params: Promise.resolve({ invoiceId: ownInvoiceId }) }));
  const editor = page.find((element) => element.type === InvoiceDraft);
  assert.equal(field(editor, 'props', 'title'), 'Anzahlungsrechnung');
  assert.deepEqual(
    field(editor, 'props', 'invoice', 'lines'),
    stored.length
      ? [
          {
            name: 'Anzahlung 30 % gemäß Angebot ANG-2037-001',
            description: '',
            quantity: '1',
            unit: 'flat_rate',
            unitPriceCents: 3001,
            priceQuantity: 1,
            taxRateBasisPoints: 1900,
            netCents: 3001,
            source: null,
          },
        ]
      : [],
  );

  // The draft's page shows the editor with this invoice, whichever kind it is: without it nobody could
  // check or complete the prefilled line.
  assert.ok(editor);
  const draftPage = await renderTree(() => editor, new Set([InvoiceDraft]));
  const shownEditor = draftPage.find((element) => element.type === InvoiceEditor);
  assert.ok(shownEditor, `${role}: the draft has no editor`);
  assert.deepEqual(field(shownEditor, 'props', 'invoice'), field(editor, 'props', 'invoice'));
  assert.equal(field(shownEditor, 'props', 'invoice', 'kind'), 'anzahlungsrechnung');
  assert.equal(field(shownEditor, 'props', 'submits'), false, `${role}: the draft cannot be issued`);
}

// The list's preview of one invoice is the office's, and only of the own organization.
const { readInvoicePreview } = await import('@/lib/invoices/preview-read');
const storedInvoice = world.rpc;
world.rpc = (call) =>
  call.args.p_organization_id === ORGANIZATION_A && call.args.p_invoice_id === ownInvoiceId
    ? storedInvoice(call)
    : { data: null, error: null };
signInAs(world, 'employee');
await assertRefused(
  world,
  [['readInvoicePreview', () => readInvoicePreview(ownInvoiceId)]],
  { success: false, error: 'not_authorized' },
  'none',
);
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await readInvoicePreview(ownInvoiceId), {
    success: true,
    preview: {
      recipientName: null,
      grossCents: 3571,
      issueDate: null,
      serviceStart: null,
      serviceEnd: null,
      work: { kind: 'job', label: 'Auftrag AUF-2037-1 · Montage', href: '/auftraege/AUF-2037-1' },
      positions: [
        {
          name: 'Anzahlung 30 % gemäß Angebot ANG-2037-001',
          quantity: '1 psch',
          netCents: 3001,
        },
      ],
      positionTotal: 1,
    },
  });
  assert.deepEqual(
    await readInvoicePreview(foreignInvoiceId),
    { success: false, error: 'invoice_not_found' },
    'another organization’s invoice showed its positions',
  );
}
// A failed read is a failure, never an invoice without positions.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'unavailable' } });
assert.deepEqual(await readInvoicePreview(ownInvoiceId), { success: false, error: 'load_failed' });
