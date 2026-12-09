// The real Leistungspaket actions over the in-memory database: a field worker
// is refused before any database access, another organization's Paket or
// offer is not found, Büro's save hands its own organization and actor to
// one database call, and an insert prices each line by the offer customer's
// conditions with the server's proof, carries a free line as it is, leaves an
// archived article out and writes nothing. supabase/tests/offer_packages.sql
// proves the grants, the versions and the history guard.
import assert from 'node:assert/strict';

process.env.SUPABASE_SECRET_KEY = 'fixture-secret-key';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const offerId = '99100000-0000-4000-8000-000000000001';
const sentOfferId = '99100000-0000-4000-8000-000000000002';
const foreignOfferId = '99100000-0000-4000-8000-000000000009';
const clientId = '99200000-0000-4000-8000-000000000001';
const packageId = '99300000-0000-4000-8000-000000000001';
const foreignPackageId = '99300000-0000-4000-8000-000000000009';
const versionId = '99400000-0000-4000-8000-000000000001';
const conditionId = '99500000-0000-4000-8000-000000000001';
const leistungId = '99600000-0000-4000-8000-000000000001';
const articleId = '99700000-0000-4000-8000-000000000001';
const archivedArticleId = '99700000-0000-4000-8000-000000000002';

const world = installActionWorld({
  offers: [
    { id: offerId, organization_id: ORGANIZATION_A, client_id: clientId, status: 'entwurf' },
    { id: sentOfferId, organization_id: ORGANIZATION_A, client_id: clientId, status: 'gesendet' },
    { id: foreignOfferId, organization_id: ORGANIZATION_B, client_id: clientId, status: 'entwurf' },
  ],
  offer_packages: [
    { id: packageId, organization_id: ORGANIZATION_A, name: 'Heizungswartung', archived_at: null },
    { id: foreignPackageId, organization_id: ORGANIZATION_B, name: 'Fremd', archived_at: null },
  ],
  leistungen: [
    {
      id: leistungId,
      organization_id: ORGANIZATION_A,
      leistung_number: 'L-7',
      name: 'Monteurstunde',
      description: 'Je angefangene Stunde',
      kind: 'arbeit',
      unit: 'hour',
      tax_rate_basis_points: 1900,
      archived_at: null,
    },
  ],
  inventory_items: [
    {
      id: articleId,
      organization_id: ORGANIZATION_A,
      internal_sku: 'DS-1',
      name: 'Dichtungssatz Brenner',
      description: '',
      unit: 'piece',
      tax_rate_basis_points: 1900,
      is_active: true,
    },
  ],
});
const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
  revalidateTag: () => {},
}));

const line = (kind: string, fields: Record<string, unknown>) => ({
  kind,
  entryId: null,
  number: null,
  description: '',
  unitPriceCents: null,
  taxRateBasisPoints: null,
  archived: false,
  ...fields,
});
/** Haustechnik Sonnenberg's „Heizungswartung“: half an hour, one seal set, one archived part, a flat fee. */
const PACKAGE = {
  id: packageId,
  name: 'Heizungswartung',
  archived: false,
  versionId,
  version: 2,
  lines: [
    line('leistung', {
      entryId: leistungId,
      number: 'L-7',
      name: 'Monteurstunde',
      unit: 'hour',
      quantity: '0.500',
    }),
    line('article', {
      entryId: articleId,
      number: 'DS-1',
      name: 'Dichtungssatz Brenner',
      unit: 'piece',
      quantity: '1.000',
    }),
    line('article', {
      entryId: archivedArticleId,
      name: 'Altes Ventil',
      unit: 'piece',
      quantity: '2.000',
      archived: true,
    }),
    line('free', {
      name: 'Wartungspauschale',
      description: 'Brenner reinigen',
      unit: 'flat_rate',
      quantity: '1.000',
      unitPriceCents: 8950,
      taxRateBasisPoints: 1900,
    }),
  ],
};

world.rpc = ({ name, args }) => {
  if (name === 'get_offer_package') {
    const found = args.p_organization_id === ORGANIZATION_A && args.p_package_id === packageId;
    return { data: found ? PACKAGE : null, error: null };
  }
  if (name === 'save_offer_package') {
    if (args.p_organization_id !== ORGANIZATION_A || args.p_package_id === foreignPackageId) {
      return { data: null, error: { code: 'P0001', message: 'package_not_found' } };
    }
    return { data: { packageId, version: 3 }, error: null };
  }
  if (name === 'leistung_prices_on_day') {
    const own = args.p_organization_id === ORGANIZATION_A;
    return {
      data: own
        ? [
            {
              leistung_id: leistungId,
              unit: 'hour',
              tax_rate_basis_points: 1900,
              price_version_id: '99600000-0000-4000-8000-000000000101',
              valid_from: '2026-01-01',
              sale_price_cents: 7250,
              cost_rate_cents: 4180,
            },
          ]
        : [],
      error: null,
    };
  }
  if (name === 'read_inventory_item_prices_on_day') {
    const own = args.p_organization_id === ORGANIZATION_A;
    return {
      data: own
        ? [
            {
              item_id: articleId,
              unit: 'piece',
              tax_rate_basis_points: 1900,
              purchase_amount_cents: 812,
              purchase_price_quantity: 1,
              purchase_valid_from: '2026-01-01',
              purchase_source: 'manual',
              sale_amount_cents: 1234,
              sale_price_quantity: 1,
              sale_valid_from: '2026-01-01',
              sale_source: 'manual',
            },
          ]
        : [],
      error: null,
    };
  }
  if (name === 'get_offer_price_condition') {
    const own = args.p_organization_id === ORGANIZATION_A && args.p_offer_id === offerId;
    if (!own) return { data: null, error: null };
    // 10 % on material, an own price of 68,00 € per Monteurstunde.
    const condition = {
      id: conditionId,
      version: 1,
      validFrom: '2026-01-01',
      materialDiscountTenths: 100,
      arbeitDiscountTenths: 0,
      anfahrtDiscountTenths: 0,
      ownPriceCents: args.p_leistung_id === leistungId ? 6800 : null,
    };
    return { data: { condition }, error: null };
  }
  return { data: null, error: { message: `unexpected ${name}` } };
};

