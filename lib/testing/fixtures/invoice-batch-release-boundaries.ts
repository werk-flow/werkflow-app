// The real batch release over the action world: a field worker and Büro
// reach nothing; a press naming a draft nobody submitted, or one that changed
// since the Admin saw it (an older version, one that stands out, a Schlussrechnung whose deductions
// moved, one issued under another key, another organization's invoice)
// issues nothing; a draft that stands out by its turn, or cannot be read
// again, stays submitted while the next one issues; a pressed batch issues each draft through the
// single release, oldest submission first, keeps one the rules refuse
// submitted and still issues the others, and leaves a draft submitted since
// alone; a press repeated after a lost answer replays the first issue
// under its key instead of checking again; and an issue whose answer was
// lost is looked up by its key and reported issued. supabase/tests/invoice_release_queue.sql proves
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
import type { BatchReleaseInput, BatchReleaseOutcome } from '@/lib/invoices/batch-release';
import { assertRefused } from './operations-boundary-refusals';

const ids = {
  ready: '98300000-0000-4000-8000-000000000001',
  undated: '98300000-0000-4000-8000-000000000002',
  credit: '98300000-0000-4000-8000-000000000003',
  late: '98300000-0000-4000-8000-000000000004',
  final: '98300000-0000-4000-8000-000000000005',
  // A draft at its current version that nobody submitted.
  plain: '98300000-0000-4000-8000-000000000007',
  foreign: '98300000-0000-4000-8000-000000000009',
};
const keys = {
  ready: '99300000-0000-4000-8000-000000000001',
  undated: '99300000-0000-4000-8000-000000000002',
  credit: '99300000-0000-4000-8000-000000000003',
  late: '99300000-0000-4000-8000-000000000004',
  plain: '99300000-0000-4000-8000-000000000007',
  final: '99300000-0000-4000-8000-000000000005',
  foreign: '99300000-0000-4000-8000-000000000009',
};
const clientId = '97300000-0000-4000-8000-000000000001';

