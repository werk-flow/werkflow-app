import { describe, expect, test } from 'bun:test';
import type { ReviewedPosition } from '@/lib/orders/billing-types';
import { draftAmounts } from './amounts';
import { invoiceLineOfPosition, positionsToDraft, type HeldBillingPosition } from './billing-step-lines';

const STEP_1 = '46200000-0000-4000-8000-000000000070';
const STEP_2 = '46200000-0000-4000-8000-000000000071';

function position(id: string, overrides: Partial<ReviewedPosition> = {}): ReviewedPosition {
  return {
    id: `46200000-0000-4000-8000-0000000000${id}`,
    stepId: STEP_1,
    stepNumber: 1,
    sourceKind: 'auftragsumfang',
    sourceId: '46200000-0000-4000-8000-000000000090',
    name: 'Kupferrohr 15 mm',
    quantity: '2.500',
    unit: 'meter',
    unitLabel: 'm',
    decision: 'billable',
    exclusionReason: null,
    unitPriceCents: 1250,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    amountCents: 3125,
    ...overrides,
  };
}

const held = (id: string, kind: HeldBillingPosition['kind']): HeldBillingPosition => ({
  positionId: `46200000-0000-4000-8000-0000000000${id}`,
  invoiceId: '46200000-0000-4000-8000-000000000099',
  invoiceNumber: null,
  kind,
  status: 'entwurf',
});

describe('a reviewed position becomes a draft line with its frozen values', () => {
  test.each([
    ['three decimals', position('80', { quantity: '2.125' }), '2.125', 1250, 1, 1900, 2656],
    [
      'a price per 100',
      position('81', {
        name: 'Dichtungen',
        unit: 'piece',
        quantity: '150.000',
        unitPriceCents: 1200,
        priceQuantity: 100,
        taxRateBasisPoints: 700,
      }),
      '150.000',
      1200,
      100,
      700,
      1800,
    ],
    [
      'a credit',
      position('82', { quantity: '-1.000', unitPriceCents: 10000 }),
      '-1.000',
      10000,
      1,
      1900,
      -10000,
    ],
    [
      'a zero rate',
      position('83', { unit: 'flat_rate', quantity: '1.000', unitPriceCents: 5000, taxRateBasisPoints: 0 }),
      '1.000',
      5000,
      1,
      0,
      5000,
    ],
  ] as const)(
    '%s',
    (_label, source, quantity, unitPriceCents, priceQuantity, taxRateBasisPoints, netCents) => {
      const line = invoiceLineOfPosition(source);
      expect(line).toEqual({
        name: source.name,
        description: '',
        quantity,
        unit: source.unit,
        unitPriceCents,
        priceQuantity,
        taxRateBasisPoints,
        source: { kind: 'billing_position', id: source.id },
      });
      expect(line && draftAmounts([line]).lineNetCents).toEqual([netCents]);
    },
  );

  test('VAT is computed per rate on the sum of that rate’s lines', () => {
    const lines = [
      position('80'),
      position('81', {
        quantity: '150.000',
        unit: 'piece',
        unitPriceCents: 1200,
        priceQuantity: 100,
        taxRateBasisPoints: 700,
      }),
    ]
      .map(invoiceLineOfPosition)
      .filter((line) => line !== null);
    // 31,25 € at 19 % and 18 € at 7 %: 5,94 € and 1,26 €.
    expect(draftAmounts(lines).totals).toEqual({ lineNetCents: 4925, taxCents: 720, grossCents: 5645 });
  });

  test('a unit or VAT rate an invoice line does not take is no line', () => {
    expect(invoiceLineOfPosition(position('80', { unit: 'Stck.' }))).toBeNull();
    expect(invoiceLineOfPosition(position('80', { taxRateBasisPoints: 1600 }))).toBeNull();
  });

  test('a name longer than a line keeps is cut to 200 characters', () => {
    expect(invoiceLineOfPosition(position('80', { name: `  ${'R'.repeat(250)}` }))?.name).toHaveLength(200);
  });
});

