import { describe, expect, test } from 'bun:test';

import {
  acceptedScopeTotals,
  offerOptions,
  scopeTotals,
  type AcceptedScopeSection,
  type RevisionContent,
} from './accepted-scope';

// The Auftragsumfang's totals: the revision's normal Positionen, each chosen
// Bedarfsposition in, each chosen Alternativposition in place of the
// Position it names, VAT per rate on the sum of that rate's lines.

type Line = RevisionContent[number]['positions'][number];

function priced(number: string, values: Partial<Extract<Line, { kind: 'free' }>>): Line {
  return {
    number,
    kind: 'free',
    name: `Position ${number}`,
    description: '',
    quantity: '1',
    unit: 'piece',
    unitLabel: 'Stk.',
    unitPriceCents: 10000,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    amountCents: 10000,
    ...values,
  };
}

// Titel 1: a boiler, a text line, a Neutralisationsbox if needed (7 %), and a smaller boiler
// instead of 1.1. Titel 2: a credit and 2,5 m pipe priced per 100.
const content: RevisionContent = [
  {
    number: '1',
    title: 'Wärmeerzeuger',
    netCents: 489000,
    positions: [
      priced('1.1', { unitPriceCents: 489000, amountCents: 489000 }),
      { kind: 'text', name: 'Hinweis', description: '' },
      priced('1.2', {
        unitPriceCents: 18500,
        amountCents: 18500,
        taxRateBasisPoints: 700,
        positionType: 'bedarf',
      }),
      priced('1.3', {
        unitPriceCents: 452000,
        amountCents: 452000,
        positionType: 'alternative',
        alternativeTo: '1.1',
      }),
    ],
  },
  {
    number: '2',
    title: 'Montage',
    netCents: 3273,
    positions: [
      priced('2.1', { quantity: '-1', unitPriceCents: 5000, amountCents: -5000 }),
      priced('2.2', {
        quantity: '2.555',
        unit: 'meter',
        unitPriceCents: 323800,
        priceQuantity: 100,
        amountCents: 8273,
      }),
    ],
  },
];

describe('acceptedScopeTotals', () => {
  test.each([
    {
      case: 'no option: the revision as sent',
      chosen: [],
      totals: { netCents: 492273, taxCents: 93532, grossCents: 585805 },
    },
    {
      case: 'the Bedarfsposition at 7 % joins its own VAT rate',
      chosen: ['1.2'],
      totals: { netCents: 510773, taxCents: 94827, grossCents: 605600 },
    },
    {
      case: 'the Alternativposition replaces 1.1',
      chosen: ['1.3'],
      totals: { netCents: 455273, taxCents: 86502, grossCents: 541775 },
    },
    {
      case: 'both options',
      chosen: ['1.3', '1.2'],
      totals: { netCents: 473773, taxCents: 87797, grossCents: 561570 },
    },
  ])('$case', ({ chosen, totals }) => {
    expect(acceptedScopeTotals(content, chosen)).toEqual(totals);
  });

  test('refuses a choice that is not an option of the revision', () => {
    expect(acceptedScopeTotals(content, ['1.1'])).toBeNull();
    expect(acceptedScopeTotals(content, ['9.9'])).toBeNull();
    expect(acceptedScopeTotals(content, ['1.2', '1.2'])).toBeNull();
  });

  test('refuses two Alternativpositionen for one Position', () => {
    const twoAlternatives: RevisionContent = [
      {
        number: '1',
        title: 'Wärmeerzeuger',
        netCents: 489000,
        positions: [
          priced('1.1', { amountCents: 489000 }),
          priced('1.2', { positionType: 'alternative', alternativeTo: '1.1' }),
          priced('1.3', { positionType: 'alternative', alternativeTo: '1.1' }),
        ],
      },
    ];
    expect(acceptedScopeTotals(twoAlternatives, ['1.2', '1.3'])).toBeNull();
  });
  test('totals three selected options at the line limit and still refuses an oversized line', () => {
    const line = { unitPriceCents: 1_000_000_000_000, amountCents: 1_000_000_000_000 };
    const huge: RevisionContent = [
      {
        number: '1',
        title: 'Großprojekt',
        netCents: 0,
        positions: [
          priced('1.1', { ...line, positionType: 'bedarf' }),
          priced('1.2', { ...line, positionType: 'bedarf' }),
          priced('1.3', { ...line, positionType: 'bedarf' }),
          priced('1.4', {
            ...line,
            quantity: '2',
            amountCents: 2 * line.amountCents,
            positionType: 'bedarf',
          }),
        ],
      },
    ];
    expect(acceptedScopeTotals(huge, ['1.1', '1.2', '1.3'])).toEqual({
      netCents: 3_000_000_000_000,
      taxCents: 570_000_000_000,
      grossCents: 3_570_000_000_000,
    });
    expect(acceptedScopeTotals(huge, ['1.4'])).toBeNull();
  });
});

