import { describe, expect, test } from 'bun:test';

import { hasEdits, keepNewerEdits } from './form-draft';

type PriceForm = { kind: string; amount: string; priceQuantity: number };

const empty: PriceForm = { kind: 'purchase', amount: '', priceQuantity: 1 };
const sent: PriceForm = { kind: 'sale', amount: '418,50', priceQuantity: 100 };

describe('keepNewerEdits', () => {
  test('an answer clears every field still at its sent value', () => {
    expect(keepNewerEdits(sent, sent, empty)).toEqual(empty);
  });

  test('a field edited after the send keeps the newer value; the others take the answer', () => {
    const current = { ...sent, amount: '420,00' };
    expect(keepNewerEdits(current, sent, empty)).toEqual({
      kind: 'purchase',
      amount: '420,00',
      priceQuantity: 1,
    });
  });

  test('an edit back to the sent value counts as unchanged', () => {
    expect(keepNewerEdits({ ...sent }, sent, empty)).toEqual(empty);
  });

  test('a replaced list is an edit even when it looks the same', () => {
    const lines = [{ title: 'Pumpe' }];
    const current = { lines: [...lines] };
    expect(keepNewerEdits(current, { lines }, { lines: [] }).lines).toBe(current.lines);
  });

  test('the same draft comes back when the answer changes nothing', () => {
    const current = { ...sent, amount: '420,00' };
    expect(keepNewerEdits(current, sent, sent)).toBe(current);
  });
});

describe('hasEdits', () => {
  test('a draft is edited while a field differs from its saved value', () => {
    expect(hasEdits(empty, { ...empty })).toBe(false);
    expect(hasEdits({ ...empty, amount: '1' }, empty)).toBe(true);
  });
});