const stored: string[] = [];
const discarded: string[] = [];
const realStorage = await import('@/lib/storage/r2');
mock.module('@/lib/storage/r2', () => ({
  ...realStorage,
  discardStorageObjects: async ({ paths }: { paths: string[] }) => {
    discarded.push(...paths);
  },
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
    prepaymentSkontoRemoved: false,
    allowances: [],
    ...change,
  };
}

const invoices: Record<string, Record<string, unknown>> = {
  ready: waitingDraft(ids.ready),
  // Unremarkable, but without its Leistungsdatum the issue's check refuses it.
  undated: waitingDraft(ids.undated, { serviceStart: null, serviceEnd: null }),
  late: waitingDraft(ids.late),
  plain: waitingDraft(ids.plain),
  // A Schlussrechnung that deducts one Abschlagsrechnung now: 10 h of work less 100,00 € net.
  final: waitingDraft(ids.final, {
    kind: 'schlussrechnung',
    lines: [line('10', 72000)],
    deductibleCount: 1,
    deductible: [
      {
        invoiceId: '98300000-0000-4000-8000-000000000006',
        invoiceNumber: 'RE-2037-003',
        issueDate: '2037-10-01',
        kind: 'abschlagsrechnung',
        taxCents: 1900,
        rates: [{ taxRateBasisPoints: 1900, netCents: 10000 }],
      },
    ],
  }),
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

/** The draft `id` as issued under RE-2037-007 with its original filed. */
function issuedAs(id: string) {
  return waitingDraft(id, {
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
    chain: [{ id, invoiceNumber: 'RE-2037-007', status: 'ausgestellt', kind: 'rechnung', issueDate: today }],
  });
}

/** How many more reads of the ready draft answer it as it was, and what the reads after them answer. */
let readyStaysPlainFor = Number.POSITIVE_INFINITY;
let readyThen: 'another recipient' | 'a failed read' = 'another recipient';

/** Organization A's waiting drafts in submission order, and the invoices the caller issued under which key. */
function answerWaiting(
  waiting: Array<keyof typeof ids>,
  issuedUnder: Array<[string, string]> = [],
  loseAnswerOf: keyof typeof keys | null = null,
  commitVisible = true,
) {
  world.rpc = ({ name, args }) => {
    if (name === 'get_invoice_release') {
      const submitted =
        args.p_organization_id === ORGANIZATION_A &&
        typeof args.p_invoice_id === 'string' &&
        args.p_invoice_id !== ids.plain &&
        Object.values(ids).includes(args.p_invoice_id);
      return {
        data: {
          required: args.p_organization_id === ORGANIZATION_A,
          waitingCount: waiting.length,
          submission: submitted ? { at: '2037-11-19T07:00:00+00:00', byName: 'Max Mustermann' } : null,
          returned: null,
        },
        error: null,
      };
    }
    if (args.p_organization_id !== ORGANIZATION_A) {
      const listed = name === 'list_submitted_invoices' || name === 'list_invoice_issue_attempts';
      return { data: listed ? [] : null, error: null };
    }
    if (name === 'get_invoice_next_number') return { data: settings, error: null };
    if (name === 'list_submitted_invoices') {
      return {
        data: waiting.map((name, index) => ({
          id: ids[name],
          version: 3,
          submitted_at: `2037-11-19T0${index + 6}:00:00+00:00`,
          submitted_by_name: 'Max Mustermann',
        })),
        error: null,
      };
    }
    if (name === 'list_invoice_issue_attempts') {
      const keys = new Set(Array.isArray(args.p_attempt_keys) ? args.p_attempt_keys : []);
      return {
        data: issuedUnder
          .filter(([, key]) => keys.has(key))
          .map(([invoice_id, attempt_key]) => ({ invoice_id, attempt_key })),
        error: null,
      };
    }
    if (name === 'get_invoice_with_billing_positions') {
      const entry = Object.entries(ids).find(([, id]) => id === args.p_invoice_id)?.[0];
      if (entry === 'ready' && (readyStaysPlainFor -= 1) < 0) {
        return readyThen === 'a failed read'
          ? { data: null, error: { message: 'connection failure' } }
          : { data: { ...invoices.ready, recipient: otherRecipient }, error: null };
      }
      return { data: entry ? (invoices[entry] ?? null) : null, error: null };
    }
    if (name === 'issue_invoice' && loseAnswerOf && args.p_invoice_id === ids[loseAnswerOf]) {
      // The issue commits, and its answer never arrives.
      if (commitVisible) {
        issuedUnder.push([ids[loseAnswerOf], keys[loseAnswerOf]]);
        invoices[loseAnswerOf] = issuedAs(ids[loseAnswerOf]);
      }
      return { data: null, error: { message: 'fetch failed' } };
    }
    if (name === 'issue_invoice') return issuedAnswer(args.p_original_document_id ?? null);
    return { data: null, error: null };
  };
}

const otherRecipient = { id: ids.foreign, name: 'Erika Musterfrau', address: 'Ringstraße 2, 10115 Berlin' };
const pressed = (name: keyof typeof keys, version = 3, deductedInvoiceIds: string[] = []) => ({
  invoiceId: ids[name],
  expectedVersion: version,
  attemptKey: keys[name],
  deductedInvoiceIds,
});
const batch = { invoices: [pressed('ready'), pressed('undated')] };
const issueCalls = () => world.rpcCalls.filter((call) => call.name === 'issue_invoice');

async function assertChanged(label: string, input: BatchReleaseInput): Promise<void> {
  world.rpcCalls.length = 0;
  assert.deepEqual(
    await releaseUnremarkableInvoices(input),
    { success: false, error: 'release_set_changed' },
    label,
  );
  assert.deepEqual(
    world.rpcCalls.filter(({ name }) => name.startsWith('issue_')),
    [],
    `${label} issued`,
  );
}

// A field worker and Büro reach nothing.
answerWaiting(['undated', 'ready', 'credit', 'late']);
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    [[`releaseUnremarkableInvoices as ${role}`, () => releaseUnremarkableInvoices(batch)]],
    { success: false, error: 'not_authorized' },
    'none',
  );
}

