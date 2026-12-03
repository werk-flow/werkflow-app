import { describe, expect, test } from 'bun:test';
import {
  fitsRemaining,
  newestCostBasis,
  parseQuantityInput,
  positionAmountCents,
  quantityText,
  remainingThousandths,
  usedThousandths,
} from './billing-quantities';

// What remains of a source is what it holds minus what every earlier step
// handed on, billable and excluded alike, in thousandths so no float rounds a
// quantity. The database refuses a step beyond it
// (supabase/tests/billing_steps.sql); the page computes it here.
const REMAINING_CASES: ReadonlyArray<{
  case: string;
  available: number;
  handedOn: { billable: number; excluded: number };
  remaining: number;
  fits: Array<[number, boolean]>;
}> = [
  {
    case: '12,5 m ordered, 5,25 m billed and 0,125 m excluded',
    available: 12_500,
    handedOn: { billable: 5_250, excluded: 125 },
    remaining: 7_125,
    fits: [
      [7_125, true],
      [7_126, false],
      [-1, false],
    ],
  },
  {
    case: 'a credit line of -1 not yet handed on',
    available: -1_000,
    handedOn: { billable: 0, excluded: 0 },
    remaining: -1_000,
    fits: [
      [-1_000, true],
      [1_000, false],
      [-1_001, false],
    ],
  },
  {
    case: 'a credit line handed on',
    available: -1_000,
    handedOn: { billable: -1_000, excluded: 0 },
    remaining: 0,
    fits: [
      [-1, false],
      [1, false],
    ],
  },
  {
    case: 'used pipe that a correction event lowered below what was handed on',
    available: 11_500,
    handedOn: { billable: 10_000, excluded: 2_500 },
    remaining: -1_000,
    fits: [[1, false]],
  },
  {
    case: 'a step that handed on nothing',
    available: 3_333,
    handedOn: { billable: 0, excluded: 0 },
    remaining: 3_333,
    fits: [
      [0, false],
      [1, true],
    ],
  },
];

describe('what remains of a billing source', () => {
  for (const row of REMAINING_CASES) {
    test(row.case, () => {
      const remaining = remainingThousandths(row.available, row.handedOn);
      expect(remaining).toBe(row.remaining);
      for (const [quantity, fits] of row.fits)
        expect([quantity, fitsRemaining(quantity, remaining)]).toEqual([quantity, fits]);
    });
  }
});

test('used material counts its correction events, which are negative', () => {
  expect(usedThousandths([{ quantity: 10 }, { quantity: 3 }, { quantity: -0.5 }])).toBe(12_500);
  expect(usedThousandths([{ quantity: 0.125 }, { quantity: 0.001 }])).toBe(126);
});

test('a typed quantity keeps three decimals and its sign, and nothing else reads', () => {
  expect(parseQuantityInput('12,5')).toBe(12_500);
  expect(parseQuantityInput('-0.001')).toBe(-1);
  expect(parseQuantityInput('1,2345')).toBeNull();
  expect(parseQuantityInput('1.000,5')).toBeNull();
  expect(quantityText(12_500)).toBe('12.5');
  expect(quantityText(-1)).toBe('-0.001');
  expect(quantityText(3_000)).toBe('3');
});

test('a material position costs its quantity at the newest use snapshot, rounded once', () => {
  const basis = newestCostBasis([
    { quantity: 10, cost: { amountCents: 800, priceQuantity: 1 } },
    { quantity: 3, cost: { amountCents: 1234, priceQuantity: 100 } },
    { quantity: -0.5, cost: { amountCents: 800, priceQuantity: 1 } },
  ]);
  expect(basis).toEqual({ amountCents: 1234, priceQuantity: 100 });
  expect(basis && positionAmountCents(2_500, basis)).toBe(31);
  expect(basis && positionAmountCents(-1_000, basis)).toBe(-12);
  expect(newestCostBasis([{ quantity: 1, cost: null }])).toBeNull();
});

test('a newer use without a purchase price leaves the cost basis empty, never an older use’s', () => {
  expect(
    newestCostBasis([
      { quantity: 2, cost: { amountCents: 800, priceQuantity: 1 } },
      { quantity: 1, cost: null },
      { quantity: -0.5, cost: null },
    ]),
  ).toBeNull();
});
