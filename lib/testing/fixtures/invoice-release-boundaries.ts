// The real release actions over the action world: a field worker reaches
// nothing; Büro neither returns an invoice nor changes the setting; another
// organization's invoice is refused by the one read; a draft the EN 16931
// rules refuse is never submitted and the office reads what to fix; a checked
// draft is submitted under the caller's own organization and actor; and the
// database's refusals reach the office as their codes.
// supabase/tests/invoice_release.sql proves the functions.
import assert from 'node:assert/strict';
import { mock, setSystemTime, spyOn } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { EMPTY_COMPANY_PROFILE_DETAILS } from '@/lib/company-profile/profile';
import { companyProfileRow } from './company-profile-rows';
import { assertRefused } from './operations-boundary-refusals';

const invoiceId = '98200000-0000-4000-8000-000000000001';
const foreignInvoiceId = '98200000-0000-4000-8000-000000000009';
const attemptKey = '99200000-0000-4000-8000-000000000001';
const clientId = '97200000-0000-4000-8000-000000000001';

// No submit, and no refused issue or cancel, stores an object.
const stored: string[] = [];
const realStorage = await import('@/lib/storage/r2');
mock.module('@/lib/storage/r2', () => ({
  ...realStorage,
  putStorageObject: async ({ path }: { path: string }) => {
    stored.push(path);
    return { created: true };
  },
}));

const today = '2037-11-20';
setSystemTime(new Date(`${today}T10:00:00.000Z`));

// The invoice number and Rechnungsdatum of every XML the EN 16931 check read, in order.
const checkedNumbers: string[] = [];
const checker = await import('@/lib/invoicing/check-en16931');
const { checkEn16931 } = checker;
mock.module('@/lib/invoicing/check-en16931', () => ({
  ...checker,
  checkEn16931: (xml: string) => {
    const number = /<rsm:ExchangedDocument>\s*<ram:ID>([^<]*)<\/ram:ID>/.exec(xml)?.[1] ?? '';
    checkedNumbers.push(number);
    return checkEn16931(xml);
  },
}));

const world = installActionWorld({
  // Without a USt-IdNr. the rules refuse the invoice.
  company_document_profiles: [
    companyProfileRow(ORGANIZATION_A, 'Haustechnik Sonnenberg GmbH', 'DE00 1111 1111 1111 1111 11'),
  ],
});
const { returnInvoiceToDraft, setInvoiceReleaseRequired, submitInvoiceForRelease } = await import(
  '@/lib/invoices/release-actions'
);
const { issueInvoice } = await import('@/lib/invoices/issue-actions');
const { cancelInvoice } = await import('@/lib/invoices/cancel-actions');

const draft = {
  id: invoiceId,
  invoiceNumber: null,
  status: 'entwurf',
  version: 2,
  serviceStart: '2037-11-02',
  serviceEnd: '2037-11-02',
  paymentDueDays: 14,
  discountDays: null,
  discountBasisPoints: null,
  orderReference: '',
  buyerReference: '',
  openingText: '',
  closingText: '',
  lineNetCents: 10800,
  taxCents: 2052,
  grossCents: 12852,
  issueDate: null,
  issueSnapshot: null,
  original: null,
  cancels: null,
  cancellationReason: null,
  chain: [{ id: invoiceId, invoiceNumber: null, status: 'entwurf', kind: 'rechnung', issueDate: null }],
  client: { id: clientId, name: 'Hausverwaltung Lindenhof GmbH' },
  recipient: { id: clientId, name: 'Hausverwaltung Lindenhof GmbH', address: 'Hofweg 1, 10117 Berlin' },
  work: null,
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
  kind: 'rechnung',
  instalments: [],
  instalmentCount: 0,
  deductions: [],
  nonDeductible: [],
  nonDeductibleCount: 0,
  deductibleCount: 0,
  deductible: [],
  prepaymentSkontoRemoved: false,
  allowances: [],
};
const settings = {
  version: 1,
  numberPrefix: 'RE-',
  numberWithYear: true,
  numberMinDigits: 3,
  nextNumber: 7,
  numberYear: 2037,
  nextInvoiceNumber: 'RE-2037-007',
  numbersFixed: true,
  paymentDueDays: 14,
  discountDays: null,
  discountBasisPoints: null,
  releaseRequired: true,
};
const submitInput = { invoiceId, expectedVersion: 2, attemptKey };
const returnInput = { ...submitInput, note: 'Bitte prüfen' };

