// The stored wholesaler logins (werk-flow/werkflow-planning#756), driven
// through the real actions and readers: only Admin sets, replaces or removes a
// login of their own organization, a foreign organization's id is refused,
// and no action or reader returns a secret. Made-up wholesalers and a key
// generated per run only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  listProfileReferencesInWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

process.env.WHOLESALER_ACCESS_KEY = `1:${randomBytes(32).toString('base64')}`;

const SUPPLIER_A = '47700000-0000-4000-8000-000000000030';
const SUPPLIER_A_OTHER = '47700000-0000-4000-8000-000000000031';
const SUPPLIER_B = '47700000-0000-4000-8000-000000000032';
const PASSWORD = 'Nordrohr-Testpasswort-7';
const CLIENT_SECRET = 'Nordrohr-Client-Geheimnis-9';
const FORMER_ADMIN = '30000000-0000-4000-8000-0000000000f1';
const OTHER_CONNECTION = '47700000-0000-4000-8000-0000000000c1';

const world = installActionWorld({
  inventory_suppliers: [
    { id: SUPPLIER_A, organization_id: ORGANIZATION_A, name: 'Großhandel Nordrohr' },
    { id: SUPPLIER_A_OTHER, organization_id: ORGANIZATION_A, name: 'Großhandel Westrohr' },
    { id: SUPPLIER_B, organization_id: ORGANIZATION_B, name: 'Großhandel Nordrohr' },
  ],
  inventory_supplier_connections: [],
  profiles: [
    { id: CALLER_ID, first_name: 'Anna', last_name: 'Admin', email: 'anna@example.test' },
    // A former Admin without a name: their current email never reaches the old organization.
    { id: FORMER_ADMIN, first_name: null, last_name: null, email: 'former-admin@example.test' },
  ],
});
const { saveWholesalerConnection, removeWholesalerConnection } = await import(
  '@/lib/wholesaler-access/connection-actions'
);
const { readWholesalerAccessFlags, readWholesalerConnectionSettings } = await import(
  '@/lib/wholesaler-access/connection-read'
);
const { openWholesalerLogin } = await import('@/lib/wholesaler-access/connection-open');
const { openSecret } = await import('@/lib/wholesaler-access/secret-box');

const newLogin = {
  organizationId: ORGANIZATION_A,
  wholesalerKey: 'nordrohr',
  supplier: { kind: 'existing', supplierId: SUPPLIER_A },
  expectedConnectionId: null,
  expectedRevision: null,
  userName: 'sonnenberg',
  customerNumber: '40711',
  password: PASSWORD,
  clientSecret: { kind: 'set', value: CLIENT_SECRET },
} as const;

let saves = 0;
/** The save function's effect on the world, as the migration's function writes it; each save moves the revision. */
function storeSavedRow(args: Record<string, unknown>): void {
  const rows = tableRows(world, 'inventory_supplier_connections');
  const existing = rows.find(
    (row) => row.organization_id === args.p_organization_id && row.wholesaler_key === args.p_wholesaler_key,
  );
  const now = new Date(Date.UTC(2026, 11, 4, 9, 0, saves++)).toISOString();
  const row = existing ?? { id: crypto.randomUUID(), password_set_at: now, password_set_by: CALLER_ID };
  Object.assign(row, {
    organization_id: args.p_organization_id,
    supplier_id: args.p_supplier_id,
    wholesaler_key: args.p_wholesaler_key,
    user_name: args.p_user_name,
    customer_number: args.p_customer_number,
    updated_at: now,
  });
  if (args.p_password_ciphertext !== null) {
    Object.assign(row, {
      password_ciphertext: args.p_password_ciphertext,
      password_key_version: args.p_password_key_version,
      password_set_at: now,
      password_set_by: args.p_actor_id,
    });
  }
  if (args.p_client_secret !== 'keep') {
    const set = args.p_client_secret === 'set';
    Object.assign(row, {
      client_secret_ciphertext: set ? args.p_client_secret_ciphertext : null,
      client_secret_key_version: set ? args.p_client_secret_key_version : null,
      client_secret_set_at: set ? now : null,
      client_secret_set_by: set ? args.p_actor_id : null,
    });
  }
  if (!existing) rows.push(row);
}
const saveInWorld: typeof world.rpc = ({ name, args }) => {
  if (name === 'list_profile_references') return listProfileReferencesInWorld(world, args);
  storeSavedRow(args);
  return { data: null, error: null };
};
world.rpc = saveInWorld;

