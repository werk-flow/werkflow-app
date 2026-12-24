import { expect, test } from 'bun:test';
import { recentTimeLabel } from './recent-time-label';

test('a time names its Berlin day once that is an earlier one', () => {
  // 00:30 in Berlin on 1 January.
  const now = new Date('2026-12-31T23:30:00.000Z');
  expect(recentTimeLabel('2026-12-31T23:10:00.000Z', now)).toBe('heute, 00:10');
  expect(recentTimeLabel('2026-12-31T21:00:00.000Z', now)).toBe('gestern, 22:00');
  expect(recentTimeLabel('2026-12-12T08:30:00.000Z', now)).toBe('12.12.2026, 09:30');
  expect(recentTimeLabel('2026-12-12T08:30:00.000Z', new Date('2026-12-14T08:30:00.000Z'))).toBe(
    '12.12., 09:30',
  );
});