// A draft the Admin saw changed: an older version, one that stands out, another organization's invoice.
signInAs(world, 'admin');
await assertChanged('an older version', { invoices: [pressed('ready'), pressed('undated', 2)] });
await assertChanged('a draft that stands out', { invoices: [pressed('ready'), pressed('credit')] });
await assertChanged('a draft nobody submitted', { invoices: [pressed('ready'), pressed('plain')] });
// The Schlussrechnung deducts an Abschlagsrechnung issued after the Admin saw it deduct none.
await assertChanged('a Schlussrechnung whose deductions moved', {
  invoices: [pressed('ready'), pressed('final')],
});
await assertChanged('another organization’s invoice', {
  invoices: [...batch.invoices, { ...pressed('ready'), invoiceId: ids.foreign, attemptKey: keys.foreign }],
});
signInAs(world, 'admin', ORGANIZATION_B);
await assertChanged('the Admin active in another organization', batch);
assert.deepEqual(stored, [], 'a refused press stored an original');

// The ready draft gets another Rechnungsempfänger after the list's read: it stays submitted, nothing is checked.
signInAs(world, 'admin');
readyStaysPlainFor = 1;
world.rpcCalls.length = 0;
assert.deepEqual(await releaseUnremarkableInvoices({ invoices: [pressed('ready')] }), {
  success: true,
  released: [],
  failed: [{ invoiceId: ids.ready, error: 'invoice_unusual', findings: [] }],
});
assert.deepEqual([issueCalls(), checkedNumbers, stored], [[], [], []]);

// The ready draft cannot be read again before its issue: it alone stays submitted, the next one issues.
readyStaysPlainFor = 1;
readyThen = 'a failed read';
world.rpcCalls.length = 0;
const unread = await releaseUnremarkableInvoices({ invoices: [pressed('ready'), pressed('late')] });
assert.ok(unread.success, JSON.stringify(unread));
assert.deepEqual(
  [unread.failed, issueCalls().map((call) => call.args.p_invoice_id)],
  [[{ invoiceId: ids.ready, error: 'load_failed', findings: [] }], [ids.late]],
);
readyStaysPlainFor = Number.POSITIVE_INFINITY;
checkedNumbers.length = 0;
stored.length = 0;

// The batch: the undated draft is refused by the check and waits on, the ready one still issues, and
// neither the credit, which stands out, nor the draft submitted after the list showed is issued.
world.rpcCalls.length = 0;
const released = await releaseUnremarkableInvoices(batch);
assert.ok(released.success, JSON.stringify(released));
assert.deepEqual(released.released, [
  { invoiceId: ids.ready, invoiceNumber: 'RE-2037-007', originalFiled: true },
]);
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

// The answer was lost; the ready draft is issued now under the press's key, the undated one still waits.
// The repeated press replays the first issue under its key, without a new check or original, and
// refuses the undated one again.
invoices.ready = issuedAs(ids.ready);
answerWaiting(['undated', 'credit', 'late'], [[ids.ready, keys.ready]]);
world.rpcCalls.length = 0;
checkedNumbers.length = 0;
stored.length = 0;
const repeated = await releaseUnremarkableInvoices(batch);
assert.ok(repeated.success, JSON.stringify(repeated));
assert.deepEqual(
  [
    repeated.released.map((entry) => [entry.invoiceId, entry.invoiceNumber]),
    repeated.failed.map((entry) => entry.invoiceId),
  ],
  [[[ids.ready, 'RE-2037-007']], [ids.undated]],
);
assert.deepEqual(
  issueCalls().map((call) => [call.args.p_invoice_id, call.args.p_attempt_key, call.args.p_expected_number]),
  [[ids.ready, keys.ready, 'RE-2037-007']],
);
assert.deepEqual([checkedNumbers, stored], [[], []], 'the repeated press checked or stored again');

