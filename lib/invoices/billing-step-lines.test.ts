import { describe, expect, test } from 'bun:test';
import type { BillingReview, BillingStep, ReviewedPosition } from '@/lib/orders/billing-types';
import { draftAmounts } from './amounts';
import {
  invoiceLineOfPosition,
  positionsToDraft,
  withStepInvoices,
  type HeldBillingPosition,
  type OwnStepInvoiceKind,
} from './billing-step-lines';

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
  submitted: false,
});

/** The work's invoices, without an issued Schlussrechnung unless named. */
const on = (positions: readonly HeldBillingPosition[], finalIssued = false) => ({ positions, finalIssued });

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
    [
      'an Abschlagsrechnung takes those a Schlussrechnung’s draft holds, which then deducts it',
      [held('80', 'schlussrechnung')],
      STEP_1,
      'abschlagsrechnung',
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
    expect(ids(positionsToDraft(positions, on(taken), stepId, kind, []))).toEqual(
      typeof expected === 'string' ? expected : [...expected],
    );
  });

  test.each([
    ['one drawn from the steps', [held('80', 'schlussrechnung')], ['81']],
    ['one written by hand, which holds no position', [], ['80', '81']],
  ] as const)('beside an issued Schlussrechnung only a Rechnung takes any: %s', (_label, taken, free) => {
    const drafts = (kind: 'rechnung' | 'abschlagsrechnung' | 'schlussrechnung') =>
      ids(positionsToDraft(positions, on(taken, true), STEP_1, kind, []));
    expect(drafts('rechnung')).toEqual([...free]);
    expect(drafts('abschlagsrechnung')).toBe('final_issued');
    expect(drafts('schlussrechnung')).toBe('final_issued');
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
        on([]),
        STEP_1,
        kind,
        corrections,
      );
      expect(result).toEqual([{ ...original, quantity: '1.625', amountCents: 2031 }]);
      expect(
        positionsToDraft([original], on([]), STEP_1, kind, [
          { positionId: position('81').id, correctsPositionId: original.id, quantity: '-2.500' },
        ]),
      ).toBe('nothing_billable');
    },
  );

  test('an unlinked negative position remains a credit and a corrected credit keeps its sign', () => {
    const original = position('80', { quantity: '-2.500', amountCents: -3125 });
    expect(
      positionsToDraft([original], on([]), STEP_1, 'rechnung', [
        { positionId: position('81').id, correctsPositionId: original.id, quantity: '1.000' },
      ]),
    ).toEqual([{ ...original, quantity: '-1.5', amountCents: -1875 }]);
    expect(positionsToDraft([original], on([]), STEP_1, 'rechnung', [])).toEqual([original]);
  });
});

