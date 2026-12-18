import { expect, test } from 'bun:test';
import { formatDateDisplay } from './header-labels';

test('compact ranges have fixed spacing across month and year boundaries', () => {
  expect(formatDateDisplay(new Date(2026, 8, 28), 'week', 1, true)).toBe('28.9. – 4.10.26');
  expect(formatDateDisplay(new Date(2026, 11, 28), 'week', 1, true)).toBe('28.12.26 – 3.1.27');
});
