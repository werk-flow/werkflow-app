import { getHolidayContextDays, type OrganizationHolidayCalendar } from '@/lib/personnel/targets';
import { formatDayRange, formatLocalCalendarDay, toLocalDateString } from '@/lib/utils';
import type { CalendarBoardContext } from './board';
import { WEEKDAY_SHORT } from './board-layout';
import { dayRowLabel } from './day-row-status';
import { formatRefusalDate } from './messages';
import { calendarAnchorDate, type CalendarNavigationView } from './navigation';

/**
 * The phone names the week by day and month only, so the range keeps one line beside the
 * arrows and „Heute“ even across the year end. Explicit punctuation keeps Node and browser
 * ICU versions from changing SSR text.
 */
function formatCompactCalendarRange(start: Date, end: Date): string {
  return formatDayRange(
    { day: start.getDate(), month: String(start.getMonth() + 1) },
    { day: end.getDate(), month: String(end.getMonth() + 1) },
    'numbers',
  );
}

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

const DAY_NAMES = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/** The holiday or closure the day's header names. */
export function dayHeaderLabel(holidays: OrganizationHolidayCalendar, dateIso: string): string | null {
  const year = Number(dateIso.slice(0, 4));
  const holiday = getHolidayContextDays(holidays, year, year).find((day) => day.date === dateIso);
  const closure = holidays.closureDays.find((day) => day.closureDate === dateIso);
  return holiday?.name ?? (closure ? (closure.label ?? 'Betriebsruhe') : null);
}

/** The phone header shows only the date. Give the employee one line of context even on an ordinary day. */
export function employeeDayLabel(
  dateIso: string,
  header: string | null,
  status: string | null,
): string | undefined {
  if (header && status && header !== status) return `${header} · ${status}`;
  return header || status || DAY_NAMES[calendarAnchorDate(dateIso).getDay()];
}

/** The employee's line as far as the loaded window and the holidays tell it, for the view that loads. */
export function knownDayLabel(
  { board, holidays }: { board: CalendarBoardContext; holidays: OrganizationHolidayCalendar },
  userId: string,
  dateIso: string,
): string | undefined {
  const own = board.rows.find((row) => row.userId === userId);
  const day =
    own && board.days.find((d) => d.employeeRecordId === own.employeeRecordId && d.date === dateIso);
  const header = dayHeaderLabel(holidays, dateIso);
  return day || header ? employeeDayLabel(dateIso, header, dayRowLabel(day)) : undefined;
}

function getISOWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function calendarWeekPeriod(
  date: Date,
  horizonWeeks: number,
): { startOfWeek: Date; endOfWeek: Date; label: string } {
  const startOfWeek = getStartOfWeek(date);
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 7 * horizonWeeks - 1);

  const firstWeek = getISOWeekNumber(startOfWeek);
  const lastWeek = getISOWeekNumber(endOfWeek);
  const label = firstWeek === lastWeek ? `KW ${firstWeek}` : `KW ${firstWeek}–${lastWeek}`;

  return { startOfWeek, endOfWeek, label };
}

/** The period the calendar's header names. */
export function formatDateDisplay(
  date: Date,
  view: CalendarNavigationView,
  horizonWeeks: number,
  compact = false,
): string {
  if (view === 'day') {
    if (compact) {
      const weekday = WEEKDAY_SHORT[(date.getDay() + 6) % 7];
      return `${weekday} ${formatRefusalDate(toLocalDateString(date))} · KW ${getISOWeekNumber(date)}`;
    }
    return `${DAY_NAMES[date.getDay()]}, ${date.getDate()}. ${
      MONTH_NAMES[date.getMonth()]
    } ${date.getFullYear()}`;
  }

  if (view === 'week') {
    const { startOfWeek, endOfWeek, label: kw } = calendarWeekPeriod(date, horizonWeeks);
    if (compact) return `${formatCompactCalendarRange(startOfWeek, endOfWeek)} · ${kw}`;
    const range = formatDayRange(
      { day: startOfWeek.getDate(), month: MONTH_NAMES[startOfWeek.getMonth()] ?? '' },
      { day: endOfWeek.getDate(), month: MONTH_NAMES[endOfWeek.getMonth()] ?? '' },
      'names',
    );
    return `${range} ${endOfWeek.getFullYear()} · ${kw}`;
  }

  if (compact) return formatLocalCalendarDay(date, 'shortMonthYear');
  // Month view
  return `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

function getStartOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday start
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function calendarStepLabel(view: CalendarNavigationView, weeks: number, direction: -1 | 1): string {
  const back = direction === -1;
  if (view === 'day') return back ? 'Vorheriger Tag' : 'Nächster Tag';
  if (view === 'month') return back ? 'Vorheriger Monat' : 'Nächster Monat';
  if (weeks === 1) return back ? 'Vorherige Woche' : 'Nächste Woche';
  return `${weeks} Wochen ${back ? 'zurück' : 'weiter'}`;
}

export function calendarActionLabel(office: boolean): string {
  return office ? 'Einsatz planen' : 'Zeit nachtragen';
}
