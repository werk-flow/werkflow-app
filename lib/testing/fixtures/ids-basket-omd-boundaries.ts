// „Beim Großhandel nachschlagen“'s real action over the in-memory database and the
// local OMD stand-in (werk-flow/werkflow-planning#961). A field worker and another
// organization's basket reach neither the database's writes nor the wholesaler; a
// closed basket asks nothing; the server picks the lines from the stored basket,
// never a line with a catalog row or without an article number; a refused article is
// a line of the outcome, while a refused login stages nothing. Synthetic data only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { startOmdStandIn } from '@/lib/testing/omd-stand-in';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownSupplierId = '96100000-0000-4000-8000-000000000030';
const foreignSupplierId = '96100000-0000-4000-8000-000000000039';
const ownBasketId = '96100000-0000-4000-8000-000000000001';
const closedBasketId = '96100000-0000-4000-8000-000000000002';
const refusedBasketId = '96100000-0000-4000-8000-000000000003';
const knownBasketId = '96100000-0000-4000-8000-000000000004';
const foreignBasketId = '96100000-0000-4000-8000-000000000009';
const openedImportId = '96100000-0000-4000-8000-000000000047';

const standIn = await startOmdStandIn();
process.env.OMD_STAND_IN_URL = standIn.wholesaler.omd?.tokenUrl.replace(/\/token$/, '');
process.env.OMD_CLIENTS = JSON.stringify({ nordrohr: standIn.login.clientId });
process.env.WHOLESALER_ACCESS_KEY = `1:${randomBytes(32).toString('base64')}`;

/** A stored basket line; only its article number decides whether it is asked for. */
const line = (articleNumber: string) => ({
  kind: null,
  articleNumber,
  gtin: null,
  quantity: '10',
  unitCode: 'MTR',
  shortText: `Position ${articleNumber}`,
  netPrice: null,
  priceBasis: null,
  notice: null,
  errorCode: null,
  errorText: null,
  technicalClarification: false,
  hasRawMaterialSurcharge: false,
});

const basket = (id: string, organization: string, supplierId: string, state: string, numbers: string[]) => ({
  id,
  organization_id: organization,
  supplier_id: supplierId,
  wholesaler_key: 'nordrohr',
  state,
  lines: numbers.map(line),
});