// A replay still reports its unfiled original when a change refuses every fresh draft in the press.
invoices.ready = { ...issuedAs(ids.ready), original: null };
invoices.undated = waitingDraft(ids.undated, { version: 4 });
answerWaiting(['late'], [[ids.ready, keys.ready]]);
world.rpcCalls.length = 0;
assert.deepEqual(
  await releaseUnremarkableInvoices({ invoices: [...batch.invoices, pressed('late')] }),
  {
    success: true,
    released: [{ invoiceId: ids.ready, invoiceNumber: 'RE-2037-007', originalFiled: false }],
    failed: [
      { invoiceId: ids.undated, error: 'release_set_changed', findings: [] },
      { invoiceId: ids.late, error: 'release_set_changed', findings: [] },
    ],
  },
  'a stale retry retains the issued invoice and refuses all fresh drafts',
);
assert.deepEqual([issueCalls(), checkedNumbers, stored], [[], [], []]);

// Issued meanwhile by another Admin's press, under another key: the stale press issues nothing.
answerWaiting(['undated', 'credit', 'late']);
await assertChanged('a draft another Admin released', batch);

// The late draft's answer is lost while its issue still commits: the lookup finds nothing yet, so the press
// reports it unclear, not as not issued.
answerWaiting(['undated', 'credit', 'late'], [], 'late', false);
assert.deepEqual(await releaseUnremarkableInvoices({ invoices: [pressed('late')] }), {
  success: true,
  released: [],
  failed: [{ invoiceId: ids.late, error: 'issue_unconfirmed', findings: [] }],
});

// The late draft's issue commits but its answer is lost: the press looks it up by its key and reports it issued.
answerWaiting(['undated', 'credit', 'late'], [], 'late');
const lost = await releaseUnremarkableInvoices({ invoices: [pressed('late')] });
assert.deepEqual(lost, {
  success: true,
  released: [{ invoiceId: ids.late, invoiceNumber: 'RE-2037-007', originalFiled: true }],
  failed: [],
});

// An Abschlag to another recipient commits after the batch's reads. The
// database names it in the refusal and the next draft still issues.
invoices.final = waitingDraft(ids.final, {
  kind: 'schlussrechnung',
  work: { kind: 'job', id: '95200000-0000-4000-8000-000000000001', number: 'K-50', title: 'Heizung Neubau' },
});
invoices.ready = waitingDraft(ids.ready);
answerWaiting(['final', 'ready']);
const answerWithoutConflict = world.rpc;
world.rpc = (call) =>
  call.name === 'issue_final_invoice_with_work_skonto'
    ? {
        data: null,
        error: { code: 'P0001', message: 'invoice_other_recipient_instalment', details: 'AB-2037-012' },
      }
    : answerWithoutConflict(call);
stored.length = 0;
const blocked = await releaseUnremarkableInvoices({ invoices: [pressed('final'), pressed('ready')] });
const expectedBlocked: BatchReleaseOutcome & { success: true } = {
  success: true,
  released: [{ invoiceId: ids.ready, invoiceNumber: 'RE-2037-007', originalFiled: true }],
  failed: [
    {
      invoiceId: ids.final,
      error: 'invoice_other_recipient_instalment',
      blockingInstalmentNumber: 'AB-2037-012',
      findings: [],
    },
  ],
};
assert.deepEqual(blocked, expectedBlocked);
assert.equal(stored.length, 2, 'both drafts rendered under the numbers they expected');
assert.deepEqual(discarded, [stored[0]], 'only the refused Schlussrechnung discarded its original');

