// The real issue of a Schlussrechnung over the action world: a field worker reaches nothing; another
// organization's Schlussrechnung is refused by the one read; the caller's own is issued by one call that copies
// the deductions its work's instalments give in the caller's organization, with the totals left after them;
// one that deducts more than it bills never reaches that call. The Skonto für Anzahlung comes from the work's
// tiers in the caller's organization, is confirmed as the office saw it and is copied with the issue; removing
// it reaches nothing for a field worker and names only the caller's organization.
// supabase/tests/invoice_final.sql and invoice_final_skonto.sql prove the functions and their guards.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import fc from 'fast-check';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { companyProfileRow } from './company-profile-rows';
import { assertRefused } from './operations-boundary-refusals';

const invoiceId = '98200000-0000-4000-8000-000000000001';
const foreignInvoiceId = '98200000-0000-4000-8000-000000000009';
// The fixture also runs against the previous build in the fails-first check.
const finalIssueRpcs = new Set([
  'issue_final_invoice_with_allowances',
  'issue_final_invoice_with_work_skonto',
]);
const instalmentId = '98200000-0000-4000-8000-000000000002';
const clientId = '97200000-0000-4000-8000-000000000001';
const issueInput = { invoiceId, expectedVersion: 2, attemptKey: '99200000-0000-4000-8000-000000000001' };

const realStorage = await import('@/lib/storage/r2');
mock.module('@/lib/storage/r2', () => ({
  ...realStorage,
  putStorageObject: async () => ({ created: true }),
  discardStorageObjects: async () => undefined,
}));
setSystemTime(new Date('2037-11-20T10:00:00.000Z'));

const world = installActionWorld({
  company_document_profiles: [
    companyProfileRow(ORGANIZATION_A, 'Haustechnik Sonnenberg GmbH', 'DE00 1111 1111 1111 1111 11', {
      vatId: 'DE123456789',
    }),
  ],
});
const { issueInvoice } = await import('@/lib/invoices/issue-actions');
const { readIssuedInvoice } = await import('@/lib/invoices/reads');
const { setPrepaymentSkonto } = await import('@/lib/invoices/actions');

/** A Schlussrechnung draft of 108,00 € at 19 % whose job has one instalment of `netCents` at 19 %. */
const finalDraft = (
  netCents: number,
  kind: 'abschlagsrechnung' | 'anzahlungsrechnung' = 'abschlagsrechnung',
  prepaymentSkontoRemoved = false,
) => ({
  id: invoiceId,
  invoiceNumber: null,
  status: 'entwurf',
  kind: 'schlussrechnung',
  version: 2,
  serviceStart: '2037-11-02',
  serviceEnd: '2037-11-06',
  paymentDueDays: 14,
  discountDays: null,
  discountBasisPoints: null,
  orderReference: '',
  buyerReference: '',
  openingText: '',
  closingText: '',
  // A correction's draft keeps the totals left of the Schlussrechnung it corrects until it is saved; the issue
  // computes them again from the lines.
  lineNetCents: 800,
  taxCents: 152,
  grossCents: 952,
  issueDate: null,
  issueSnapshot: null,
  original: null,
  cancels: null,
  cancellationReason: null,
  chain: [{ id: invoiceId, invoiceNumber: null, status: 'entwurf', kind: 'rechnung', issueDate: null }],
  client: { id: clientId, name: 'Hausverwaltung Lindenhof GmbH' },
  recipient: { id: clientId, name: 'Hausverwaltung Lindenhof GmbH', address: 'Hofweg 1, 10117 Berlin' },
  work: { kind: 'job', id: '95200000-0000-4000-8000-000000000001', number: 'K-50', title: 'Heizung Neubau' },
  lines: [
    {
      name: 'Monteurstunde',
      description: '',
      quantity: '1.500',
      unit: 'hour',
      unitPriceCents: 7200,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      netCents: 10800,
    },
  ],
  lineSources: [null],
  instalments: [],
  instalmentCount: 0,
  deductions: [],
  nonDeductible: [],
  nonDeductibleCount: 0,
  deductibleCount: 1,
  deductible: [
    {
      invoiceId: instalmentId,
      invoiceNumber: 'RE-2037-000',
      issueDate: '2037-11-01',
      kind,
      taxCents: Math.round(netCents * 0.19),
      rates: [{ taxRateBasisPoints: 1900, netCents }],
    },
  ],
  prepaymentSkontoRemoved,
  allowances: [],
});

