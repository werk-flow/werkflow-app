import { describe, expect, test } from 'bun:test';

import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { reviewSaveEcho } from './review-save-echo';

const echo = reviewSaveEcho(['clock-in', 'clock-out'], {
  entryId: 'clock-in',
  updatedAt: '2026-12-18T23:42:10.89912+00:00',
});

function update(table: RealtimeChangeEvent['table'], row: Record<string, unknown>): RealtimeChangeEvent {
  return { table, eventType: 'UPDATE', new: row, old: { id: row.id } };
}

describe("one review's echo", () => {
  test('is the stamped entry at the instant the review wrote, in any notation', () => {
    expect(
      echo.names(update('time_entries', { id: 'clock-in', updated_at: '2026-12-18T23:42:10.89912+00:00' })),
    ).toBe(true);
    expect(
      echo.names(update('time_entries', { id: 'clock-in', updated_at: '2026-12-19T00:42:10.899120+01:00' })),
    ).toBe(true);
  });

  test('is never another entry, another instant, another table or a row without a stamp', () => {
    expect(
      echo.names(update('time_entries', { id: 'clock-out', updated_at: '2026-12-18T23:42:10.89912+00:00' })),
    ).toBe(false);
    // One microsecond later is another transaction.
    expect(
      echo.names(update('time_entries', { id: 'clock-in', updated_at: '2026-12-18T23:42:10.899121+00:00' })),
    ).toBe(false);
    expect(
      echo.names(update('jobs', { id: 'clock-in', updated_at: '2026-12-18T23:42:10.89912+00:00' })),
    ).toBe(false);
    expect(echo.names(update('time_entries', { id: 'clock-in' }))).toBe(false);
  });

  test('wrote only the reviewed entries', () => {
    expect(echo.wrote(update('time_entries', { id: 'clock-in' }))).toBe(true);
    expect(echo.wrote(update('time_entries', { id: 'clock-out' }))).toBe(true);
    expect(echo.wrote(update('time_entries', { id: 'coworker-entry' }))).toBe(false);
    expect(echo.wrote(update('entry_change_requests', { id: 'clock-in' }))).toBe(false);
  });
});
