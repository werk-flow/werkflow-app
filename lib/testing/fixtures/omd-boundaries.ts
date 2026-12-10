// The OMD price fetch's actions over the in-memory database and the local OMD
// stand-in (werk-flow/werkflow-planning#770). A field worker is refused every
// fetch before any database call; another organization's article, wholesaler
// or batch is not found; a refused answer opens no batch and changes no row;
// an answer is staged as one line of an omd batch, and no login, password or
// customer number reaches a log. supabase/tests/inventory_supplier_catalog_prices.sql
// proves what the database writes from such a batch. Synthetic data only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { startOmdStandIn } from '@/lib/testing/omd-stand-in';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownSupplierId = '77000000-0000-4000-8000-000000000030';
const foreignSupplierId = '77000000-0000-4000-8000-000000000039';
const ownItemId = '77000000-0000-4000-8000-000000000021';
const missingItemId = '77000000-0000-4000-8000-000000000022';
const refusedItemId = '77000000-0000-4000-8000-000000000023';
const foreignItemId = '77000000-0000-4000-8000-000000000029';
const ownImportId = '77000000-0000-4000-8000-000000000048';
const foreignImportId = '77000000-0000-4000-8000-000000000049';
const openedImportId = '77000000-0000-4000-8000-000000000047';

const standIn = await startOmdStandIn();
process.env.OMD_STAND_IN_URL = standIn.wholesaler.omd?.tokenUrl.replace(/\/token$/, '');
process.env.OMD_CLIENTS = JSON.stringify({ nordrohr: standIn.login.clientId });
process.env.WHOLESALER_ACCESS_KEY = `1:${randomBytes(32).toString('base64')}`;

/** A preferred reference of an article; the embed is what the `!inner` join reads. */
const reference = (organization: string, itemId: string, supplierId: string, articleNumber: string) => ({
  organization_id: organization,
  item_id: itemId,
  supplier_id: supplierId,
  supplier_article_number: articleNumber,
  is_preferred: true,
  item: [{ is_active: true }],
});

// The connection holds the stand-in's password sealed as Settings stores it; the key is made up per run.
const world = installActionWorld({
  inventory_suppliers: [
    { id: ownSupplierId, organization_id: ORGANIZATION_A, name: 'Großhandel Nordrohr' },
    { id: foreignSupplierId, organization_id: ORGANIZATION_B, name: 'Fremder Großhandel' },
  ],
  inventory_item_suppliers: [
    reference(ORGANIZATION_A, ownItemId, ownSupplierId, 'NR-1801'),
    reference(ORGANIZATION_A, refusedItemId, ownSupplierId, 'status-404'),
    reference(ORGANIZATION_A, '77000000-0000-4000-8000-000000000024', ownSupplierId, 'NR-1802'),
    reference(ORGANIZATION_B, foreignItemId, foreignSupplierId, 'NR-1801'),
  ],
  inventory_supplier_connections: [
    {
      organization_id: ORGANIZATION_A,
      supplier_id: ownSupplierId,
      wholesaler_key: 'nordrohr',
      user_name: standIn.login.userName,
      customer_number: standIn.login.customerNumber,
      password_ciphertext: '',
      password_key_version: 1,
      client_secret_ciphertext: null,
      client_secret_key_version: null,
    },
  ],
  inventory_supplier_catalog_imports: [
    {
      id: ownImportId,
      organization_id: ORGANIZATION_A,
      supplier_id: ownSupplierId,
      status: 'staging',
      source: 'omd',
      created_by: CALLER_ID,
    },
    {
      id: foreignImportId,
      organization_id: ORGANIZATION_B,
      supplier_id: foreignSupplierId,
      status: 'staging',
      source: 'omd',
      created_by: CALLER_ID,
    },
  ],
  inventory_supplier_catalog_import_lines: [],
});
const { sealSecret } = await import('@/lib/wholesaler-access/secret-box');
const sealed = sealSecret(standIn.login.password, {
  organizationId: ORGANIZATION_A,
  supplierId: ownSupplierId,
  field: 'password',
});
assert.ok(sealed.ok);
const [connection] = tableRows(world, 'inventory_supplier_connections');
assert.ok(connection);
connection.password_ciphertext = sealed.sealed.ciphertext;
connection.password_key_version = sealed.sealed.keyVersion;

const logged: string[] = [];
const consoleError = console.error;
console.error = (...values: unknown[]) => {
  logged.push(
    values.map((value) => (value instanceof Error ? value.message : JSON.stringify(value))).join(' '),
  );
};

