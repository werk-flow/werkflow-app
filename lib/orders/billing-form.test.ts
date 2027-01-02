import { expect, test } from 'bun:test';
import {
  festpreisAmountCents,
  festpreisKey,
  festpreisOpenCents,
  initialRowForm,
  openOf,
  overReviewed,
  parseCorrectionForm,
  parseStepForm,
  remainingStepPositions,
  rowAmountCents,
  rowFieldId,
  sourceKey,
  stepForms,
  timePositionAmountCents,
} from './billing-form';
import { reviewSources, type BillingSource, type BillingStep, type FestpreisSource } from './billing-types';

// The next step's form after a step: material in the Auftragsumfang is
// prefilled as excluded only while something of it remains, and a source with
// nothing left never blocks the save of the others.
const pipe: BillingSource = {
  kind: 'material',
  id: '95400000-0000-4000-8000-000000000001',
  number: null,
  name: 'Kupferrohr 15 mm',
  detail: null,
  unit: 'meter',
  unitLabel: 'm',
  available: 12_500,
  handedOn: { billable: 0, excluded: 12_500 },
  price: { unitPriceCents: 1500, priceQuantity: 1, taxRateBasisPoints: 1900 },
  rateLeistungId: null,
  heldAtPrices: [],
  taxRateBasisPoints: 1900,
  cost: null,
  includedIn: 'auftragsumfang',
  notBillable: false,
};
const montage: BillingSource = {
  ...pipe,
  kind: 'auftragsumfang',
  id: '95400000-0000-4000-8000-000000000002',
  number: '2.1',
  name: 'Montage',
  unit: 'hour',
  unitLabel: 'Std',
  available: 14_500,
  handedOn: { billable: 8_000, excluded: 0 },
  includedIn: null,
};

test('a material line the office excluded in full takes no part in the next step', () => {
  expect(initialRowForm(pipe)).toEqual({ choice: 'skip', quantity: '0', price: '15,00', reason: '' });
  expect(initialRowForm({ ...pipe, handedOn: { billable: 0, excluded: 10_000 } })).toMatchObject({
    choice: 'excluded',
    quantity: '2,5',
    reason: 'Im Auftragsumfang enthalten',
  });
});

test('a fully reviewed row never blocks the save of the rows that remain', () => {
  const forms = {
    [sourceKey(pipe)]: { choice: 'excluded' as const, quantity: '0', price: '15,00', reason: '' },
    [sourceKey(montage)]: { choice: 'billable' as const, quantity: '6,5', price: '', reason: '' },
  };
  expect(parseStepForm([pipe, montage], forms)).toEqual({
    ok: true,
    value: [
      {
        sourceKind: 'auftragsumfang',
        sourceId: montage.id,
        quantity: '6.5',
        decision: 'billable',
        reason: null,
        unitPriceCents: 1500,
        priceQuantity: 1,
      },
    ],
  });
});

test('a row whose source another step used up adds nothing to the shown total', () => {
  const form = { choice: 'billable' as const, quantity: '2,5', price: '15,00', reason: '' };
  expect(rowAmountCents(pipe, form)).toBeNull();
  expect(rowAmountCents({ ...pipe, handedOn: { billable: 0, excluded: 10_000 } }, form)).toBe(3750);
});

test('the shown total leaves out a quantity beyond what remains, as the save refuses it', () => {
  const open = { ...pipe, handedOn: { billable: 0, excluded: 10_000 } };
  const form = { choice: 'billable' as const, quantity: '4', price: '15,00', reason: '' };
  expect(rowAmountCents(open, form)).toBeNull();
  expect(rowAmountCents(open, { ...form, quantity: '2,5' })).toBe(3750);
});

