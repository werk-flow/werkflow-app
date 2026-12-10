// The real delivery actions, sendDocument and the mail transport over the
// action world: a field worker reaches nothing; another organization's
// invoice or delivery is refused; the attachment is always the invoice's own
// filed original, whatever the client sends; a press sent twice puts one mail
// in the outbox; a provider failure leaves the delivery failed, and the retry
// sends it once; a sent delivery is never sent again; the rate limit comes
// before any write; a changed original is never attached; logs carry no
// address or text; another subject kind's delivery is never retried. The
// world stands in for the database functions, which
// supabase/tests/document_deliveries.sql proves.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mock, spyOn } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EMPTY_COMPANY_PROFILE_DETAILS } from '@/lib/company-profile/profile';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { companyProfileRow } from './company-profile-rows';
import { assertRefused } from './operations-boundary-refusals';

const invoiceId = '98200000-0000-4000-8000-000000000001';
const foreignInvoiceId = '98200000-0000-4000-8000-000000000009';
const originalId = '98200000-0000-4000-8000-000000000101';
const foreignDocumentId = '98200000-0000-4000-8000-000000000109';
const originalPath = `${ORGANIZATION_A}/${originalId}/Rechnung RE-2037-001.pdf`;
const pdf = new TextEncoder().encode('%PDF-1.7 Rechnung RE-2037-001');
let storedPdf = pdf;
const contentHash = createHash('sha256').update(pdf).digest('hex');
const recipient = 'buchhaltung@lindenhof.example';
const mailSubject = 'Rechnung RE-2037-001 – Haustechnik Sonnenberg GmbH';
const mailText = 'Guten Tag,\n\nanbei die Rechnung RE-2037-001.';

process.env.EMAIL_OTP_HASH_SECRET = 'fixture-only-delivery-secret';
process.env.FROM_EMAIL = 'WerkFlow <rechnung@werkflow.example>';
const logged: string[] = [];
spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
  logged.push(parts.map((part) => JSON.stringify(part)).join(' '));
});

const realStorage = await import('@/lib/storage/r2');
mock.module('@/lib/storage/r2', () => ({
  ...realStorage,
  readStorageObject: async ({ organizationId, path }: { organizationId: string; path: string }) => {
    assert.equal(organizationId, ORGANIZATION_A, 'the attachment was read outside the caller organization');
    if (path !== originalPath) throw new Error('storage_object_missing');
    return storedPdf;
  },
}));

const world = installActionWorld({
  company_document_profiles: [
    {
      ...companyProfileRow(ORGANIZATION_A, 'Haustechnik Sonnenberg GmbH', ''),
      email: 'buero@sonnenberg.example',
    },
  ],
});
const { memoryOutbox } = await import('@/lib/delivery/memory-outbox');
const { getInvoiceDeliveryDefaults, markInvoiceSentManually, retryInvoiceDelivery, sendInvoiceEmail } =
  await import('@/lib/invoices/delivery-actions');

