import { describe, expect, test } from 'bun:test';
import { lineAmountCents } from '@/lib/inventory/line-amount';
import {
  fitsRemaining,
  newestCostBasis,
  parseQuantityInput,
  positionAmountCents,
  positionCostsCents,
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

// The database freezes only a position's cost per price quantity; the page values it by E1's one
// line rule, never by a copy of it.
const position = (id: string, quantity: string, decision = 'billable') => ({
  id,
  sourceKind: 'material',
  sourceId: 'pipe',
  decision,
  quantity,
  costBasis: { amountCents: 1234, priceQuantity: 100 as const },
});

test('a position’s cost at its frozen basis per 100 is E1’s line amount of its three-decimal quantity', () => {
  const costs = positionCostsCents([
    {
      id: 'step-1',
      correctsStepId: null,
      positions: [position('a', '2.125'), position('b', '0.375', 'excluded')],
    },
  ]);
  expect(costs.get('a')).toBe(lineAmountCents('2.125', 1234, 100));
  expect(costs.get('b')).toBe(lineAmountCents('0.375', 1234, 100));
  expect([costs.get('a'), costs.get('b')]).toEqual([26, 5]);
});

test('a position without a cost basis costs nothing known', () => {
  const costs = positionCostsCents([
    { id: 'step-1', correctsStepId: null, positions: [{ ...position('a', '1'), costBasis: null }] },
  ]);
  expect(costs.get('a')).toBeNull();
});

test('corrections returning everything in parts leave the kept cost at 0', () => {
  // 1 m at 0,01 € per meter costs 1 cent. Valued alone, each half would hand back a cent and leave -1;
  // valued as what the position then holds, the first half hands back none and the second the cent.
  const cent = { amountCents: 1, priceQuantity: 1 as const };
  const steps = [
    { id: 'step-1', correctsStepId: null, positions: [{ ...position('a', '1.000'), costBasis: cent }] },
    { id: 'step-2', correctsStepId: 'step-1', positions: [{ ...position('b', '-0.500'), costBasis: cent }] },
    { id: 'step-3', correctsStepId: 'step-1', positions: [{ ...position('c', '-0.500'), costBasis: cent }] },
  ];
  const costs = positionCostsCents(steps);
  expect([costs.get('a'), costs.get('b'), costs.get('c')]).toEqual([1, 0, -1]);
});
