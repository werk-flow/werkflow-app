import { formatLocalCalendarDay } from '@/lib/utils';
import { calendarAnchorDate, type CalendarNavigationView } from './navigation';

/** Explicit punctuation keeps Node and browser ICU versions from changing SSR text. */
function formatCompactCalendarRange(start: Date, end: Date): string {
  const startYear = start.getFullYear() === end.getFullYear() ? '' : String(start.getFullYear()).slice(-2);
  return `${start.getDate()}.${start.getMonth() + 1}.${startYear} – ${end.getDate()}.${end.getMonth() + 1}.${String(end.getFullYear()).slice(-2)}`;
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

/** The phone header shows only the date. Give the employee one line of context even on an ordinary day. */
export function employeeDayLabel(
  dateIso: string,
  header: string | null,
  status: string | null,
): string | undefined {
  if (header && status && header !== status) return `${header} · ${status}`;
  return header || status || DAY_NAMES[calendarAnchorDate(dateIso).getDay()];
}

function getISOWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** The period the calendar's header names. */
export function formatDateDisplay(
  date: Date,
  view: CalendarNavigationView,
  horizonWeeks: number,
  compact = false,
): string {
  if (view === 'day') {
    if (compact) return formatLocalCalendarDay(date, 'compactDate');
    return `${DAY_NAMES[date.getDay()]}, ${date.getDate()}. ${
      MONTH_NAMES[date.getMonth()]
    } ${date.getFullYear()}`;
  }

  if (view === 'week') {
    const startOfWeek = getStartOfWeek(date);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 7 * horizonWeeks - 1);
    if (compact) return formatCompactCalendarRange(startOfWeek, endOfWeek);
    const firstWeek = getISOWeekNumber(startOfWeek);
    const lastWeek = getISOWeekNumber(endOfWeek);
    const kw = firstWeek === lastWeek ? `KW ${firstWeek}` : `KW ${firstWeek}–${lastWeek}`;

    if (startOfWeek.getMonth() === endOfWeek.getMonth()) {
      return `${startOfWeek.getDate()}. - ${endOfWeek.getDate()}. ${
        MONTH_NAMES[startOfWeek.getMonth()]
      } ${startOfWeek.getFullYear()} · ${kw}`;
    }

    return `${startOfWeek.getDate()}. ${MONTH_NAMES[startOfWeek.getMonth()]} - ${endOfWeek.getDate()}. ${
      MONTH_NAMES[endOfWeek.getMonth()]
    } ${endOfWeek.getFullYear()} · ${kw}`;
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

/** What „Heute" says on the desktop for the view. */
export function todayButtonLabel(view: CalendarNavigationView, horizonWeeks: number): string {
  return view === 'day'
    ? 'Heute'
    : view === 'week'
      ? horizonWeeks > 1
        ? 'Aktueller Zeitraum'
        : 'Diese Woche'
      : 'Dieser Monat';
}
