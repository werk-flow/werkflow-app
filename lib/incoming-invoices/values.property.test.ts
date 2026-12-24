import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import { NotReadable } from './model';
import { centsOf, priceCentsOf, quantityOf } from './values';

// Property tests (docs/technical/testing.md, "Property tests"): a stated number is kept exactly or refused.

const element = (text: string) => ({
  name: 'Amount',
  attributes: {},
  text,
  children: [],
  hasChildren: false,
  isMisplaced: false,
});
const amountText = (cents: number): string => {
  const digits = String(Math.abs(cents)).padStart(3, '0');
  return `${cents < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

describe('A stated amount', () => {
  test('is kept to the cent or refused: digits below a cent are never rounded', () => {
    fc.assert(
      fc.property(
        fc.maxSafeInteger(),
        fc.constantFrom('', '0', '00', '0000'),
        fc.integer({ min: 1, max: 9 }),
        (cents, zeros, digit) => {
          const text = `${amountText(cents)}${zeros}`;
          expect(centsOf(element(text), 'net_cents')).toBe(cents);
          expect(() => centsOf(element(`${text}${digit}`), 'net_cents')).toThrow(NotReadable);
        },
      ),
    );
  });

  test('is taken up to the last digit the database takes, and no further', () => {
    const quantity = (text: string) => quantityOf(element(text), 'quantity');
    const price = (text: string) => priceCentsOf(element(text), 'unit_price');
    expect(['999999999999.6', '-1000000000000'].map(quantity)).toEqual(['999999999999.6', '-1000000000000']);
    expect(price('-90071992547409.91')).toBe('-9007199254740991');
    expect(() => quantity('1000000000000.1')).toThrow(NotReadable);
    expect(() => price('90071992547409.911')).toThrow(NotReadable);
  });

  test('as a quantity or a unit price keeps every digit', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 999_999 }),
        (whole, part) => {
          const fraction = String(part).padStart(6, '0').replace(/0+$/, '');
          expect(quantityOf(element(`-${whole}.${fraction}00`), 'quantity')).toBe(`-${whole}.${fraction}`);
          const cents = `${whole}${fraction.padEnd(2, '0').slice(0, 2)}`.replace(/^0+(?=\d)/, '');
          const below = fraction.slice(2);
          expect(priceCentsOf(element(`${whole}.${fraction}`), 'unit_price')).toBe(
            below ? `${cents}.${below}` : cents,
          );
        },
      ),
    );
  });
});
