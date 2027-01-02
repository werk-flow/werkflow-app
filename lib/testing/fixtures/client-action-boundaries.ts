// Actual customer actions over the in-memory database: a field worker creates,
// changes, archives, restores, deletes and opens no customer and lists none of
// its contacts and sites before any database access, even for the customer of
// an own assigned job; a customer or contact of another organization is not
// found, and its row stays as it was. Deleting a linked customer answers what
// links to it.
// Creating a customer lists only likely duplicates of the caller's own
// organization and saves nothing while one matches, unless confirmed.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const foreignClientId = '8d000000-0000-4000-8000-000000000001';
const foreignContactId = '8d000000-0000-4000-8000-000000000002';
const ownClientId = '8d000000-0000-4000-8000-000000000003';
const ownJobId = '8d000000-0000-4000-8000-000000000004';

const world = installActionWorld({
  clients: [
    { id: foreignClientId, organization_id: ORGANIZATION_B, name: 'Fremder Kunde', phone: '030 4440123' },
    { id: ownClientId, organization_id: ORGANIZATION_A, name: 'Eigener Kunde', phone: '040 5550123' },
  ],
  client_contacts: [
    { id: foreignContactId, organization_id: ORGANIZATION_B, client_id: foreignClientId, name: 'Frau Fremd' },
  ],
  // The caller's own assigned job of an own customer: the assignment still opens no customer list.
  jobs: [
    {
      id: ownJobId,
      organization_id: ORGANIZATION_A,
      client_id: ownClientId,
      'job_assignments.user_id': CALLER_ID,
    },
  ],
});
const {
  archiveClient,
  createClient,
  deleteClient,
  getClientDetail,
  getClientRelations,
  restoreClient,
  updateClient,
  updateClientContact,
} = await import('@/lib/clients/actions');

const managerCalls = [
  ['createClient', () => createClient({ name: 'Neukunde', clientType: 'privat' })],
  [
    'updateClient',
    () => updateClient(foreignClientId, { name: 'Umbenannt', expected: { name: 'Fremder Kunde' } }),
  ],
  ['deleteClient', () => deleteClient(foreignClientId)],
  ['getClientDetail', () => getClientDetail(foreignClientId)],
  ['updateClientContact', () => updateClientContact(foreignContactId, { name: 'Umbenannt' })],
  ['archiveClient', () => archiveClient(foreignClientId)],
  ['restoreClient', () => restoreClient(foreignClientId)],
] as const;
const relations = [
  ['getClientRelations', () => getClientRelations(ownClientId)],
  ['getClientRelations', () => getClientRelations(foreignClientId)],
] as const;

// Field workers are refused before the service-role client exists.
signInAs(world, 'employee');
await assertRefused(
  world,
  [...managerCalls, ...relations],
  { success: false, error: 'not_authorized' },
  'none',
);

// Büro does not find another organization's customer or contact.
signInAs(world, 'buero');
await assertRefused(
  world,
  [managerCalls[1], managerCalls[2], managerCalls[5], managerCalls[6]],
  { success: false, error: 'client_not_found' },
  'reads',
);
// The contact is found by update_client_contact inside the caller's organization only.
refuseForeignIds(world, new Map([[foreignContactId, 'contact_not_found']]));
await assertRefused(world, [managerCalls[4]], { success: false, error: 'contact_not_found' }, 'one-call');
await assertRefused(world, [managerCalls[3]], { success: false, error: 'not_found' }, 'reads');
// Another organization's customer lists none of its contacts or sites.
assert.deepEqual(await getClientRelations(foreignClientId), { success: true, contacts: [], sites: [] });

// An own customer with work stays, and the refusal names its links
// (delete_unlinked_client in supabase/tests/client_archive_history.sql).
world.rpc = ({ name, args }) =>
  name === 'delete_unlinked_client' &&
  args.p_client_id === ownClientId &&
  args.p_organization_id === ORGANIZATION_A
    ? { data: { deleted: false, links: { jobs: 1 } }, error: null }
    : { data: null, error: { message: 'unexpected call' } };
const beforeLinkedDelete = JSON.stringify(world.tables);
assert.deepEqual(await deleteClient(ownClientId), {
  success: false,
  error: 'client_has_history',
  links: { jobs: 1 },
});
assert.equal(JSON.stringify(world.tables), beforeLinkedDelete);

// find_client_duplicates as supabase/tests/client_duplicates.sql proves it,
// reduced to an equal phone: only the passed organization's customers compare.
world.rpc = ({ name, args }) =>
  name === 'find_client_duplicates'
    ? {
        data: tableRows(world, 'clients')
          .filter(
            (client) => client.organization_id === args.p_organization_id && client.phone === args.p_phone,
          )
          .map((client) => ({ client_id: client.id, client_name: client.name, matched_on: ['phone'] })),
        error: null,
      }
    : { data: null, error: { message: 'unexpected call' } };
const clientCount = (): number => tableRows(world, 'clients').length;

