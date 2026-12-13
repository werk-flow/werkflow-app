import { describe, expect, test } from 'bun:test';
import { articlePriceForQuantity, priceDifferencePermille, shopLinePrice } from './basket-price';

// take_over_ids_basket computes the order line's price by the same rule;
// supabase/tests/inventory_ids_basket_takeovers.sql checks the cases marked SQL.
describe('the shop price per price quantity', () => {
  test.each([
    // SQL: the interface's example, 50 m whose net price is the line's total of 522 € at a basis of 1000.
    ['line_total', '50', '522', '1000', { cents: 1_044_000, priceQuantity: 1000 }],
    ['line_total', '3', '10', null, { cents: 333, priceQuantity: 1 }],
    // SQL: half a cent rounds away from zero.
    ['line_total', '2', '0.05', null, { cents: 3, priceQuantity: 1 }],
    ['line_total', '1', '.314159265358979E+1', null, { cents: 314, priceQuantity: 1 }],
    // A quantity counts in thousandths, as the order line stores it.
    ['line_total', '0.0005', '1', null, { cents: 100_000, priceQuantity: 1 }],
    // SQL
    ['per_price_basis', '7', '12.9', '10', { cents: 1290, priceQuantity: 10 }],
    ['per_price_basis', '7', '12.9', '10.0', { cents: 1290, priceQuantity: 10 }],
    // SQL: a basis that is no price quantity divides down to one unit.
    ['per_price_basis', '7', '12.9', '5', { cents: 258, priceQuantity: 1 }],
    ['per_price_basis', '7', '4.275', null, { cents: 428, priceQuantity: 1 }],
  ] as const)(
    '%s of %s units at a net price of %s per basis %s',
    (reading, quantity, netPrice, priceBasis, expected) => {
      expect(shopLinePrice({ quantity, netPrice, priceBasis }, reading)).toEqual(expected);
    },
  );

  test('a line without a net price, or with an unreadable one, shows no price', () => {
    expect(shopLinePrice({ quantity: '5', netPrice: null, priceBasis: null }, 'line_total')).toBeNull();
    expect(shopLinePrice({ quantity: '5', netPrice: 'viel', priceBasis: null }, 'line_total')).toBeNull();
    expect(shopLinePrice({ quantity: '5', netPrice: '-1', priceBasis: null }, 'line_total')).toBeNull();
  });

  test('SQL: a net price below zero that the parser kept as 0,0000, or one past 2^53 - 1 cents, shows no price', () => {
    expect(
      shopLinePrice({ quantity: '0.001', netPrice: '-0.00004', priceBasis: '1000' }, 'line_total'),
    ).toBeNull();
    expect(
      shopLinePrice({ quantity: '0.001', netPrice: '99999999999999', priceBasis: null }, 'line_total'),
    ).toBeNull();
  });
});

describe('the comparison with the article', () => {
  test('the article price is restated for the shop price quantity through the line arithmetic', () => {
    expect(articlePriceForQuantity({ amountCents: 400, priceQuantity: 1 }, 10)).toBe(4000);
    expect(articlePriceForQuantity({ amountCents: 1290, priceQuantity: 10 }, 1)).toBe(129);
    expect(articlePriceForQuantity({ amountCents: 1295, priceQuantity: 10 }, 1)).toBe(130);
  });

  test('the difference is in tenths of a percent, rounded half away from zero', () => {
    // „Shop 4,27 € je m · Artikel 4,00 € je m (+6,8 %)“
    const perUnit = (cents: number) => ({ cents, priceQuantity: 1 as const });
    expect(priceDifferencePermille(perUnit(427), { amountCents: 400, priceQuantity: 1 })).toBe(68);
    expect(priceDifferencePermille(perUnit(373), { amountCents: 400, priceQuantity: 1 })).toBe(-68);
    expect(priceDifferencePermille(perUnit(400), { amountCents: 400, priceQuantity: 1 })).toBe(0);
    expect(priceDifferencePermille(perUnit(100), { amountCents: 0, priceQuantity: 1 })).toBeNull();
  });

  test('the difference reads both exact prices, not the article price restated in rounded cents', () => {
    // 0,13 € a piece against 12,50 € per 100 pieces: the restated 0,13 € would read 0,0 %.
    expect(articlePriceForQuantity({ amountCents: 1250, priceQuantity: 100 }, 1)).toBe(13);
    expect(
      priceDifferencePermille({ cents: 13, priceQuantity: 1 }, { amountCents: 1250, priceQuantity: 100 }),
    ).toBe(40);
  });
});
