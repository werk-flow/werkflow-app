import assert from 'node:assert/strict';
import {
  CALLER_ID,
  installActionWorld,
  ORGANIZATION_A,
  ORGANIZATION_B,
  signInAs,
} from './action-boundary-world';
import { companyProfileRow } from './company-profile-rows';
import { photoCaseRow } from './photo-case-rows';
import { smsParts } from '@/lib/delivery/sms';

process.env.NEXT_PUBLIC_SITE_URL = 'https://app.example.test';
process.env.EMAIL_OTP_HASH_SECRET = 'fixture-secret';
delete process.env.VERCEL_ENV;
const office = ORGANIZATION_A;
const own = {
  ...photoCaseRow(crypto.randomUUID(), office),
  customer_phone: '0171 392 00 00',
  client_requests: null,
};
const foreign = photoCaseRow(crypto.randomUUID(), ORGANIZATION_B);
const world = installActionWorld({
  automation_releases: [{ organization_id: office }],
  company_document_profiles: [{ ...companyProfileRow(office, 'Fixture', ''), phone: '' }],
  photo_cases: [own, foreign],
  photo_case_progress: [own, foreign],
});
const { createPhotoCase, issuePhotoCaseLink } = await import('@/lib/photo-cases/actions');
const { messageOutbox } = await import('@/lib/delivery/send-message-outbox');
const reminder = {
  organizationId: office,
  caseId: own.id,
  attemptKey: crypto.randomUUID(),
  channel: 'whatsapp',
} as const;
const first = {
  organizationId: office,
  customerName: 'Fixture',
  customerPhone: own.customer_phone,
  attemptKey: own.attempt_key,
  channel: 'sms',
} as const;
let reservation = 'sending';
let fresh = true;
let recordFails = false;
world.rpc = ({ name, args }) => {
  if (name === 'consume_rate_limit') return { data: true, error: null };
  if (args.p_case_id === foreign.id)
    return { data: null, error: { message: 'photo_case_not_found', code: 'P0001' } };
  if (name === 'reserve_message_delivery')
    return {
      data: [
        {
          delivery_id: reservation === 'budget_exhausted' ? null : crypto.randomUUID(),
          outcome: reservation,
          sender: fresh && reservation === 'sending' ? 'Fixture' : null,
        },
      ],
      error: null,
    };
  if (name === 'record_message_result') {
    if (recordFails) throw new Error('lost answer');
    return { data: args.p_outcome === 'refused' ? 'failed' : args.p_outcome, error: null };
  }
  return { data: null, error: null };
};
signInAs(world, 'employee');
for (const result of [await createPhotoCase(first), await issuePhotoCaseLink(reminder)])
  assert.deepEqual(result, { success: false, error: 'not_authorized' });
assert.equal(world.rpcCalls.length, 0);
signInAs(world, 'buero');
assert.deepEqual(await issuePhotoCaseLink({ ...reminder, caseId: foreign.id }), {
  success: false,
  error: 'photo_case_not_found',
});
assert.deepEqual(await issuePhotoCaseLink({ organizationId: office, caseId: own.id, channel: 'sms' }), {
  success: false,
  error: 'invalid_input',
});
assert.equal(messageOutbox.messages().size, 0);