const world = installActionWorld({
  inventory_suppliers: [
    { id: ownSupplierId, organization_id: ORGANIZATION_A, name: 'Großhandel Nordrohr' },
    { id: foreignSupplierId, organization_id: ORGANIZATION_B, name: 'Fremder Großhandel' },
  ],
  // NR-KAT has a catalog row, so its line proposes it and is never asked for; a blank number neither.
  inventory_ids_baskets: [
    basket(ownBasketId, ORGANIZATION_A, ownSupplierId, 'empfangen', ['NR-1801', 'NR-KAT', ' ', 'status-404']),
    basket(closedBasketId, ORGANIZATION_A, ownSupplierId, 'uebernommen', ['NR-1801']),
    basket(refusedBasketId, ORGANIZATION_A, ownSupplierId, 'empfangen', ['NR-1801', 'status-403']),
    basket(knownBasketId, ORGANIZATION_A, ownSupplierId, 'empfangen', ['NR-KAT', ' ']),
    basket(foreignBasketId, ORGANIZATION_B, foreignSupplierId, 'empfangen', ['NR-1801']),
  ],
  inventory_item_suppliers: [],
  inventory_item_barcodes: [],
  inventory_supplier_catalog_articles: [
    {
      id: '96100000-0000-4000-8000-000000000060',
      organization_id: ORGANIZATION_A,
      supplier_id: ownSupplierId,
      article_number: 'NR-KAT',
      name: 'Muffe 15 mm',
      name_addition: '',
      unit: 'piece',
    },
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
  inventory_supplier_catalog_imports: [],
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

const omd = await import('@/lib/inventory/omd-actions');
const { OMD_FAILURE_REASONS } = await import('@/lib/inventory/omd-schemas');

/** The article numbers the stand-in was asked for since `from`. */
const askedSince = (from: number) =>
  standIn.requests
    .slice(from)
    .flatMap((request) =>
      request.path === '/product/bySupplierPID' ? [request.query.get('supplierPid')] : [],
    );

try {
  // A field worker never looks a basket up: refused before the database and the wholesaler.
  signInAs(world, 'employee');
  await assertRefused(
    world,
    [['lookUpIdsBasketArticles', () => omd.lookUpIdsBasketArticles(ownBasketId)]],
    { success: false, error: 'not_authorized' },
    'none',
  );

  // Büro finds no basket of another organization, and a closed or fully matched basket asks nothing.
  signInAs(world, 'buero');
  await assertRefused(
    world,
    [['foreign basket', () => omd.lookUpIdsBasketArticles(foreignBasketId)]],
    { success: false, error: 'basket_not_found' },
    'reads',
  );
  await assertRefused(
    world,
    [['closed basket', () => omd.lookUpIdsBasketArticles(closedBasketId)]],
    { success: false, error: 'basket_closed' },
    'reads',
  );
  await assertRefused(
    world,
    [['matched basket', () => omd.lookUpIdsBasketArticles(knownBasketId)]],
    { success: false, error: 'nothing_to_look_up' },
    'reads',
  );
  assert.equal(standIn.requests.length, 0, 'a refused lookup reached the wholesaler');

  // A refused login at an article stages nothing, not even the other article's answer.
  await assertRefused(
    world,
    [['refused access', () => omd.lookUpIdsBasketArticles(refusedBasketId)]],
    { success: false, error: 'access_denied' },
    'reads',
  );

  // The stored lines without a match are asked for, each answer staged in one new omd batch;
  // the refused article is named in the outcome and staged as its reason.
  world.rpc = ({ name }) => ({
    data: name === 'open_supplier_catalog_batch' ? openedImportId : null,
    error: null,
  });
  world.rpcCalls.length = 0;
  const asked = standIn.requests.length;
  assert.deepEqual(await omd.lookUpIdsBasketArticles(ownBasketId), {
    success: true,
    lookup: {
      importId: openedImportId,
      found: [
        {
          articleNumber: 'NR-1801',
          name: 'Kupferrohr 15 mm für Testanlagen',
          unit: 'meter',
          priceKind: 'net',
          priceQuantity: 100,
          priceCents: 12345,
        },
      ],
      surcharged: [],
      refused: [{ articleNumber: 'status-404', reason: OMD_FAILURE_REASONS.not_found }],
      stopped: null,
    },
  });
  assert.deepEqual(askedSince(asked).toSorted(), ['NR-1801', 'status-404']);
  assert.equal(world.rpcCalls.length, 1);
  const [opened] = world.rpcCalls;
  assert.equal(opened?.name, 'open_supplier_catalog_batch');
  assert.equal(opened?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(opened?.args.p_supplier_id, ownSupplierId);
  assert.equal(opened?.args.p_source, 'omd');
  const lines = opened?.args.p_lines;
  assert.ok(Array.isArray(lines));
  assert.deepEqual(
    lines.map((staged: Record<string, unknown>) => [staged.ordinal, staged.kind, staged.article_number]),
    [
      [0, 'article', 'NR-1801'],
      [1, 'rejection', 'status-404'],
    ],
  );

  // A basket whose unknown lines the wholesaler refuses opens no batch, so no draft waits for a confirm.
  const own = tableRows(world, 'inventory_ids_baskets').find((row) => row.id === ownBasketId);
  assert.ok(own);
  own.lines = ['NR-KAT', 'status-404'].map(line);
  world.rpcCalls.length = 0;
  assert.deepEqual(await omd.lookUpIdsBasketArticles(ownBasketId), {
    success: true,
    lookup: {
      importId: null,
      found: [],
      surcharged: [],
      refused: [{ articleNumber: 'status-404', reason: OMD_FAILURE_REASONS.not_found }],
      stopped: null,
    },
  });
  assert.equal(world.rpcCalls.length, 0, 'a lookup without a found article opened a batch');
} finally {
  await standIn.close();
}
