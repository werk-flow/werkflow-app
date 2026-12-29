import assert from 'node:assert/strict';
import { REQUEST_DETAILS_MAX_LENGTH } from '@/lib/requests/types';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';

const openRequestId = '60000000-0000-4000-8000-000000000001';
const world = installActionWorld({
  client_requests: [
    { id: openRequestId, organization_id: ORGANIZATION_A, status: 'offen', caller_name: 'Andere Angabe' },
  ],
});
signInAs(world, 'admin');
const actions = await import('@/lib/requests/actions');
world.rpc = () => ({ data: null, error: { message: 'stale_request' } });
const summaryEdit = { summary: 'Neu', expected: { summary: 'Alt' } };
const appended = 'a'.repeat(REQUEST_DETAILS_MAX_LENGTH) + '\n\nNachgereicht am 25.10.2026:\nKalt';
for (const input of [
  { details: appended, expected: { details: null } },
  { summary: 'Neu' },
  { ...summaryEdit, details: 'Neu' },
  { ...summaryEdit, expected: { summary: 'Alt', details: null } },
  { ...summaryEdit, status: 'offen' },
  { ...summaryEdit, clientId: null },
] as const) {
  assert.deepEqual(await actions.updateClientRequest(openRequestId, input), {
    success: false,
    error: 'invalid_input',
  });
}
assert.deepEqual(world.rpcCalls, []);

// Both controls display 02:30. Parsing them again picks the later instant
// and drops the seconds. Neither untouched instant belongs in the edit.
const { editRequestInput } = await import('@/lib/requests/edit');
const phone = '030/12345';
const controls = {
  summary: 'Kessel kalt',
  details: '',
  requestNumber: 'AN-0001',
  callerName: 'Neu',
  callerEmail: '',
  callerPhone: PHONE_KIND.normalize(phone).value,
  callerAddress: '',
  assignedTo: '',
  equipmentId: '',
  category: 'wartung',
  urgency: 'normal',
  source: 'telefon',
  receivedAt: '2026-10-25T02:30',
  callbackDueAt: '2026-10-25T02:30',
} as const;
const opening = {
  ...controls,
  clientId: null,
  siteId: null,
  callerName: ' Alt ',
  callerPhone: phone,
  details: null,
  assignedTo: null,
  receivedAt: '2026-10-25T02:30:12.123456+02:00',
  callbackDueAt: '2026-10-25T02:30:56.333+01:00',
};
const parsed = new Date('2026-10-25T01:30:00Z');
const times = { receivedAtDate: parsed, callbackDueAtDate: parsed };
assert.deepEqual(editRequestInput(opening, controls, times), {
  callerName: 'Neu',
  expected: { callerName: ' Alt ' },
});
const edit = editRequestInput(
  { ...opening, details: appended, callerPhone: 'unbekannt' },
  {
    ...controls,
    details: 'Kalt',
    callerPhone: '',
    assignedTo: CALLER_ID,
    requestNumber: ' ',
    callbackDueAt: '',
  },
  { ...times, callbackDueAtDate: null },
);
assert.ok(edit);
assert.deepEqual(
  await actions.updateClientRequest(openRequestId, { ...edit, assignedTo: ` ${CALLER_ID} ` }),
  { success: false, error: 'stale_request' },
);
assert.deepEqual(world.rpcCalls, [
  {
    name: 'update_client_request',
    args: {
      p_request_id: openRequestId,
      p_actor_id: CALLER_ID,
      p_organization_id: ORGANIZATION_A,
      p_changes: {
        details: 'Kalt',
        callback_due_at: null,
        assigned_to: CALLER_ID,
        request_number: null,
        caller_name: 'Neu',
        caller_phone: null,
        _expected: {
          details: appended,
          callback_due_at: opening.callbackDueAt,
          assigned_to: null,
          request_number: 'AN-0001',
          caller_name: ' Alt ',
          caller_phone: 'unbekannt',
        },
      },
    },
  },
]);