// The job's order agreed 2 % Skonto from 20 % Anzahlung and 5 % from 95 %.
const SKONTO_TIERS = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 9500, skontoBasisPoints: 500 },
];

let draft = finalDraft(10000);
let issuedRead: object | null = null;
let workSkontoTerms: {
  orders: { tiers: typeof SKONTO_TIERS }[];
  chargingBasis: { tiers: typeof SKONTO_TIERS } | null;
} = { orders: [], chargingBasis: { tiers: SKONTO_TIERS } };
world.rpc = ({ name, args }) => {
  if (name === 'get_invoice_with_billing_positions') {
    return {
      data:
        args.p_organization_id === ORGANIZATION_A && args.p_invoice_id === invoiceId
          ? (issuedRead ?? draft)
          : null,
      error: null,
    };
  }
  // The Schlussrechnung kind's own series, which N1's read answers for this draft only.
  if (name === 'get_invoice_next_number') {
    return {
      data:
        args.p_organization_id === ORGANIZATION_A && args.p_invoice_id === invoiceId
          ? { nextInvoiceNumber: 'SR-2037-041', releaseRequired: false }
          : null,
      error: null,
    };
  }
  if (name === 'get_work_skonto_terms') {
    return {
      data: args.p_organization_id === ORGANIZATION_A ? workSkontoTerms : null,
      error: null,
    };
  }
  if (name === 'set_invoice_prepayment_skonto') {
    return args.p_organization_id === ORGANIZATION_A && args.p_invoice_id === invoiceId
      ? { data: null, error: null }
      : { data: null, error: { code: 'P0001', message: 'invoice_not_found' } };
  }
  if (finalIssueRpcs.has(name)) {
    if (issuedRead !== null) {
      return { data: null, error: { code: 'P0001', message: 'attempt_changed' } };
    }
    return {
      data: {
        invoiceNumber: args.p_expected_number,
        issueDate: args.p_expected_issue_date,
        version: 3,
        originalDocumentId: args.p_original_document_id ?? null,
      },
      error: null,
    };
  }
  return { data: null, error: null };
};

// A field worker reaches nothing.
const skontoInput = {
  invoiceId,
  attemptKey: '99200000-0000-4000-8000-000000000002',
  removed: true,
};
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['issueInvoice', () => issueInvoice(issueInput)],
    ['setPrepaymentSkonto', () => setPrepaymentSkonto(skontoInput)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Another organization's Schlussrechnung reads as none: the one read, no write.
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    [
      'issueInvoice foreign Schlussrechnung',
      () => issueInvoice({ ...issueInput, invoiceId: foreignInvoiceId }),
    ],
  ],
  { success: false, error: 'invoice_not_found' },
  'one-call',
);

workSkontoTerms = { orders: [{ tiers: SKONTO_TIERS }], chargingBasis: null };

// The office confirms the instalments it saw deducted: none named, one twice or another set asks for a reload
// before anything is checked or stored.
for (const input of [
  issueInput,
  { ...issueInput, deductedInvoiceIds: [instalmentId, instalmentId] },
  { ...issueInput, deductedInvoiceIds: [foreignInvoiceId] },
]) {
  world.rpcCalls.length = 0;
  assert.deepEqual(await issueInvoice(input), { success: false, error: 'invoice_deductions_moved' });
  assert.deepEqual(
    world.rpcCalls.map((entry) => entry.name),
    ['get_invoice_with_billing_positions', 'get_work_skonto_terms'],
  );
}

