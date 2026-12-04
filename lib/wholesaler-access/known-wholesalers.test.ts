import { expect, test } from 'bun:test';
import { findKnownWholesaler, listKnownWholesalers } from './known-wholesalers';

const everyWholesaler = listKnownWholesalers({});

test('the server reaches a wholesaler only over HTTPS, at an address without credentials or query', () => {
  for (const wholesaler of everyWholesaler) {
    const addresses = [wholesaler.shopUrl, wholesaler.omd?.tokenUrl, wholesaler.omd?.productUrl];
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