// A field worker reaches nothing.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['submitInvoiceForRelease', () => submitInvoiceForRelease(submitInput)],
    ['returnInvoiceToDraft', () => returnInvoiceToDraft(returnInput)],
    [
      'setInvoiceReleaseRequired',
      () => setInvoiceReleaseRequired({ organizationId: ORGANIZATION_A, releaseRequired: true }),
    ],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Büro neither returns an invoice nor changes the setting.
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    ['returnInvoiceToDraft as Büro', () => returnInvoiceToDraft(returnInput)],
    [
      'setInvoiceReleaseRequired as Büro',
      () => setInvoiceReleaseRequired({ organizationId: ORGANIZATION_A, releaseRequired: false }),
    ],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Another organization's invoice reads as none: the one read, no write.
world.rpc = ({ name, args }) => {
  if (name === 'get_invoice_next_number' && args.p_organization_id === ORGANIZATION_A) {
    return { data: settings, error: null };
  }
  return name === 'get_invoice_with_billing_positions' &&
    args.p_invoice_id === invoiceId &&
    args.p_organization_id === ORGANIZATION_A
    ? { data: draft, error: null }
    : { data: null, error: null };
};
await assertRefused(
  world,
  [
    [
      'submitInvoiceForRelease foreign invoice',
      () => submitInvoiceForRelease({ ...submitInput, invoiceId: foreignInvoiceId }),
    ],
  ],
  { success: false, error: 'invoice_not_found' },
  'one-call',
);

// An unavailable rule report keeps submission retryable and writes no state or PDF.
const { default: SaxonJS } = await import('saxon-js');
const missingReport = spyOn(SaxonJS, 'transform').mockResolvedValue({ principalResult: null });
try {
  world.rpcCalls.length = 0;
  assert.deepEqual(await submitInvoiceForRelease(submitInput), {
    success: false,
    error: 'invoice_check_unavailable',
  });
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['get_invoice_with_billing_positions', 'get_invoice_next_number'],
  );
  assert.deepEqual(stored, []);
} finally {
  missingReport.mockRestore();
  checkedNumbers.length = 0;
}
world.rpcCalls.length = 0;
// A draft the rules refuse is not submitted, and the office reads what to fix.
const refused = await submitInvoiceForRelease(submitInput);
assert.ok(!refused.success && 'findings' in refused && refused.findings.length > 0, JSON.stringify(refused));
assert.deepEqual(
  world.rpcCalls.map((call) => call.name),
  ['get_invoice_with_billing_positions', 'get_invoice_next_number'],
  'a refused draft reached the submit',
);
// The rules read the draft under the number it would take now.
assert.deepEqual(checkedNumbers, ['RE-2037-007']);

// With a USt-IdNr. the checked draft is submitted under the caller's organization and actor.
world.tables.company_document_profiles = [
  companyProfileRow(ORGANIZATION_A, 'Haustechnik Sonnenberg GmbH', 'DE00 1111 1111 1111 1111 11', {
    vatId: 'DE123456789',
  }),
];
const answers = world.rpc;
world.rpc = (call) => (call.name === 'submit_invoice' ? { data: 3, error: null } : answers(call));
world.rpcCalls.length = 0;
assert.deepEqual(await submitInvoiceForRelease(submitInput), { success: true, version: 3 });
assert.deepEqual(stored, [], 'a submit stored an object');
const submitted = world.rpcCalls.find((call) => call.name === 'submit_invoice');
assert.deepEqual(submitted?.args, {
  p_actor_id: CALLER_ID,
  p_organization_id: ORGANIZATION_A,
  p_invoice_id: invoiceId,
  p_expected_version: 2,
  p_attempt_key: attemptKey,
});

// A retry after a lost answer, the invoice issued meanwhile, reaches the function, which answers the first
// submit, without a check that could now refuse it.
world.rpc = (call) => {
  if (call.name === 'get_invoice_with_billing_positions') {
    return { data: { ...draft, status: 'ausgestellt', version: 4 }, error: null };
  }
  return call.name === 'submit_invoice' ? { data: 3, error: null } : answers(call);
};
world.rpcCalls.length = 0;
checkedNumbers.length = 0;
assert.deepEqual(await submitInvoiceForRelease(submitInput), { success: true, version: 3 });
assert.deepEqual(
  [world.rpcCalls.map((call) => call.name), checkedNumbers],
  [['get_invoice_with_billing_positions', 'submit_invoice'], []],
);

