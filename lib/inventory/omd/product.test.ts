import { expect, test } from 'bun:test';
import { parseOmdProduct } from './product';
import { stageOmdProduct } from './staged-line';

function productWithPrice(value: string) {
  return {
    supplierPid: 'N-15',
    basic: { productShortDescr: 'Kupferrohr', priceOnDemand: false },
    prices: { netPrice: { value, currency: 'EUR', basis: 1 as const, quantityUnit: 'MTR' } },
  };
}

test('unknown data packages and nested fields are ignored', () => {
  const product = productWithPrice('1.00');
  const parsed = parseOmdProduct({
    ...product,
    pictures: ['ignored'],
    basic: { ...product.basic, future: 'ignored' },
  });
  expect(parsed).toEqual({ success: true, product });
});

test('a valid net price ignores an unusable list price but a malformed net price never falls back', () => {
  const product = productWithPrice('1.25');
  expect(parseOmdProduct({ ...product, prices: { ...product.prices, listPrice: {} } })).toEqual({
    success: true,
    product,
  });
  expect(
    parseOmdProduct({ ...product, prices: { netPrice: {}, listPrice: product.prices.netPrice } }),
  ).toEqual({ success: false, error: 'invalid_product' });
});

test('leading zeroes do not change a representable OMD price', () => {
  expect(stageOmdProduct(productWithPrice('000000000000001.25'))).toMatchObject({
    success: true,
    line: { price_cents: 125 },
  });
});

test.each([{ answer: null }, { answer: [] }, { answer: {} }, { answer: { supplierPid: 'N-15' } }])(
  'an incomplete product never stages guessed values: %j',
  ({ answer }) => {
    expect(parseOmdProduct(answer)).toEqual({ success: false, error: 'invalid_product' });
  },
);

test.each(['-0.005', '1,23', 'NaN', '1e3', '1.0005', '21474836.475', '999999999.99'])(
  'bad or overflowing amount %s never becomes a catalog price',
  (amount) => {
    expect(stageOmdProduct(productWithPrice(amount))).toEqual({ success: false, error: 'invalid_amount' });
  },
);

test('a malformed net price never falls back to a valid list price', () => {
  const product = productWithPrice('bad');
  expect(
    stageOmdProduct({
      ...product,
      prices: { ...product.prices, listPrice: { ...product.prices.netPrice, value: '2.00' } },
    }),
  ).toEqual({ success: false, error: 'invalid_amount' });
});

test('a non-euro price is refused and surcharge data stays a preview flag', () => {
  const product = productWithPrice('1.00');
  expect(
    stageOmdProduct({ ...product, prices: { netPrice: { ...product.prices.netPrice, currency: 'USD' } } }),
  ).toEqual({ success: false, error: 'unsupported_currency' });
  expect(stageOmdProduct({ ...product, prices: { ...product.prices, rawMaterial: [{}] } })).toMatchObject({
    success: true,
    hasRawMaterialSurcharge: true,
    line: { price_cents: 100 },
  });
});

test('an answer whose text carries a NUL character is unreadable, the same answer without it is read', () => {
  const valid = {
    ...productWithPrice('1.00'),
    descriptions: { shorttext1: 'Kupferrohr', shorttext2: 'blank' },
  };
  const withNul = { ...valid, descriptions: { shorttext1: 'Kupferrohr', shorttext2: 'bl\u0000ank' } };
  expect(parseOmdProduct(valid).success).toBe(true);
  expect(parseOmdProduct(withNul)).toEqual({ success: false, error: 'invalid_product' });
  expect(
    parseOmdProduct({ ...valid, basic: { ...valid.basic, productShortDescr: 'Kupfer\u0000rohr' } }),
  ).toEqual({
    success: false,
    error: 'invalid_product',
  });
});