// A use correction lowered the used pipe to 11,5 m after a step handed on 12,5 m: a new step cannot
// hand the meter back, only a correction of that step can.
test('material used less than reviewed takes no part in a new step and asks for a correction', () => {
  const lowered = {
    ...pipe,
    available: 11_500,
    handedOn: { billable: 12_500, excluded: 0 },
    includedIn: null,
  };
  expect(overReviewed(lowered)).toBe(true);
  expect(initialRowForm(lowered)).toMatchObject({ choice: 'skip', reason: '' });
  const form = { choice: 'billable' as const, quantity: '-1', price: '15,00', reason: '' };
  expect(parseStepForm([lowered], { [sourceKey(lowered)]: form })).toEqual({ ok: true, value: [] });
  expect(rowAmountCents(lowered, form)).toBeNull();
  // A credit line of the Auftragsumfang still hands on its negative quantity.
  const credit = { ...montage, available: -1_000, handedOn: { billable: 0, excluded: 0 } };
  expect(overReviewed(credit)).toBe(false);
  expect(parseStepForm([credit], { [sourceKey(credit)]: { ...form, price: '' } })).toMatchObject({
    ok: true,
    value: [{ quantity: '-1', decision: 'billable' }],
  });
});

// Lena's approved time: a Zeitkorrektur after a step leaves the difference
// as remaining in the next step, in either sign; a negative one is a credit.
const lena: BillingSource = {
  ...pipe,
  kind: 'time',
  id: '95400000-0000-4000-8000-000000000003:95400000-0000-4000-8000-000000000004',
  name: 'Arbeitszeit',
  detail: 'Lena Monteurin',
  unit: 'hour',
  unitLabel: 'Std',
  available: 4_000,
  handedOn: { billable: 4_500, excluded: 0 },
  price: { unitPriceCents: 6800, priceQuantity: 1, taxRateBasisPoints: 1900 },
  heldAtPrices: [{ unitPriceCents: 6800, priceQuantity: 1, taxRateBasisPoints: 1900, thousandths: 4_500 }],
  includedIn: null,
};

test('approved time a Zeitkorrektur lowered after a step is prefilled as its credit at the billed price', () => {
  expect(openOf(lena)).toBe(-500);
  expect(overReviewed(lena)).toBe(false);
  const form = initialRowForm(lena);
  expect(form).toEqual({ choice: 'billable', quantity: '-0,5', price: '68,00', reason: '' });
  expect(rowAmountCents(lena, form)).toBe(-3400);
  expect(parseStepForm([lena], { [sourceKey(lena)]: form })).toEqual({
    ok: true,
    value: [
      {
        sourceKind: 'time',
        sourceId: lena.id,
        quantity: '-0.5',
        decision: 'billable',
        reason: null,
        unitPriceCents: 6800,
        priceQuantity: 1,
      },
    ],
  });
  // No more than the Zeitkorrektur took back, and never more time while a credit is open.
  for (const quantity of ['-0,75', '0,5']) {
    expect(parseStepForm([lena], { [sourceKey(lena)]: { ...form, quantity } })).toMatchObject({ ok: false });
  }
});

test('a credit takes back billed time first and excluded time with its own reason', () => {
  const partly = {
    ...lena,
    available: 1_000,
    handedOn: { billable: 1_000, excluded: 2_000 },
    heldAtPrices: [
      { unitPriceCents: 6800, priceQuantity: 1 as const, taxRateBasisPoints: 1900, thousandths: 1_000 },
    ],
  };
  expect(initialRowForm(partly)).toMatchObject({ choice: 'billable', quantity: '-1' });
  const excludedOnly = {
    ...lena,
    available: 1_000,
    handedOn: { billable: 0, excluded: 2_000 },
    heldAtPrices: [],
  };
  expect(initialRowForm(excludedOnly)).toMatchObject({
    choice: 'excluded',
    quantity: '-1',
    reason: 'Zeitkorrektur',
  });
});

test('approved time a Zeitkorrektur raised after a step leaves the difference open at the rate', () => {
  const raised = { ...lena, available: 5_000, handedOn: { billable: 4_000, excluded: 0 } };
  expect(openOf(raised)).toBe(1_000);
  expect(initialRowForm(raised)).toEqual({ choice: 'skip', quantity: '1', price: '68,00', reason: '' });
  expect(rowAmountCents(raised, { ...initialRowForm(raised), choice: 'billable', quantity: '0,25' })).toBe(
    1700,
  );
  expect(
    parseStepForm([raised], {
      [sourceKey(raised)]: { ...initialRowForm(raised), choice: 'billable', price: '' },
    }),
  ).toMatchObject({ ok: false });
});

