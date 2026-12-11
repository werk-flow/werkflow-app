import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { roundHalfAwayFromZero } from '@/lib/testing/invoice-arbitraries';
import { parseIdsDecimal, scaledIdsDecimal } from './ids-decimal';

// Property tests (docs/technical/testing.md, "Property tests"). The rule comes from
// werk-flow/werkflow-planning#736, design section 3: a basket's decimal text,
// exponent notation included, is read exactly and converted with integer
// arithmetic, rounded once, half away from zero, never through a float.

const TEN = BigInt(10);
const ZERO = BigInt(0);

/** An exact value as coefficient and exponent, within what the parser accepts. */
const valueArbitrary = fc.record({
  negative: fc.boolean(),
  coefficient: fc.bigInt({ min: ZERO, max: BigInt('99999999999999999') }),
  exponent: fc.integer({ min: -12, max: 8 }),
});
type Value = { negative: boolean; coefficient: bigint; exponent: number };

/** One of the ways a shop may write the value: plain, or with an exponent and a moved point. */
function render(value: Value, style: 'plain' | 'exponent' | 'leading-point'): string {
  const sign = value.negative ? '-' : '';
  const digits = value.coefficient.toString();
  if (style === 'exponent') return `${sign}${digits}E${value.exponent >= 0 ? '+' : ''}${value.exponent}`;
  if (style === 'leading-point') return `${sign}.${digits}e${value.exponent + digits.length}`;
  if (value.exponent >= 0) return `${sign}${digits}${'0'.repeat(value.exponent)}`;
  const padded = digits.padStart(-value.exponent + 1, '0');
  const split = padded.length + value.exponent;
  return `${sign}${padded.slice(0, split)}.${padded.slice(split)}`;
}

/** The exact value in units of 10^-scale by the oracle. */
function expected(value: Value, scale: number): bigint {
  const signed = value.negative ? -value.coefficient : value.coefficient;
  const shift = value.exponent + scale;
  return shift >= 0 ? signed * TEN ** BigInt(shift) : roundHalfAwayFromZero(signed, TEN ** BigInt(-shift));
}

const styleArbitrary = fc.constantFrom('plain' as const, 'exponent' as const, 'leading-point' as const);
const scaleArbitrary = fc.integer({ min: 0, max: 6 });

describe('An IDS decimal', () => {
  test('reads to the same exact value however the shop writes it, rounded half away from zero', () => {
    fc.assert(
      fc.property(valueArbitrary, styleArbitrary, scaleArbitrary, (value, style, scale) => {
        const decimal = parseIdsDecimal(render(value, style));
        expect(decimal).not.toBeNull();
        if (decimal === null) return;
        expect(scaledIdsDecimal(decimal, scale)).toBe(expected(value, scale));
      }),
      { examples: [[{ negative: true, coefficient: BigInt(1005), exponent: -3 }, 'plain', 2]] },
    );
  });

  test('is symmetric in its sign', () => {
    fc.assert(
      fc.property(valueArbitrary, scaleArbitrary, (value, scale) => {
        const positive = parseIdsDecimal(render({ ...value, negative: false }, 'plain'));
        const negative = parseIdsDecimal(render({ ...value, negative: true }, 'plain'));
        if (positive === null || negative === null) throw new Error('a rendered value did not parse');
        expect(scaledIdsDecimal(negative, scale)).toBe(-scaledIdsDecimal(positive, scale));
      }),
    );
  });

  test('lies within half a unit of the exact value', () => {
    fc.assert(
      fc.property(valueArbitrary, scaleArbitrary, (value, scale) => {
        const decimal = parseIdsDecimal(render(value, 'exponent'));
        if (decimal === null) throw new Error('a rendered value did not parse');
        // Compare in units of 10^-(scale + 12), where the exact value is an integer.
        const fine = TEN ** BigInt(12);
        const signed = value.negative ? -value.coefficient : value.coefficient;
        const exact = signed * TEN ** BigInt(value.exponent + scale + 12);
        const error = scaledIdsDecimal(decimal, scale) * fine - exact;
        expect((error < ZERO ? -error : error) * BigInt(2) <= fine).toBe(true);
      }),
    );
  });
});
