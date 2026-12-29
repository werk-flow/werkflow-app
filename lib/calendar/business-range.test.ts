import { afterEach, expect, test } from 'bun:test';

import { getBerlinDayFetchRange, getBerlinMonthFetchRange, getBerlinWeekFetchRange } from './business-range';
import { calendarAnchorDate, getCalendarFetchRange, rangesEqual } from './navigation';

const hostZone = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => {
  process.env.TZ = hostZone;
});

test('a UTC+2 device loads the last Berlin hour in winter', () => {
  process.env.TZ = 'Africa/Johannesburg';
  const range = getCalendarFetchRange(calendarAnchorDate('2026-11-10'), 'day');
  expect(range.end.toISOString()).toBe('2026-11-10T22:59:59.999Z');
  expect(range.start.toISOString()).toBe('2026-11-08T23:00:00.000Z');
});

test('the window is expressed in absolute instants, independent of the process timezone', () => {
  const range = getBerlinDayFetchRange('2026-09-08');
  expect(range.start.toISOString()).toBe('2026-09-06T22:00:00.000Z');
  expect(range.end.toISOString()).toBe('2026-09-08T21:59:59.999Z');
  expect(() => getBerlinDayFetchRange('2026-13-40')).toThrow();
});

const zones = ['Europe/Berlin', 'America/New_York', 'Pacific/Kiritimati'];
test.each(zones)('the landing prefetch covers every view in %s', (zone) => {
  process.env.TZ = zone;
  for (const date of ['2026-01-01', '2026-03-29', '2026-09-08', '2026-10-25', '2026-12-31', '2028-02-29']) {
    for (const anchor of [calendarAnchorDate(date), new Date(`${date}T09:00:00`)]) {
      expect(rangesEqual(getBerlinDayFetchRange(date), getCalendarFetchRange(anchor, 'day')), date).toBe(
        true,
      );
      expect(rangesEqual(getBerlinMonthFetchRange(date), getCalendarFetchRange(anchor, 'month')), date).toBe(
        true,
      );
      for (const horizonWeeks of [1, 2, 4, 6]) {
        expect(
          rangesEqual(
            getBerlinWeekFetchRange(date, horizonWeeks),
            getCalendarFetchRange(anchor, 'week', horizonWeeks),
          ),
          `${date} ${horizonWeeks}`,
        ).toBe(true);
      }
    }
  }
});