// The caller's own: one call copies the deduction and the totals left, under the caller's organization.
world.rpcCalls.length = 0;
assert.deepEqual(await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId] }), {
  success: true,
  invoiceNumber: 'SR-2037-041',
  originalFiled: true,
});
const issued = world.rpcCalls.filter((call) => finalIssueRpcs.has(call.name));
assert.equal(issued.length, 1);
assert.ok(
  !world.rpcCalls.some((call) => call.name === 'issue_invoice'),
  'a Schlussrechnung skipped its deductions',
);
const [call] = issued;
assert.deepEqual(
  [call?.args.p_organization_id, call?.args.p_actor_id, call?.args.p_invoice_id],
  [ORGANIZATION_A, CALLER_ID, invoiceId],
);
assert.deepEqual(JSON.parse(JSON.stringify(call?.args.p_deductions)), [
  { invoiceId: instalmentId, taxCategory: 'S', taxRateBasisPoints: 1900, netCents: 10000, taxCents: 1900 },
]);
// 108,00 € and 20,52 € VAT, less 100,00 € and 19,00 €.
assert.deepEqual(JSON.parse(JSON.stringify(call?.args.p_totals)), {
  lineNetCents: 800,
  taxCents: 152,
  grossCents: 952,
});

// More deducted than billed: the office reads it, and no call takes a number.
draft = finalDraft(20000);
world.rpcCalls.length = 0;
const negative = await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId] });
assert.ok(
  'findings' in negative && negative.findings.some((finding) => finding.label.includes('decken')),
  JSON.stringify(negative),
);
assert.deepEqual(
  world.rpcCalls.map((entry) => entry.name),
  ['get_invoice_with_billing_positions', 'get_work_skonto_terms'],
);

// An Anzahlung of 100,00 € on 108,00 € reaches the 20 % tier (not 95 %): 2 % comes off, read with the caller's
// organization.
draft = finalDraft(10000, 'anzahlungsrechnung');
world.rpcCalls.length = 0;
assert.deepEqual(await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId] }), {
  success: false,
  error: 'invoice_skonto_moved',
});
assert.deepEqual(
  world.rpcCalls.map((entry) => [entry.name, entry.args.p_organization_id]),
  [
    ['get_invoice_with_billing_positions', ORGANIZATION_A],
    ['get_work_skonto_terms', ORGANIZATION_A],
  ],
);
world.rpcCalls.length = 0;
assert.deepEqual(
  await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId], expectedSkontoBasisPoints: 200 }),
  { success: true, invoiceNumber: 'SR-2037-041', originalFiled: true },
);
const skontoCall = world.rpcCalls.find((entry) => finalIssueRpcs.has(entry.name));
// Numbered from the Schlussrechnung's own series, read for this draft.
assert.deepEqual(
  world.rpcCalls
    .filter((entry) => entry.name === 'get_invoice_next_number')
    .map((entry) => [entry.args.p_organization_id, entry.args.p_invoice_id]),
  [[ORGANIZATION_A, invoiceId]],
);
assert.equal(skontoCall?.args.p_expected_number, 'SR-2037-041');
// Computed while the Skonto stood: a removal since then is refused under the draft's lock.
assert.equal(skontoCall?.args.p_prepayment_skonto_removed, false);
// And the work's tiers it came from: an order converted since then is refused under the work's lock.
assert.deepEqual(JSON.parse(JSON.stringify(skontoCall?.args.p_skonto_tiers)), SKONTO_TIERS);
assert.deepEqual(JSON.parse(JSON.stringify(skontoCall?.args.p_allowances)), [
  {
    taxRateBasisPoints: 1900,
    percentBasisPoints: 200,
    basisCents: 10800,
    amountCents: 216,
    taxCategory: 'S',
    reasonCode: '95',
    reason: 'Skonto für Anzahlung',
  },
]);
// 108,00 € less 2,16 € is 105,84 € with 20,11 € VAT, less 100,00 € and 19,00 €.
assert.deepEqual(JSON.parse(JSON.stringify(skontoCall?.args.p_totals)), {
  lineNetCents: 584,
  taxCents: 111,
  grossCents: 695,
});