// Büro and employees neither set, replace nor remove a login.
for (const role of ['buero', 'employee'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    [
      ['saveWholesalerConnection', () => saveWholesalerConnection(newLogin)],
      [
        'removeWholesalerConnection',
        () =>
          removeWholesalerConnection({
            organizationId: ORGANIZATION_A,
            wholesalerKey: 'nordrohr',
            connectionId: OTHER_CONNECTION,
            revision: '2026-12-04T09:00:00.000Z',
          }),
      ],
    ],
    { success: false, error: 'not_authorized' },
    'none',
  );
}

// An Admin of A is refused for B's organization.
signInAs(world, 'admin');
await assertRefused(
  world,
  [
    [
      'saveWholesalerConnection',
      () => saveWholesalerConnection({ ...newLogin, organizationId: ORGANIZATION_B }),
    ],
    [
      'removeWholesalerConnection',
      () =>
        removeWholesalerConnection({
          organizationId: ORGANIZATION_B,
          wholesalerKey: 'nordrohr',
          connectionId: OTHER_CONNECTION,
          revision: '2026-12-04T09:00:00.000Z',
        }),
    ],
  ],
  { success: false, error: 'not_a_member' },
  'none',
);

// A wholesaler the deployment does not offer is refused before any write.
assert.deepEqual(await saveWholesalerConnection({ ...newLogin, wholesalerKey: 'unbekannt' }), {
  success: false,
  error: 'unknown_wholesaler',
});
assert.deepEqual(await saveWholesalerConnection({ ...newLogin, password: null }), {
  success: false,
  error: 'password_required',
});
// The shop takes 50 characters a login field: a longer password it is sent is refused before any write.
assert.deepEqual(await saveWholesalerConnection({ ...newLogin, password: 'p'.repeat(51) }), {
  success: false,
  error: 'login_too_long',
});
assert.equal(world.rpcCalls.length, 0);

// Without the server key, saving stops with its named reason and writes nothing.
const key = process.env.WHOLESALER_ACCESS_KEY;
delete process.env.WHOLESALER_ACCESS_KEY;
assert.deepEqual(await saveWholesalerConnection(newLogin), { success: false, error: 'access_key_missing' });
assert.equal(world.rpcCalls.length, 0);
process.env.WHOLESALER_ACCESS_KEY = key;

// B's supplier id reaches the one save function, whose foreign key refuses it
// (supabase/tests/inventory_supplier_connections.sql); the action names the refusal.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'supplier_not_found' } });
assert.deepEqual(
  await saveWholesalerConnection({ ...newLogin, supplier: { kind: 'existing', supplierId: SUPPLIER_B } }),
  { success: false, error: 'supplier_not_found' },
);
world.rpc = saveInWorld;

// An Admin sets the login: the answer carries no secret, the database gets only ciphertext.
world.rpcCalls.length = 0;
assert.deepEqual(await saveWholesalerConnection(newLogin), { success: true });
const [setCall] = world.rpcCalls;
assert.ok(setCall);
assert.equal(setCall.args.p_organization_id, ORGANIZATION_A);
assert.equal(setCall.args.p_actor_id, CALLER_ID);
assert.equal(setCall.args.p_supplier_id, SUPPLIER_A);
assert.equal(setCall.args.p_supplier_name, null);
assert.ok(
  !JSON.stringify(setCall.args).includes(PASSWORD),
  'the password reached the database in plain text',
);
assert.ok(!JSON.stringify(setCall.args).includes(CLIENT_SECRET), 'the client secret reached the database');
const passwordCiphertext = String(setCall.args.p_password_ciphertext);
assert.deepEqual(
  openSecret(
    { ciphertext: passwordCiphertext, keyVersion: Number(setCall.args.p_password_key_version) },
    { organizationId: ORGANIZATION_A, supplierId: SUPPLIER_A, field: 'password' },
  ),
  { ok: true, value: PASSWORD },
);

