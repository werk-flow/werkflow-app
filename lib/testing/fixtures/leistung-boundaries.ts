// The real Leistung actions and the Leistung price reader over the in-memory
// database: a field worker is refused before any database access, a foreign
// organization's Leistung is never changed or priced, and the office's writes
// carry its own organization and actor. supabase/tests/leistung_prices.sql
// proves the grants, the history guard and the price on a day.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { createInMemoryAdmin } from './in-memory-admin';
import { assertRefused } from './operations-boundary-refusals';

const ownLeistungId = '92000000-0000-4000-8000-000000000001';
const archivedLeistungId = '92000000-0000-4000-8000-000000000002';
const foreignLeistungId = '92000000-0000-4000-8000-000000000009';

// The stored stamp of every Leistung row; a change and an archive answer it, so the saving tab skips their echo.
const stamp = '2026-11-01T08:00:00.000003+00:00';

const leistung = (id: string, organizationId: string, fields: Record<string, unknown> = {}) => ({
  id,
  organization_id: organizationId,
  leistung_number: 'L-100',
  name: 'Montage Heizung',
  description: '',
  kind: 'arbeit',
  unit: 'hour',
  tax_rate_basis_points: 1900,
  archived_at: null,
  updated_at: stamp,
  ...fields,
});
const version = (
  id: string,
  leistungId: string,
  organizationId: string,
  validFrom: string,
  sale: number,
) => ({
  id,
  organization_id: organizationId,
  leistung_id: leistungId,
  valid_from: validFrom,
  sale_price_cents: sale,
  cost_rate_cents: 4200,
});

const world = installActionWorld({
  leistungen: [
    leistung(ownLeistungId, ORGANIZATION_A),
    leistung(archivedLeistungId, ORGANIZATION_A, {
      leistung_number: 'L-300',
      archived_at: '2026-11-01T08:00:00Z',
    }),
    leistung(foreignLeistungId, ORGANIZATION_B),
  ],
  leistung_price_versions: [
    version('93000000-0000-4000-8000-000000000001', ownLeistungId, ORGANIZATION_A, '2026-01-01', 6500),
    version('93000000-0000-4000-8000-000000000002', archivedLeistungId, ORGANIZATION_A, '2026-01-01', 5000),
    version('93000000-0000-4000-8000-000000000009', foreignLeistungId, ORGANIZATION_B, '2026-01-01', 9900),
  ],
});

// `add_leistung_price` answered from the world's tables: an active Leistung of the named
// organization gets the version; the SQL test proves the lock and the refusals.
function addLeistungPriceInWorld(args: Record<string, unknown>) {
  const target = tableRows(world, 'leistungen').find(
    (row) =>
      row.id === args.p_leistung_id &&
      row.organization_id === args.p_organization_id &&
      row.archived_at === null,
  );
  if (!target) return { data: null, error: { code: 'P0001', message: 'leistung_not_found' } };
  tableRows(world, 'leistung_price_versions').push({
    id: '93000000-0000-4000-8000-0000000000aa',
    organization_id: args.p_organization_id,
    leistung_id: args.p_leistung_id,
    valid_from: args.p_valid_from,
    sale_price_cents: args.p_sale_price_cents,
    cost_rate_cents: args.p_cost_rate_cents,
    created_by: args.p_actor_id,
  });
  return { data: '93000000-0000-4000-8000-0000000000aa', error: null };
}

