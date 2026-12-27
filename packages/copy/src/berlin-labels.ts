import { BERLIN_TIME_ZONE } from '@werkflow/domain/berlin';

/**
 * The German label styles on the Berlin calendar and wall clock, each with
 * the text it renders for 3 September 2026, 10:15 Berlin time.
 */
const BERLIN_LABEL_STYLES = {
  /** 03.09.2026 */
  date: { day: '2-digit', month: '2-digit', year: 'numeric' },
  /** 03.09.26 */
  shortYearDate: { day: '2-digit', month: '2-digit', year: '2-digit' },
  /** 3.9.26 */
  compactDate: { day: 'numeric', month: 'numeric', year: '2-digit' },
  /** 3. September 2026 */
  longDate: { dateStyle: 'long' },
  /** Do., 03.09. */
  weekdayDayMonth: { weekday: 'short', day: '2-digit', month: '2-digit' },
  /** Do., 03.09.2026 */
  weekdayDate: { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' },
  /** Donnerstag, 03.09.2026 */
  longWeekdayDate: { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' },
  /** September 2026 */
  monthYear: { month: 'long', year: 'numeric' },
  /** Sept. 2026 */
  shortMonthYear: { month: 'short', year: 'numeric' },
  /** Sep */
  shortMonth: { month: 'short' },
  /** 10:15 */
  time: { hour: '2-digit', minute: '2-digit' },
  /** 03.09., 10:15 */
  dayMonthTime: { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' },
  /** 03.09.26, 10:15 */
  shortDateTime: { dateStyle: 'short', timeStyle: 'short' },
  /** 03.09.2026, 10:15 */
  dateTime: { dateStyle: 'medium', timeStyle: 'short' },
  /** 03.09.2026, 10:15:00 MESZ */
  dateTimeWithZone: { dateStyle: 'medium', timeStyle: 'long' },
  /** Do., 03.09.2026, 10:15 */
  weekdayDateTime: {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  },
  /** Donnerstag, 03.09.2026, 10:15 */
  longWeekdayDateTime: {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type BerlinLabelStyle = keyof typeof BERLIN_LABEL_STYLES;

// Built on first use: the web's lib/utils loads on every page, most styles render on few.
const berlinLabelFormatters = new Map<BerlinLabelStyle, Intl.DateTimeFormat>();

/**
 * A German label for a date or an instant on the Berlin calendar and wall
 * clock, the same on the server (UTC) and in every browser. A timestamp or a
 * Date is an instant. A `YYYY-MM-DD` calendar date parses as UTC midnight,
 * which always falls on that same Berlin day. A Date that stands for a local
 * calendar day (a picker value, a calendar view day) goes through
 * formatLocalCalendarDay instead.
 */
export function formatBerlin(value: string | Date, style: BerlinLabelStyle): string {
  let formatter = berlinLabelFormatters.get(style);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('de-DE', {
      ...BERLIN_LABEL_STYLES[style],
      timeZone: BERLIN_TIME_ZONE,
    });
    berlinLabelFormatters.set(style, formatter);
  }
  const date = new Date(value);
  if (!('weekday' in BERLIN_LABEL_STYLES[style])) return formatter.format(date);
  // ICU builds disagree on the separator after the weekday: Bun on Linux and
  // Node render „Do., 03.09.2026“, the macOS system ICU „Do. 03.09.2026“. The
  // label sets its own.
  const parts = formatter.formatToParts(date);
  return parts
    .map((part, index) =>
      index === 1 && parts[0]?.type === 'weekday' && part.type === 'literal' ? ', ' : part.value,
    )
    .join('');
}