describe('offerOptions', () => {
  test('lists each Bedarfs- and Alternativposition with what it changes', () => {
    expect(offerOptions(content)).toEqual([
      { number: '1.2', name: 'Position 1.2', amountCents: 18500, kind: 'bedarf' },
      {
        number: '1.3',
        name: 'Position 1.3',
        amountCents: 452000,
        kind: 'alternative',
        replaces: { number: '1.1', name: 'Position 1.1' },
        differenceCents: -37000,
      },
    ]);
  });
});

// A Nachlass or Zuschlag stays in the Auftragsumfang as the revision froze it: its amount
// counts in the net and each of its parts in its rate's VAT.
test('the Auftragsumfang keeps each Nachlass and Zuschlag with its frozen parts', () => {
  const discounted: RevisionContent = [
    {
      number: '1',
      title: 'Heizung',
      netCents: 10_000 + 5000 - 450,
      positions: [
        priced('1.1', {}),
        priced('1.2', { unitPriceCents: 5000, amountCents: 5000, taxRateBasisPoints: 700 }),
        priced('1.3', { unitPriceCents: 20_000, amountCents: 20_000, positionType: 'bedarf' }),
        {
          number: '1.4',
          kind: 'adjustment',
          name: 'Nachlass',
          description: '',
          amountCents: -450,
          adjustment: { direction: 'rabatt' },
          taxSplit: [
            { taxRateBasisPoints: 1900, amountCents: -300 },
            { taxRateBasisPoints: 700, amountCents: -150 },
          ],
        },
      ],
    },
  ];
  // 19 % on 100,00 € - 3,00 € + 200,00 € is 56,43 €; 7 % on 50,00 € - 1,50 € is 3,395 €.
  expect(acceptedScopeTotals(discounted, ['1.3'])).toEqual({
    netCents: 34_550,
    taxCents: 5983,
    grossCents: 40_533,
  });
  expect(offerOptions(discounted).map((option) => option.number)).toEqual(['1.3']);
});

// An order with its changes adds up as one Auftragsumfang: each line by the
// line rule, VAT per rate on the sum of that rate's lines over all of them.
describe('scopeTotals of an order and its changes', () => {
  type ScopeLine = AcceptedScopeSection['positions'][number];
  const line = (number: string, values: Partial<Extract<ScopeLine, { kind: 'free' }>>): ScopeLine => ({
    number,
    kind: 'free',
    name: `Position ${number}`,
    description: '',
    quantity: '1',
    unit: 'piece',
    unitLabel: 'Stk.',
    unitPriceCents: 10000,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    amountCents: 10000,
    ...values,
  });
  const scope = (...positions: ScopeLine[]): AcceptedScopeSection[] => [
    { number: '1', title: 'Titel', netCents: 0, positions },
  ];

  test.each([
    {
      name: 'a change at 7 % with a credit, three decimals and a price per 100 beside the order at 19 %',
      scopes: [
        scope(line('1.1', { unitPriceCents: 489000, amountCents: 489000 })),
        scope(
          line('1.1', { quantity: '-1', unitPriceCents: 5000, amountCents: -5000 }),
          line('1.2', { quantity: '1.125', unitPriceCents: 999, amountCents: 1124 }),
          line('1.3', {
            quantity: '250.5',
            unit: 'meter',
            unitLabel: 'm',
            unitPriceCents: 1250,
            priceQuantity: 100,
            taxRateBasisPoints: 700,
            amountCents: 3131,
          }),
        ),
      ],
      // 19 %: 485.124 € base, 921,7356 € VAT; 7 %: 31,31 € base, 2,1917 € VAT.
      expected: { netCents: 488255, taxCents: 92393, grossCents: 580648 },
    },
    {
      name: 'VAT on the combined sum of a rate, not the sum of each scope’s VAT',
      scopes: [
        scope(line('1.1', { unitPriceCents: 1050, amountCents: 1050, taxRateBasisPoints: 700 })),
        scope(line('1.1', { unitPriceCents: 1050, amountCents: 1050, taxRateBasisPoints: 700 })),
      ],
      // Each alone: 0,735 € rounds to 0,74 €; together 1,47 €, not 1,48 €.
      expected: { netCents: 2100, taxCents: 147, grossCents: 2247 },
    },
    {
      name: 'a change’s Nachlass keeps its frozen part',
      scopes: [
        scope(line('1.1', {})),
        scope(line('1.1', { unitPriceCents: 20000, amountCents: 20000 }), {
          number: '1.2',
          kind: 'adjustment',
          name: 'Nachlass',
          description: '',
          amountCents: -1000,
          adjustment: { direction: 'rabatt' },
          taxSplit: [{ taxRateBasisPoints: 1900, amountCents: -1000 }],
        }),
      ],
      expected: { netCents: 29000, taxCents: 5510, grossCents: 34510 },
    },
  ])('$name', ({ scopes, expected }) => {
    expect(scopeTotals(scopes)).toEqual(expected);
  });

  test('one scope alone keeps the totals its Annahme computed', () => {
    const content: RevisionContent = [
      { number: '1', title: 'Titel', netCents: 0, positions: [priced('1.1', { taxRateBasisPoints: 700 })] },
    ];
    expect(scopeTotals([scope(line('1.1', { taxRateBasisPoints: 700 }))])).toEqual(
      acceptedScopeTotals(content, []),
    );
  });
});
