import { describe, expect, test } from 'bun:test';
import { buildDateFromSegments, earlyDateError, yearFromTypedDigits } from './date-segments';

describe('yearFromTypedDigits', () => {
  test('reads one or two digits as a year from 79 years back to 20 years ahead', () => {
    expect(['26', '46', '47', '99', '00', '7'].map((digits) => yearFromTypedDigits(digits, 2026))).toEqual([
      2026, 2046, 1947, 1999, 2000, 2007,
    ]);
    expect(yearFromTypedDigits('47', 2027)).toBe(2047);
  });

  test('takes three and four digits as typed, and zeros as no year', () => {
    expect(['202', '0026', '1899', '2026'].map((digits) => yearFromTypedDigits(digits, 2026))).toEqual([
      202, 26, 1899, 2026,
    ]);
    expect(yearFromTypedDigits('000', 2026)).toBeUndefined();
    expect(yearFromTypedDigits('', 2026)).toBeUndefined();
  });
});

test('refuses a date before 1900 and no other', () => {
  expect(earlyDateError(new Date(1899, 11, 31))).toBe('Bitte wähle ein gültiges Datum.');
  expect(earlyDateError(new Date(1900, 0, 1))).toBeNull();
  expect(earlyDateError(undefined)).toBeNull();
});

describe('buildDateFromSegments', () => {
  test('builds a local-midnight date', () => {
    const date = buildDateFromSegments(5, 3, 2026);
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(2);
    expect(date?.getDate()).toBe(5);
    expect(date?.getHours()).toBe(0);
    expect(date?.getMinutes()).toBe(0);
  });

  test('clamps the day to the last day of the month', () => {
    expect(buildDateFromSegments(31, 2, 2024)?.getDate()).toBe(29);
    expect(buildDateFromSegments(31, 2, 2025)?.getDate()).toBe(28);
    expect(buildDateFromSegments(31, 4, 2025)?.getDate()).toBe(30);
  });

  test('keeps intermediate short years literal', () => {
    expect(buildDateFromSegments(1, 1, 202)?.getFullYear()).toBe(202);
  });

  test('returns undefined when a segment is below 1', () => {
    expect(buildDateFromSegments(0, 1, 2026)).toBeUndefined();
    expect(buildDateFromSegments(1, 0, 2026)).toBeUndefined();
    expect(buildDateFromSegments(1, 1, 0)).toBeUndefined();
  });
});
