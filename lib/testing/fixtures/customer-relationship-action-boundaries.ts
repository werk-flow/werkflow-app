// Actual customer follow-up and communication actions over the in-memory
// database: a field worker is refused before any database access, a customer
// of another organization is not found before any write, and a follow-up of
// another organization is refused by the one call that names the caller's. A
// saved follow-up answers a success.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { ASSIGNABLE_MANAGERS, LEFT_ID, SUSPENDED_ID, seedManagerAssignees } from './manager-assignee-rows';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownClientId = '83000000-0000-4000-8000-000000000001';
const foreignClientId = '83000000-0000-4000-8000-000000000002';
const foreignFollowUpId = '83000000-0000-4000-8000-000000000003';
const ownerUserId = '83000000-0000-4000-8000-000000000004';

const world = installActionWorld({
  clients: [
    {
      id: ownClientId,
      organization_id: ORGANIZATION_A,
      name: 'Kunde',
      created_at: '2026-11-01T09:00:00.000Z',
    },
    { id: foreignClientId, organization_id: ORGANIZATION_B, name: 'Fremder Kunde' },
  ],
});
const {
  getCustomerRelationshipBundle,
  createCustomerFollowUp,
  updateCustomerFollowUp,
  transitionCustomerFollowUp,
  saveCustomerCommunicationSettings,
  saveCustomerCommunicationPreference,
  evaluateCustomerCommunicationGuidance,
  recordCustomerCommunicationException,
} = await import('@/lib/customer-relationships/actions');

const followUp = { title: 'Rückruf', ownerUserId, dueAt: '2026-11-02T09:00:00.000Z' };
const preference = {
  channel: 'phone',
  purpose: 'marketing',
  state: 'disallowed',
} as const;
const guidance = { contactId: null, channel: 'phone', purpose: 'marketing' } as const;
const attemptKey = '83000000-0000-4000-8000-000000000007';
const callsFor = (clientId: string) =>
  [
    ['getCustomerRelationshipBundle', () => getCustomerRelationshipBundle(clientId)],
    ['createCustomerFollowUp', () => createCustomerFollowUp(clientId, followUp, attemptKey)],
    ['updateCustomerFollowUp', () => updateCustomerFollowUp(clientId, foreignFollowUpId, followUp)],
    [
      'transitionCustomerFollowUp',
      () => transitionCustomerFollowUp(clientId, foreignFollowUpId, 'completed'),
    ],
    [
      'saveCustomerCommunicationSettings',
      () => saveCustomerCommunicationSettings(clientId, { preferredChannel: 'email' }),
    ],
    ['saveCustomerCommunicationPreference', () => saveCustomerCommunicationPreference(clientId, preference)],
    [
      'evaluateCustomerCommunicationGuidance',
      () => evaluateCustomerCommunicationGuidance(clientId, guidance),
    ],
    [
      'recordCustomerCommunicationException',
      () =>
        recordCustomerCommunicationException(clientId, {
          ...guidance,
          reason: 'Kunde bat darum',
          attemptKey,
        }),
    ],
  ] as const;

// Field workers are refused before the service-role client exists.
signInAs(world, 'employee');
await assertRefused(world, callsFor(ownClientId), { success: false, error: 'not_authorized' }, 'none');

// Büro does not find another organization's customer and writes nothing.
signInAs(world, 'buero');
await assertRefused(world, callsFor(foreignClientId), { success: false, error: 'client_not_found' }, 'reads');

// An Anfrage the customer sent begins the timeline once, as the received entry; its first history entry adds none.
const requestId = '83000000-0000-4000-8000-000000000005';
const received = { request_number: 'ANF-2026-001', summary: 'Heizung' };
world.tables.client_requests = [
  {
    id: requestId,
    organization_id: ORGANIZATION_A,
    client_id: ownClientId,
    ...received,
    received_at: followUp.dueAt,
  },
];
world.tables.client_request_events = ['sent_by_customer', 'updated'].map((event_type, index) => ({
  id: `83000000-0000-4000-8000-00000000001${index}`,
  organization_id: ORGANIZATION_A,
  request_id: requestId,
  event_type,
  event_payload: {},
  created_at: followUp.dueAt,
  created_by: null,
  client_requests: { client_id: ownClientId, ...received },
}));
const bundle = await getCustomerRelationshipBundle(ownClientId);
assert.ok(bundle.success);
assert.deepEqual(
  bundle.data.timeline.items
    .map(({ kind }) => kind)
    .filter((kind) => kind.startsWith('request_'))
    .sort(),
  ['request_event', 'request_received'],
);

