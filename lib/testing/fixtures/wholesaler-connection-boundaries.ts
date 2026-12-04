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

const world = installActionWorld({
  inventory_suppliers: [
    { id: SUPPLIER_A, organization_id: ORGANIZATION_A, name: 'Großhandel Nordrohr' },
    { id: SUPPLIER_A_OTHER, organization_id: ORGANIZATION_A, name: 'Großhandel Westrohr' },
    { id: SUPPLIER_B, organization_id: ORGANIZATION_B, name: 'Großhandel Nordrohr' },
  ],
  inventory_supplier_connections: [],
  profiles: [{ id: CALLER_ID, first_name: 'Anna', last_name: 'Admin', email: 'anna@example.test' }],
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
  expectStored: false,
  userName: 'sonnenberg',
  customerNumber: '40711',
  password: PASSWORD,
  clientSecret: { kind: 'set', value: CLIENT_SECRET },
} as const;

/** The save function's effect on the world, as the migration's function writes it. */
function storeSavedRow(args: Record<string, unknown>): void {
  const rows = tableRows(world, 'inventory_supplier_connections');
  const existing = rows.find(
    (row) => row.organization_id === args.p_organization_id && row.wholesaler_key === args.p_wholesaler_key,
  );
  const now = '2026-12-04T09:00:00Z';
  const row = existing ?? { id: crypto.randomUUID(), password_set_at: now, password_set_by: CALLER_ID };
  Object.assign(row, {
    organization_id: args.p_organization_id,
    supplier_id: args.p_supplier_id,
    wholesaler_key: args.p_wholesaler_key,
    user_name: args.p_user_name,
    customer_number: args.p_customer_number,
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
world.rpc = ({ args }) => {
  storeSavedRow(args);
  return { data: null, error: null };
};

// Büro and employees neither set, replace nor remove a login.
for (const role of ['buero', 'employee'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    [
      ['saveWholesalerConnection', () => saveWholesalerConnection(newLogin)],
      [
        'removeWholesalerConnection',
        () => removeWholesalerConnection({ organizationId: ORGANIZATION_A, wholesalerKey: 'nordrohr' }),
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
      () => removeWholesalerConnection({ organizationId: ORGANIZATION_B, wholesalerKey: 'nordrohr' }),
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
world.rpc = ({ args }) => {
  storeSavedRow(args);
  return { data: null, error: null };
};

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

// Replacing keeps the stored supplier, whatever the form sends; a null password keeps the stored one.
world.rpcCalls.length = 0;
assert.deepEqual(
  await saveWholesalerConnection({
    ...newLogin,
    supplier: { kind: 'existing', supplierId: SUPPLIER_A_OTHER },
    expectStored: true,
    userName: 'sonnenberg-buero',
    password: null,
    clientSecret: { kind: 'remove' },
  }),
  { success: true },
);
assert.equal(world.rpcCalls[0]?.args.p_supplier_id, SUPPLIER_A);
assert.equal(world.rpcCalls[0]?.args.p_password_ciphertext, null);
assert.equal(world.rpcCalls[0]?.args.p_client_secret, 'remove');
assert.equal(world.rpcCalls[0]?.args.p_expect_stored, true);

// A form that showed no login never overwrites the one another Admin stored meanwhile.
world.rpcCalls.length = 0;
assert.deepEqual(await saveWholesalerConnection(newLogin), { success: false, error: 'connection_changed' });
assert.equal(world.rpcCalls.length, 0);

// Without the server key, not even the user name of a stored login changes.
delete process.env.WHOLESALER_ACCESS_KEY;
assert.deepEqual(
  await saveWholesalerConnection({
    ...newLogin,
    expectStored: true,
    password: null,
    clientSecret: { kind: 'keep' },
  }),
  { success: false, error: 'access_key_missing' },
);
assert.equal(world.rpcCalls.length, 0);
process.env.WHOLESALER_ACCESS_KEY = key;

// Nobody reads a secret back: Admin's settings and Büro's flags carry none.
const context = { userId: CALLER_ID, orgId: ORGANIZATION_A, role: 'admin', isManagerOrAbove: true } as const;
const settings = await readWholesalerConnectionSettings(context);
const shown = JSON.stringify(settings);
for (const secret of [PASSWORD, passwordCiphertext, 'ciphertext'])
  assert.ok(!shown.includes(secret), `the settings read showed ${secret}`);
assert.equal(
  settings.wholesalers.find((entry) => entry.key === 'nordrohr')?.connection?.password.setByName,
  'Anna Admin',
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
  await openWholesalerLogin({ ...context, role: 'employee', isManagerOrAbove: false }, 'nordrohr'),
  { success: false, error: 'not_authorized' },
);
const opened = await openWholesalerLogin({ ...context, role: 'buero' }, 'nordrohr');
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
assert.deepEqual(await openWholesalerLogin({ ...context, orgId: ORGANIZATION_B }, 'nordrohr'), {
  success: false,
  error: 'secret_unreadable',
});

// An Admin removes A's login; B's row of the same wholesaler stays.
assert.deepEqual(
  await removeWholesalerConnection({ organizationId: ORGANIZATION_A, wholesalerKey: 'nordrohr' }),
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
  await removeWholesalerConnection({ organizationId: ORGANIZATION_A, wholesalerKey: 'nordrohr' }),
  { success: false, error: 'connection_changed' },
);
