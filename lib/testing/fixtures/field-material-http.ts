import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const NOW = '2026-12-10T10:00:00.000Z';
const WINDOW_START = '2026-11-10T10:00:00.000Z';
setSystemTime(new Date(NOW));

const id = (number: number) => `81000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const locationId = id(2000);
const inactiveLocationId = id(2001);
const otherUser = id(2002);
const supplierId = id(2003);

function article(number: number, fields: Record<string, unknown> = {}) {
  return {
    id: id(number),
    organization_id: ORGANIZATION_A,
    name: `Ventil ${number}`,
    item_type: 'material',
    unit: 'Stück',
    internal_sku: null,
    manufacturer: null,
    category_id: null,
    supplier_id: supplierId,
    supplier_article_number: 'L-42',
    purchase_price_cents: 480,
    sale_price_cents: 950,
    currency_code: 'EUR',
    tax_rate_basis_points: 1900,
    is_billable: true,
    is_active: true,
    ...fields,
  };
}

function event(number: number, fields: Record<string, unknown> = {}) {
  return {
    id: id(number),
    organization_id: ORGANIZATION_A,
    actor_id: CALLER_ID,
    item_id: id(number),
    created_at: WINDOW_START,
    movement_type: 'job_take',
    quantity: 1,
    cost_amount_cents: 480,
    cost_price_quantity: 1,
    inventory_items: [{ organization_id: ORGANIZATION_A, is_active: true }],
    ...fields,
  };
}

const matching = Array.from({ length: 53 }, (_, index) => article(index + 1));
const world = installActionWorld({
  inventory_items: [
    ...matching,
    article(54, { is_active: false }),
    article(55, { organization_id: ORGANIZATION_B }),
    article(56, { name: 'Rohr', internal_sku: 'VENTIL-56' }),
    article(57, { name: 'Düse', manufacturer: 'Ventilbau' }),
    article(58, {
      name: 'Bogen',
      'inventory_item_barcodes.barcode_value': 'VENTIL-58',
      inventory_item_barcodes: [{ organization_id: ORGANIZATION_A, barcode_value: 'VENTIL-58' }],
    }),
    article(59, { name: 'Muffe' }),
  ],
  inventory_item_barcodes: [
    {
      id: id(3000),
      item_id: id(58),
      organization_id: ORGANIZATION_A,
      barcode_value: 'VENTIL-58',
      is_primary: false,
    },
    {
      id: id(3001),
      item_id: id(58),
      organization_id: ORGANIZATION_A,
      barcode_value: '0123',
      is_primary: true,
    },
  ],
  inventory_suppliers: [{ id: supplierId, organization_id: ORGANIZATION_A, name: 'Testlieferant' }],
  inventory_locations: [
    {
      id: locationId,
      organization_id: ORGANIZATION_A,
      is_active: true,
      location_type: 'storage',
      name: 'Hauptlager',
    },
    {
      id: inactiveLocationId,
      organization_id: ORGANIZATION_A,
      is_active: false,
      location_type: 'storage',
      name: 'Altes Lager',
    },
  ],
  inventory_stock_levels: [
    {
      id: id(3100),
      organization_id: ORGANIZATION_A,
      item_id: id(1),
      location_id: locationId,
      quantity_on_hand: 4,
    },
    {
      id: id(3101),
      organization_id: ORGANIZATION_A,
      item_id: id(1),
      location_id: inactiveLocationId,
      quantity_on_hand: 9,
    },
    {
      id: id(3102),
      organization_id: ORGANIZATION_B,
      item_id: id(1),
      location_id: locationId,
      quantity_on_hand: 99,
    },
  ],
  inventory_movements: [
    event(1),
    event(3, { actor_id: otherUser }),
    event(4, { created_at: '2026-11-10T09:59:59.999Z' }),
    event(5, { movement_type: 'job_return' }),
    event(6, { organization_id: ORGANIZATION_B }),
    event(54, { inventory_items: [{ organization_id: ORGANIZATION_A, is_active: false }] }),
  ],
  job_material_use_events: [
    event(1),
    event(2, { created_at: NOW }),
    event(7, { quantity: -1, corrects_event_id: id(1) }),
  ],
});
world.accessTokens.token = CALLER_ID;
const recent = await import('@/app/api/field-sync/v1/material/recent/route');
const search = await import('@/app/api/field-sync/v1/material/search/route');
const { materialRecentSchema, materialSearchSchema } = await import('@werkflow/contracts/material');

function bearerRole(role: 'admin' | 'buero' | 'employee' | null) {
  signInAs(world, role);
  world.callerId = null;
}

function request(path: string, headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/field-sync/v1/material/${path}`, {
    headers: { authorization: 'Bearer token', ...headers },
  });
}

async function body(response: Response): Promise<unknown> {
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return response.json();
}

bearerRole('employee');