const storedId = String(tableRows(world, 'inventory_supplier_connections')[0]?.id);
const storedRevision = String(tableRows(world, 'inventory_supplier_connections')[0]?.updated_at);

// Replacing keeps the stored supplier, whatever the form sends; a null password keeps the stored one.
world.rpcCalls.length = 0;
assert.deepEqual(
  await saveWholesalerConnection({
    ...newLogin,
    supplier: { kind: 'existing', supplierId: SUPPLIER_A_OTHER },
    expectedConnectionId: storedId,
    expectedRevision: storedRevision,
    userName: 'sonnenberg-buero',
    password: null,
    clientSecret: { kind: 'remove' },
  }),
  { success: true },
);
assert.equal(world.rpcCalls[0]?.args.p_supplier_id, SUPPLIER_A);
assert.equal(world.rpcCalls[0]?.args.p_password_ciphertext, null);
assert.equal(world.rpcCalls[0]?.args.p_client_secret, 'remove');
assert.equal(world.rpcCalls[0]?.args.p_expected_connection_id, storedId);
// The revision the form showed reaches the save, which refuses another one under the row lock
// (supabase/tests/inventory_supplier_connections.sql).
assert.equal(world.rpcCalls[0]?.args.p_expected_revision, storedRevision);

// A form that showed no login, or another one that was removed and recreated
// meanwhile, never overwrites the one stored now.
world.rpcCalls.length = 0;
assert.deepEqual(await saveWholesalerConnection(newLogin), { success: false, error: 'connection_changed' });
assert.deepEqual(await saveWholesalerConnection({ ...newLogin, expectedConnectionId: OTHER_CONNECTION }), {
  success: false,
  error: 'connection_changed',
});
assert.equal(world.rpcCalls.length, 0);

// Without the server key, not even the user name of a stored login changes.
delete process.env.WHOLESALER_ACCESS_KEY;
assert.deepEqual(
  await saveWholesalerConnection({
    ...newLogin,
    expectedConnectionId: storedId,
    expectedRevision: storedRevision,
    password: null,
    clientSecret: { kind: 'keep' },
  }),
  { success: false, error: 'access_key_missing' },
);
assert.equal(world.rpcCalls.length, 0);
process.env.WHOLESALER_ACCESS_KEY = key;

// Nobody reads a secret back: Admin's settings and Büro's flags carry none.
Object.assign(tableRows(world, 'inventory_supplier_connections')[0] ?? {}, {
  client_secret_ciphertext: 'c2VjcmV0',
  client_secret_key_version: 1,
  client_secret_set_at: '2026-12-04T09:00:00Z',
  client_secret_set_by: FORMER_ADMIN,
});
const context = { userId: CALLER_ID, orgId: ORGANIZATION_A, role: 'admin', isManagerOrAbove: true } as const;
const settings = await readWholesalerConnectionSettings(context);
const shown = JSON.stringify(settings);
for (const secret of [PASSWORD, passwordCiphertext, 'ciphertext', 'c2VjcmV0', 'former-admin@example.test'])
  assert.ok(!shown.includes(secret), `the settings read showed ${secret}`);
assert.equal(
  settings.wholesalers.find((entry) => entry.key === 'nordrohr')?.connection?.password?.setByName,
  'Anna Admin',
);
assert.equal(
  settings.wholesalers.find((entry) => entry.key === 'nordrohr')?.connection?.clientSecret?.setByName,
  'ehemaliges Mitglied',
);
const flags = await readWholesalerAccessFlags({ ...context, role: 'buero' });
assert.deepEqual(
  flags.find((flag) => flag.key === 'nordrohr'),
  {
    key: 'nordrohr',
    name: 'Großhandel Nordrohr',
    connected: true,
  },
);
await assert.rejects(readWholesalerConnectionSettings({ ...context, role: 'buero' }), /not_authorized/);
await assert.rejects(
  readWholesalerAccessFlags({ ...context, role: 'employee', isManagerOrAbove: false }),
  /not_authorized/,
);

