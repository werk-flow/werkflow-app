// The decimals of an IDS Connect basket (werk-flow/werkflow-planning#736, design
// section 1). The interface writes a number as a 64-bit IEEE value in text: a
// point as the decimal separator, no thousands separator, and exponent notation
// allowed (".314159265358979E+1"). WerkFlow never reads one through a float: the
// text stays as sent, and this module turns it into exact integers.

/** An exact decimal: `(negative ? -1 : 1) × coefficient × 10^exponent`. */
export type IdsDecimal = { negative: boolean; coefficient: bigint; exponent: number };

// Sign, digits with at most one point and at least one digit, optional exponent.
const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,3}))?$/;
// A double carries at most 17 significant digits; a shop's text may pad with zeros.
const MAX_TEXT_LENGTH = 40;
// Far beyond any price or quantity, and small enough that every power stays cheap.
const MAX_EXPONENT = 30;

const TEN = BigInt(10);
const ZERO = BigInt(0);
const TWO = BigInt(2);

/** The exact value of one decimal text of a basket, or null when the text is no such decimal. */
export function parseIdsDecimal(text: string): IdsDecimal | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TEXT_LENGTH) return null;
  const match = DECIMAL_PATTERN.exec(trimmed);
  if (!match) return null;
  const [, sign = '', whole = '', fraction = '', exponentText] = match;
  if (whole.length + fraction.length === 0) return null;
  const exponent = (exponentText === undefined ? 0 : Number(exponentText)) - fraction.length;
  const coefficient = BigInt(`${whole}${fraction}` || '0');
  const normalized = normalize(coefficient, exponent);
  if (normalized.coefficient !== ZERO && Math.abs(normalized.exponent) > MAX_EXPONENT) return null;
  return { negative: sign === '-' && normalized.coefficient !== ZERO, ...normalized };
}

// Moves trailing zeros of the coefficient into the exponent, so equal values compare equal.
function normalize(coefficient: bigint, exponent: number): { coefficient: bigint; exponent: number } {
  if (coefficient === ZERO) return { coefficient, exponent: 0 };
  let current = coefficient;
  let shifted = exponent;
  while (current % TEN === ZERO) {
    current /= TEN;
    shifted += 1;
  }
  return { coefficient: current, exponent: shifted };
}

/**
 * The value in units of `10^-scale`, rounded once, half away from zero:
 * `scaled(1.005, 2)` is 101, `scaled(-1.005, 2)` is -101.
 */
export function scaledIdsDecimal(decimal: IdsDecimal, scale: number): bigint {
  const shift = decimal.exponent + scale;
  let magnitude: bigint;
  if (shift >= 0) {
    magnitude = decimal.coefficient * TEN ** BigInt(shift);
  } else {
    const divisor = TEN ** BigInt(-shift);
    const quotient = decimal.coefficient / divisor;
    const remainder = decimal.coefficient % divisor;
    magnitude = remainder * TWO >= divisor ? quotient + BigInt(1) : quotient;
  }
  return decimal.negative ? -magnitude : magnitude;
}

/**
 * An integer of a basket such as an EAN, as digits: plain digits as sent, so
 * leading zeros stay; another form such as `4.006381333931E12` as its value.
 * Null for a text that is no non-negative integer.
 */
export function idsIntegerDigits(text: string): string | null {
  const trimmed = text.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  const decimal = parseIdsDecimal(trimmed);
  if (!decimal || decimal.negative || decimal.exponent < 0) return null;
  return scaledIdsDecimal(decimal, 0).toString();
}
