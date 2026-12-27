import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

import { formatBerlin, type BerlinLabelStyle } from '@werkflow/copy/berlin-labels';

export { formatBerlin, type BerlinLabelStyle };

// The theme's own steps (app/globals.css). Without them a step counts as a text colour, and the
// colour beside it drops it.
const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: ['action', 'greeting', 'figure-entry', 'figure-row', 'figure-key', 'figure-running'] },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** A Date that stands for a day of the viewer's local calendar, labeled as that day. */
export function formatLocalCalendarDay(date: Date, style: BerlinLabelStyle): string {
  return formatBerlin(toLocalDateString(date), style);
}

type MissingDatePlaceholder = { empty: string };

/**
 * 13.09.2026 on the Berlin calendar, on the server (UTC) and in every browser;
 * with `{ empty }`, a missing value renders that placeholder instead. A
 * `YYYY-MM-DD` calendar date keeps its digits, and a timestamp shows its
 * Berlin day. A Date for a local calendar day goes through formatLocalCalendarDay.
 */
export function formatGermanDate(value: string): string;
export function formatGermanDate(value: string | null | undefined, options: MissingDatePlaceholder): string;
export function formatGermanDate(value: string | null | undefined, options?: MissingDatePlaceholder): string {
  if (!value) return options?.empty ?? '';
  const calendarDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (calendarDate) return `${calendarDate[3]}.${calendarDate[2]}.${calendarDate[1]}`;
  return formatBerlin(value, 'date');
}

/** „23.02.“: the calendar day without its year. */
export function dayMonth(isoDate: string): string {
  return formatGermanDate(isoDate).slice(0, 6);
}

/** 13.09.2026 for a single day, 13.09.2026 – 15.09.2026 for several. */
export function formatGermanDateRange(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatGermanDate(startDate);
  return `${formatGermanDate(startDate)} – ${formatGermanDate(endDate)}`;
}

/** One end of a range of days: its day of the month, and its month as the range writes it. */
type RangeDay = { day: number | string; month: string };

/**
 * A range of days as the signed-off design writes it. Days of one month share it, joined by an en dash
 * without spaces: „12.–18. Januar“, „12.–16.01.“. Across months each day keeps its own month: „29. Dezember
 * – 4. Januar“ with month names, „29.12.–02.01.“ with numbers. Full dates use formatGermanDateRange.
 */
export function formatDayRange(start: RangeDay, end: RangeDay, months: 'names' | 'numbers'): string {
  if (months === 'names')
    return start.month === end.month
      ? `${start.day}.–${end.day}. ${end.month}`
      : `${start.day}. ${start.month} – ${end.day}. ${end.month}`;
  return start.month === end.month
    ? `${start.day}.–${end.day}.${end.month}.`
    : `${start.day}.${start.month}.–${end.day}.${end.month}.`;
}

/** 13.09.2026, 08:15 in Europe/Berlin, independent of the browser's time zone. */
export function formatBerlinDateTime(value: string | Date): string {
  return formatBerlin(value, 'dateTime');
}

/** 08:15 in Europe/Berlin, independent of the browser's and the server's time zone. */
export function formatBerlinTime(value: string | Date): string {
  return formatBerlin(value, 'time');
}

/**
 * The inverse of toLocalDateString: a `YYYY-MM-DD` string as local midnight
 * for a date picker. Anything without a non-zero year, month and day is no date.
 * The year stays the one written, where `new Date(26, …)` would read 1926.
 */
export function parseIsoLocalDate(value: string): Date | undefined {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return undefined;
  const date = new Date(year, month - 1, day);
  date.setFullYear(year, month - 1, day);
  return date;
}

export function toLocalDateString(date: Date): string {
  // Pad the year too: intermediate DatePicker states can hold years like 202,
  // and an unpadded "202-01-01" is not parseable ISO ("Invalid Date"), which
  // wedges string-state date round trips at NaN.
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
