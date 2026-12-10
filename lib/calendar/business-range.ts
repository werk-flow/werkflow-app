import { addLocalDays, resolveBerlinWallTime } from '@werkflow/domain/berlin';
import type { CalendarFetchRange } from './navigation';

/**
 * The calendar's day window for one Berlin business date, as instants: the
 * previous day's first millisecond through the business day's last
 * millisecond. Matches `getCalendarFetchRange(date, "day")` for a browser in
 * Europe/Berlin, so a server prefetch can seed the client's coverage.
 */
export function getBerlinDayFetchRange(businessDate: string): CalendarFetchRange {
  const start = resolveBerlinWallTime(`${addLocalDays(businessDate, -1)}T00:00`);
  const nextDay = resolveBerlinWallTime(`${addLocalDays(businessDate, 1)}T00:00`);
  if (!start || !nextDay) throw new Error(`Invalid business date: ${businessDate}`);
  return {
    start: start.instant,
    end: new Date(nextDay.instant.getTime() - 1),
  };
}

/**
 * The board's window for one Berlin business date: the day before the
 * Monday of that week through the last millisecond of the day after the
 * horizon. Matches `getCalendarFetchRange(date, "week", horizonWeeks)` for a
 * browser in Europe/Berlin, so the landing prefetch seeds the
 * client's coverage the way the day window does.
 */
export function getBerlinWeekFetchRange(
  businessDate: string,
  horizonWeeks: number,
): CalendarFetchRange & { fromIso: string; toIso: string } {
  const daysSinceMonday = (new Date(`${businessDate}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addLocalDays(businessDate, -daysSinceMonday);
  const fromIso = addLocalDays(monday, -1);
  const toIso = addLocalDays(monday, 7 * horizonWeeks);
  const start = resolveBerlinWallTime(`${fromIso}T00:00`);
  const afterEnd = resolveBerlinWallTime(`${addLocalDays(toIso, 1)}T00:00`);
  if (!start || !afterEnd) throw new Error(`Invalid business date: ${businessDate}`);
  return { start: start.instant, end: new Date(afterEnd.instant.getTime() - 1), fromIso, toIso };
}

/** Six visible weeks plus overnight boundaries, matching the month client's read. */
export function getBerlinMonthFetchRange(
  businessDate: string,
): CalendarFetchRange & { fromIso: string; toIso: string } {
  const firstOfMonth = `${businessDate.slice(0, 7)}-01`;
  const daysSinceMonday = (new Date(`${firstOfMonth}T00:00:00Z`).getUTCDay() + 6) % 7;
  const fromIso = addLocalDays(firstOfMonth, -daysSinceMonday - 1);
  const toIso = addLocalDays(firstOfMonth, -daysSinceMonday + 42);
  const start = resolveBerlinWallTime(`${fromIso}T00:00`);
  const afterEnd = resolveBerlinWallTime(`${addLocalDays(toIso, 1)}T00:00`);
  if (!start || !afterEnd) throw new Error(`Invalid business date: ${businessDate}`);
  return { start: start.instant, end: new Date(afterEnd.instant.getTime() - 1), fromIso, toIso };
}
