import { expect, test } from 'bun:test';
import { employeeDayLabel, formatDateDisplay } from './header-labels';

test('the phone day has the week list label and its ISO week, even across New Year', () => {
  expect(formatDateDisplay(new Date(2026, 8, 8), 'day', 1, true)).toBe('Di 8.9. · KW 37');
  expect(formatDateDisplay(new Date(2027, 0, 3), 'day', 1, true)).toBe('So 3.1. · KW 53');
});

test('compact ranges have fixed spacing across month and year boundaries', () => {
  expect(formatDateDisplay(new Date(2026, 8, 28), 'week', 1, true)).toBe('28.9.–4.10. · KW 40');
  expect(formatDateDisplay(new Date(2026, 11, 28), 'week', 1, true)).toBe('28.12.–3.1. · KW 53');
  expect(formatDateDisplay(new Date(2026, 0, 12), 'week', 1, true)).toBe('12.–18.1. · KW 3');
});

test('the week names its month once inside a month and each month across two', () => {
  expect(formatDateDisplay(new Date(2026, 0, 12), 'week', 1, false)).toBe('12.–18. Januar 2026 · KW 3');
  expect(formatDateDisplay(new Date(2026, 8, 28), 'week', 1, false)).toBe(
    '28. September – 4. Oktober 2026 · KW 40',
  );
  expect(formatDateDisplay(new Date(2026, 11, 28), 'week', 1, false)).toBe(
    '28. Dezember – 3. Januar 2027 · KW 53',
  );
});

test('the employee day follows the board, including a working Saturday and a free Friday', () => {
  expect(employeeDayLabel('2026-12-19', null, null)).toBe('Samstag');
  expect(employeeDayLabel('2026-12-18', null, 'Kein Arbeitstag')).toBe('Kein Arbeitstag');
});

test('the day names a holiday once and keeps a distinct absence beside it', () => {
  expect(employeeDayLabel('2026-12-25', '1. Weihnachtstag', '1. Weihnachtstag')).toBe('1. Weihnachtstag');
  expect(employeeDayLabel('2026-12-25', '1. Weihnachtstag', 'Krank')).toBe('1. Weihnachtstag · Krank');
});