describe('a draft takes each billable position no other invoice bills', () => {
  const positions = [
    position('80'),
    position('81'),
    position('82', { decision: 'excluded', exclusionReason: 'Gewährleistung' }),
    position('83', { stepId: STEP_2, stepNumber: 2 }),
  ];
  const ids = (result: ReturnType<typeof positionsToDraft>) =>
    typeof result === 'string' ? result : result.map((entry) => entry.id.slice(-2));

  test.each([
    ['a Rechnung takes its step’s billable positions', [], STEP_1, 'rechnung', ['80', '81']],
    [
      'an Abschlagsrechnung leaves those a Rechnung holds',
      [held('80', 'rechnung')],
      STEP_1,
      'abschlagsrechnung',
      ['81'],
    ],
    [
      'a Rechnung of fully held positions',
      [held('80', 'rechnung'), held('81', 'abschlagsrechnung')],
      STEP_1,
      'rechnung',
      'all_held',
    ],
    [
      'a Schlussrechnung takes every step’s, also those an Abschlag holds',
      [held('80', 'abschlagsrechnung')],
      STEP_1,
      'schlussrechnung',
      ['80', '81', '83'],
    ],
    [
      'a Schlussrechnung leaves those a plain Rechnung holds, which it does not deduct',
      [held('80', 'rechnung')],
      STEP_1,
      'schlussrechnung',
      ['81', '83'],
    ],
    [
      'a Rechnung leaves those a Schlussrechnung holds',
      [held('80', 'schlussrechnung')],
      STEP_1,
      'rechnung',
      ['81'],
    ],
    [
      'a second Schlussrechnung leaves the first one’s',
      [held('83', 'schlussrechnung')],
      STEP_2,
      'schlussrechnung',
      ['80', '81'],
    ],
    ['an Anzahlung holds no position', [held('83', 'anzahlungsrechnung')], STEP_2, 'rechnung', ['83']],
    [
      'a step with no billable position',
      [],
      '46200000-0000-4000-8000-000000000072',
      'rechnung',
      'nothing_billable',
    ],
  ] as const)('%s', (_label, taken, stepId, kind, expected) => {
    expect(ids(positionsToDraft(positions, taken, stepId, kind, []))).toEqual(
      typeof expected === 'string' ? expected : [...expected],
    );
  });
});

describe('a draft bills only the quantity corrections left on the original position', () => {
  test.each(['rechnung', 'abschlagsrechnung', 'schlussrechnung'] as const)(
    '%s nets multiple hand-backs and never drafts the correction separately',
    (kind) => {
      const original = position('80');
      const corrections = [
        { positionId: position('81').id, correctsPositionId: original.id, quantity: '-0.500' },
        { positionId: position('82').id, correctsPositionId: original.id, quantity: '-0.375' },
      ];
      const result = positionsToDraft(
        [
          original,
          position('81', { stepId: STEP_2, quantity: '-0.500' }),
          position('82', { stepId: STEP_2, quantity: '-0.375' }),
        ],
        [],
        STEP_1,
        kind,
        corrections,
      );
      expect(result).toEqual([{ ...original, quantity: '1.625', amountCents: 2031 }]);
      expect(
        positionsToDraft([original], [], STEP_1, kind, [
          { positionId: position('81').id, correctsPositionId: original.id, quantity: '-2.500' },
        ]),
      ).toBe('nothing_billable');
    },
  );

  test('an unlinked negative position remains a credit and a corrected credit keeps its sign', () => {
    const original = position('80', { quantity: '-2.500', amountCents: -3125 });
    expect(
      positionsToDraft([original], [], STEP_1, 'rechnung', [
        { positionId: position('81').id, correctsPositionId: original.id, quantity: '1.000' },
      ]),
    ).toEqual([{ ...original, quantity: '-1.5', amountCents: -1875 }]);
    expect(positionsToDraft([original], [], STEP_1, 'rechnung', [])).toEqual([original]);
  });
});
