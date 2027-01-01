import { expect, test } from 'bun:test';
import { changedDetails, detailErrors, numberDraft } from './customer-number';

test('a postal code alone is an address: it needs a country and is saved with it', () => {
  const customer = {
    client_id: 'client',
    name: 'Gasthaus Am Hafen',
    documents: 0,
    account: null,
  };
  const draft = { ...numberDraft(customer), postal_code: '12345' };
  expect(Object.keys(detailErrors(draft))).toEqual(['country_code']);
  const complete = { ...draft, country_code: 'de' };
  expect(detailErrors(complete)).toEqual({});
  expect(changedDetails(customer, complete)).toMatchObject({ postal_code: '12345', country_code: 'DE' });
});