// An Anzahlung of 107,00 € reaches 5 %, which leaves a credit the lines alone would not: the office reads that
// the Skonto, not a missing line, is at fault, and no call takes a number.
draft = finalDraft(10700, 'anzahlungsrechnung');
world.rpcCalls.length = 0;
const credit = await issueInvoice({
  ...issueInput,
  deductedInvoiceIds: [instalmentId],
  expectedSkontoBasisPoints: 500,
});
assert.ok(
  'findings' in credit && credit.findings.some((finding) => finding.label.startsWith('Skonto für Anzahlung')),
  JSON.stringify(credit),
);
assert.ok(!world.rpcCalls.some((entry) => finalIssueRpcs.has(entry.name)));

// Removed by the office: nothing comes off, and the issue confirms none.
draft = finalDraft(10000, 'anzahlungsrechnung', true);
world.rpcCalls.length = 0;
assert.deepEqual(
  await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId], expectedSkontoBasisPoints: 200 }),
  { success: false, error: 'invoice_skonto_moved' },
);
world.rpcCalls.length = 0;
assert.equal(
  (await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId], expectedSkontoBasisPoints: null }))
    .success,
  true,
);
const removedCall = world.rpcCalls.find((entry) => finalIssueRpcs.has(entry.name));
assert.deepEqual([removedCall?.args.p_allowances, removedCall?.args.p_prepayment_skonto_removed], [[], true]);

// Admin and Büro both issue using the charging basis's reached tier when the work has no order.
workSkontoTerms = { orders: [], chargingBasis: { tiers: SKONTO_TIERS } };
draft = finalDraft(10000, 'anzahlungsrechnung');
for (const role of ['admin', 'buero'] satisfies ('admin' | 'buero')[]) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(
    await issueInvoice({ ...issueInput, deductedInvoiceIds: [instalmentId], expectedSkontoBasisPoints: 200 }),
    { success: true, invoiceNumber: 'SR-2037-041', originalFiled: true },
    role + ' issues with the reached charging-basis tier',
  );
  const chargingBasisCall = world.rpcCalls.find(
    (entry) => entry.name === 'issue_final_invoice_with_work_skonto',
  );
  assert.deepEqual(JSON.parse(JSON.stringify(chargingBasisCall?.args.p_skonto_tiers)), SKONTO_TIERS);
  assert.deepEqual(chargingBasisCall?.args.p_allowances, skontoCall?.args.p_allowances);
}

// The draft uses the selected source's tiers, including an order whose accepted revision agreed none.
const tierList = fc.array(fc.integer({ min: 1, max: 10000 }), { maxLength: 5 }).map((rates) =>
  rates.map((skontoBasisPoints, index) => ({
    prepaymentShareBasisPoints: 1000 * (index + 1),
    skontoBasisPoints,
  })),
);
await fc.assert(
  fc.asyncProperty(fc.option(tierList), fc.option(tierList), async (orderTiers, basisTiers) => {
    workSkontoTerms = {
      orders: orderTiers === null ? [] : [{ tiers: orderTiers }],
      chargingBasis: basisTiers === null ? null : { tiers: basisTiers },
    };
    const invoice = await readIssuedInvoice(ORGANIZATION_A, invoiceId);
    assert.deepEqual(invoice?.prepaymentSkonto?.tiers, orderTiers ?? basisTiers ?? []);
  }),
);
workSkontoTerms = { orders: [{ tiers: SKONTO_TIERS }], chargingBasis: null };

// Removing the Skonto names only the caller's organization; another organization's draft is refused by it.
world.rpcCalls.length = 0;
assert.deepEqual(await setPrepaymentSkonto(skontoInput), { success: true });
assert.deepEqual(
  world.rpcCalls.map((entry) => [entry.name, entry.args.p_organization_id, entry.args.p_actor_id]),
  [['set_invoice_prepayment_skonto', ORGANIZATION_A, CALLER_ID]],
);
await assertRefused(
  world,
  [
    [
      'setPrepaymentSkonto foreign',
      () => setPrepaymentSkonto({ ...skontoInput, invoiceId: foreignInvoiceId }),
    ],
  ],
  { success: false, error: 'invoice_not_found' },
  'one-call',
);