for (const [suffix, outcome, state] of [
  ['00', 'delivered', 'delivered'],
  ['01', 'sent', 'sent'],
  ['02', 'refused', 'failed'],
  ['03', 'failed', 'failed'],
  ['04', 'unknown', 'unknown'],
] as const) {
  world.rpcCalls.length = 0;
  own.customer_phone = '0171 392 00 ' + suffix;
  const input = { ...first, customerPhone: own.customer_phone, attemptKey: crypto.randomUUID() };
  own.attempt_key = input.attemptKey;
  const result = await createPhotoCase(input);
  assert.ok(result.success && result.link.message.includes(result.link.url));
  assert.equal(result.link.delivery?.state, state);
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['consume_rate_limit', 'create_photo_case', 'reserve_message_delivery', 'record_message_result'],
  );
  const [, stored, reserved, recorded] = world.rpcCalls;
  assert.ok(reserved && stored && recorded);
  assert.equal(reserved.args.p_organization_id, office);
  assert.equal(reserved.args.p_actor_id, CALLER_ID);
  assert.equal(reserved.args.p_link_hash, stored.args.p_link_hash);
  assert.equal(reserved.args.p_attempt_key, input.attemptKey);
  assert.equal(reserved.args.p_parts, smsParts(result.link.message));
  assert.equal(recorded.args.p_outcome, outcome);
  if (outcome === 'delivered') {
    const kept = messageOutbox.messages().get(String(recorded.args.p_delivery_id));
    assert.equal(kept?.text, result.link.message);
    assert.equal(kept?.to, '+491713920000');
  }
  fresh = false;
  reservation = state;
  const count: number = messageOutbox.messages().size;
  const repeat = await createPhotoCase(input);
  assert.ok(repeat.success && repeat.link.url !== result.link.url);
  assert.equal(repeat.link.delivery?.state, state);
  assert.equal(world.rpcCalls.at(-1)?.name, 'reserve_message_delivery', 'no new report on a replay');
  assert.equal(messageOutbox.messages().size, count);
  fresh = true;
  reservation = 'sending';
}
signInAs(world, 'admin');
for (const phone of ['', '030 23125 000', '+49 171 392 00 00 ext', '+44 000']) {
  own.customer_phone = phone;
  const result = await issuePhotoCaseLink({ ...reminder, channel: 'sms' });
  assert.ok(result.success && result.link.message.includes(result.link.url));
  assert.equal(result.link.delivery?.state, 'invalid_number');
  assert.equal(world.rpcCalls.at(-1)?.name, 'issue_photo_case_link');
}
own.customer_phone = '0049 171 392 00 00';
reservation = 'budget_exhausted';
const limited = await issuePhotoCaseLink(reminder);
assert.ok(limited.success && limited.link.message.includes(limited.link.url));
assert.equal(limited.link.delivery?.state, reservation);
assert.equal(world.rpcCalls.at(-1)?.args.p_parts, 1);
assert.equal(world.rpcCalls.at(-1)?.args.p_attempt_key, reminder.attemptKey);
reservation = 'sending';
const request = { attemptKey: crypto.randomUUID(), wanted: 'Fixture', replaces: null };
const followUp = {
  organizationId: office,
  caseId: own.id,
  channel: 'whatsapp',
  request,
} as const;
const caller = { caller_phone: own.customer_phone };
world.tables.photo_cases = [{ ...own, customer_phone: null, client_requests: caller }];
const further = await issuePhotoCaseLink(followUp);
assert.ok(further.success && further.link.delivery?.state === 'delivered');
assert.equal(world.rpcCalls.at(-2)?.args.p_attempt_key, request.attemptKey);
world.tables.message_deliveries = [
  {
    organization_id: office,
    case_id: own.id,
    attempt_key: request.attemptKey,
    channel: followUp.channel,
    ...further.link.delivery,
  },
];
caller.caller_phone = '';
const repeat = await issuePhotoCaseLink(followUp);
assert.ok(repeat.success && repeat.link.message.includes(repeat.link.url));
assert.deepEqual(
  repeat.link.delivery,
  further.link.delivery,
  'clearing the phone must preserve the prior result',
);
assert.equal(world.rpcCalls.at(-1)?.name, 'ask_photo_case_customer');
world.tables.photo_cases = [own];
recordFails = true;
const unanswered = { ...reminder, attemptKey: crypto.randomUUID() };
const lost = await issuePhotoCaseLink(unanswered);
assert.ok(lost.success && lost.link.message.includes(lost.link.url));
assert.equal(lost.link.delivery?.state, 'unknown');
assert.equal([...messageOutbox.messages().values()].at(-1)?.channel, 'whatsapp');
fresh = false;
const kept = messageOutbox.messages().size;
const pending = await issuePhotoCaseLink(unanswered);
assert.ok(pending.success && pending.link.delivery?.state === 'sending');
assert.equal(world.rpcCalls.at(-1)?.name, 'reserve_message_delivery', 'a pending replay may not send');
assert.equal(messageOutbox.messages().size, kept);