// Only an office member with access can take over a follow-up. One who lost it keeps the name and is marked for a new
// owner; the name of a person who has left stays hidden. Without the access the whole page fails, never a shorter list.
seedManagerAssignees(world.tables);
world.tables.client_follow_ups = [
  ...ASSIGNABLE_MANAGERS.map(({ userId }) => userId),
  SUSPENDED_ID,
  LEFT_ID,
].map((owner_user_id, index) => ({
  id: `83000000-0000-4000-8000-00000000002${index}`,
  organization_id: ORGANIZATION_A,
  client_id: ownClientId,
  title: followUp.title,
  status: 'open',
  due_at: followUp.dueAt,
  owner_user_id,
  source_type: null,
  source_id: null,
}));
const owned = await getCustomerRelationshipBundle(ownClientId);
assert.ok(owned.success, JSON.stringify(owned));
assert.deepEqual(owned.data.followUpOwners, ASSIGNABLE_MANAGERS);
assert.deepEqual(
  owned.data.followUps.map(({ ownerName, ownerIsActiveManager }) => [ownerName, ownerIsActiveManager]),
  [
    ['Anna Aktiv', true],
    ['Gesa Gesperrt', false],
    ['Ehemalige Zuständigkeit', false],
  ],
);
world.failingTables.add('employee_records');
assert.deepEqual(await getCustomerRelationshipBundle(ownClientId), { success: false, error: 'load_failed' });
world.failingTables.clear();

const invalid = { success: false, error: 'input_invalid' };
assert.deepEqual(await Reflect.apply(createCustomerFollowUp, null, [ownClientId, followUp]), invalid);
assert.deepEqual(await createCustomerFollowUp(ownClientId, followUp, 'broken'), invalid);
for (const [message, error] of [
  ['attempt_changed', 'attempt_changed'],
  ['not_authorized', 'not_authorized'],
  ['follow_up_not_found', 'create_failed'],
] as const) {
  world.rpc = () => ({ data: null, error: { code: 'P0001', message } });
  assert.deepEqual(await createCustomerFollowUp(ownClientId, followUp, attemptKey), {
    success: false,
    error,
  });
}

// The refused owner reaches the caller of a create and of an update.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'owner_not_found' } });
for (const refused of [
  await createCustomerFollowUp(ownClientId, followUp, attemptKey),
  await updateCustomerFollowUp(ownClientId, foreignFollowUpId, followUp),
])
  assert.deepEqual(refused, { success: false, error: 'owner_not_found' });