// The same press can recover a committed issue without rebuilding its render or its live tiers.
const originalDocumentId = skontoCall?.args.p_original_document_id;
const checkedSnapshot = skontoCall?.args.p_snapshot;
assert.equal(typeof originalDocumentId, 'string');
assert.ok(checkedSnapshot && typeof checkedSnapshot === 'object');
const issuedFinal = {
  ...finalDraft(10000, 'anzahlungsrechnung'),
  status: 'ausgestellt',
  version: 3,
  invoiceNumber: 'SR-2037-041',
  issueDate: '2037-11-20',
  issueSnapshot: { ...checkedSnapshot, originalFiledAtIssue: true },
  original: { documentId: originalDocumentId, filed: true },
  deductions: [
    {
      invoiceId: instalmentId,
      invoiceNumber: 'RE-2037-000',
      issueDate: '2037-11-01',
      kind: 'anzahlungsrechnung',
      taxRateBasisPoints: 1900,
      netCents: 10000,
      taxCents: 1900,
    },
  ],
  allowances: [{ taxRateBasisPoints: 1900, percentBasisPoints: 200, basisCents: 10800, amountCents: 216 }],
};
issuedRead = issuedFinal;
const issueEvent = {
  organization_id: ORGANIZATION_A,
  actor_id: CALLER_ID,
  invoice_id: invoiceId,
  attempt_key: issueInput.attemptKey,
  event_type: 'issued',
  version: 3,
};
world.tables.invoice_events = [issueEvent];
world.rpcCalls.length = 0;
const retry = { ...issueInput, deductedInvoiceIds: [instalmentId], expectedSkontoBasisPoints: 200 };
assert.deepEqual(await issueInvoice(retry), {
  success: true,
  invoiceNumber: 'SR-2037-041',
  originalFiled: true,
});

assert.deepEqual(
  world.rpcCalls.map((entry) => entry.name),
  ['get_invoice_with_billing_positions'],
);
for (const changed of [
  { ...retry, expectedVersion: 1 },
  { ...retry, deductedInvoiceIds: [] },
  { ...retry, expectedSkontoBasisPoints: null },
]) {
  assert.deepEqual(await issueInvoice(changed), { success: false, error: 'attempt_changed' });
}
assert.deepEqual(await issueInvoice({ ...retry, attemptKey: skontoInput.attemptKey }), {
  success: false,
  error: 'invoice_not_draft',
});
world.tables.invoice_events = [{ ...issueEvent, actor_id: foreignInvoiceId }];
assert.deepEqual(await issueInvoice(retry), { success: false, error: 'invoice_not_draft' });

// Two copies of the same press can render different file IDs before either sees the committed issue.
world.tables.invoice_events = [issueEvent];
issuedRead = null;
draft = finalDraft(10000, 'anzahlungsrechnung');
const rpc = world.rpc;
world.rpc = (call) => {
  if (finalIssueRpcs.has(call.name)) issuedRead = issuedFinal;
  return rpc(call);
};
assert.deepEqual(await issueInvoice(retry), {
  success: true,
  invoiceNumber: 'SR-2037-041',
  originalFiled: true,
});

// Filing an original separately does not change the first issue's answer.
issuedRead = {
  ...issuedFinal,
  issueSnapshot: { ...issuedFinal.issueSnapshot, originalFiledAtIssue: false },
};
assert.deepEqual(await issueInvoice(retry), {
  success: true,
  invoiceNumber: 'SR-2037-041',
  originalFiled: false,
});

// Another order can change the live tiers after the first press commits and the retry reads its draft.
issuedRead = null;
world.rpc = (call) => {
  if (call.name === 'get_work_skonto_terms') {
    issuedRead = issuedFinal;
    return { data: { orders: [{ tiers: SKONTO_TIERS }, { tiers: [] }], chargingBasis: null }, error: null };
  }
  return rpc(call);
};
assert.deepEqual(await issueInvoice(retry), {
  success: true,
  invoiceNumber: 'SR-2037-041',
  originalFiled: true,
});
