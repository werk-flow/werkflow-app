import { expect, test } from 'bun:test';

import { paymentTermsLabel } from './customer-payment-terms';
import { parsePaymentTermsText } from './draft-form';
import { issuedTerms } from './issued-terms';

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

test('an issued invoice states its terms in words, and one half of a pair alone still shows', () => {
  const none = {
    serviceStart: null,
    serviceEnd: null,
    paymentDueDays: 14,
    discountBasisPoints: null,
    discountDays: null,
    orderReference: '',
    buyerReference: '',
    grossCents: 11_900,
  };
  const words = (terms: Partial<Parameters<typeof issuedTerms>[0]>) =>
    issuedTerms({ ...none, ...terms }).map(({ label, value }) => `${label}: ${value}`);
  const [start, end] = ['2026-10-05', '2026-12-18'];
  expect(words({})).toEqual(['Zahlungsziel: 14 Tage']);
  expect(
    words({
      serviceStart: start,
      serviceEnd: end,
      paymentDueDays: 1,
      discountBasisPoints: 250,
      discountDays: 7,
      orderReference: 'BE-1',
      buyerReference: 'KST-1',
    }),
  ).toEqual([
    'Leistung: 05.10.2026 bis 18.12.2026',
    'Zahlungsziel: 1 Tag',
    'Skonto: 2,5 % in 7 Tagen',
    'Bestell-Nr.: BE-1',
    'Referenz: KST-1',
  ]);
  expect(words({ paymentDueDays: 0 })).toEqual(['Zahlungsziel: sofort']);
  // A Stornorechnung is stored with 0 days, and a credit keeps its draft's terms: neither asks for money.
  expect(words({ paymentDueDays: 0, grossCents: -11_900 })).toEqual([]);
  expect(words({ discountBasisPoints: 200, discountDays: 7, grossCents: -11_900 })).toEqual([]);
  expect(words({ grossCents: 0 })).toEqual([]);
  expect(words({ serviceStart: start, serviceEnd: start })[0]).toBe('Leistung: 05.10.2026');
  expect(words({ serviceStart: start })[0]).toBe('Leistung: 05.10.2026');
  expect(words({ serviceEnd: end })[0]).toBe('Leistung: bis 18.12.2026');
  expect(words({ discountBasisPoints: 200 })[1]).toBe('Skonto: 2 %');
  expect(words({ discountDays: 1 })[1]).toBe('Skonto: in 1 Tag');
});