const issued = {
  id: invoiceId,
  invoiceNumber: 'RE-2037-001',
  status: 'ausgestellt',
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
  issueDate: '2037-11-20',
  issueSnapshot: {
    organizationName: 'Haustechnik Sonnenberg',
    profile: { ...EMPTY_COMPANY_PROFILE_DETAILS, companyName: 'Haustechnik Sonnenberg GmbH' },
    files: { logo: null, stationery_first: null, stationery_following: null },
    buyer: {
      name: 'Hausverwaltung Lindenhof GmbH',
      address: { lines: ['Hofweg 1'], postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
    },
  },
  original: { documentId: originalId, filed: true },
  cancels: null,
  cancellationReason: null,
  chain: [
    {
      id: invoiceId,
      invoiceNumber: 'RE-2037-001',
      status: 'ausgestellt',
      kind: 'rechnung',
      issueDate: '2037-11-20',
    },
  ],
  client: { id: '97200000-0000-4000-8000-000000000001', name: 'Hausverwaltung Lindenhof GmbH' },
  recipient: {
    id: '97200000-0000-4000-8000-000000000001',
    name: 'Hausverwaltung Lindenhof GmbH',
    address: null,
  },
  work: null,
  lines: [],
  lineSources: [],
  kind: 'rechnung',
  instalments: [],
  instalmentCount: 0,
  deductions: [],
  nonDeductible: [],
  nonDeductibleCount: 0,
  deductibleCount: 0,
  deductible: [],
};

// The database functions: one row per attempt key, a claim per attempt, a settle per claim.
// A delivery keeps what the action forwarded, as the table does, and answers it on every attempt.
type Delivery = {
  id: string;
  organizationId: string;
  /** When the request was recorded; a claimed attempt sends only within the provider's key window. */
  requestedAt: string;
  attemptKey: string;
  state: 'sending' | 'sent' | 'failed';
  attempt: number;
  failureCode: string | null;
  /** When an attempt ended without the provider's answer, as the table records it. */
  outcomeUnknownAt?: string;
  stored: Record<'recipient' | 'subject' | 'text' | 'senderName' | 'fromHeader' | 'replyTo', unknown>;
};
const deliveries: Delivery[] = [];
// The limiter refuses every check, or only the one action it names.
let limiterAllows = true;
let limitedAction: string | null = null;
const refused = (message: string) => ({ data: null, error: { code: 'P0001', message } });
const payloadOf = (delivery: Delivery, claimed: boolean) => ({
  deliveryId: delivery.id,
  claimed,
  state: delivery.state,
  failureCode: delivery.failureCode,
  attempt: delivery.attempt,
  requestedAt: delivery.requestedAt,
  ...delivery.stored,
  storagePath: originalPath,
  fileName: 'Rechnung RE-2037-001.pdf',
  contentType: 'application/pdf',
  contentHash,
});
world.rpc = ({ name, args }) => {
  if (name === 'consume_rate_limit')
    return { data: limiterAllows && args.p_action !== limitedAction, error: null };
  if (name === 'get_invoice_with_billing_positions') {
    const own = args.p_organization_id === ORGANIZATION_A && args.p_invoice_id === invoiceId;
    return { data: own ? issued : null, error: null };
  }
  if (args.p_organization_id !== ORGANIZATION_A) return refused('not_authorized');
  if (name === 'request_document_delivery' || name === 'record_manual_delivery') {
    if (args.p_subject_id !== invoiceId || args.p_document_id !== originalId)
      return refused('document_not_found');
    const earlier = deliveries.find((delivery) => delivery.attemptKey === args.p_attempt_key);
    if (name === 'record_manual_delivery') return { data: earlier?.id ?? crypto.randomUUID(), error: null };
    if (earlier) return { data: payloadOf(earlier, false), error: null };
    const delivery: Delivery = {
      id: crypto.randomUUID(),
      organizationId: ORGANIZATION_A,
      requestedAt: new Date().toISOString(),
      attemptKey: String(args.p_attempt_key),
      state: 'sending',
      attempt: 1,
      failureCode: null,
      stored: {
        recipient: args.p_recipient_email,
        subject: args.p_email_subject,
        text: args.p_message_text,
        senderName: args.p_sender_name,
        fromHeader: args.p_from_header,
        replyTo: args.p_reply_to,
      },
    };
    deliveries.push(delivery);
    return { data: payloadOf(delivery, true), error: null };
  }
  const delivery = deliveries.find(
    (candidate) => candidate.id === args.p_delivery_id && candidate.organizationId === args.p_organization_id,
  );
  if (!delivery) return refused('delivery_not_found');
  if (name === 'retry_document_delivery') {
    if (delivery.state !== 'failed' || delivery.attempt !== args.p_expected_attempt) {
      return { data: payloadOf(delivery, false), error: null };
    }
    Object.assign(delivery, { state: 'sending', attempt: delivery.attempt + 1, failureCode: null });
    return { data: payloadOf(delivery, true), error: null };
  }
  assert.equal(name, 'settle_document_delivery');
  const settles = delivery.state === 'sending' && delivery.attempt === args.p_attempt;
  if (settles) {
    delivery.state = args.p_outcome === 'sent' ? 'sent' : 'failed';
    delivery.failureCode = typeof args.p_failure_code === 'string' ? args.p_failure_code : null;
  }
  return { data: settles, error: null };
};
// The table rows the server reads directly: a retry's recipient, a limited press's recorded result.
const syncTable = () => {
  world.tables.document_deliveries = deliveries.map((delivery) => ({
    id: delivery.id,
    organization_id: delivery.organizationId,
    attempt_key: delivery.attemptKey,
    created_by: CALLER_ID,
    state: delivery.state,
    failure_code: delivery.failureCode,
    channel: 'email',
    subject_kind: 'invoice',
    invoice_id: invoiceId,
    document_id: originalId,
    recipient_email: delivery.stored.recipient,
    outcome_unknown_at: delivery.outcomeUnknownAt ?? null,
    email_subject: delivery.stored.subject,
    message_text: delivery.stored.text,
  }));
};

const mailsOf = (deliveryId: string) =>
  memoryOutbox.messages().filter((mail) => mail.idempotencyKey === `document-delivery/${deliveryId}`);
const send = (attemptKey: string, extra: Record<string, unknown> = {}) => {
  const input = { invoiceId, attemptKey, recipient, subject: mailSubject, text: mailText, ...extra };
  return sendInvoiceEmail(input);
};
const callsNamed = (name: string) => world.rpcCalls.filter((call) => call.name === name);

// A field worker reaches nothing.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['getInvoiceDeliveryDefaults', () => getInvoiceDeliveryDefaults(invoiceId)],
    ['sendInvoiceEmail', () => send(crypto.randomUUID())],
    [
      'retryInvoiceDelivery',
      () => retryInvoiceDelivery({ deliveryId: crypto.randomUUID(), expectedAttempt: 1 }),
    ],
    [
      'markInvoiceSentManually',
      () => markInvoiceSentManually({ invoiceId, attemptKey: crypto.randomUUID(), note: '' }),
    ],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Another organization's invoice reads as none: the one read, no write, no mail.
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    ['getInvoiceDeliveryDefaults foreign', () => getInvoiceDeliveryDefaults(foreignInvoiceId)],
    ['sendInvoiceEmail foreign', () => send(crypto.randomUUID(), { invoiceId: foreignInvoiceId })],
    [
      'markInvoiceSentManually foreign',
      () =>
        markInvoiceSentManually({ invoiceId: foreignInvoiceId, attemptKey: crypto.randomUUID(), note: '' }),
    ],
  ],
  { success: false, error: 'invoice_not_found' },
  'one-call',
);
// A delivery id that names none is refused by the function under the caller's organization.
world.rpcCalls.length = 0;
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: crypto.randomUUID(), expectedAttempt: 1 }), {
  success: false,
  error: 'delivery_not_found',
});
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id ?? null]),
  [
    ['consume_rate_limit', null],
    ['retry_document_delivery', ORGANIZATION_A],
  ],
);
assert.equal(memoryOutbox.messages().length, 0, 'a refused call sent a mail');
// Another organization's failed delivery, retried by its real id: refused, nothing claimed, read or sent.
const foreignDelivery: Delivery = {
  id: crypto.randomUUID(),
  organizationId: ORGANIZATION_B,
  attemptKey: crypto.randomUUID(),
  requestedAt: new Date().toISOString(),
  state: 'failed',
  attempt: 1,
  failureCode: 'email_provider_503',
  stored: {
    recipient: 'fremd@example.com',
    subject: 'Fremde Rechnung',
    text: 'Fremd',
    senderName: 'Fremde Haustechnik',
    fromHeader: '"Fremde Haustechnik" <rechnung@werkflow.example>',
    replyTo: null,
  },
};
deliveries.push(foreignDelivery);
syncTable();
world.rpcCalls.length = 0;
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: foreignDelivery.id, expectedAttempt: 1 }), {
  success: false,
  error: 'delivery_not_found',
});
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id ?? null, call.args.p_action ?? null]),
  [
    ['consume_rate_limit', null, 'document_send_per_organization'],
    ['retry_document_delivery', ORGANIZATION_A, null],
  ],
  'the foreign delivery was read or claimed outside the caller organization',
);
assert.deepEqual([foreignDelivery.state, foreignDelivery.attempt], ['failed', 1]);
assert.equal(mailsOf(foreignDelivery.id).length, 0, 'a foreign delivery was sent');