const omd = await import('@/lib/inventory/omd-actions');
const { OMD_FAILURE_REASONS } = await import('@/lib/inventory/omd-schemas');

try {
  // A field worker never fetches a price, not even for the own wholesaler.
  signInAs(world, 'employee');
  await assertRefused(
    world,
    [
      ['fetchOmdArticlePrice', () => omd.fetchOmdArticlePrice({ itemId: ownItemId })],
      ['startOmdPriceRefresh', () => omd.startOmdPriceRefresh({ supplierId: ownSupplierId })],
      [
        'fetchOmdPriceRefreshPart',
        () => omd.fetchOmdPriceRefreshPart({ importId: ownImportId, after: null, timeouts: 0 }),
      ],
    ],
    { success: false, error: 'not_authorized' },
    'none',
  );
  assert.equal(standIn.requests.length, 0, 'a refused caller reached the wholesaler');

  // Büro finds no article, wholesaler or batch of another organization, and asks the wholesaler nothing.
  signInAs(world, 'buero');
  await assertRefused(
    world,
    [['fetchOmdArticlePrice', () => omd.fetchOmdArticlePrice({ itemId: foreignItemId })]],
    { success: false, error: 'no_reference' },
    'reads',
  );
  await assertRefused(
    world,
    [['fetchOmdArticlePrice', () => omd.fetchOmdArticlePrice({ itemId: missingItemId })]],
    { success: false, error: 'no_reference' },
    'reads',
  );
  await assertRefused(
    world,
    [['startOmdPriceRefresh', () => omd.startOmdPriceRefresh({ supplierId: foreignSupplierId })]],
    { success: false, error: 'supplier_not_found' },
    'reads',
  );
  await assertRefused(
    world,
    [
      [
        'fetchOmdPriceRefreshPart',
        () => omd.fetchOmdPriceRefreshPart({ importId: foreignImportId, after: null, timeouts: 0 }),
      ],
    ],
    { success: false, error: 'import_not_found' },
    'reads',
  );
  assert.equal(standIn.requests.length, 0, 'a foreign id reached the wholesaler');

  // A refused answer opens no batch and changes nothing.
  await assertRefused(
    world,
    [['fetchOmdArticlePrice', () => omd.fetchOmdArticlePrice({ itemId: refusedItemId })]],
    { success: false, error: 'not_found' },
    'reads',
  );

  // An answer becomes one staged line of a new omd batch, priced per its quantity in integer cents.
  world.rpc = ({ name }) => ({
    data: name === 'open_supplier_catalog_batch' ? openedImportId : 1,
    error: null,
  });
  world.rpcCalls.length = 0;
  assert.deepEqual(await omd.fetchOmdArticlePrice({ itemId: ownItemId }), {
    success: true,
    importId: openedImportId,
    surcharged: [],
  });
  // The batch opens with its line in one call, so no half-written draft is left behind.
  assert.equal(world.rpcCalls.length, 1);
  const [opened] = world.rpcCalls;
  assert.equal(opened?.name, 'open_supplier_catalog_batch');
  assert.equal(opened?.args.p_source, 'omd');
  assert.equal(opened?.args.p_supplier_id, ownSupplierId);
  assert.equal(opened?.args.p_organization_id, ORGANIZATION_A);
  assert.deepEqual(opened?.args.p_lines, [
    {
      ordinal: 0,
      kind: 'article',
      file_name: 'OMD',
      line_number: 1,
      article_number: 'NR-1801',
      name: 'Kupferrohr 15 mm',
      name_addition: 'für Testanlagen',
      unit_text: 'meter',
      price_quantity: 100,
      price_kind: 'net',
      price_cents: 12345,
      ean: '0000000000017',
      main_product_group: '012',
      product_group: '01234',
      matchcode: 'KUPFER',
      rebate_group: null,
      reason_code: null,
      reason: null,
    },
  ]);

  // A part stages every answer, a refused one as its reason, after the article number it was given.
  world.rpcCalls.length = 0;
  const part = await omd.fetchOmdPriceRefreshPart({ importId: ownImportId, after: null, timeouts: 0 });
  assert.deepEqual(part, {
    success: true,
    outcome: {
      read: 3,
      staged: 2,
      surcharged: [],
      refused: [{ articleNumber: 'status-404', reason: OMD_FAILURE_REASONS.not_found }],
      next: null,
      stopped: null,
      timeouts: 0,
    },
  });
  assert.equal(world.rpcCalls.length, 1);
  const lines = world.rpcCalls[0]?.args.p_lines;
  assert.ok(Array.isArray(lines));
  assert.deepEqual(
    lines.map((line: Record<string, unknown>) => [
      line.ordinal,
      line.kind,
      line.article_number,
      line.reason_code,
    ]),
    [
      [0, 'article', 'NR-1801', null],
      [1, 'rejection', 'status-404', 'not_found'],
      [2, 'article', 'NR-1802', null],
    ],
  );

  // A brake from the wholesaler ends the part after its group: the group's other answers stay
  // staged, even one that arrived after the brake, and the braked article stays as it is
  // but is reported, so the batch's report names every article the refresh asked for. The
  // progress counts only the articles asked for, not NR-1803 after the braked group.
  const references = tableRows(world, 'inventory_item_suppliers');
  references.splice(
    1,
    0,
    reference(ORGANIZATION_A, '77000000-0000-4000-8000-000000000025', ownSupplierId, 'status-429'),
  );
  references.push(
    reference(ORGANIZATION_A, '77000000-0000-4000-8000-000000000026', ownSupplierId, 'NR-1803'),
  );
  world.rpcCalls.length = 0;
  assert.deepEqual(await omd.fetchOmdPriceRefreshPart({ importId: ownImportId, after: null, timeouts: 0 }), {
    success: true,
    outcome: {
      read: 4,
      staged: 2,
      surcharged: [],
      refused: [
        { articleNumber: 'status-429', reason: OMD_FAILURE_REASONS.throttled },
        { articleNumber: 'status-404', reason: OMD_FAILURE_REASONS.not_found },
      ],
      next: null,
      stopped: 'throttled',
      timeouts: 0,
    },
  });
  const brakedLines = world.rpcCalls[0]?.args.p_lines;
  assert.ok(Array.isArray(brakedLines));
  assert.deepEqual(
    brakedLines.map((line: Record<string, unknown>) => line.article_number),
    ['NR-1801', 'status-429', 'status-404', 'NR-1802'],
  );

  // An answer whose text PostgreSQL cannot hold is refused as unreadable; the other answer of
  // the same part is still staged, so one bad answer never costs the part.
  references.splice(1, references.length - 1);
  references.push(
    reference(ORGANIZATION_A, '77000000-0000-4000-8000-000000000027', ownSupplierId, 'nul-text'),
  );
  world.rpcCalls.length = 0;
  assert.deepEqual(await omd.fetchOmdPriceRefreshPart({ importId: ownImportId, after: null, timeouts: 0 }), {
    success: true,
    outcome: {
      read: 2,
      staged: 1,
      surcharged: [],
      refused: [{ articleNumber: 'nul-text', reason: OMD_FAILURE_REASONS.invalid_product }],
      next: null,
      stopped: null,
      timeouts: 0,
    },
  });
  const nulLines = world.rpcCalls[0]?.args.p_lines;
  assert.ok(Array.isArray(nulLines));
  assert.deepEqual(
    nulLines.map((line: Record<string, unknown>) => [line.kind, line.article_number, line.reason_code]),
    [
      ['article', 'NR-1801', null],
      ['rejection', 'nul-text', 'invalid_product'],
    ],
  );
  assert.ok(!JSON.stringify(nulLines).includes('\\u0000'), 'a NUL character reached the staging');

  // A connection that moves to another supplier between the action's two reads opens nothing
  // for the supplier asked for: its login and customer number are the other supplier's.
  const movedSupplierId = '77000000-0000-4000-8000-000000000033';
  const moved = sealSecret(standIn.login.password, {
    organizationId: ORGANIZATION_A,
    supplierId: movedSupplierId,
    field: 'password',
  });
  assert.ok(moved.ok);
  connection.password_ciphertext = moved.sealed.ciphertext;
  let supplierReads = 0;
  Object.defineProperty(connection, 'supplier_id', {
    configurable: true,
    enumerable: true,
    get: () => (++supplierReads > 1 ? movedSupplierId : ownSupplierId),
  });
  const asked = standIn.requests.length;
  world.rpcCalls.length = 0;
  assert.deepEqual(await omd.fetchOmdArticlePrice({ itemId: ownItemId }), {
    success: false,
    error: 'not_connected',
  });
  assert.equal(world.rpcCalls.length, 0, 'a moved connection opened a batch');
  assert.equal(standIn.requests.length, asked, 'a moved connection asked the wholesaler');

  // The client logs only a fixed code, the status and the wholesaler key.
  const leaked = logged.filter((line) =>
    [
      standIn.login.password,
      standIn.login.userName,
      standIn.login.customerNumber ?? '',
      'invented-token',
    ].some((secret) => line.includes(secret)),
  );
  assert.deepEqual(leaked, []);
} finally {
  console.error = consoleError;
  await standIn.close();
}