// The other organization's customer with the same phone is no duplicate: the
// lookup asks with the session's organization only, and the customer saves.
world.rpcCalls.length = 0;
const beforeForeignTwin = clientCount();
const foreignTwin = await createClient({ name: 'Neukundin', clientType: 'privat', phone: '030 4440123' });
assert.ok(foreignTwin.success, JSON.stringify(foreignTwin));
assert.equal(foreignTwin.client.organizationId, ORGANIZATION_A);
assert.equal(clientCount(), beforeForeignTwin + 1);
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id]),
  [['find_client_duplicates', ORGANIZATION_A]],
);

// A customer of the own organization with the same phone holds the first save
// and is listed with its reason; nothing is written.
const beforeOwnTwin = clientCount();
assert.deepEqual(await createClient({ name: 'Neukundin', clientType: 'privat', phone: '040 5550123' }), {
  success: false,
  error: 'possible_duplicates',
  matches: [{ clientId: ownClientId, clientName: 'Eigener Kunde', matchedOn: ['phone'] }],
  moreMatches: false,
});
assert.equal(clientCount(), beforeOwnTwin);

// The confirmed save creates the customer without asking again.
world.rpcCalls.length = 0;
const confirmed = await createClient({ name: 'Neukundin', clientType: 'privat', phone: '040 5550123' }, true);
assert.ok(confirmed.success, JSON.stringify(confirmed));
assert.equal(clientCount(), beforeOwnTwin + 1);
assert.deepEqual(world.rpcCalls, []);

// A failed lookup is no empty one: the save refuses and writes nothing.
world.rpc = () => ({ data: null, error: { message: 'connection failure' } });
const beforeFailedLookup = clientCount();
assert.deepEqual(await createClient({ name: 'Neukundin', clientType: 'privat' }), {
  success: false,
  error: 'load_failed',
});
assert.equal(clientCount(), beforeFailedLookup);

// The other organization's manager sees the twin in its own organization only.
signInAs(world, 'buero', ORGANIZATION_B);
world.rpc = ({ name, args }) =>
  name === 'find_client_duplicates'
    ? {
        data: tableRows(world, 'clients')
          .filter(
            (client) => client.organization_id === args.p_organization_id && client.phone === args.p_phone,
          )
          .map((client) => ({ client_id: client.id, client_name: client.name, matched_on: ['phone'] })),
        error: null,
      }
    : { data: null, error: { message: 'unexpected call' } };
assert.deepEqual(await createClient({ name: 'Neukundin', clientType: 'privat', phone: '030 4440123' }), {
  success: false,
  error: 'possible_duplicates',
  matches: [{ clientId: foreignClientId, clientName: 'Fremder Kunde', matchedOn: ['phone'] }],
  moreMatches: false,
});

// Invoice delivery details stay on the manager-only customer record.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    [
      'invoice delivery save',
      () =>
        updateClient(ownClientId, { invoiceEmail: 'rechnung@lindenhof.example', invoiceDelivery: 'post' }),
    ],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    [
      'foreign invoice delivery save',
      () => updateClient(foreignClientId, { invoiceEmail: 'rechnung@lindenhof.example' }),
    ],
  ],
  { success: false, error: 'client_not_found' },
  'reads',
);
for (const invoiceEmail of [
  'kein Postfach',
  'a@example.com,b@example.com',
  'a'.repeat(250) + '@example.com',
  'a'.repeat(65) + '@example.com',
]) {
  assert.deepEqual(
    await createClient({ name: 'Invoice address', clientType: 'privat', invoiceEmail }, true),
    { success: false, error: 'invalid_input' },
  );
  assert.deepEqual(await updateClient(ownClientId, { invoiceEmail }), {
    success: false,
    error: 'invalid_input',
  });
}
world.rpc = ({ name, args }) => {
  assert.equal(name, 'update_client_master');
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.deepEqual(args.p_changes, { invoice_email: null, invoice_delivery: 'email' });
  return {
    data: {
      id: ownClientId,
      organization_id: ORGANIZATION_A,
      invoice_email: null,
      invoice_delivery: 'email',
    },
    error: null,
  };
};
assert.ok((await updateClient(ownClientId, { invoiceEmail: '', invoiceDelivery: 'email' })).success);

// Only the changed fields and their opened values reach the locked comparison.
world.revalidations.length = 0;
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'client_changed' } });
assert.deepEqual(
  await updateClient(ownClientId, {
    sourceNumber: ' X-1 ',
    invoiceDelivery: 'post',
    notes: '',
    expected: { sourceNumber: null, invoiceDelivery: 'email', notes: ' Office ' },
  }),
  { success: false, error: 'client_changed' },
);
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'update_client_master',
  args: {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
    p_client_id: ownClientId,
    p_changes: {
      source_number: 'X-1',
      invoice_delivery: 'post',
      notes: null,
      _expected: { source_number: null, invoice_delivery: 'email', notes: ' Office ' },
    },
  },
});
assert.deepEqual(world.revalidations, [], 'a refusal must not refresh the list under the open dialog');
const unknownField = { name: 'Alpha', expected: { name: 'Beta', organizationId: ORGANIZATION_B } };
await assertRefused(
  world,
  [['unknown opened field', () => updateClient(ownClientId, unknownField)]],
  { success: false, error: 'invalid_input' },
  'none',
);
await assertRefused(
  world,
  [['unchanged customer', () => updateClient(ownClientId, { expected: {} })]],
  { success: false, error: 'no_changes' },
  'reads',
);

