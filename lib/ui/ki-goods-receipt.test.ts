import { expect, test } from 'bun:test';

import type { AiReceiptLine } from '@/lib/ai/thread-types';
import { proposedInputs, receiptCorrection } from './ki-goods-receipt';

// The card sends only quantity and unit of its own lines, in their order (werk-flow/werkflow-planning#544).
const line = (orderLineId: string, quantity: number): AiReceiptLine => ({
  orderLineId,
  label: `GC-${orderLineId}`,
  quantity,
  unit: 'bestellt',
  orderUnit: { label: 'Stange', factor: 5 },
  baseUnit: 'Meter',
  open: 20,
  marks: [],
});
const lines = [line('a', 500), line('b', 2.5)];

test('an untouched card sends no correction, and a changed one sends every line in its order', () => {
  const inputs = proposedInputs(lines);
  expect(inputs).toEqual({
    a: { quantity: '500', unit: 'bestellt' },
    b: { quantity: '2,5', unit: 'bestellt' },
  });
  expect(receiptCorrection(lines, inputs)).toBeNull();
  expect(receiptCorrection(lines, { ...inputs, a: { quantity: '2', unit: 'basis' } })).toEqual([
    { bestellpositionId: 'a', menge: 2, einheit: 'basis' },
    { bestellpositionId: 'b', menge: 2.5, einheit: 'bestellt' },
  ]);
});

test('a quantity that is no positive number with three decimals at most stops the decision', () => {
  for (const quantity of ['', '0', '-1', '1,0005', 'zwei', '1000000000'])
    expect(receiptCorrection(lines, { ...proposedInputs(lines), a: { quantity, unit: 'bestellt' } })).toBe(
      'invalid',
    );
});

test('an input for a line the card does not hold changes nothing it sends', () => {
  expect(
    receiptCorrection(lines, { ...proposedInputs(lines), z: { quantity: '9', unit: 'basis' } }),
  ).toBeNull();
});