// The limit comes first: a limited send records nothing and sends nothing.
limiterAllows = false;
world.rpcCalls.length = 0;
assert.deepEqual(await send(crypto.randomUUID()), { success: false, error: 'rate_limited' });
assert.equal(callsNamed('request_document_delivery').length, 0, 'a limited send was recorded');
limiterAllows = true;

// The same press twice, as after a lost answer: one delivery, one mail, with
// the invoice's own original, whatever document the client named.
const pressKey = crypto.randomUUID();
world.rpcCalls.length = 0;
const first = await send(pressKey, { documentId: foreignDocumentId });
const again = await send(pressKey, { documentId: foreignDocumentId });
assert.deepEqual(first, { success: true, state: 'sent', failureCode: null });
assert.equal(again.success && again.state, 'sent');
const requests = callsNamed('request_document_delivery');
assert.equal(requests.length, 2);
for (const { args } of requests) {
  assert.equal(args.p_document_id, originalId, 'the attachment was not the invoice original');
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.equal(args.p_sender_name, 'Haustechnik Sonnenberg GmbH');
  assert.equal(args.p_reply_to, 'buero@sonnenberg.example');
}
const pressed = deliveries.find((delivery) => delivery.attemptKey === pressKey);
assert.ok(pressed);
const [mail, ...extra] = mailsOf(pressed.id);
assert.equal(extra.length, 0, 'a repeated press sent a second mail');
assert.ok(mail);
assert.equal(mail.to, recipient);
assert.equal(mail.from, '"Haustechnik Sonnenberg GmbH" <rechnung@werkflow.example>');
assert.equal(mail.replyTo, 'buero@sonnenberg.example');
assert.equal(mail.subject, mailSubject);
assert.equal(mail.text, mailText);
assert.deepEqual(
  mail.attachments?.map((attachment) => [
    attachment.filename,
    attachment.contentType,
    [...attachment.content],
  ]),
  [['Rechnung RE-2037-001.pdf', 'application/pdf', [...pdf]]],
);
assert.equal(callsNamed('settle_document_delivery').length, 1, 'the repeated press settled again');
// Pressed again once the limit is full: the recorded result, no new request.
syncTable();
limiterAllows = false;
world.rpcCalls.length = 0;
assert.deepEqual(await send(pressKey), { success: true, state: 'sent', failureCode: null });
assert.equal(callsNamed('request_document_delivery').length, 0, 'a limited press reached the request');
// The same key with another mail never answers the earlier mail's result: the limit's refusal stands.
for (const changed of [
  { recipient: 'andere@lindenhof.example' },
  { subject: 'Andere' },
  { text: 'Anders' },
]) {
  assert.deepEqual(await send(pressKey, changed), { success: false, error: 'rate_limited' });
}
assert.equal(callsNamed('request_document_delivery').length, 0, 'a limited press reached the request');
limiterAllows = true;
// Pressed again once the sending address is gone: the recorded result, not a configuration error.
delete process.env.FROM_EMAIL;
process.env.VERCEL_ENV = 'preview';
assert.deepEqual(await send(pressKey), { success: true, state: 'sent', failureCode: null });
delete process.env.VERCEL_ENV;
process.env.FROM_EMAIL = 'WerkFlow <rechnung@werkflow.example>';

