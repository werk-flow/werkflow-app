// The real batch release over the action world: a field worker and Büro
// reach nothing; a press that is not the batch the list shows now (a draft
// left out, an older version, another organization's invoice) issues
// nothing; a pressed batch issues each unremarkable draft through the single
// release, oldest submission first, keeps one the rules refuse submitted and
// still issues the others; an unusual draft is never issued; and a press
// repeated after a lost answer replays the first issue under its key
// instead of checking again. supabase/tests/invoice_release_queue.sql proves
// the list's function, invoice_release.sql the issue under release.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { EMPTY_COMPANY_PROFILE_DETAILS } from '@/lib/company-profile/profile';
import { companyProfileRow } from './company-profile-rows';
import type { BatchReleaseInput } from '@/lib/invoices/batch-release';
import { assertRefused } from './operations-boundary-refusals';

const ids = {
  ready: '98300000-0000-4000-8000-000000000001',
  undated: '98300000-0000-4000-8000-000000000002',
  credit: '98300000-0000-4000-8000-000000000003',
  foreign: '98300000-0000-4000-8000-000000000009',
};
const keys = {
  ready: '99300000-0000-4000-8000-000000000001',
  undated: '99300000-0000-4000-8000-000000000002',
};
const clientId = '97300000-0000-4000-8000-000000000001';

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

// The invoice number of every XML the EN 16931 check read, in order.
const checkedNumbers: string[] = [];
const { checkEn16931 } = await import('@/lib/invoicing/check-en16931');
mock.module('@/lib/invoicing/check-en16931', () => ({
  checkEn16931: (xml: string) => {
    checkedNumbers.push(/<rsm:ExchangedDocument>\s*<ram:ID>([^<]*)<\/ram:ID>/.exec(xml)?.[1] ?? '');
    return checkEn16931(xml);
  },
}));

const world = installActionWorld({
  company_document_profiles: [
    companyProfileRow(ORGANIZATION_A, 'Haustechnik Sonnenberg GmbH', 'DE00 1111 1111 1111 1111 11', {
      vatId: 'DE123456789',
    }),
  ],
});
const { releaseUnremarkableInvoices } = await import('@/lib/invoices/batch-release-actions');

function line(quantity: string, netCents: number) {
  return {
    name: 'Monteurstunde',
    description: '',
    quantity,
    unit: 'hour',
    unitPriceCents: 7200,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    netCents,
  };
}

function waitingDraft(id: string, change: Record<string, unknown> = {}) {
  return {
    id,
    invoiceNumber: null,
    status: 'entwurf',
    version: 3,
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
    chain: [{ id, invoiceNumber: null, status: 'entwurf', kind: 'rechnung', issueDate: null }],
    client: { id: clientId, name: 'Hausverwaltung Lindenhof GmbH' },
    recipient: { id: clientId, name: 'Hausverwaltung Lindenhof GmbH', address: 'Hofweg 1, 10117 Berlin' },
    work: null,
    lines: [line('1.500', 10800)],
    lineSources: [null],
    kind: 'rechnung',
    instalments: [],
    instalmentCount: 0,
    deductions: [],
    nonDeductible: [],
    nonDeductibleCount: 0,
    deductibleCount: 0,
    deductible: [],
    ...change,
  };
}

const invoices: Record<string, Record<string, unknown>> = {
  ready: waitingDraft(ids.ready),
  // Unremarkable, but without its Leistungsdatum the issue's check refuses it.
  undated: waitingDraft(ids.undated, { serviceStart: null, serviceEnd: null }),
  credit: waitingDraft(ids.credit, {
    lines: [line('2', 14400), line('-0.500', -3600)],
    lineSources: [null, null],
  }),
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
const issuedAnswer = (originalDocumentId: unknown) => ({
  data: { invoiceNumber: 'RE-2037-007', issueDate: today, version: 4, originalDocumentId },
  error: null,
});

/** Organization A's waiting drafts, oldest submission first: the undated one, the ready one, the credit. */
function answerWaiting(waiting: Array<keyof typeof ids>) {
  world.rpc = ({ name, args }) => {
    if (args.p_organization_id !== ORGANIZATION_A)
      return { data: name === 'list_submitted_invoices' ? [] : null, error: null };
    if (name === 'get_invoice_settings') return { data: settings, error: null };
    if (name === 'list_submitted_invoices') {
      return {
        data: waiting.map((name, index) => ({
          id: ids[name],
          version: 3,
          submitted_at: `2037-11-19T0${index + 7}:00:00+00:00`,
          submitted_by_name: 'Max Mustermann',
        })),
        error: null,
      };
    }
    if (name === 'get_invoice_with_line_sources') {
      const entry = Object.entries(ids).find(([, id]) => id === args.p_invoice_id)?.[0];
      return { data: entry ? (invoices[entry] ?? null) : null, error: null };
    }
    if (name === 'issue_invoice') return issuedAnswer(args.p_original_document_id ?? null);
    return { data: null, error: null };
  };
}

const pressed = (name: 'ready' | 'undated', version = 3) => ({
  invoiceId: ids[name],
  expectedVersion: version,
  attemptKey: keys[name],
  deductedInvoiceIds: [],
});
const batch = { invoices: [pressed('ready'), pressed('undated')] };
const issueCalls = () => world.rpcCalls.filter((call) => call.name === 'issue_invoice');

// A field worker and Büro reach nothing.
answerWaiting(['undated', 'ready', 'credit']);
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    [[`releaseUnremarkableInvoices as ${role}`, () => releaseUnremarkableInvoices(batch)]],
    { success: false, error: 'not_authorized' },
    'none',
  );
}

