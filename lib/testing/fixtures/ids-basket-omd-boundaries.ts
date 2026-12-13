// „Beim Großhandel nachschlagen“'s real route handler, driven as the browser posts
// to it, over the in-memory database and the local OMD stand-in
// (werk-flow/werkflow-planning#961). A cross-site post, a field worker and another
// organization's basket reach neither the database's writes nor the wholesaler; a
// closed basket asks nothing; the server picks the lines from the stored basket,
// never a line with a catalog row or without an article number, 25 per part with a
// cursor past refused ones; a refused article is a line of the outcome, while a
// refused login stages nothing. A failed read of the stored login fails only the
// page's lookup region. Synthetic data only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mock } from 'bun:test';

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
const longBasketId = '96100000-0000-4000-8000-000000000005';
const LONG_NUMBERS = Array.from({ length: 26 }, (_, index) => `A-${String(index + 1).padStart(2, '0')}`);
const SITE = 'https://app.example.test';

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
  // What the takeover page reads beside the lines; the embeds come back as PostgREST sends them.
  return_kind: 'warenkorb',
  return_flag_missing: false,
  header: {
    supplierOrderNumber: null,
    kommission: null,
    deliveryDate: null,
    deliveryWeek: null,
    deliveryYear: null,
    modeOfShipment: null,
    driverNote: null,
  },
  received_at: '2026-12-10T08:00:00.000Z',
  order_id: null,
  supplier: { name: 'Großhandel Nordrohr' },
  job: null,
  project: null,
  location: { id: '96100000-0000-4000-8000-000000000070', name: 'Hauptlager' },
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
    basket(longBasketId, ORGANIZATION_A, ownSupplierId, 'empfangen', LONG_NUMBERS.toReversed()),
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

mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { POST } = await import('@/app/api/inventar/warenkoerbe/[basketId]/nachschlagen/route');
const { readIdsBasketTakeover } = await import('@/lib/ids/basket-reads');
const { OMD_FAILURE_REASONS, omdBasketLookupSchema } = await import('@/lib/inventory/omd-schemas');

/** The route's answer to a post the browser sends, or one from another site. */
async function lookUp(basketId: string, after: string | null = null, fetchSite = 'same-origin') {
  const response = await POST(
    new Request(`${SITE}/api/inventar/warenkoerbe/${basketId}/nachschlagen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, 'Sec-Fetch-Site': fetchSite },
      body: JSON.stringify({ after }),
    }),
    { params: Promise.resolve({ basketId }) },
  );
  const body: unknown = await response.json();
  return { status: response.status, body };
}

/** Where the part after this answer starts, read as the browser reads it. */
function nextPart(body: unknown) {
  assert.ok(typeof body === 'object' && body !== null && 'lookup' in body);
  return omdBasketLookupSchema.parse(body.lookup).next;
}

/** The article numbers the stand-in was asked for since `from`. */
const askedSince = (from: number) =>
  standIn.requests
    .slice(from)
    .flatMap((request) =>
      request.path === '/product/bySupplierPID' ? [request.query.get('supplierPid')] : [],
    );

const refused = (error: string, status: number) => ({ status, body: { error } });

try {
  // Another site's post and a field worker never look a basket up: refused before the database.
  signInAs(world, 'buero');
  await assertRefused(
    world,
    [['cross-site', () => lookUp(ownBasketId, null, 'cross-site')]],
    refused('forbidden_origin', 403),
    'none',
  );
  signInAs(world, 'employee');
  await assertRefused(
    world,
    [['employee', () => lookUp(ownBasketId)]],
    refused('not_authorized', 403),
    'none',
  );

  // Büro finds no basket of another organization, and a closed or fully matched basket asks nothing.
  signInAs(world, 'buero');
  await assertRefused(
    world,
    [['foreign basket', () => lookUp(foreignBasketId)]],
    refused('basket_not_found', 404),
    'reads',
  );
  await assertRefused(
    world,
    [['closed basket', () => lookUp(closedBasketId)]],
    refused('basket_closed', 409),
    'reads',
  );
  await assertRefused(
    world,
    [['matched basket', () => lookUp(knownBasketId)]],
    refused('nothing_to_look_up', 409),
    'reads',
  );
  assert.equal(standIn.requests.length, 0, 'a refused lookup reached the wholesaler');

  // A refused login at an article stages nothing, not even the other article's answer.
  await assertRefused(
    world,
    [['refused access', () => lookUp(refusedBasketId)]],
    refused('access_denied', 422),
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
  assert.deepEqual(await lookUp(ownBasketId), {
    status: 200,
    body: {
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
        next: null,
      },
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

  // 26 unknown numbers: a part asks the first 25 in order and names where the next starts,
  // which asks the 26th alone, so numbers the wholesaler refuses never block the rest.
  const beforeLong = standIn.requests.length;
  const first = await lookUp(longBasketId);
  assert.equal(first.status, 200);
  assert.deepEqual(nextPart(first.body), { after: 'A-25', remaining: 1 });
  assert.deepEqual(askedSince(beforeLong).toSorted(), LONG_NUMBERS.slice(0, 25));
  const beforeSecond = standIn.requests.length;
  const second = await lookUp(longBasketId, 'A-25');
  assert.equal(nextPart(second.body), null);
  assert.deepEqual(askedSince(beforeSecond), ['A-26']);
  // Past the last number, the next part starts over.
  const beforeThird = standIn.requests.length;
  await lookUp(longBasketId, 'A-26');
  assert.equal(askedSince(beforeThird).length, 25);

  // A part the wholesaler brakes continues after the last number it asked, not after its planned end.
  const own = tableRows(world, 'inventory_ids_baskets').find((row) => row.id === ownBasketId);
  assert.ok(own);
  own.lines = ['status-429', 'x-1', 'x-2', 'x-3', 'x-4', 'x-5'].map(line);
  const beforeBrake = standIn.requests.length;
  const braked = await lookUp(ownBasketId);
  assert.equal(braked.status, 200);
  assert.deepEqual(askedSince(beforeBrake).toSorted(), ['status-429', 'x-1', 'x-2', 'x-3']);
  assert.deepEqual(nextPart(braked.body), { after: 'x-3', remaining: 2 });

  // A basket whose unknown lines the wholesaler refuses opens no batch, so no draft waits for a confirm.
  own.lines = ['NR-KAT', 'status-404'].map(line);
  world.rpcCalls.length = 0;
  assert.deepEqual(await lookUp(ownBasketId), {
    status: 200,
    body: {
      lookup: {
        importId: null,
        found: [],
        surcharged: [],
        refused: [{ articleNumber: 'status-404', reason: OMD_FAILURE_REASONS.not_found }],
        stopped: null,
        next: null,
      },
    },
  });
  assert.equal(world.rpcCalls.length, 0, 'a lookup without a found article opened a batch');

  // The page offers the lookup with the stored login of an OMD wholesaler, and a failed read
  // of that login fails the lookup's region, never the takeover.
  const page = await readIdsBasketTakeover(refusedBasketId);
  assert.ok(page.success);
  assert.deepEqual(page.basket.omdLookup, { status: 'offered', articles: 2 });
  world.failingTables.add('inventory_supplier_connections');
  const failed = await readIdsBasketTakeover(refusedBasketId);
  assert.ok(failed.success);
  assert.deepEqual(failed.basket.omdLookup, { status: 'failed' });
  assert.equal(failed.basket.lines.length, 2);
  world.failingTables.delete('inventory_supplier_connections');
} finally {
  await standIn.close();
}
