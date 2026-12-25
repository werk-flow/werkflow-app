// Actual customer follow-up and communication actions over the in-memory
// database: a field worker is refused before any database access, a customer
// of another organization is not found before any write, and a follow-up of
// another organization is refused by the one call that names the caller's. A
// saved follow-up answers a success.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';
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
const callsFor = (clientId: string) =>
  [
    ['getCustomerRelationshipBundle', () => getCustomerRelationshipBundle(clientId)],
    ['createCustomerFollowUp', () => createCustomerFollowUp(clientId, followUp)],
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
      () => recordCustomerCommunicationException(clientId, { ...guidance, reason: 'Kunde bat darum' }),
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
  client_requests: received,
  'client_requests.client_id': ownClientId,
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

// On an own customer, a foreign follow-up is refused by the write function,
// which receives the caller's organization; one call, nothing else written.
refuseForeignIds(world, new Map([[foreignFollowUpId, 'client_follow_up_not_found']]));
const [, , update, transition] = callsFor(ownClientId);
await assertRefused(world, [update], { success: false, error: 'update_failed' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
await assertRefused(world, [transition], { success: false, error: 'transition_failed' }, 'one-call');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);

// Once the follow-up is saved the answer is a success, also when every read behind the write would fail:
// a reported failure makes the office create it again.
world.tables.client_follow_ups = [];
world.rpc = ({ name, args }) => {
  assert.equal(name, 'create_client_follow_up');
  world.tables.client_follow_ups?.push({ id: foreignFollowUpId, title: args.p_title, status: 'open' });
  for (const table of ['organization_members', 'profiles', 'client_sites']) world.failingTables.add(table);
  return { data: { id: foreignFollowUpId, status: 'open', source_type: 'site' }, error: null };
};
const siteFollowUp = { ...followUp, sourceType: 'site', sourceId: ownClientId } as const;
assert.deepEqual(await createCustomerFollowUp(ownClientId, siteFollowUp), { success: true });
assert.equal(world.tables.client_follow_ups.length, 1);
