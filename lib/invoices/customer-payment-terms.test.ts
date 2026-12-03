import { expect, test } from 'bun:test';

import { paymentTermsLabel } from './customer-payment-terms';
import { parsePaymentTermsText } from './draft-form';

const ids = { paymentDueDays: 'due', discountPercent: 'percent', discountDays: 'days' };

test('the customer page names a customer’s terms in one line', () => {
  expect(paymentTermsLabel({ paymentDueDays: 14, discountDays: null, discountBasisPoints: null })).toBe(
    '14 Tage, kein Skonto',
  );
  expect(paymentTermsLabel({ paymentDueDays: 30, discountDays: 7, discountBasisPoints: 250 })).toBe(
    '30 Tage, 2,5 % Skonto in 7 Tagen',
  );
  expect(paymentTermsLabel({ paymentDueDays: 1, discountDays: 1, discountBasisPoints: 200 })).toBe(
    '1 Tag, 2 % Skonto in 1 Tag',
  );
});

test('a Skonto needs percent and days within the Zahlungsziel, else its field is marked', () => {
  const parse = (paymentDueDays: string, discountPercent: string, discountDays: string) => {
    const errors: Record<string, string> = {};
    const terms = parsePaymentTermsText({ paymentDueDays, discountPercent, discountDays }, ids, errors);
    return { terms, fields: Object.keys(errors) };
  };
  expect(parse('30', '', '')).toEqual({
    terms: { paymentDueDays: 30, discountDays: null, discountBasisPoints: null },
    fields: [],
  });
  expect(parse('30', '2,5', '10')).toEqual({
    terms: { paymentDueDays: 30, discountDays: 10, discountBasisPoints: 250 },
    fields: [],
  });
  expect(parse('30', '2', '')).toEqual({ terms: null, fields: ['days'] });
  expect(parse('30', '', '10')).toEqual({ terms: null, fields: ['percent'] });
  expect(parse('7', '2', '10')).toEqual({ terms: null, fields: ['days'] });
  expect(parse('', '', '')).toEqual({ terms: null, fields: ['due'] });
});
