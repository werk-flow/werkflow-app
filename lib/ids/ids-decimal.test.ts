import { describe, expect, test } from 'bun:test';
import { idsIntegerDigits, parseIdsDecimal, scaledIdsDecimal } from './ids-decimal';

// A basket's decimals (werk-flow/werkflow-planning#736, design section 1): a point
// as separator, exponent notation allowed, read exactly and never through a float.

const scaled = (text: string, scale: number): bigint | null => {
  const decimal = parseIdsDecimal(text);
  return decimal === null ? null : scaledIdsDecimal(decimal, scale);
};

describe('An IDS decimal', () => {
  test('reads plain, signed and exponent notation exactly', () => {
    expect(scaled('42.70', 2)).toBe(BigInt(4270));
    expect(scaled('.314159265358979E+1', 15)).toBe(BigInt('3141592653589790'));
    expect(scaled('.25E+2', 0)).toBe(BigInt(25));
    expect(scaled('4.27E0', 2)).toBe(BigInt(427));
    expect(scaled('1e-3', 3)).toBe(BigInt(1));
    expect(scaled('-12.5', 1)).toBe(BigInt(-125));
    expect(scaled('+7', 0)).toBe(BigInt(7));
    expect(scaled(' 10. ', 0)).toBe(BigInt(10));
  });

  test('keeps the value a float would lose', () => {
    // 0.1 + 0.2 in a double is 0.30000000000000004; the text stays exact.
    expect(scaled('0.30000000000000004', 17)).toBe(BigInt('30000000000000004'));
    expect(scaled('9007199254740993', 0)).toBe(BigInt('9007199254740993'));
  });

  test('rounds once, half away from zero', () => {
    expect(scaled('1.005', 2)).toBe(BigInt(101));
    expect(scaled('-1.005', 2)).toBe(BigInt(-101));
    expect(scaled('1.0049', 2)).toBe(BigInt(100));
    expect(scaled('0.5', 0)).toBe(BigInt(1));
    expect(scaled('-0.5', 0)).toBe(BigInt(-1));
    expect(scaled('-0.4', 0)).toBe(BigInt(0));
  });

  test('refuses text that is no decimal of the interface', () => {
    for (const text of [
      '',
      ' ',
      '.',
      '-',
      'E5',
      '1,5',
      '1.000,00',
      '1 000',
      '0x10',
      'NaN',
      'Infinity',
      '1e',
      '1e+',
      '1..2',
      '1e1000',
      '1e-31',
      `1${'0'.repeat(40)}`,
    ]) {
      expect(parseIdsDecimal(text), text).toBeNull();
    }
  });

  test('reads zero without a sign', () => {
    expect(parseIdsDecimal('-0.00')).toEqual({ negative: false, coefficient: BigInt(0), exponent: 0 });
  });
});

describe('an integer such as an EAN', () => {
  test('reads plain digits as sent and another form as its digits', () => {
    expect(idsIntegerDigits('4006381333931')).toBe('4006381333931');
    expect(idsIntegerDigits('0012345678905')).toBe('0012345678905');
    expect(idsIntegerDigits('4.006381333931E12')).toBe('4006381333931');
    expect(idsIntegerDigits('4006381333931.0')).toBe('4006381333931');
  });

  test('reads no integer from a fraction, a negative or no number', () => {
    expect(idsIntegerDigits('4006381333931.5')).toBeNull();
    expect(idsIntegerDigits('-4006381333931')).toBeNull();
    expect(idsIntegerDigits('EAN')).toBeNull();
  });
});