test('credits of time in parts take back no more than the time billed at that price', () => {
  const billed: BillingStep = {
    id: '95400000-0000-4000-8000-000000000011',
    number: 1,
    correctsStepId: null,
    createdAt: '2026-12-02T08:00:00+00:00',
    createdBy: null,
    positions: [
      {
        id: '95400000-0000-4000-8000-000000000012',
        sourceKind: 'time',
        sourceId: lena.id,
        name: 'Arbeitszeit',
        detail: null,
        quantity: '0.050',
        unit: 'hour',
        unitLabel: 'Std',
        decision: 'billable',
        exclusionReason: null,
        unitPriceCents: 100,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 5,
        costCents: null,
        costBasis: null,
      },
    ],
  };
  const credit = { sourceKind: 'time', sourceId: lena.id, decision: 'billable' };
  const price = { unitPriceCents: 100, priceQuantity: 1 } as const;
  const first = timePositionAmountCents([billed], credit, -25, price);
  const afterFirst: BillingStep = {
    ...billed,
    id: '95400000-0000-4000-8000-000000000013',
    number: 2,
    positions: billed.positions.map((position) => ({
      ...position,
      id: '95400000-0000-4000-8000-000000000014',
      quantity: '-0.025',
      amountCents: first,
    })),
  };
  const second = timePositionAmountCents([billed, afterFirst], credit, -25, price);
  expect([first, second]).toEqual([-2, -3]);
  // At another price, or of another decision, nothing is held: the line rule alone.
  expect(timePositionAmountCents([billed], credit, -25, { unitPriceCents: 200, priceQuantity: 1 })).toBe(-5);
  expect(timePositionAmountCents([billed], { ...credit, decision: 'excluded' }, -25, price)).toBe(-3);
});

test('a credit of time billed at two prices takes back at most what the steps hold at the prefilled one', () => {
  // 2 h at 60 € and then 1 h at 90 €; a Zeitkorrektur takes all 3 h back.
  const twoPrices = {
    ...lena,
    available: 0,
    handedOn: { billable: 3_000, excluded: 0 },
    price: { unitPriceCents: 9000, priceQuantity: 1 as const, taxRateBasisPoints: 1900 },
    heldAtPrices: [
      { unitPriceCents: 6000, priceQuantity: 1 as const, taxRateBasisPoints: 1900, thousandths: 2_000 },
      { unitPriceCents: 9000, priceQuantity: 1 as const, taxRateBasisPoints: 1900, thousandths: 1_000 },
    ],
  };
  const form = initialRowForm(twoPrices);
  for (const kind of ['time', 'travel'] as const) {
    const source = { ...twoPrices, kind };
    const parse = (quantity: string, price = '90,00') =>
      parseStepForm([source], {
        [sourceKey(source)]: { ...form, quantity, price },
      });
    expect(parse('-3')).toMatchObject({
      ok: false,
      errors: {
        [`billing-${sourceKey(source)}-quantity`]: 'Zu diesem Preis kannst du höchstens 1 Std zurücknehmen.',
      },
    });
    expect(rowAmountCents(source, { ...form, quantity: '-3' })).toBeNull();
    expect(parse('-1')).toMatchObject({ ok: true, value: [{ quantity: '-1', unitPriceCents: 9000 }] });
    expect(parse('-2', '60,00')).toMatchObject({
      ok: true,
      value: [{ quantity: '-2', unitPriceCents: 6000 }],
    });
    expect(parse('-1', '80,00')).toMatchObject({ ok: false });
  }
  expect(initialRowForm(twoPrices)).toEqual({
    choice: 'billable',
    quantity: '-1',
    price: '90,00',
    reason: '',
  });
});