// An Abschlag beyond the display cap still keeps its reason when it arrives before the per-draft read.
// The first batch read still rejects a changed confirmation as a whole.
const earlierPrepayments = Array.from({ length: 101 }, (_, index) => ({
  kind: 'anzahlungsrechnung',
  invoiceNumber: `AZ-2037-${index + 1}`,
  recipientName: 'Erika Musterfrau',
}));
for (const { conflictRead, blocker } of [
  { conflictRead: 1, blocker: 'AB-2037-012' },
  { conflictRead: 2, blocker: 'AB-2037-012' },
  { conflictRead: 2, blocker: null },
]) {
  answerWaiting(['final', 'ready']);
  const answerWaitingDraft = world.rpc;
  let finalReads = 0;
  world.rpc = (call) => {
    if (
      call.name === 'get_invoice_with_billing_positions' &&
      call.args.p_invoice_id === ids.final &&
      ++finalReads >= conflictRead
    ) {
      return {
        data: {
          ...invoices.final,
          nonDeductibleCount: earlierPrepayments.length + (blocker ? 1 : 0),
          nonDeductible: earlierPrepayments.slice(0, 100),
          blockingInstalmentNumber: blocker,
        },
        error: null,
      };
    }
    return answerWaitingDraft(call);
  };
  world.rpcCalls.length = 0;
  const outcome = await releaseUnremarkableInvoices({ invoices: [pressed('final'), pressed('ready')] });
  const expected: BatchReleaseOutcome & { success: true } = blocker
    ? expectedBlocked
    : { ...expectedBlocked, failed: [{ invoiceId: ids.final, error: 'invoice_unusual', findings: [] }] };
  assert.deepEqual(outcome, conflictRead === 1 ? { success: false, error: 'release_set_changed' } : expected);
  assert.deepEqual(
    world.rpcCalls
      .filter(({ name }) => name === 'issue_final_invoice_with_work_skonto' || name === 'issue_invoice')
      .map(({ args }) => args.p_invoice_id),
    conflictRead === 1 ? [] : [ids.ready],
  );
}