// The provider fails: the delivery is failed with its code; the retry sends it once, a second retry not at all.
const realFetch = globalThis.fetch;
Object.assign(process.env, { VERCEL_ENV: 'preview', RESEND_API_KEY: 're_test_synthetic' });
// A deployment without a sending address records nothing: a stored From is what every retry sends
// under the delivery's key, so the transport never picks one per attempt.
delete process.env.FROM_EMAIL;
world.rpcCalls.length = 0;
assert.deepEqual(await send(crypto.randomUUID()), { success: false, error: 'send_unavailable' });
assert.equal(
  callsNamed('request_document_delivery').length,
  0,
  'a send without a sending address was recorded',
);
process.env.FROM_EMAIL = 'WerkFlow <rechnung@werkflow.example>';
globalThis.fetch = Object.assign(async () => new Response('Service Unavailable', { status: 503 }), {
  preconnect: realFetch.preconnect,
});
const failedKey = crypto.randomUUID();
const failed = await send(failedKey);
assert.deepEqual(failed, { success: true, state: 'failed', failureCode: 'email_provider_503' });
// The same press again after a lost answer reports the recorded failure with its code, and sends nothing.
assert.deepEqual(await send(failedKey), {
  success: true,
  state: 'failed',
  failureCode: 'email_provider_503',
});
const failedDelivery = deliveries.at(-1);
assert.ok(failedDelivery && failedDelivery.state === 'failed');
assert.equal(mailsOf(failedDelivery.id).length, 0);
delete process.env.VERCEL_ENV;
globalThis.fetch = realFetch;
// A changed sending address between attempts leaves the retry's payload as it was, so its key still matches.
process.env.FROM_EMAIL = 'WerkFlow <neu@werkflow.example>';
syncTable();
// The organization's budget allows, the stored recipient's is full: no claim, no mail.
limitedAction = 'document_send_per_recipient';
world.rpcCalls.length = 0;
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: failedDelivery.id, expectedAttempt: 1 }), {
  success: false,
  error: 'rate_limited',
});
assert.deepEqual(
  callsNamed('consume_rate_limit').map((call) => call.args.p_action),
  ['document_send_per_organization', 'document_send_per_recipient'],
);
assert.equal(callsNamed('retry_document_delivery').length, 0, 'a retry past its recipient limit was claimed');
assert.equal(mailsOf(failedDelivery.id).length, 0, 'a retry past its recipient limit sent a mail');
limitedAction = null;
world.rpcCalls.length = 0;
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: failedDelivery.id, expectedAttempt: 1 }), {
  success: true,
  state: 'sent',
  failureCode: null,
  outcomeUnknown: false,
});
assert.equal(callsNamed('retry_document_delivery')[0]?.args.p_expected_attempt, 1);
assert.equal(callsNamed('consume_rate_limit').length, 2, 'the retry did not count its recipient');
assert.ok(tableRows(world, 'document_deliveries').length > 0);
// The same press again, as after a lost answer: nothing is sent.
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: failedDelivery.id, expectedAttempt: 1 }), {
  success: true,
  state: 'sent',
  failureCode: null,
  outcomeUnknown: false,
});
assert.equal(mailsOf(failedDelivery.id).length, 1, 'the retry did not send exactly once');
assert.equal(
  mailsOf(failedDelivery.id)[0]?.from,
  '"Haustechnik Sonnenberg GmbH" <rechnung@werkflow.example>',
);
process.env.FROM_EMAIL = 'WerkFlow <rechnung@werkflow.example>';