// The login opens only on the server for Admin and Büro, never for an employee.
assert.deepEqual(
  await openWholesalerLogin({ ...context, role: 'employee', isManagerOrAbove: false }, 'nordrohr', 'shop'),
  { success: false, error: 'not_authorized' },
);
// A ciphertext sealed for no row fails closed, never as an empty secret.
assert.deepEqual(await openWholesalerLogin({ ...context, role: 'buero' }, 'nordrohr', 'price-service'), {
  success: false,
  error: 'secret_unreadable',
});
// The shop posts no client secret, so one that does not open never stops it.
const forShop = await openWholesalerLogin({ ...context, role: 'buero' }, 'nordrohr', 'shop');
assert.ok(forShop.success);
assert.equal(forShop.login.password, PASSWORD);
assert.equal(forShop.login.clientSecret, null);
Object.assign(tableRows(world, 'inventory_supplier_connections')[0] ?? {}, {
  client_secret_ciphertext: null,
  client_secret_key_version: null,
  client_secret_set_at: null,
  client_secret_set_by: null,
});
const opened = await openWholesalerLogin({ ...context, role: 'buero' }, 'nordrohr', 'price-service');
assert.ok(opened.success);
assert.equal(opened.login.password, PASSWORD);
assert.equal(opened.login.userName, 'sonnenberg-buero');
assert.equal(opened.login.clientSecret, null);
// A's ciphertext moved to B's row does not open there.
tableRows(world, 'inventory_supplier_connections').push({
  ...tableRows(world, 'inventory_supplier_connections')[0],
  id: crypto.randomUUID(),
  organization_id: ORGANIZATION_B,
  supplier_id: SUPPLIER_B,
});
assert.deepEqual(await openWholesalerLogin({ ...context, orgId: ORGANIZATION_B }, 'nordrohr', 'shop'), {
  success: false,
  error: 'secret_unreadable',
});

const rowA = () => tableRows(world, 'inventory_supplier_connections')[0] ?? {};
const earlierRevision = String(rowA().updated_at);
// A confirmation that named another login removes nothing.
assert.deepEqual(
  await removeWholesalerConnection({
    organizationId: ORGANIZATION_A,
    wholesalerKey: 'nordrohr',
    connectionId: OTHER_CONNECTION,
    revision: earlierRevision,
  }),
  { success: false, error: 'connection_changed' },
);
// Another Admin saves a replacement password after the confirmation opened: the
// confirmation's earlier revision removes nothing, and the replacement stays.
assert.deepEqual(
  await saveWholesalerConnection({
    ...newLogin,
    expectedConnectionId: storedId,
    expectedRevision: earlierRevision,
    password: 'Nordrohr-Ersatzpasswort-8',
    clientSecret: { kind: 'keep' },
  }),
  { success: true },
);
const replacement = String(rowA().password_ciphertext);
assert.notEqual(String(rowA().updated_at), earlierRevision);
assert.deepEqual(
  await removeWholesalerConnection({
    organizationId: ORGANIZATION_A,
    wholesalerKey: 'nordrohr',
    connectionId: storedId,
    revision: earlierRevision,
  }),
  { success: false, error: 'connection_changed' },
);
assert.equal(rowA().organization_id, ORGANIZATION_A);
assert.equal(rowA().password_ciphertext, replacement);
// An Admin removes A's login; B's row of the same wholesaler stays.
assert.deepEqual(
  await removeWholesalerConnection({
    organizationId: ORGANIZATION_A,
    wholesalerKey: 'nordrohr',
    connectionId: storedId,
    revision: String(rowA().updated_at),
  }),
  {
    success: true,
  },
);
assert.deepEqual(
  tableRows(world, 'inventory_supplier_connections').map((row) => row.organization_id),
  [ORGANIZATION_B],
);
// A second removal finds nothing and says the login changed meanwhile.
assert.deepEqual(
  await removeWholesalerConnection({
    organizationId: ORGANIZATION_A,
    wholesalerKey: 'nordrohr',
    connectionId: storedId,
    revision: earlierRevision,
  }),
  { success: false, error: 'connection_changed' },
);

// „Neu anlegen“ takes the supplier already named like the wholesaler, listed or not.
world.rpcCalls.length = 0;
assert.deepEqual(await saveWholesalerConnection({ ...newLogin, supplier: { kind: 'new' } }), {
  success: true,
});
assert.equal(world.rpcCalls.at(-1)?.args.p_supplier_id, SUPPLIER_A);
assert.equal(world.rpcCalls.at(-1)?.args.p_supplier_name, null);
