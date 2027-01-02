import { expect, test } from 'bun:test';
import { z } from '@/lib/zod';
import { parseClientListQuery } from './client-list-query';

const customer = 'a4000000-0000-4000-8000-000000000001';
const clientIdOf = (kunde: string) => parseClientListQuery({ kunde }, z.enum(['entwurf'])).clientId;

test('a customer id in capital letters selects the same customer as the stored one', () => {
  expect(clientIdOf(customer.toUpperCase())).toBe(customer);
  expect(clientIdOf(customer)).toBe(customer);
  expect(clientIdOf('Berger')).toBeNull();
});