// An original whose bytes changed since it was filed is never attached.
storedPdf = new TextEncoder().encode('%PDF-1.7 something else');
const changed = await send(crypto.randomUUID());
assert.deepEqual(changed, { success: true, state: 'failed', failureCode: 'attachment_changed' });
const changedDelivery = deliveries.at(-1);
assert.ok(changedDelivery);
assert.equal(mailsOf(changedDelivery.id).length, 0, 'a changed original was sent');
storedPdf = pdf;

// An attempt claimed in time but ready to send only past the provider's key window sends nothing:
// the key may be gone, and an earlier accepted attempt would go out twice.
const lateDelivery: Delivery = {
  id: crypto.randomUUID(),
  organizationId: ORGANIZATION_A,
  attemptKey: crypto.randomUUID(),
  requestedAt: new Date(Date.now() - (23 * 60 + 31) * 60_000).toISOString(),
  state: 'failed',
  attempt: 1,
  failureCode: 'email_provider_503',
  stored: {
    recipient,
    subject: mailSubject,
    text: mailText,
    senderName: 'Haustechnik Sonnenberg GmbH',
    fromHeader: '"Haustechnik Sonnenberg GmbH" <rechnung@werkflow.example>',
    replyTo: null,
  },
};
deliveries.push(lateDelivery);
syncTable();
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: lateDelivery.id, expectedAttempt: 1 }), {
  success: true,
  state: 'failed',
  failureCode: 'delivery_window_passed',
  outcomeUnknown: false,
});
assert.equal(mailsOf(lateDelivery.id).length, 0, 'an attempt past the key window was sent');