test('a correction between two credits keeps one balance per price, so no credit charges', () => {
  // 0,025 h twice at 1 €: 3 ct and 2 ct, 5 ct for 0,05 h.
  const position = (id: string, quantity: string, amountCents: number) => ({
    id,
    sourceKind: 'time' as const,
    sourceId: lena.id,
    name: 'Arbeitszeit',
    detail: null,
    quantity,
    unit: 'hour',
    unitLabel: 'Std',
    decision: 'billable' as const,
    exclusionReason: null,
    unitPriceCents: 100,
    priceQuantity: 1 as const,
    taxRateBasisPoints: 1900,
    amountCents,
    costCents: null,
    costBasis: null,
  });
  const step = (
    number: number,
    positions: BillingStep['positions'],
    correctsStepId: string | null = null,
  ) => ({
    id: `95400000-0000-4000-8000-00000000002${String(number)}`,
    number,
    correctsStepId,
    createdAt: '2026-12-02T08:00:00+00:00',
    createdBy: null,
    positions,
  });
  const key = { sourceKind: 'time', sourceId: lena.id, decision: 'billable' };
  const price = { unitPriceCents: 100, priceQuantity: 1 } as const;
  const first = step(1, [position('95400000-0000-4000-8000-000000000031', '0.025', 3)]);
  const second = step(2, [
    position(
      '95400000-0000-4000-8000-000000000032',
      '0.025',
      timePositionAmountCents([first], key, 25, price),
    ),
  ]);
  expect(second.positions[0]?.amountCents).toBe(2);
  // A correction of step 1 hands back 0,001 h at the same balance: 0,049 h are worth 5 ct, so 0 ct.
  const back = timePositionAmountCents([first, second], key, -1, price);
  expect(back).toBe(0);
  const corrected = step(3, [position('95400000-0000-4000-8000-000000000033', '-0.001', back)], first.id);
  // The next credit of 0,001 h never charges: 0,048 h are worth 5 ct too.
  expect(timePositionAmountCents([first, second, corrected], key, -1, price)).toBeLessThanOrEqual(0);
  // Taking all of it back returns exactly the 5 ct billed.
  expect(timePositionAmountCents([first, second, corrected], key, -49, price)).toBe(-5);
});

// A released change's line is billed at its own frozen price, whatever the form's price field
// holds: a credit line, three decimals, a price per 100 and two VAT rates, each rounded once.
test.each([
  { quantity: '-1', available: -1_000, cents: 5_000, per: 1, rate: 1900, amount: -5_000 },
  { quantity: '2,125', available: 2_125, cents: 1_250, per: 1, rate: 700, amount: 2_656 },
  { quantity: '150', available: 250_000, cents: 333, per: 100, rate: 1900, amount: 500 },
  { quantity: '0,001', available: 1_000, cents: 45_000, per: 1, rate: 700, amount: 45 },
] as const)(
  'a change line of $quantity at $cents per $per keeps its own price: $amount',
  ({ quantity, available, cents, per, rate, amount }) => {
    const line: BillingSource = {
      ...montage,
      kind: 'nachtrag',
      unit: 'piece',
      unitLabel: 'Stk.',
      available,
      handedOn: { billable: 0, excluded: 0 },
      price: { unitPriceCents: cents, priceQuantity: per, taxRateBasisPoints: rate },
      taxRateBasisPoints: rate,
    };
    const form = { choice: 'billable' as const, quantity, price: '1,00', reason: '' };
    expect(rowAmountCents(line, form)).toBe(amount);
    expect(parseStepForm([line], { [sourceKey(line)]: form })).toMatchObject({
      ok: true,
      value: [{ sourceKind: 'nachtrag', unitPriceCents: cents, priceQuantity: per }],
    });
  },
);