// The database refuses a submit while the setting is off; the office reads that code.
world.rpc = (call) =>
  call.name === 'submit_invoice'
    ? { data: null, error: { code: 'P0001', message: 'invoice_release_off' } }
    : answers(call);
assert.deepEqual(await submitInvoiceForRelease(submitInput), {
  success: false,
  error: 'invoice_release_off',
});

// While only the Admin issues, Büro's issue and cancel are refused before an original is checked or stored.
const issued = {
  ...draft,
  status: 'ausgestellt',
  version: 3,
  invoiceNumber: 'RE-2037-006',
  issueDate: '2037-11-19',
  issueSnapshot: {
    organizationName: 'Haustechnik Sonnenberg',
    profile: { ...EMPTY_COMPANY_PROFILE_DETAILS, companyName: 'Haustechnik Sonnenberg GmbH' },
    files: { logo: null, stationery_first: null, stationery_following: null },
    buyer: {
      name: 'Hausverwaltung Lindenhof GmbH',
      address: { lines: ['Hofweg 1'], postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
    },
  },
  original: { documentId: '96200000-0000-4000-8000-000000000001', filed: true },
  chain: [
    {
      id: invoiceId,
      invoiceNumber: 'RE-2037-006',
      status: 'ausgestellt',
      kind: 'rechnung',
      issueDate: '2037-11-19',
    },
  ],
};
for (const [label, invoice, call] of [
  ['issueInvoice', draft, () => issueInvoice(submitInput)],
  [
    'cancelInvoice',
    issued,
    () => cancelInvoice({ invoiceId, attemptKey, reason: 'Falscher Betrag', correct: false }),
  ],
] as const) {
  world.rpc = ({ name }) => {
    if (name === 'get_invoice_next_number') return { data: settings, error: null };
    return name === 'get_invoice_with_billing_positions'
      ? { data: invoice, error: null }
      : { data: null, error: null };
  };
  world.rpcCalls.length = 0;
  checkedNumbers.length = 0;
  stored.length = 0;
  assert.deepEqual(await call(), { success: false, error: 'invoice_release_required' }, label);
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['get_invoice_with_billing_positions', 'get_invoice_next_number'],
    `${label} as Büro reached more than its reads`,
  );
  assert.deepEqual([checkedNumbers, stored], [[], []], `${label} as Büro checked or stored an original`);
}

// A settings change for an organization the caller switched away from changes nothing there.
signInAs(world, 'admin');
await assertRefused(
  world,
  [
    [
      'setInvoiceReleaseRequired after an organization switch',
      () => setInvoiceReleaseRequired({ organizationId: ORGANIZATION_B, releaseRequired: true }),
    ],
  ],
  { success: false, error: 'organization_changed' },
  'none',
);

// The Admin returns and changes the setting as itself, in its own organization.
world.rpc = (call) => ({ data: call.name === 'return_invoice' ? 3 : 1, error: null });
world.rpcCalls.length = 0;
assert.deepEqual(await returnInvoiceToDraft(returnInput), { success: true, version: 3 });
assert.deepEqual(
  await setInvoiceReleaseRequired({ organizationId: ORGANIZATION_A, releaseRequired: false }),
  { success: true, returned: 1 },
);
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_actor_id]),
  [
    ['return_invoice', ORGANIZATION_A, CALLER_ID],
    ['set_invoice_release_required', ORGANIZATION_A, CALLER_ID],
  ],
);
assert.equal(world.rpcCalls[0]?.args.p_note, 'Bitte prüfen');

// A repeated return with another note reaches the function with it, and the Admin reads the refusal.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'attempt_changed' } });
world.rpcCalls.length = 0;
assert.deepEqual(await returnInvoiceToDraft({ ...returnInput, note: 'Menge prüfen' }), {
  success: false,
  error: 'attempt_changed',
});
assert.equal(world.rpcCalls[0]?.args.p_note, 'Menge prüfen');