signInAs(world, 'admin');
// Not the batch the list shows: one left out, one at an older version, another organization's invoice.
const changedPresses: Array<[string, BatchReleaseInput]> = [
  ['a draft left out', { invoices: [pressed('ready')] }],
  ['an older version', { invoices: [pressed('ready'), pressed('undated', 2)] }],
  [
    'another organization’s invoice',
    {
      invoices: [
        ...batch.invoices,
        { ...pressed('ready'), invoiceId: ids.foreign, attemptKey: '99300000-0000-4000-8000-000000000009' },
      ],
    },
  ],
];
for (const [label, input] of changedPresses) {
  world.rpcCalls.length = 0;
  assert.deepEqual(
    await releaseUnremarkableInvoices(input),
    { success: false, error: 'release_set_changed' },
    label,
  );
  assert.deepEqual(issueCalls(), [], `${label} issued`);
}
assert.deepEqual(stored, [], 'a refused press stored an original');

// The Admin active in another organization releases nothing of this one.
signInAs(world, 'admin', ORGANIZATION_B);
world.rpcCalls.length = 0;
assert.deepEqual(await releaseUnremarkableInvoices(batch), { success: false, error: 'release_set_changed' });
assert.deepEqual(issueCalls(), []);

// The batch: the undated draft is refused by the check and waits on, the ready one still issues, and
// the credit, which stands out, is never read for an issue.
signInAs(world, 'admin');
world.rpcCalls.length = 0;
const released = await releaseUnremarkableInvoices(batch);
assert.ok(released.success, JSON.stringify(released));
assert.deepEqual(released.released, [{ invoiceId: ids.ready, invoiceNumber: 'RE-2037-007' }]);
assert.deepEqual(
  released.failed.map((failure) => [failure.invoiceId, failure.error, failure.findings.length > 0]),
  [[ids.undated, 'invoice_check_failed', true]],
);
assert.deepEqual(
  issueCalls().map((call) => [
    call.args.p_invoice_id,
    call.args.p_attempt_key,
    call.args.p_organization_id,
    call.args.p_actor_id,
  ]),
  [[ids.ready, keys.ready, ORGANIZATION_A, CALLER_ID]],
);
assert.deepEqual(checkedNumbers, ['RE-2037-007'], 'only the ready draft was checked');
assert.equal(stored.length, 1, 'the ready draft stored one original');

// The answer was lost; the ready draft is issued now, the undated one still waits. The repeated press
// replays the first issue under its key, without a new check or original, and refuses the undated one again.
invoices.ready = waitingDraft(ids.ready, {
  status: 'ausgestellt',
  version: 4,
  invoiceNumber: 'RE-2037-007',
  issueDate: today,
  issueSnapshot: {
    organizationName: 'Haustechnik Sonnenberg',
    profile: { ...EMPTY_COMPANY_PROFILE_DETAILS, companyName: 'Haustechnik Sonnenberg GmbH' },
    files: { logo: null, stationery_first: null, stationery_following: null },
    buyer: {
      name: 'Hausverwaltung Lindenhof GmbH',
      address: { lines: ['Hofweg 1'], postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
    },
  },
  original: { documentId: '96300000-0000-4000-8000-000000000001', filed: true },
  chain: [
    {
      id: ids.ready,
      invoiceNumber: 'RE-2037-007',
      status: 'ausgestellt',
      kind: 'rechnung',
      issueDate: today,
    },
  ],
});
answerWaiting(['undated', 'credit']);
world.rpcCalls.length = 0;
checkedNumbers.length = 0;
stored.length = 0;
const repeated = await releaseUnremarkableInvoices(batch);
assert.ok(repeated.success, JSON.stringify(repeated));
assert.deepEqual(repeated.released, [{ invoiceId: ids.ready, invoiceNumber: 'RE-2037-007' }]);
assert.deepEqual(
  issueCalls().map((call) => [call.args.p_invoice_id, call.args.p_attempt_key, call.args.p_expected_number]),
  [[ids.ready, keys.ready, 'RE-2037-007']],
);
assert.deepEqual([checkedNumbers, stored], [[], []], 'the repeated press checked or stored again');