// „Alles Offene abrechnen“ hands on everything that remains as the review page
// prefills it: what the page leaves to the office as billable, at its price.
const seals: BillingSource = {
  ...pipe,
  id: '95400000-0000-4000-8000-000000000003',
  name: 'Dichtungen',
  unit: 'piece',
  unitLabel: 'Stk.',
  available: 150_000,
  handedOn: { billable: 0, excluded: 0 },
  price: { unitPriceCents: 1200, priceQuantity: 100, taxRateBasisPoints: 700 },
  taxRateBasisPoints: 700,
  includedIn: null,
};
const travel: BillingSource = {
  ...pipe,
  kind: 'travel',
  id: '95400000-0000-4000-8000-000000000004:95400000-0000-4000-8000-000000000005',
  name: 'Fahrtzeit',
  unit: 'hour',
  unitLabel: 'Std',
  available: 1_250,
  handedOn: { billable: 0, excluded: 0 },
  price: { unitPriceCents: 6500, priceQuantity: 1, taxRateBasisPoints: 1900 },
  rateLeistungId: '95400000-0000-4000-8000-000000000006',
  includedIn: null,
};

test('Alles Offene abrechnen hands on everything that remains, billable where the page leaves the choice, excluded where it prefills an exclusion', () => {
  const credit = { unitPriceCents: 5800, priceQuantity: 1 as const, taxRateBasisPoints: 1900 };
  const lowered: BillingSource = {
    ...travel,
    kind: 'time',
    name: 'Arbeitszeit',
    available: 1_500,
    handedOn: { billable: 2_000, excluded: 0 },
    price: credit,
    heldAtPrices: [{ ...credit, thousandths: 2_000 }],
  };
  const inOrderPipe: BillingSource = { ...pipe, handedOn: { billable: 0, excluded: 10_000 } };
  expect(remainingStepPositions([montage, inOrderPipe, seals, travel, lowered])).toEqual({
    ok: true,
    value: [
      // 14,5 h ordered, 8 h billed: 6,5 h at the order line's own price.
      { ...billable(montage, '6.5'), unitPriceCents: 1500, priceQuantity: 1 },
      {
        ...billable(inOrderPipe, '2.5'),
        decision: 'excluded',
        reason: 'Im Auftragsumfang enthalten',
        unitPriceCents: 1500,
        priceQuantity: 1,
      },
      // A price per 100 pieces stays per 100.
      { ...billable(seals, '150'), unitPriceCents: 1200, priceQuantity: 100 },
      // Three decimals of approved travel at its rate.
      { ...billable(travel, '1.25'), unitPriceCents: 6500, priceQuantity: 1 },
      // A Zeitkorrektur lowered billed time: its credit at the price it was billed at.
      { ...billable(lowered, '-0.5'), unitPriceCents: 5800, priceQuantity: 1 },
    ],
  });
});

test('Alles Offene abrechnen hands on what remains of a released change at its own price, after the order', () => {
  const radiator: BillingSource = {
    ...montage,
    kind: 'nachtrag',
    id: '95400000-0000-4000-8000-000000000007',
    number: '1.1',
    name: 'Heizkörper 600 x 1000',
    unit: 'piece',
    unitLabel: 'Stk.',
    available: 2_000,
    handedOn: { billable: 1_000, excluded: 0 },
    price: { unitPriceCents: 45000, priceQuantity: 1, taxRateBasisPoints: 1900 },
  };
  const sources = reviewSources({
    orders: [{ id: '95400000-0000-4000-8000-000000000101', offerNumber: 'ANG-2026-014', sources: [montage] }],
    changes: [
      {
        id: '95400000-0000-4000-8000-000000000201',
        offerNumber: 'ANG-2026-022',
        title: 'Bad',
        sources: [radiator],
      },
    ],
    material: [seals],
    time: [],
  });
  expect(remainingStepPositions(sources)).toMatchObject({
    ok: true,
    value: [
      { sourceKind: 'auftragsumfang', quantity: '6.5' },
      { ...billable(radiator, '1'), unitPriceCents: 45000, priceQuantity: 1 },
      { sourceKind: 'material', quantity: '150' },
    ],
  });
});

test('Alles Offene abrechnen finds nothing once a step handed on everything', () => {
  const settled = [montage, seals, travel].map((source) => ({
    ...source,
    handedOn: { billable: source.available, excluded: 0 },
  }));
  expect(remainingStepPositions(settled)).toEqual({ ok: true, value: [] });
});

