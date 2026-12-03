import { expect, test } from 'bun:test';
import { initialRowForm, overReviewed, parseStepForm, rowAmountCents, sourceKey } from './billing-form';
import type { BillingSource } from './billing-types';

// The next step's form after a step: material in the Auftragsumfang is
// prefilled as excluded only while something of it remains, and a source with
// nothing left never blocks the save of the others.
const pipe: BillingSource = {
  kind: 'material',
  id: '95400000-0000-4000-8000-000000000001',
  number: null,
  name: 'Kupferrohr 15 mm',
  unit: 'meter',
  unitLabel: 'm',
  available: 12_500,
  handedOn: { billable: 0, excluded: 12_500 },
  price: { unitPriceCents: 1500, priceQuantity: 1, taxRateBasisPoints: 1900 },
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