// `leistung_prices_on_day` answered from the world's tables for the organization the call names.
// The SQL test owns the choice of the version on a day; here each Leistung has one.
world.rpc = ({ name, args }) => {
  if (name === 'add_leistung_price') return addLeistungPriceInWorld(args);
  if (name !== 'leistung_prices_on_day') return { data: 'created-id', error: null };
  const ids = Array.isArray(args.p_leistung_ids) ? args.p_leistung_ids : [];
  const rows = tableRows(world, 'leistungen')
    .filter((row) => row.organization_id === args.p_organization_id && ids.includes(row.id))
    .map((row) => {
      const price = tableRows(world, 'leistung_price_versions').find((v) => v.leistung_id === row.id);
      return {
        leistung_id: row.id,
        unit: row.unit,
        tax_rate_basis_points: row.tax_rate_basis_points,
        price_version_id: price?.id ?? null,
        valid_from: price?.valid_from ?? null,
        sale_price_cents: price?.sale_price_cents ?? null,
        cost_rate_cents: price?.cost_rate_cents ?? null,
      };
    });
  return { data: rows, error: null };
};

// Counts the route revalidations, so a successful repeat proves it refreshes the caller's view too.
const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
  revalidateTag: () => {},
}));

const { addLeistungPrice, createLeistung, setLeistungArchived, updateLeistung } = await import(
  '@/lib/price-catalog/actions'
);
const { readLeistungPrices } = await import('@/lib/price-catalog/leistung-prices');

const fields = {
  leistungNumber: 'L-500',
  name: 'Wartung Gastherme',
  description: 'Jährliche Wartung',
  kind: 'pauschale',
  unit: 'flat_rate',
  taxRateBasisPoints: 1900,
} as const;
const price = { validFrom: '2026-12-01', salePriceCents: 18900, costRateCents: 9500 };
const edit = { description: { _expected: '', value: fields.description } };

// A field worker never creates, changes or reads a Leistung or its price.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['createLeistung', () => createLeistung({ ...fields, ...price })],
    ['updateLeistung', () => updateLeistung({ ...edit, leistungId: ownLeistungId })],
    ['addLeistungPrice', () => addLeistungPrice({ ...price, leistungId: ownLeistungId })],
    ['setLeistungArchived', () => setLeistungArchived({ leistungId: ownLeistungId, archived: true })],
    ['readLeistungPrices', () => readLeistungPrices([ownLeistungId], '2026-11-12')],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

// Another organization's Leistung is neither changed, priced, archived nor read.
signInAs(world, 'buero');
await assertRefused(
  world,
  [
    ['updateLeistung foreign', () => updateLeistung({ ...edit, leistungId: foreignLeistungId })],
    [
      'setLeistungArchived foreign',
      () => setLeistungArchived({ leistungId: foreignLeistungId, archived: true }),
    ],
    ['updateLeistung archived', () => updateLeistung({ ...edit, leistungId: archivedLeistungId })],
    ['unchanged archived Leistung', () => updateLeistung({ leistungId: archivedLeistungId })],
    ['unchanged foreign Leistung', () => updateLeistung({ leistungId: foreignLeistungId })],
  ],
  { success: false, error: 'leistung_not_found' },
  'reads',
);
await assertRefused(
  world,
  [
    ['addLeistungPrice foreign', () => addLeistungPrice({ ...price, leistungId: foreignLeistungId })],
    ['addLeistungPrice archived', () => addLeistungPrice({ ...price, leistungId: archivedLeistungId })],
  ],
  { success: false, error: 'leistung_not_found' },
  'one-call',
);
assert.deepEqual(await readLeistungPrices([foreignLeistungId], '2026-11-12'), { success: true, prices: [] });