test('Alles Offene abrechnen refuses, as the page does, while a remaining source has no price', () => {
  expect(remainingStepPositions([montage, { ...seals, price: null }])).toEqual({
    ok: false,
    reason: 'billing_price_missing',
  });
});

function billable(source: BillingSource, quantity: string) {
  return {
    sourceKind: source.kind,
    sourceId: source.id,
    quantity,
    decision: 'billable' as const,
    reason: null,
  };
}

test('Alles Offene abrechnen sends a credit the page cannot prefill to the review, not to a missing price', () => {
  // A project's step billed this job's time; a Zeitkorrektur lowered it, and the job's own steps hold none of it.
  const billedElsewhere: BillingSource = {
    ...travel,
    kind: 'time',
    name: 'Arbeitszeit',
    available: 1_500,
    handedOn: { billable: 2_000, excluded: 0 },
    heldAtPrices: [],
  };
  expect(remainingStepPositions([montage, billedElsewhere])).toEqual({
    ok: false,
    reason: 'billing_needs_review',
  });
});

// The Festpreis of work without an order: 480 €, of which 150 € billable and 50 € excluded are handed on.
const festpreis: FestpreisSource = {
  id: '95400000-0000-4000-8000-000000000010',
  version: 2,
  name: 'Spülkasten tauschen',
  fixedPriceCents: 48000,
  handedOn: { billable: 15000, excluded: 5000 },
  taxRateBasisPoints: 1900,
  unitLabel: 'psch',
};
const festpreisPart = (
  cents: number,
  decision: 'billable' | 'excluded' = 'billable',
  reason: string | null = null,
) => ({
  sourceKind: 'festpreis' as const,
  sourceId: festpreis.id,
  quantity: '1',
  decision,
  reason,
  unitPriceCents: cents,
  priceQuantity: 1 as const,
});

test('a Festpreis is prefilled with what remains of it over every step, as one part the office may lower', () => {
  expect(festpreisOpenCents(festpreis)).toBe(28000);
  expect(stepForms([], festpreis, {})[festpreisKey(festpreis)]).toEqual({
    choice: 'skip',
    quantity: '1',
    price: '280,00',
    reason: '',
  });
  const form = { choice: 'billable' as const, quantity: '1', price: '120,50', reason: '' };
  expect(festpreisAmountCents(festpreis, form)).toBe(12050);
  expect(parseStepForm([], { [festpreisKey(festpreis)]: form }, festpreis)).toEqual({
    ok: true,
    value: [festpreisPart(12050)],
  });
});

test('a Festpreis part beyond what remains, or of nothing, is refused at its amount field, so it is billed at most once', () => {
  const amountField = rowFieldId(festpreisKey(festpreis), 'price');
  for (const price of ['280,01', '0', '', 'zwei']) {
    const form = { choice: 'billable' as const, quantity: '1', price, reason: '' };
    expect(festpreisAmountCents(festpreis, form)).toBeNull();
    expect(parseStepForm([], { [festpreisKey(festpreis)]: form }, festpreis)).toEqual({
      ok: false,
      errors: { [amountField]: 'Gib einen Betrag bis 280,00\u00a0€ an.' },
    });
  }
  // An excluded part names its reason.
  const excluded = { choice: 'excluded' as const, quantity: '1', price: '30,00', reason: ' ' };
  expect(parseStepForm([], { [festpreisKey(festpreis)]: excluded }, festpreis)).toEqual({
    ok: false,
    errors: { [rowFieldId(festpreisKey(festpreis), 'reason')]: 'Gib einen Grund an.' },
  });
});

test('a Festpreis lowered below what the steps hold takes no part in a new step', () => {
  const lowered = { ...festpreis, fixedPriceCents: 18000 };
  expect(festpreisOpenCents(lowered)).toBe(0);
  const form = { choice: 'billable' as const, quantity: '1', price: '10,00', reason: '' };
  expect(parseStepForm([], { [festpreisKey(lowered)]: form }, lowered)).toEqual({ ok: true, value: [] });
});

