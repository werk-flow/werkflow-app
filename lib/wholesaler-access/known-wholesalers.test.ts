import { expect, test } from 'bun:test';
import { findKnownWholesaler, listKnownWholesalers, wholesalerNeedsPassword } from './known-wholesalers';

const everyWholesaler = listKnownWholesalers({});

test('the server reaches a wholesaler only over HTTPS, at an address without credentials or query', () => {
  for (const wholesaler of everyWholesaler) {
    const addresses = [wholesaler.ids.shopUrl, wholesaler.omd?.tokenUrl, wholesaler.omd?.productUrl];
    for (const address of addresses.filter((value) => value !== undefined)) {
      const url = new URL(address);
      expect(url.protocol, address).toBe('https:');
      expect(url.username + url.password + url.search + url.hash, address).toBe('');
    }
  }
});

test('each key is unique and fits the database column', () => {
  const keys = everyWholesaler.map((wholesaler) => wholesaler.key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of keys) expect(key).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
});

test('production never offers a made-up wholesaler', () => {
  const production = { VERCEL_ENV: 'production' };
  expect(listKnownWholesalers(production).some((wholesaler) => wholesaler.testOnly)).toBe(false);
  expect(findKnownWholesaler('nordrohr', production)).toBeNull();
  expect(findKnownWholesaler('nordrohr', { VERCEL_ENV: 'preview' })?.name).toBe('Großhandel Nordrohr');
  expect(findKnownWholesaler('unbekannt', {})).toBeNull();
});

// Rollback guard for 20271204110007: the build before it reads every stored
// password as present and throws on a row without one. While that build can
// still run, or be rolled back to, no wholesaler production offers may store a
// login without a password. Drop this with the migration that drops
// save_inventory_supplier_connection, after the release that ships it.
test('production stores no login without a password while the build before that migration can run', () => {
  for (const wholesaler of listKnownWholesalers({ VERCEL_ENV: 'production' })) {
    expect({ key: wholesaler.key, needsPassword: wholesalerNeedsPassword(wholesaler) }).toEqual({
      key: wholesaler.key,
      needsPassword: true,
    });
  }
});

test('a connection keeps a password only where the shop gets it filled in or Open Masterdata logs in with it', () => {
  // Nordrohr: the shop's login is filled in, and OMD logs in. Westrohr: the shop asks itself, no OMD.
  expect(everyWholesaler.map((wholesaler) => [wholesaler.key, wholesalerNeedsPassword(wholesaler)])).toEqual([
    ['nordrohr', true],
    ['westrohr', false],
  ]);
  const base = everyWholesaler[0];
  if (!base) throw new Error('no wholesaler offered');
  expect(wholesalerNeedsPassword({ ...base, omd: null })).toBe(true);
  expect(wholesalerNeedsPassword({ ...base, omd: null, ids: { ...base.ids, postPassword: false } })).toBe(
    false,
  );
  expect(
    wholesalerNeedsPassword({
      ...base,
      omd: null,
      ids: { ...base.ids, loginFields: ['kndnr', 'name_kunde'] },
    }),
  ).toBe(false);
});
