import { expect, test } from 'bun:test';
import { employeeDayLabel, formatDateDisplay } from './header-labels';

test('compact ranges have fixed spacing across month and year boundaries', () => {
  expect(formatDateDisplay(new Date(2026, 8, 28), 'week', 1, true)).toBe('28.9. – 4.10.26');
  expect(formatDateDisplay(new Date(2026, 11, 28), 'week', 1, true)).toBe('28.12.26 – 3.1.27');
});

test('the employee day follows the board, including a working Saturday and a free Friday', () => {
  expect(employeeDayLabel('2026-12-19', null, null)).toBe('Samstag');
  expect(employeeDayLabel('2026-12-18', null, 'Kein Arbeitstag')).toBe('Kein Arbeitstag');
});

test('the day names a holiday once and keeps a distinct absence beside it', () => {
  expect(employeeDayLabel('2026-12-25', '1. Weihnachtstag', '1. Weihnachtstag')).toBe('1. Weihnachtstag');
  expect(employeeDayLabel('2026-12-25', '1. Weihnachtstag', 'Krank')).toBe('1. Weihnachtstag · Krank');
});
