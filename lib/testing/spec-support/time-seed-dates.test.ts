// check:changed scans tests/audit/support/dialog-openers/time.ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { addLocalDays } from '@werkflow/domain/berlin';
import { closableMonth, TIME_SEED_OFFSETS } from '../../../tests/audit/support/time-seed-dates';

describe('the month the reopening dialog closes', () => {
  test('is two months back, across a year change too', () => {
    expect(closableMonth('2026-12-15')).toBe('2026-10');
    expect(closableMonth('2027-01-01')).toBe('2026-11');
    expect(closableMonth('2027-02-28')).toBe('2026-12');
  });

  test('holds no seeded entry on any run day', () => {
    // The 2027-01-01 incident: entries on 28 and 29 December still needed approval, so December could not close.
    const blocked: string[] = [];
    for (let day = '2026-01-01'; day <= '2028-12-31'; day = addLocalDays(day, 1)) {
      const months = Object.values(TIME_SEED_OFFSETS).map((offset) => addLocalDays(day, offset).slice(0, 7));
      if (months.some((month) => month <= closableMonth(day))) blocked.push(day);
    }
    expect(blocked).toEqual([]);
  });

  test('knows every past date the time dialogs seed', () => {
    const openers = readFileSync(
      new URL('../../../tests/audit/support/dialog-openers/time.ts', import.meta.url),
      'utf8',
    );
    expect(openers.match(/addLocalDays\(businessDate, -\d+\)/g) ?? []).toEqual([]);
    for (const name of Object.keys(TIME_SEED_OFFSETS)) expect(openers).toContain(`TIME_SEED_OFFSETS.${name}`);
  });
});
