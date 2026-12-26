import { expect, test } from 'bun:test';
import { formatDecimalDe, parseDecimalInput } from './decimal';

test('a decimal comma makes dots thousands separators', () => {
  expect(parseDecimalInput('1.234,5')).toBe(1234.5);
  expect(parseDecimalInput('0,125')).toBe(0.125);
  expect(parseDecimalInput('2.5')).toBe(2.5);
  expect(parseDecimalInput('abc')).toBe(0);
});

test('a stored three-digit quantity round-trips through the de-DE field text', () => {
  for (const quantity of [0.125, 1.005, 12.5, 3]) {
    expect(parseDecimalInput(formatDecimalDe(quantity, 3))).toBe(quantity);
  }
});
