import { describe, expect, test } from 'bun:test';

import { hasEdits, keepNewerEdits } from './form-draft';

type PriceForm = { kind: string; amount: string; priceQuantity: number };

const empty: PriceForm = { kind: 'purchase', amount: '', priceQuantity: 1 };
const sent: PriceForm = { kind: 'sale', amount: '418,50', priceQuantity: 100 };

describe('keepNewerEdits', () => {
  test('an answer replaces the draft that was sent', () => {
    expect(keepNewerEdits(sent, sent, empty)).toBe(empty);
  });

  test('an edit typed back to the sent value still keeps the draft', () => {
    const current = { ...sent };
    expect(keepNewerEdits(current, sent, empty)).toBe(current);
  });

  test('a draft edited after the send keeps every value, so the amount stays beside its price quantity', () => {
    const current = { ...sent, amount: '420,00' };
    expect(keepNewerEdits(current, sent, empty)).toBe(current);
  });

  test('a replaced list is an edit even when it looks the same', () => {
    const lines = [{ title: 'Pumpe' }];
    const current = { lines: [...lines] };
    expect(keepNewerEdits(current, { lines }, { lines: [] })).toBe(current);
  });
});

describe('hasEdits', () => {
  test('a draft is edited while a field differs from its saved value', () => {
    expect(hasEdits(empty, { ...empty })).toBe(false);
    expect(hasEdits({ ...empty, amount: '1' }, empty)).toBe(true);
  });
});