// A press from a page that predates another session's attempts: attempt 2 went unanswered and
// attempt 3 failed. The answer is attempt 3's, and it says the record's outcome is unknown, so
// the page keeps the send unclear though its own row knew only attempt 1's failure.
const takenOverDelivery: Delivery = {
  ...lateDelivery,
  id: crypto.randomUUID(),
  attemptKey: crypto.randomUUID(),
  requestedAt: new Date().toISOString(),
  state: 'failed',
  attempt: 3,
  failureCode: 'email_provider_503',
  outcomeUnknownAt: new Date(Date.now() - 60 * 60_000).toISOString(),
};
deliveries.push(takenOverDelivery);
syncTable();
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: takenOverDelivery.id, expectedAttempt: 1 }), {
  success: true,
  state: 'failed',
  failureCode: 'email_provider_503',
  outcomeUnknown: true,
});
assert.equal(mailsOf(takenOverDelivery.id).length, 0, 'a retry of an older attempt sent a mail');
// A Servicebericht's delivery is no invoice's: refused before any claim.
const reportDeliveryId = '98200000-0000-4000-8000-000000000601';
world.tables.document_deliveries = [
  ...tableRows(world, 'document_deliveries'),
  {
    id: reportDeliveryId,
    organization_id: ORGANIZATION_A,
    recipient_email: recipient,
    subject_kind: 'service_report',
  },
];
world.rpcCalls.length = 0;
assert.deepEqual(await retryInvoiceDelivery({ deliveryId: reportDeliveryId, expectedAttempt: 1 }), {
  success: false,
  error: 'delivery_not_found',
});
assert.equal(callsNamed('retry_document_delivery').length, 0, 'a report delivery was claimed as an invoice');

// Manual sending names the invoice's own original too.
world.rpcCalls.length = 0;
assert.deepEqual(
  await markInvoiceSentManually({ invoiceId, attemptKey: crypto.randomUUID(), note: 'per Post am 20.11.' }),
  { success: true },
);
const [manual] = callsNamed('record_manual_delivery');
assert.equal(manual?.args.p_document_id, originalId);
assert.equal(manual?.args.p_note, 'per Post am 20.11.');

// Logs name failures by code only.
const text = logged.join('\n');
for (const leak of [
  recipient,
  'buero@sonnenberg',
  'Rechnung RE-2037-001',
  'Guten Tag',
  'Service Unavailable',
]) {
  assert.ok(!text.includes(leak), `a log carried ${leak}`);
}

