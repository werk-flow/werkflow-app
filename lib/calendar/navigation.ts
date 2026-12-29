import { toLocalDateString } from '@/lib/utils';
import { getBerlinDayFetchRange, getBerlinMonthFetchRange, getBerlinWeekFetchRange } from './business-range';

export type CalendarNavigationView = 'day' | 'week' | 'month';

/** The view the calendar opens with until the caller picks another: the office plans, a field worker reads the day. */
export function firstCalendarView(isAdminOrManager: boolean): CalendarNavigationView {
  return isAdminOrManager ? 'week' : 'day';
}

/**
 * Inclusive Berlin day boundaries the calendar reads for one selected date and
 * view. `start` is the first millisecond, `end` the last millisecond of the
 * fetched window, so `end.getTime()` compares inclusively with row timestamps.
 */
export type CalendarFetchRange = { start: Date; end: Date };

export function shiftCalendarDate(
  currentDate: Date,
  view: CalendarNavigationView,
  direction: -1 | 1,
  /** The board pages by its horizon (P1-24a): one to six weeks per step. */
  horizonWeeks = 1,
): Date {
  const shiftedDate = new Date(currentDate);

  if (view === 'day') {
    shiftedDate.setDate(shiftedDate.getDate() + direction);
    return shiftedDate;
  }

  if (view === 'week') {
    shiftedDate.setDate(shiftedDate.getDate() + direction * 7 * horizonWeeks);
    return shiftedDate;
  }

  // Move from a stable day so the 29th to 31st cannot overflow a shorter
  // target month and silently skip it.
  shiftedDate.setDate(1);
  shiftedDate.setMonth(shiftedDate.getMonth() + direction);
  return shiftedDate;
}

/**
 * The picker and navigation carry a date in the device's calendar fields.
 * Read that label before resolving the same Berlin window as the server.
 */
export function getCalendarFetchRange(
  currentDate: Date,
  view: CalendarNavigationView,
  horizonWeeks = 1,
): CalendarFetchRange {
  const date = toLocalDateString(currentDate);
  if (view === 'day') return getBerlinDayFetchRange(date);
  if (view === 'week') return getBerlinWeekFetchRange(date, horizonWeeks);
  return getBerlinMonthFetchRange(date);
}

/** A `YYYY-MM-DD` calendar date as local noon, the anchor the views navigate from. */
export function calendarAnchorDate(dateIso: string): Date {
  return new Date(`${dateIso}T12:00:00`);
}

/**
 * True when the view's period for `currentDate` (its day, its week from
 * Monday, its month) is the one that contains `todayIso`. The caller passes
 * the calendar's one "today"; this module never reads the clock.
 */
export function isCurrentCalendarPeriod(
  currentDate: Date,
  view: CalendarNavigationView,
  todayIso: string,
): boolean {
  return rangesEqual(
    getCalendarFetchRange(currentDate, view),
    getCalendarFetchRange(calendarAnchorDate(todayIso), view),
  );
}

/** True when `coverage` contains every instant of `needed`. */
export function rangeCovers(coverage: CalendarFetchRange, needed: CalendarFetchRange): boolean {
  return coverage.start.getTime() <= needed.start.getTime() && coverage.end.getTime() >= needed.end.getTime();
}

export function rangesEqual(left: CalendarFetchRange, right: CalendarFetchRange): boolean {
  return left.start.getTime() === right.start.getTime() && left.end.getTime() === right.end.getTime();
}