// A reached Skonto tier needs the same confirmation as an individual release.
const depositId = '98300000-0000-4000-8000-000000000006';
invoices.final = waitingDraft(ids.final, {
  kind: 'schlussrechnung',
  work: { kind: 'job', id: '95200000-0000-4000-8000-000000000001', number: 'K-50', title: 'Heizung Neubau' },
  lines: [line('10', 72000)],
  deductibleCount: 1,
  deductible: [
    {
      invoiceId: depositId,
      invoiceNumber: 'RE-2037-003',
      issueDate: '2037-10-01',
      kind: 'anzahlungsrechnung',
      taxCents: 1900,
      rates: [{ taxRateBasisPoints: 1900, netCents: 10000 }],
    },
  ],
});
const tiers = [{ prepaymentShareBasisPoints: 1000, skontoBasisPoints: 200 }];
for (const terms of [
  { orders: [{ tiers }], chargingBasis: null },
  { orders: [], chargingBasis: { tiers } },
]) {
  answerWaiting(['final', 'ready']);
  const answer = world.rpc;
  world.rpc = (call) => {
    if (call.name === 'get_work_skonto_terms' && call.args.p_organization_id === ORGANIZATION_A) {
      return { data: terms, error: null };
    }
    if (call.name === 'issue_final_invoice_with_work_skonto') {
      return issuedAnswer(call.args.p_original_document_id ?? null);
    }
    return answer(call);
  };
  const draft = pressed('final', 3, [depositId]);
  await assertChanged('a batch with a changed Skonto and the same instalments', {
    invoices: [{ ...draft, expectedSkontoBasisPoints: 100 }, pressed('ready')],
  });
  await assertChanged('a batch with an unconfirmed Skonto', { invoices: [draft, pressed('ready')] });

  const confirmed = { invoices: [{ ...draft, expectedSkontoBasisPoints: 200 }] };
  for (const role of ['buero', 'employee'] as const) {
    signInAs(world, role);
    await assertRefused(
      world,
      [[`confirmed batch Skonto as ${role}`, () => releaseUnremarkableInvoices(confirmed)]],
      { success: false, error: 'not_authorized' },
      'none',
    );
  }
  signInAs(world, 'admin', ORGANIZATION_B);
  await assertChanged('a confirmed Skonto in another organization', confirmed);
  signInAs(world, 'admin');
  world.rpcCalls.length = 0;
  assert.deepEqual(await releaseUnremarkableInvoices(confirmed), {
    success: true,
    released: [{ invoiceId: ids.final, invoiceNumber: 'RE-2037-007', originalFiled: true }],
    failed: [],
  });
  const calls = world.rpcCalls.filter(({ name }) => name.startsWith('issue_'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.name, 'issue_final_invoice_with_work_skonto');
  assert.deepEqual(calls[0]?.args.p_allowances, [
    {
      taxRateBasisPoints: 1900,
      percentBasisPoints: 200,
      basisCents: 72000,
      amountCents: 1440,
      taxCategory: 'S',
      reasonCode: '95',
      reason: 'Skonto für Anzahlung',
    },
  ]);
  assert.deepEqual(calls[0]?.args.p_skonto_tiers, tiers);
  assert.deepEqual(calls[0]?.args.p_totals, { lineNetCents: 60560, taxCents: 11506, grossCents: 72066 });

  const answerWithSkonto = world.rpc;
  let skontoReads = 0;
  world.rpc = (call) =>
    call.name === 'get_work_skonto_terms' && ++skontoReads === 3
      ? { data: { orders: [], chargingBasis: null }, error: null }
      : answerWithSkonto(call);
  world.rpcCalls.length = 0;
  assert.deepEqual(
    await releaseUnremarkableInvoices({ invoices: [...confirmed.invoices, pressed('ready')] }),
    {
      success: true,
      released: [{ invoiceId: ids.ready, invoiceNumber: 'RE-2037-007', originalFiled: true }],
      failed: [{ invoiceId: ids.final, error: 'invoice_skonto_moved', findings: [] }],
    },
    'the single issue still refuses a Skonto that changes after batch preflight',
  );
  assert.ok(!world.rpcCalls.some(({ name }) => name === 'issue_final_invoice_with_work_skonto'));
}

// The release list names the work each draft bills, from the read that holds it for the caller's own
// organization: a foreign draft's id finds nothing there, so neither its customer nor its work shows.
const { readReleaseQueue } = await import('@/lib/invoices/release-queue');
const waitingIn: Record<string, Array<Record<string, unknown>>> = {
  [ORGANIZATION_A]: [
    waitingDraft(ids.ready, {
      work: { kind: 'job', id: clientId, number: 'AUF-2037-014', title: 'Heizkörper tauschen' },
    }),
    waitingDraft(ids.late),
  ],
  [ORGANIZATION_B]: [
    waitingDraft(ids.foreign, {
      work: { kind: 'project', id: clientId, number: 'PRJ-2037-002', title: 'Fremdes Projekt' },
    }),
  ],
};
world.rpc = ({ name, args }) => {
  if (name === 'list_submitted_invoices')
    return {
      data: [ids.ready, ids.foreign, ids.late].map((id) => ({
        id,
        version: 3,
        submitted_at: '2037-11-19T06:00:00+00:00',
        submitted_by_name: 'Max Mustermann',
      })),
      error: null,
    };
  const own = waitingIn[String(args.p_organization_id)] ?? [];
  return { data: own.find((invoice) => invoice.id === args.p_invoice_id) ?? null, error: null };
};
world.rpcCalls.length = 0;
assert.deepEqual(
  (await readReleaseQueue(ORGANIZATION_A)).map((entry) => [entry.id, entry.workLabel]),
  [
    [ids.ready, 'Auftrag AUF-2037-014 · Heizkörper tauschen'],
    [ids.late, null],
  ],
);
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [name, args.p_organization_id]),
  [
    ['list_submitted_invoices', ORGANIZATION_A],
    ...Array.from({ length: 3 }, () => ['get_invoice_with_billing_positions', ORGANIZATION_A]),
  ],
  'the list read more than the waiting drafts of its own organization',
);