const { readOfferPackage, savePackage, setPackageArchived } = await import(
  '@/lib/price-catalog/package-actions'
);
const { isProvenPriceSource } = await import('@/lib/price-catalog/price-source-proof');

const saveInput = {
  packageId: null,
  expectedVersion: 0,
  attemptKey: '99800000-0000-4000-8000-000000000001',
  name: 'Heizungswartung Gas-Brennwert',
  lines: [{ kind: 'leistung' as const, leistungId, quantity: '0.5' }],
};

// A field worker never saves, archives or inserts a Paket.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['savePackage', () => savePackage(saveInput)],
    ['setPackageArchived', () => setPackageArchived({ packageId, archived: true })],
    ['readOfferPackage', () => readOfferPackage({ offerId, packageId })],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Bad input never reaches the database: no line, a tax rate outside the offered ones, a new Paket at a version.
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    ['savePackage without a line', () => savePackage({ ...saveInput, lines: [] })],
    [
      'savePackage odd tax rate',
      () =>
        savePackage(
          Object.assign(
            { ...saveInput },
            {
              lines: [
                {
                  kind: 'free',
                  name: 'X',
                  description: '',
                  unit: 'piece',
                  quantity: '1',
                  unitPriceCents: 1,
                  taxRateBasisPoints: 1600,
                },
              ],
            },
          ),
        ),
    ],
    ['savePackage new at a version', () => savePackage({ ...saveInput, expectedVersion: 2 })],
    ['readOfferPackage bad id', () => readOfferPackage({ offerId: 'not-a-uuid', packageId })],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Another organization's Paket or offer is neither saved, archived nor inserted.
await assertRefused(
  world,
  [
    [
      'savePackage foreign',
      () => savePackage({ ...saveInput, packageId: foreignPackageId, expectedVersion: 1 }),
    ],
  ],
  { success: false, error: 'package_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [['setPackageArchived foreign', () => setPackageArchived({ packageId: foreignPackageId, archived: true })]],
  { success: false, error: 'package_not_found' },
  'reads',
);
await assertRefused(
  world,
  [['readOfferPackage foreign Paket', () => readOfferPackage({ offerId, packageId: foreignPackageId })]],
  { success: false, error: 'package_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [['readOfferPackage foreign offer', () => readOfferPackage({ offerId: foreignOfferId, packageId })]],
  { success: false, error: 'offer_not_found' },
  'one-call',
);

// A sent offer takes no new Positionen: a stale editor learns it before any price is read.
await assertRefused(
  world,
  [['readOfferPackage sent offer', () => readOfferPackage({ offerId: sentOfferId, packageId })]],
  { success: false, error: 'offer_not_editable' },
  'one-call',
);

// Büro saves in its own organization, as itself, in one database call.
world.rpcCalls.length = 0;
assert.deepEqual(await savePackage(saveInput), { success: true, packageId, version: 3 });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_actor_id]),
  [['save_offer_package', ORGANIZATION_A, CALLER_ID]],
);
assert.deepEqual(revalidated, ['/angebote/leistungspakete']);

// The insert prices each line for the offer's customer, keeps the Paket's quantity, names the
// archived article it left out and writes nothing.
signInAs(world, 'admin');
const before = JSON.stringify(world.tables);
world.rpcCalls.length = 0;
const insert = await readOfferPackage({ offerId, packageId });
assert.ok(insert.success, JSON.stringify(insert));
assert.equal(JSON.stringify(world.tables), before);
assert.ok(world.rpcCalls.every((call) => !call.name.startsWith('save')));
assert.deepEqual(insert.source, { packageId, versionId, version: 2, name: 'Heizungswartung' });
assert.deepEqual(insert.skipped, [{ name: 'Altes Ventil', reason: 'archived' }]);
const [hours, seals, fee] = insert.lines;
assert.ok(hours?.kind === 'catalog' && seals?.kind === 'catalog');
// The customer's own price of the Leistung, and the article's list price less 10 %, rounded once.
assert.deepEqual(
  [hours.quantity, hours.line.unitPriceCents, hours.line.priceSource.kind],
  ['0.500', 6800, 'kundenkondition'],
);
assert.deepEqual(
  [seals.quantity, seals.line.unitPriceCents, seals.line.cost],
  ['1.000', 1111, { amountCents: 812, priceQuantity: 1 }],
);
for (const [entry, ref] of [
  [hours, { kind: 'leistung' as const, id: leistungId }],
  [seals, { kind: 'article' as const, id: articleId }],
] as const) {
  assert.ok(
    isProvenPriceSource(entry.line.priceSource.proof, {
      organizationId: ORGANIZATION_A,
      offerId,
      entry: ref,
      kind: 'kundenkondition',
      conditionId,
      unit: entry.line.unit,
      unitPriceCents: entry.line.unitPriceCents,
      priceQuantity: entry.line.priceQuantity,
    }),
    `${ref.kind}: the insert's price carries no proof for this offer`,
  );
}
assert.deepEqual(fee, {
  kind: 'free',
  quantity: '1.000',
  name: 'Wartungspauschale',
  description: 'Brenner reinigen',
  unit: 'flat_rate',
  unitPriceCents: 8950,
  taxRateBasisPoints: 1900,
});
assert.equal(tableRows(world, 'offer_packages').length, 2);
