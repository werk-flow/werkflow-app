export type CalendarNavigationView = 'day' | 'week' | 'month';

/** The view the calendar opens with until the caller picks another: the office plans, a field worker reads the day. */
export function firstCalendarView(isAdminOrManager: boolean): CalendarNavigationView {
  return isAdminOrManager ? 'week' : 'day';
}

/**
 * Inclusive local-time instants the calendar reads for one selected date and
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

function startOfLocalDay(date: Date, dayOffset: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset);
  result.setHours(0, 0, 0, 0);
  return result;
}

function endOfLocalDay(date: Date, dayOffset: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset);
  result.setHours(23, 59, 59, 999);
  return result;
}

function mondayOfWeek(date: Date): Date {
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return startOfLocalDay(date, -daysSinceMonday);
}

/**
 * The read window for one view. The week and month fetch one extra day on
 * each side of their visible dates; the day view fetches only the previous
 * day (the same window as before the rewrite). Overnight sessions are keyed
 * by their start, so a session that begins on the visible day is inside the
 * window and one that began the day before still pairs.
 * Day and week offsets go through the Date constructor, never through
 * `setDate(start.getDate() + n)` on a second date object: that arithmetic
 * uses the wrong month whenever the window starts in the previous month.
 */
export function getCalendarFetchRange(
  currentDate: Date,
  view: CalendarNavigationView,
  horizonWeeks = 1,
): CalendarFetchRange {
  if (view === 'day') {
    return {
      start: startOfLocalDay(currentDate, -1),
      end: endOfLocalDay(currentDate, 0),
    };
  }
  if (view === 'week') {
    const monday = mondayOfWeek(currentDate);
    return {
      start: startOfLocalDay(monday, -1),
      end: endOfLocalDay(monday, 7 * horizonWeeks),
    };
  }
  return getCalendarMonthFetchRange(currentDate);
}

function getCalendarMonthFetchRange(currentDate: Date): CalendarFetchRange {
  const firstOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
  const firstVisibleMonday = mondayOfWeek(firstOfMonth);

  // FullCalendar renders six complete weeks. Fetch one extra day on either
  // side so overnight sessions crossing the visible boundary still pair.
  return {
    start: startOfLocalDay(firstVisibleMonday, -1),
    end: endOfLocalDay(firstVisibleMonday, 42),
  };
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