// Sending proposes the frozen recipient, not the current work customer.
const fallbackRead = spyOn(await import('@/lib/delivery/recipient-email'), 'readRecipientEmail');
issued.client.id = '97200000-0000-4000-8000-000000000099';
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const clientId = issued.recipient.id;
  world.tables.clients = [
    {
      id: clientId,
      organization_id: ORGANIZATION_A,
      email: 'general@lindenhof.example',
      invoice_email: 'rechnung@lindenhof.example',
      invoice_delivery: 'post',
    },
  ];
  fallbackRead.mockClear();
  let result = await getInvoiceDeliveryDefaults(invoiceId);
  assert.ok(result.success, JSON.stringify(result));
  assert.equal(result.defaults.recipient, 'rechnung@lindenhof.example');
  assert.equal(result.defaults.preferPost, true);
  assert.equal(fallbackRead.mock.calls.length, 0, 'a valid invoice mailbox skips both fallback reads');
  world.tables.clients = [
    {
      id: clientId,
      organization_id: ORGANIZATION_A,
      email: 'general@lindenhof.example',
      invoice_email: null,
      invoice_delivery: 'email',
    },
  ];
  result = await getInvoiceDeliveryDefaults(invoiceId);
  assert.ok(result.success);
  assert.equal(result.defaults.recipient, 'general@lindenhof.example');
  assert.equal(result.defaults.preferPost, false);
  world.tables.clients = [
    {
      id: clientId,
      organization_id: ORGANIZATION_A,
      email: null,
      invoice_email: 'ungueltiges-postfach',
      invoice_delivery: 'email',
    },
    {
      id: issued.client.id,
      organization_id: ORGANIZATION_A,
      invoice_email: 'wrong-customer@lindenhof.example',
    },
    { id: clientId, organization_id: ORGANIZATION_B, invoice_email: 'foreign@lindenhof.example' },
  ];
  world.tables.client_contacts = [
    {
      id: crypto.randomUUID(),
      organization_id: ORGANIZATION_A,
      client_id: clientId,
      email: 'main-contact@lindenhof.example',
      is_primary: true,
      is_active: true,
      site_id: null,
    },
  ];
  result = await getInvoiceDeliveryDefaults(invoiceId);
  assert.ok(result.success);
  assert.equal(result.defaults.recipient, 'main-contact@lindenhof.example');
}
world.failingTables.add('clients');
assert.deepEqual(await getInvoiceDeliveryDefaults(invoiceId), { success: false, error: 'load_failed' });

// A failed defaults read leaves the issued invoice's real delivery section usable.
const { readIssuedInvoice } = await import('@/lib/invoices/reads');
const invoice = await readIssuedInvoice(ORGANIZATION_A, invoiceId);
assert.ok(invoice);
const originalRpc = world.rpc;
world.rpc = (call) =>
  call.name === 'list_document_deliveries'
    ? {
        data: {
          total: 1,
          rows: [
            {
              id: crypto.randomUUID(),
              channel: 'manual',
              state: 'sent',
              recipient: null,
              subject: null,
              note: 'Per Post am 20.11.',
              attempts: 1,
              failureCode: null,
              outcomeUnknown: false,
              createdAt: '2037-11-20T12:00:00Z',
              sentAt: '2037-11-20T12:00:00Z',
              createdBy: null,
              retryFrom: null,
              retryUntil: null,
            },
          ],
        },
        error: null,
      }
    : originalRpc(call);
mock.module('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => `/rechnungen/${invoiceId}`,
}));
const { InvoiceDeliverySection } = await import('@/components/rechnungen/invoice-delivery-section');
const { BannerProvider } = await import('@/components/ui/banner');
const section = await InvoiceDeliverySection({
  caller: { userId: CALLER_ID, orgId: ORGANIZATION_A, isManagerOrAbove: true },
  invoice,
});
const markup = renderToStaticMarkup(createElement(BannerProvider, null, section));
assert.match(markup, /Manuell versendet: Per Post am 20\.11\./, 'history survives the defaults failure');
assert.match(markup, /Als manuell versendet markieren/);
assert.match(markup, /Per E-Mail senden/);
