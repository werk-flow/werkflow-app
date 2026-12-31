import { describe, expect, test } from 'bun:test';
import { monthGridRange, monthWeeks } from '../../calendar/month-layout';
import { addLocalDays } from '@werkflow/domain/berlin';
import { ownedBerlinDateAtOffset } from '../../../tests/golden/support/date-ownership';
import { businessYearOffset, monthDragOffsets } from './run-day-dates';

const FIRST_RUN_DAY = '2026-01-01';
const LAST_RUN_DAY = '2037-12-31';

/** Every run day of twelve years, leap years and every month-end weekday included. */
function everyRunDay(): string[] {
  const days: string[] = [];
  for (let day = FIRST_RUN_DAY; day <= LAST_RUN_DAY; day = addLocalDays(day, 1)) days.push(day);
  return days;
}

describe('monthDragOffsets', () => {

  test('shows both days in the month of the source on every run day', () => {
    const hidden = everyRunDay().filter((businessDate) => {
      const [source, target] = monthDragOffsets(businessDate, 43).map((offset) =>
        addLocalDays(businessDate, offset),
      );
      if (!source || !target) return true;
      const shown = monthGridRange(monthWeeks(source, businessDate));
      return target !== addLocalDays(source, 1) || target > shown.to;
    });
    expect(hidden).toEqual([]);
  });
});

describe('businessYearOffset', () => {

  test('stays inside the window A4 owns on every run day', () => {
    for (const businessDate of everyRunDay()) {
      for (const offset of [35, 38, 39]) {
        expect(() =>
          ownedBerlinDateAtOffset('a4-abwesenheit', businessYearOffset(businessDate, offset, 39)),
        ).not.toThrow();
      }
    }
  });

  test('keeps every date of the window in the business year and in order on every run day', () => {
    const broken = everyRunDay().filter((businessDate) => {
      const dates = [35, 37, 38, 39].map((offset) =>
        addLocalDays(businessDate, businessYearOffset(businessDate, offset, 39)),
      );
      const ordered = dates.every((date, index) => index === 0 || (dates[index - 1] ?? '') < date);
      return !ordered || dates.some((date) => date.slice(0, 4) !== businessDate.slice(0, 4));
    });
    expect(broken).toEqual([]);
  });
});
