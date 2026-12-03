import { expect, test } from 'bun:test';
import {
  initialRowForm,
  openOf,
  overReviewed,
  parseStepForm,
  rowAmountCents,
  sourceKey,
  timePositionAmountCents,
} from './billing-form';
import type { BillingSource, BillingStep } from './billing-types';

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
  taxRateBasisPoints: 1900,
  cost: null,
  inOrder: true,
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
  inOrder: true,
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
  const lowered = { ...pipe, available: 11_500, handedOn: { billable: 12_500, excluded: 0 }, inOrder: false };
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
  inOrder: false,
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
  const partly = { ...lena, available: 1_000, handedOn: { billable: 1_000, excluded: 2_000 } };
  expect(initialRowForm(partly)).toMatchObject({ choice: 'billable', quantity: '-1' });
  const excludedOnly = { ...lena, available: 1_000, handedOn: { billable: 0, excluded: 2_000 } };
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