describe('the review names each step’s invoices and offers the kinds a draft takes positions for', () => {
  const PIPE = '46200000-0000-4000-8000-000000000090';
  const SEALS = '46200000-0000-4000-8000-000000000091';
  const saved = (
    id: string,
    number: number,
    positions: ReviewedPosition[],
    correctsStepId: string | null = null,
  ): BillingStep => ({
    id,
    number,
    correctsStepId,
    createdAt: '2026-12-02T08:00:00+00:00',
    createdBy: null,
    positions: positions.map((entry) => ({
      ...entry,
      detail: null,
      costCents: null,
      costBasis: null,
    })),
  });
  const first = [position('80', { sourceId: PIPE }), position('81', { sourceId: SEALS })];
  const steps = [saved(STEP_1, 1, first)];
  const review = (list: BillingStep[]): BillingReview => ({
    work: { targetType: 'job', targetId: PIPE, number: 'AUF-1', title: 'Hofweg', href: '/', customer: null },
    orders: [],
    changes: [],
    chargingBasis: null,
    projectOrdered: false,
    festpreis: null,
    material: [],
    time: [],
    timeRevision: null,
    omittedTime: null,
    steps: list,
  });
  const issued = (id: string, kind: HeldBillingPosition['kind']): HeldBillingPosition => ({
    ...held(id, kind),
    invoiceId: '46200000-0000-4000-8000-000000000098',
    invoiceNumber: 'RE-2026-0007',
    status: 'ausgestellt',
  });

  const own: OwnStepInvoiceKind[] = ['rechnung', 'abschlagsrechnung'];
  const second = saved(STEP_2, 2, [position('83', { sourceId: SEALS })]);

  test.each([
    ['a free step, as after a cancelled invoice', steps, [], [], own, STEP_1],
    [
      'fully held by an Abschlagsrechnung, which the Schlussrechnung deducts',
      steps,
      [issued('80', 'abschlagsrechnung'), issued('81', 'abschlagsrechnung')],
      ['RE-2026-0007'],
      [],
      STEP_1,
    ],
    ['partly held: a line removed from the draft', steps, [held('80', 'rechnung')], [null], own, STEP_1],
    ['fully held by a Rechnung', steps, [held('80', 'rechnung'), held('81', 'rechnung')], [null], [], null],
    [
      'fully held by a Rechnung beside a step the Schlussrechnung still takes',
      [...steps, second],
      [held('80', 'rechnung'), held('81', 'rechnung')],
      [null],
      [],
      STEP_1,
    ],
    [
      'the issued Abschlagsrechnung before the Schlussrechnung’s draft',
      steps,
      [
        held('80', 'schlussrechnung'),
        held('81', 'schlussrechnung'),
        issued('80', 'abschlagsrechnung'),
        issued('81', 'abschlagsrechnung'),
      ],
      ['RE-2026-0007', null],
      [],
      null,
    ],
    [
      'fully held by a Schlussrechnung’s draft, which still deducts an Abschlagsrechnung',
      steps,
      [held('80', 'schlussrechnung'), held('81', 'schlussrechnung')],
      [null],
      ['abschlagsrechnung'],
      null,
    ],
    [
      'fully held by an issued Schlussrechnung',
      steps,
      [issued('80', 'schlussrechnung'), issued('81', 'schlussrechnung')],
      ['RE-2026-0007'],
      [],
      null,
    ],
    [
      'an issued Rechnung before the draft of the rest',
      steps,
      [held('80', 'rechnung'), issued('81', 'rechnung')],
      ['RE-2026-0007', null],
      [],
      null,
    ],
    ['another step’s invoice', [...steps, second], [held('83', 'rechnung')], [], own, STEP_1],
  ] satisfies [
    string,
    BillingStep[],
    HeldBillingPosition[],
    (string | null)[],
    OwnStepInvoiceKind[],
    string | null,
  ][])('%s', (_label, list, taken, numbers, kinds, finalStep) => {
    const finalIssued = taken.some(
      ({ kind, status }) => kind === 'schlussrechnung' && status === 'ausgestellt',
    );
    const invoiced = withStepInvoices(review(list), on(taken, finalIssued));
    expect(invoiced.steps[0]?.invoices.map(({ invoiceNumber }) => invoiceNumber)).toEqual(numbers);
    expect(invoiced.steps[0]?.draftKinds).toEqual([...kinds]);
    expect(invoiced.finalInvoiceStepId).toBe(finalStep);
  });

  test('a step saved after the Schlussrechnung was issued offers only a Rechnung until that is cancelled', () => {
    const offers = (taken: HeldBillingPosition[], finalIssued: boolean) => {
      const invoiced = withStepInvoices(review([...steps, second]), on(taken, finalIssued));
      return [...invoiced.steps.map(({ draftKinds }) => draftKinds), invoiced.finalInvoiceStepId];
    };
    expect(offers([issued('80', 'schlussrechnung'), issued('81', 'schlussrechnung')], true)).toEqual([
      [],
      ['rechnung'],
      null,
    ]);
    // One written by hand holds no position.
    expect(offers([], true)).toEqual([['rechnung'], ['rechnung'], null]);
    // Neither does a cancelled one.
    expect(offers([], false)).toEqual([own, own, STEP_1]);
  });

  test('a draft that waits for its release says so', () => {
    const waiting = { ...held('80', 'rechnung'), submitted: true };
    const [step] = withStepInvoices(review(steps), on([waiting, issued('81', 'rechnung')])).steps;
    expect(step?.invoices.map(({ status, submitted }) => [status, submitted])).toEqual([
      ['ausgestellt', false],
      ['entwurf', true],
    ]);
  });

  test('two drafts stand in the order they are billed, whatever order they were read in', () => {
    const schluss = { ...held('80', 'schlussrechnung'), invoiceId: '46200000-0000-4000-8000-000000000097' };
    const [step] = withStepInvoices(review(steps), on([schluss, held('80', 'abschlagsrechnung')])).steps;
    expect(step?.invoices.map(({ kind }) => kind)).toEqual(['abschlagsrechnung', 'schlussrechnung']);
  });

  test('a step with nothing billable, a full hand-back and its correction draft no invoice of their own', () => {
    const back = (id: string, sourceId: string, quantity: string) => position(id, { sourceId, quantity });
    const excluded = saved(STEP_2, 2, [
      position('83', { decision: 'excluded', exclusionReason: 'Gewährleistung' }),
    ]);
    const correction = (quantity: string) =>
      saved(STEP_2, 2, [back('84', PIPE, quantity), back('85', SEALS, quantity)], STEP_1);
    const offers = (list: BillingStep[], taken: HeldBillingPosition[] = []) => {
      const invoiced = withStepInvoices(review(list), on(taken));
      return [...invoiced.steps.map(({ draftKinds }) => draftKinds), invoiced.finalInvoiceStepId];
    };
    expect(offers([])).toEqual([null]);
    expect(offers([...steps, excluded])).toEqual([own, [], STEP_1]);
    expect(offers([...steps, correction('-2.500')])).toEqual([[], [], null]);
    expect(offers([...steps, correction('-1.000')])).toEqual([own, [], STEP_1]);
    // What a correction left on a held position stays on that invoice.
    const onRechnung = [held('80', 'rechnung'), held('81', 'rechnung')];
    expect(offers([...steps, correction('-1.000')], onRechnung)).toEqual([[], [], null]);
  });

  test('a Schlussrechnung takes the same positions through every step of the work', () => {
    const correction = '46200000-0000-4000-8000-000000000072';
    const excluded = '46200000-0000-4000-8000-000000000073';
    const reviewed = [
      ...first,
      position('83', { stepId: STEP_2, stepNumber: 2 }),
      position('84', { stepId: correction, stepNumber: 3, quantity: '-1.000' }),
      position('85', { stepId: excluded, stepNumber: 4, decision: 'excluded', exclusionReason: 'Kulanz' }),
    ];
    const returned = [
      { positionId: position('84').id, correctsPositionId: position('80').id, quantity: '-1.000' },
    ];
    const everyStep = [STEP_1, STEP_2, correction, excluded];
    const through = (taken: HeldBillingPosition[]) =>
      everyStep.map((stepId) => positionsToDraft(reviewed, on(taken), stepId, 'schlussrechnung', returned));
    for (const taken of [
      [],
      [held('81', 'rechnung')],
      [held('80', 'rechnung'), held('81', 'rechnung'), held('83', 'schlussrechnung')],
    ]) {
      const [answer] = through(taken);
      expect(through(taken)).toEqual(everyStep.map(() => answer ?? 'all_held'));
    }
    const [partly] = through([held('81', 'rechnung')]);
    expect(typeof partly !== 'string' && partly?.map(({ id, quantity }) => [id, quantity])).toEqual([
      [position('80').id, '1.5'],
      [position('83').id, '2.500'],
    ]);
  });
});