async function proveRecent(): Promise<void> {
  const own = materialRecentSchema.parse(await body(await recent.GET(request('recent'))));
  assert.deepEqual(
    own.items.map(({ id }) => id),
    [id(2), id(1)],
  );
  assert.equal(own.overflow, false);
  assert.deepEqual(own.items[1]?.stockByLocation, [
    { locationId, locationName: 'Hauptlager', quantityOnHand: 4 },
  ]);
  assert.equal(own.items[1]?.availableQuantity, 4);

  world.tables.inventory_movements = matching.map((_, index) => event(index + 1));
  const capped = materialRecentSchema.parse(await body(await recent.GET(request('recent'))));
  assert.equal(capped.items.length, 50);
  assert.equal(capped.overflow, true);

  const repeated = Array.from({ length: 1_000 }, (_, index) => event(4_000 + index, { item_id: id(1) }));
  world.tables.inventory_movements = [...repeated, event(59)];
  const paged = materialRecentSchema.parse(await body(await recent.GET(request('recent'))));
  assert.deepEqual(
    paged.items.map(({ id }) => id),
    [id(2), id(1), id(59)],
  );
  assert.equal(paged.overflow, false);
}

async function proveRecentBookingPrecision(): Promise<void> {
  world.tables.inventory_movements = [
    ...Array.from({ length: 49 }, (_, index) => event(index + 1, { created_at: NOW })),
    event(50, { created_at: '2026-12-10T09:00:00.1231Z' }),
  ];
  world.tables.job_material_use_events = [event(51, { created_at: '2026-12-10T09:00:00.123200+00:00' })];

  const result = materialRecentSchema.parse(await body(await recent.GET(request('recent'))));
  assert.equal(result.overflow, true);
  assert.equal(result.items.length, 50);
  assert.equal(result.items.at(-1)?.id, id(51), 'the newer booking gets the final slot');
}

async function proveSearch(): Promise<void> {
  const first = materialSearchSchema.parse(await body(await search.GET(request('search?q=Ventil'))));
  assert.equal(first.items.length, 50);
  assert.ok(first.nextCursor);
  const next = materialSearchSchema.parse(
    await body(await search.GET(request(`search?q=Ventil&cursor=${encodeURIComponent(first.nextCursor)}`))),
  );
  assert.equal(next.nextCursor, null);
  const results = [...first.items, ...next.items];
  assert.deepEqual(
    results.map(({ id }) => id),
    [...matching.map((item) => item.id), id(56), id(57), id(58)],
  );
  assert.equal(results.find((item) => item.id === id(58))?.primaryBarcode, 'VENTIL-58');

  for (const query of ['q=', 'q=Ventil&q=Rohr', 'q=Ventil&cursor=bad', 'q=Ventil&cursor=']) {
    const invalid = await search.GET(request(`search?${query}`));
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { outcome: 'rejected', code: 'invalid' });
  }
}

async function provePermissions(): Promise<void> {
  for (const [route, path] of [
    [recent, 'recent'],
    [search, 'search?q=Ventil'],
  ] as const) {
    for (const role of ['employee', 'buero', 'admin'] as const) {
      bearerRole(role);
      const response = await route.GET(request(path));
      const raw = await body(response);
      const schema = route === recent ? materialRecentSchema : materialSearchSchema;
      const parsed = schema.parse(raw);
      const article = parsed.items.find((item) => item.id === id(1));
      assert.ok(article);
      const forbidden = [
        'purchasePriceCents',
        'salePriceCents',
        'purchase_price_cents',
        'sale_price_cents',
        'cost',
        'costAmountCents',
        'costPriceQuantity',
        'cost_amount_cents',
        'cost_price_quantity',
        'currencyCode',
        'taxRateBasisPoints',
      ];
      const json = JSON.stringify(raw);
      for (const field of forbidden) assert.ok(!json.includes(`"${field}"`), field);
      if (role === 'employee') {
        for (const field of ['supplierName', 'supplierArticleNumber', 'isBillable'])
          assert.ok(!Object.hasOwn(article, field), field);
      } else {
        assert.ok('supplierName' in article);
        assert.equal(article.supplierName, 'Testlieferant');
        assert.equal(article.supplierArticleNumber, 'L-42');
        assert.equal(article.isBillable, true);
      }
    }

    const initial = await route.GET(request(path));
    const etag = initial.headers.get('etag');
    assert.match(etag ?? '', /^W\/"[^"]+"$/);
    assert.ok(etag);
    assert.equal((await route.GET(request(path, { 'if-none-match': etag }))).status, 304);
    bearerRole('employee');
    assert.equal((await route.GET(request(path, { 'if-none-match': etag }))).status, 200);
    const foreign = await route.GET(request(path, { 'X-WerkFlow-Organization': ORGANIZATION_B }));
    assert.equal(foreign.status, 403);
    assert.deepEqual(await foreign.json(), { outcome: 'rejected', code: 'forbidden' });

    bearerRole(null);
    const revoked = await route.GET(request(path, { 'if-none-match': etag }));
    assert.equal(revoked.status, 403);
    assert.deepEqual(await revoked.json(), { outcome: 'rejected', code: 'forbidden' });
    bearerRole('employee');
    world.failingTables.add('inventory_items');
    const failed = await route.GET(request(path));
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { outcome: 'retry', code: 'unavailable' });
    world.failingTables.clear();
    const head = await route.HEAD();
    assert.equal(head.status, 405);
    assert.equal(head.headers.get('allow'), 'GET');
  }
}

const scenario = process.argv[2];
if (scenario === 'recent') await proveRecent();
else if (scenario === 'precision') await proveRecentBookingPrecision();
else if (scenario === 'search') await proveSearch();
else if (scenario === 'permissions') await provePermissions();
else throw new Error('Unknown material boundary scenario');
