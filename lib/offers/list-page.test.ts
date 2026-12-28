import { expect, test } from 'bun:test';
import { parseOfferListQuery } from './list-page';

const customer = 'a4000000-0000-4000-8000-000000000001';

test('a customer id in capital letters selects the same customer as the stored one', () => {
  expect(parseOfferListQuery({ kunde: customer.toUpperCase() }).clientId).toBe(customer);
  expect(parseOfferListQuery({ kunde: customer }).clientId).toBe(customer);
  expect(parseOfferListQuery({ kunde: 'Berger' }).clientId).toBeNull();
});