test('Alles Offene abrechnen bills what remains of the Festpreis and excludes the time and material it includes', () => {
  const included: BillingSource = { ...travel, includedIn: 'festpreis' };
  const usedPipe: BillingSource = { ...seals, includedIn: 'festpreis' };
  expect(remainingStepPositions([usedPipe, included], festpreis)).toEqual({
    ok: true,
    value: [
      festpreisPart(28000),
      {
        ...billable(usedPipe, '150'),
        decision: 'excluded',
        reason: 'Im Festpreis enthalten',
        unitPriceCents: 1200,
        priceQuantity: 100,
      },
      {
        ...billable(included, '1.25'),
        decision: 'excluded',
        reason: 'Im Festpreis enthalten',
        unitPriceCents: 6500,
        priceQuantity: 1,
      },
    ],
  });
  expect(remainingStepPositions([], { ...festpreis, handedOn: { billable: 48000, excluded: 0 } })).toEqual({
    ok: true,
    value: [],
  });
});

test('time a Festpreis includes is excluded at 0 € without a list price, and billed beyond it only at a price', () => {
  const unpriced: BillingSource = { ...travel, includedIn: 'festpreis', price: null };
  expect(initialRowForm(unpriced)).toMatchObject({ choice: 'excluded', price: '0,00' });
  expect(remainingStepPositions([unpriced], festpreis)).toMatchObject({
    ok: true,
    value: [festpreisPart(28000), { sourceKind: 'travel', decision: 'excluded', unitPriceCents: 0 }],
  });
  const billed = { ...initialRowForm(unpriced), choice: 'billable' as const, reason: '' };
  expect(parseStepForm([unpriced], { [sourceKey(unpriced)]: billed })).toEqual({
    ok: false,
    errors: { [rowFieldId(sourceKey(unpriced), 'price')]: 'Gib einen Preis an.' },
  });
  expect(parseStepForm([unpriced], { [sourceKey(unpriced)]: { ...billed, price: '65,00' } })).toMatchObject({
    ok: true,
    value: [{ decision: 'billable', unitPriceCents: 6500 }],
  });
});

test('a correction hands a Festpreis part back whole, never a fraction of its Pauschale', () => {
  const part = {
    id: '95400000-0000-4000-8000-000000000011',
    sourceKind: 'festpreis' as const,
    sourceId: festpreis.id,
    name: 'Spülkasten tauschen',
    quantity: '1.000',
    unit: 'flat_rate',
    unitLabel: 'psch',
    decision: 'billable' as const,
    exclusionReason: null,
    unitPriceCents: 15000,
    priceQuantity: 1 as const,
    taxRateBasisPoints: 1900,
    amountCents: 15000,
    detail: null,
    costCents: null,
    costBasis: null,
  };
  const step: BillingStep = {
    id: '95400000-0000-4000-8000-000000000012',
    number: 1,
    correctsStepId: null,
    createdAt: '2026-12-01T08:00:00+00:00',
    createdBy: null,
    positions: [part],
  };
  expect(parseCorrectionForm([step], step, { [part.id]: '0,5' })).toEqual({
    ok: false,
    errors: { [rowFieldId(part.id, 'quantity')]: 'Nimm den Teil ganz zurück: 1 psch.' },
  });
  expect(parseCorrectionForm([step], step, { [part.id]: '1' })).toEqual({
    ok: true,
    value: [{ positionId: part.id, quantity: '-1' }],
  });
  // Another person took the part back while it was typed here: its field is gone, the other entry still counts.
  const material = { ...part, id: '95400000-0000-4000-8000-000000000013', sourceKind: 'material' as const };
  const both: BillingStep = { ...step, positions: [part, material] };
  const takenBack: BillingStep = {
    ...step,
    id: '95400000-0000-4000-8000-000000000014',
    number: 2,
    correctsStepId: step.id,
    positions: [
      { ...part, id: '95400000-0000-4000-8000-000000000015', quantity: '-1.000', amountCents: -15000 },
    ],
  };
  expect(parseCorrectionForm([both, takenBack], both, { [part.id]: '1', [material.id]: '0,5' })).toEqual({
    ok: true,
    value: [{ positionId: material.id, quantity: '-0.5' }],
  });
});