// An emptied optional field is stored as null, never as an empty string.
world.revalidations.length = 0;
world.rpc = ({ name, args }) => {
  assert.equal(name, 'update_client_master');
  assert.deepEqual(args.p_changes, { email: null, phone: null, address: null, notes: null });
  return { data: { id: ownClientId, organization_id: ORGANIZATION_A }, error: null };
};
assert.ok((await updateClient(ownClientId, { email: '', phone: ' ', address: '', notes: '\n' })).success);
assert.deepEqual(world.revalidations, ['/kunden']);
// The name stays required: a blank one writes nothing.
await assertRefused(
  world,
  [['blank name save', () => updateClient(ownClientId, { name: ' ' })]],
  { success: false, error: 'name_required' },
  'reads',
);
const deliveryClient = await createClient(
  {
    name: 'Invoice address',
    clientType: 'privat',
    invoiceEmail: ' rechnung@lindenhof.example ',
    invoiceDelivery: 'post',
  },
  true,
);
assert.ok(deliveryClient.success);
assert.equal(deliveryClient.client.invoiceEmail, 'rechnung@lindenhof.example');
assert.equal(deliveryClient.client.invoiceDelivery, 'post');

// The list's preview of one customer is the office's, and only of the own organization.
const { getCustomerPreview } = await import('@/lib/clients/preview-read');
const previewCalls = [
  ['getCustomerPreview', () => getCustomerPreview(ownClientId)],
  ['getCustomerPreview', () => getCustomerPreview(foreignClientId)],
] as const;
signInAs(world, 'employee');
await assertRefused(world, previewCalls, { success: false, error: 'not_authorized' }, 'none');

// Each kind of row, once more under the same customer id in the other organization.
const inBoth = (name: string, row: Record<string, unknown>) =>
  [ORGANIZATION_A, ORGANIZATION_B].map((organization_id) => ({
    id: `${name}-${organization_id}`,
    organization_id,
    client_id: ownClientId,
    created_at: '2026-11-01T08:00:00.000Z',
    ...row,
  }));
const ownOnly = (name: string) => `${name}-${ORGANIZATION_A}`;
const contacts = ['eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs'];
Object.assign(world.tables, {
  jobs: [
    ...inBoth('spät', { status: 'nicht_bearbeitet', planned_date: '2027-03-02' }),
    ...inBoth('bald', { status: 'in_bearbeitung', planned_date: '2027-03-01' }),
    ...inBoth('geparkt', { status: 'geparkt', planned_date: null }),
    ...inBoth('fertig', { status: 'fertig', planned_date: '2026-01-01' }),
  ],
  projects: [],
  job_assignments: [],
  planning_occurrences: [],
  client_contacts: contacts.flatMap((name) => inBoth(name, { name, is_active: true })),
  client_sites: [],
  client_communication_settings: inBoth('vorgabe', { do_not_contact_instruction: 'Erst im Büro fragen' }),
  // In the order the database returns them, which this one leaves alone.
  client_follow_ups: [
    ...inBoth('erledigt', { status: 'completed', due_at: '2026-11-01T08:00:00.000Z' }),
    ...inBoth('offen', { status: 'open', due_at: '2026-12-01T08:00:00.000Z', owner_user_id: 'ehemalig' }),
  ],
  organization_members: [{ organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'buero' }],
  profiles: [{ id: CALLER_ID, first_name: 'Anna', last_name: 'Büro' }],
});
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(world, [previewCalls[1]], { success: false, error: 'client_not_found' }, 'reads');
  const read = await getCustomerPreview(ownClientId);
  assert.ok(read.success, JSON.stringify(read));
  const { preview } = read;
  // What comes next stands first, the parked last, and the finished stays out.
  assert.deepEqual(
    preview.work.map(({ record }) => record.id),
    ['bald', 'spät', 'geparkt'].map(ownOnly),
  );
  assert.deepEqual([preview.workTotal, preview.hasFinishedWork], [3, true]);
  // The first five, with the number of all.
  assert.equal(preview.contacts.length, 5);
  assert.ok(preview.contacts.every(({ contact }) => contact.organizationId === ORGANIZATION_A));
  assert.equal(preview.contactTotal, 6);
  assert.equal(preview.doNotContact, 'Erst im Büro fragen');
  // The open follow-up, whose owner is no manager any more.
  assert.equal(preview.nextFollowUp?.id, ownOnly('offen'));
  assert.equal(preview.nextFollowUp?.ownerIsActiveManager, false);
}
// One failed part fails the preview: it never says that nobody comes or that nothing is due.
for (const table of [
  'client_contacts',
  'client_follow_ups',
  'client_communication_settings',
  'jobs',
  'planning_occurrences',
]) {
  world.failingTables.add(table);
  const failed = await getCustomerPreview(ownClientId);
  assert.equal(failed.success, false, table);
  world.failingTables.delete(table);
}