// A unit outside E1's list, a tax rate outside the offered ones, a negative price and a bad id never reach the database.
await assertRefused(
  world,
  [
    ['createLeistung unknown unit', () => createLeistung({ ...fields, ...price, unit: 'Bogen' })],
    // A client can send any number; the type of the input knows only the offered rates.
    [
      'createLeistung odd tax rate',
      () => createLeistung(Object.assign({ ...fields, ...price }, { taxRateBasisPoints: 1600 })),
    ],
    [
      'addLeistungPrice negative',
      () => addLeistungPrice({ ...price, salePriceCents: -1, leistungId: ownLeistungId }),
    ],
    [
      'addLeistungPrice bad day',
      () => addLeistungPrice({ ...price, validFrom: '01.12.2026', leistungId: ownLeistungId }),
    ],
    ['readLeistungPrices bad id', () => readLeistungPrices(['not-a-uuid'], '2026-11-12')],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Büro creates in its own organization, as itself, in one database call.
world.rpcCalls.length = 0;
assert.deepEqual(await createLeistung({ ...fields, ...price }), { success: true, leistungId: 'created-id' });
assert.equal(world.rpcCalls.length, 1);
assert.equal(world.rpcCalls[0]?.name, 'create_leistung');
assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_A);
assert.equal(world.rpcCalls[0]?.args.p_actor_id, CALLER_ID);

// Büro prices, changes and archives its own Leistung; the new version names its organization.
assert.deepEqual(await addLeistungPrice({ ...price, leistungId: ownLeistungId }), { success: true });
const added = tableRows(world, 'leistung_price_versions').filter((row) => row.leistung_id === ownLeistungId);
assert.equal(added.length, 2);
assert.deepEqual(
  { organization: added[1]?.organization_id, sale: added[1]?.sale_price_cents, by: added[1]?.created_by },
  { organization: ORGANIZATION_A, sale: 18900, by: CALLER_ID },
);

const current = tableRows(world, 'leistungen').find((row) => row.id === ownLeistungId);
assert.ok(current);
const saved = { success: true, leistungId: ownLeistungId, updatedAt: stamp };
const descriptionEdit = { ...edit, leistungId: ownLeistungId };

// Both attempts lose a race. A third would write the description.
current.updated_at = '2026-11-01T07:59:59.999999+00:00';
world.beforeNextWrite = () => {
  current.tax_rate_basis_points = 700;
  current.updated_at = '2026-11-01T08:00:00.000000+00:00';
  world.beforeNextWrite = () => {
    current.tax_rate_basis_points = 0;
    current.updated_at = '2026-11-01T08:00:00.000001+00:00';
  };
};
assert.deepEqual(await updateLeistung(descriptionEdit), { success: false, error: 'leistung_changed' });
assert.equal(current.tax_rate_basis_points, 0);
assert.equal(current.description, '');

// A competing write changes the same field after the first comparison. The second one refuses.
world.beforeNextWrite = () => {
  current.description = 'Text eines Kollegen';
  current.updated_at = '2026-11-01T08:00:00.000002+00:00';
};
assert.deepEqual(await updateLeistung(descriptionEdit), { success: false, error: 'leistung_changed' });
assert.equal(current.description, 'Text eines Kollegen');
current.description = '';

// One competing write changes the rate. The second attempt still saves the description.
world.beforeNextWrite = () => {
  current.tax_rate_basis_points = 700;
  current.updated_at = stamp;
};
assert.deepEqual(await updateLeistung(descriptionEdit), saved);
assert.equal(
  current.tax_rate_basis_points,
  700,
  "editing only the description keeps a colleague's new tax rate",
);
assert.equal(current.description, fields.description);
assert.equal(current.updated_by, CALLER_ID);

// A repeat and an unchanged form return the stored stamp without touching the row.
current.updated_by = null;
assert.deepEqual(await updateLeistung(descriptionEdit), saved);
assert.equal(current.updated_by, null);
assert.deepEqual(await updateLeistung({ leistungId: ownLeistungId }), saved);
assert.equal(current.updated_by, null);

// The rate already matches the request. The remaining description change can still go through.
assert.deepEqual(
  await updateLeistung({
    leistungId: ownLeistungId,
    taxRateBasisPoints: { _expected: 1900, value: 700 },
    description: { _expected: fields.description, value: 'B' },
  }),
  saved,
);
assert.equal(current.description, 'B');

// One stale field refuses the whole edit, even when the other field still matches.
assert.ok(typeof current.name === 'string');
const rename = { name: { _expected: current.name, value: fields.name }, leistungId: ownLeistungId };
const competing = { ...rename, taxRateBasisPoints: { _expected: 1900, value: 0 } } as const;
await assertRefused(
  world,
  [['competing edit', () => updateLeistung(competing)]],
  { success: false, error: 'leistung_changed' },
  'reads',
);
world.failingTables.add('leistungen');
assert.deepEqual(await updateLeistung({ leistungId: ownLeistungId }), {
  success: false,
  error: 'save_failed',
});
world.failingTables.delete('leistungen');

// The comparison keeps spaces and an unrecognized rate. A unit a client sends stays ignored.
current.description = '  A ';
current.tax_rate_basis_points = 1600;
const changes = {
  ...rename,
  leistungNumber: { _expected: 'L-100', value: fields.leistungNumber },
  description: { _expected: '  A ', value: '' },
  kind: { _expected: 'arbeit', value: fields.kind },
  taxRateBasisPoints: { _expected: 1600, value: fields.taxRateBasisPoints },
  unit: 'flat_rate',
} as const;
assert.deepEqual(await updateLeistung(changes), saved);
assert.deepEqual(
  current,
  leistung(ownLeistungId, ORGANIZATION_A, {
    leistung_number: fields.leistungNumber,
    name: fields.name,
    kind: fields.kind,
    updated_by: CALLER_ID,
  }),
);
assert.deepEqual(await setLeistungArchived({ leistungId: ownLeistungId, archived: true }), {
  success: true,
  leistungId: ownLeistungId,
  updatedAt: stamp,
});
const archivedAt = tableRows(world, 'leistungen').find((row) => row.id === ownLeistungId)?.archived_at;
assert.ok(typeof archivedAt === 'string');
// A repeat (another session archived first) keeps the first archive time and still refreshes the view.
revalidated.length = 0;
assert.deepEqual(await setLeistungArchived({ leistungId: ownLeistungId, archived: true }), {
  success: true,
  leistungId: ownLeistungId,
  updatedAt: null,
});
assert.equal(tableRows(world, 'leistungen').find((row) => row.id === ownLeistungId)?.archived_at, archivedAt);
assert.deepEqual(revalidated, ['/angebote/leistungen']);

// Admin reads the prices of its own Leistungen, archived ones included, with the cost rate.
signInAs(world, 'admin');
const prices = await readLeistungPrices([foreignLeistungId, ownLeistungId, archivedLeistungId], '2026-11-12');
assert.ok(prices.success);
assert.deepEqual(
  prices.prices.map((entry) => [entry.leistungId, entry.salePrice?.amountCents, entry.costRate?.amountCents]),
  [
    [ownLeistungId, 6500, 4200],
    [archivedLeistungId, 5000, 4200],
  ],
);
assert.deepEqual(prices.prices[0], {
  leistungId: ownLeistungId,
  unit: 'hour',
  costRate: { amountCents: 4200, priceQuantity: 1 },
  salePrice: { amountCents: 6500, priceQuantity: 1 },
  taxRateBasisPoints: 1900,
  priceDate: '2026-01-01',
  priceVersionId: '93000000-0000-4000-8000-000000000001',
  source: 'leistung',
});

// PostgREST puts filters in the URL. A valid description can exceed the gateway's URL limit.
const longText = 'ü'.repeat(4000);
const longRow = leistung(ownLeistungId, ORGANIZATION_A, { description: longText });
const admin = createInMemoryAdmin({ leistungen: [longRow] });
const filters = new Set<string>();
const from = admin.from;
admin.from = (table) => {
  const query = from(table);
  const eq = query.eq.bind(query);
  query.eq = (column, value) => {
    filters.add(column);
    return eq(column, value);
  };
  return query;
};
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => admin }));
assert.deepEqual(
  await updateLeistung({ leistungId: ownLeistungId, description: { _expected: longText, value: 'A' } }),
  saved,
);
assert.equal(longRow.description, 'A');
assert.deepEqual(
  filters,
  new Set(['organization_id', 'id', 'updated_at']),
  'no opened text reaches a filter',
);