// On an own customer, a foreign follow-up is refused by the write function,
// which receives the caller's organization; one call, nothing else written.
refuseForeignIds(world, new Map([[foreignFollowUpId, 'client_follow_up_not_found']]));
const [, , update, transition] = callsFor(ownClientId);
await assertRefused(world, [update], { success: false, error: 'update_failed' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
await assertRefused(world, [transition], { success: false, error: 'transition_failed' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);

// A repeat after a lost answer writes nothing when the caller's own save already holds the values, and
// writes when it does not: a colleague's save, or other values.
refuseForeignIds(world, new Map());
const settingsRow = {
  id: '83000000-0000-4000-8000-000000000005',
  organization_id: ORGANIZATION_A,
  client_id: ownClientId,
  preferred_contact_id: null,
  preferred_channel: 'email',
  do_not_contact_instruction: null,
  contact_time_note: null,
  language_note: null,
  accessibility_note: null,
  source_note: null,
  updated_by: CALLER_ID,
  updated_at: '2026-11-02T09:00:00.000Z',
};
const preferenceRow = {
  id: '83000000-0000-4000-8000-000000000006',
  organization_id: ORGANIZATION_A,
  client_id: ownClientId,
  contact_id: null,
  ...preference,
  source_note: null,
  updated_by: CALLER_ID,
  updated_at: '2026-11-02T09:00:00.000Z',
};
const writesOf = async (updatedBy: string, repeat: boolean, state: 'allowed' | 'disallowed') => {
  world.tables.client_communication_settings = [{ ...settingsRow, updated_by: updatedBy }];
  world.tables.client_communication_preferences = [{ ...preferenceRow, updated_by: updatedBy }];
  world.rpcCalls.length = 0;
  const preferredChannel = state === 'disallowed' ? 'email' : 'phone';
  const saves = [
    await saveCustomerCommunicationSettings(ownClientId, { preferredChannel }, repeat),
    await saveCustomerCommunicationPreference(ownClientId, { ...preference, state }, repeat),
  ];
  assert.deepEqual(saves, [{ success: true }, { success: true }]);
  return world.rpcCalls.map((call) => call.name);
};
const bothWrites = ['save_client_communication_settings', 'set_client_communication_preference'];
assert.deepEqual(await writesOf(CALLER_ID, true, 'disallowed'), []);
assert.deepEqual(await writesOf(CALLER_ID, false, 'disallowed'), bothWrites);
assert.deepEqual(await writesOf(CALLER_ID, true, 'allowed'), bothWrites);
assert.deepEqual(await writesOf(ownerUserId, true, 'disallowed'), bothWrites);

// The database stores the save and its answer to the server is lost: the first press reports a failure,
// and the next one finds the values stored and leaves the one history entry.
const history: string[] = [];
world.tables.client_communication_settings = [];
world.tables.client_communication_preferences = [];
world.rpc = ({ name }) => {
  history.push(name);
  if (name === 'save_client_communication_settings')
    world.tables.client_communication_settings = [settingsRow];
  else world.tables.client_communication_preferences = [preferenceRow];
  return { data: null, error: { message: 'The operation timed out.' } };
};
// The form sends every note it shows, the empty ones too, and the database keeps those as null.
const settingsAsSent = {
  preferredContactId: undefined,
  preferredChannel: 'email',
  doNotContactInstruction: '',
  contactTimeNote: '',
  languageNote: ' ',
  accessibilityNote: '',
  sourceNote: '',
} as const;
const preferenceAsSent = { ...preference, sourceNote: '' };
for (const [repeat, answer] of [
  [false, { success: false, error: 'save_failed' }],
  [true, { success: true }],
] as const) {
  assert.deepEqual(await saveCustomerCommunicationSettings(ownClientId, settingsAsSent, repeat), answer);
  assert.deepEqual(await saveCustomerCommunicationPreference(ownClientId, preferenceAsSent, repeat), answer);
}
assert.deepEqual(history, bothWrites);

// The customer's own number names no Ansprechpartner: the check answers by the customer's rules, and a
// reasoned exception is stored without one. The database stand-in answers a stored attempt first and
// refuses a new one without a warning, where there is nothing to except (supabase/tests/customer_relationships.sql).
const storedAttempts = new Map<unknown, unknown>();
let answerLost = false;
world.rpc = ({ args }) => {
  const refusal = (message: string) => ({ data: null, error: { code: 'P0001', message } });
  const stored = storedAttempts.get(args.p_attempt_key);
  if (stored !== undefined && stored !== args.p_reason) return refusal('attempt_changed');
  if (stored === undefined && Array.isArray(args.p_warnings) && args.p_warnings.length === 0)
    return refusal('exception_not_required');
  storedAttempts.set(args.p_attempt_key, args.p_reason);
  return { data: null, error: answerLost ? { message: 'The operation timed out.' } : null };
};
world.rpcCalls.length = 0;
const ownNumber = { contactId: null, channel: 'phone', purpose: 'appointment_service' } as const;
const exception = { ...ownNumber, reason: 'Notdienst', attemptKey };
world.tables.client_communication_settings = [];
world.tables.client_communication_preferences = [];
assert.deepEqual(await evaluateCustomerCommunicationGuidance(ownClientId, ownNumber), {
  success: true,
  data: { state: 'unknown', source: 'unconfigured', warnings: [] },
});
assert.deepEqual(await recordCustomerCommunicationException(ownClientId, exception), {
  success: false,
  error: 'exception_not_required',
});
assert.equal(storedAttempts.size, 0);
world.rpcCalls.length = 0;
world.tables.client_communication_preferences = [{ ...preferenceRow, purpose: 'appointment_service' }];
assert.deepEqual(await evaluateCustomerCommunicationGuidance(ownClientId, ownNumber), {
  success: true,
  data: { state: 'disallowed', source: 'customer', warnings: ['disallowed_channel'] },
});
answerLost = true;
assert.deepEqual(await recordCustomerCommunicationException(ownClientId, exception), {
  success: false,
  error: 'save_failed',
});
assert.deepEqual(
  world.rpcCalls.map(({ name, args }) => [
    name,
    args.p_contact_id,
    args.p_warnings,
    args.p_reason,
    args.p_attempt_key,
  ]),
  [['record_client_communication_exception', null, ['disallowed_channel'], 'Notdienst', attemptKey]],
);
// The repeat is answered as saved although a colleague lifted the preference since; another reason is not.
answerLost = false;
world.tables.client_communication_preferences = [];
assert.deepEqual(await recordCustomerCommunicationException(ownClientId, exception), { success: true });
assert.deepEqual(
  await recordCustomerCommunicationException(ownClientId, { ...exception, reason: 'Rückfrage' }),
  { success: false, error: 'attempt_changed' },
);
assert.equal(storedAttempts.size, 1);

// Once the follow-up is saved the answer is a success, also when every read behind the write would fail:
// a reported failure makes the office create it again.
world.tables.client_follow_ups = [];
world.rpc = ({ name, args }) => {
  assert.equal(name, 'create_client_follow_up_once');
  assert.deepEqual(args, {
    p_organization_id: ORGANIZATION_A,
    p_actor_id: CALLER_ID,
    p_attempt_key: attemptKey,
    p_client_id: ownClientId,
    p_values: {
      title: followUp.title,
      note: '',
      owner_user_id: ownerUserId,
      due_at: followUp.dueAt,
      source_type: 'site',
      source_id: ownClientId,
    },
  });
  const saved = { id: attemptKey, status: 'open', source_type: 'site', source_id: ownClientId };
  world.tables.client_follow_ups?.push(saved);
  for (const table of ['organization_members', 'profiles', 'client_sites']) world.failingTables.add(table);
  return { data: saved, error: null };
};
const siteFollowUp = { ...followUp, sourceType: 'site', sourceId: ownClientId } as const;
assert.deepEqual(await createCustomerFollowUp(ownClientId, siteFollowUp, attemptKey), { success: true });
assert.equal(world.tables.client_follow_ups.length, 1);
