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
  /** Donnerstag, 3. September 2026 */
  fullDate: { dateStyle: 'full' },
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

type Render = (date: Date) => string;

/**
 * Engines disagree on what follows a weekday: Bun on Linux and Node render „Do., 03.09.2026“, the macOS
 * system ICU „Do. 03.09.2026“ and an iPhone „Do,  03.09.2026“. They agree on a weekday alone and on a date
 * alone, so the label joins the two itself. Taking it apart with formatToParts loses day and month on an
 * iPhone.
 */
function renderer({ weekday, ...others }: Intl.DateTimeFormatOptions): Render {
  const berlin = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('de-DE', { ...options, timeZone: BERLIN_TIME_ZONE });
  const rest = berlin(others);
  if (!weekday) return (date) => rest.format(date);
  const name = berlin({ weekday });
  const end = weekday === 'short' ? '.' : '';
  return (date) => `${name.format(date).replace('.', '')}${end}, ${rest.format(date)}`;
}

// Built on first use: the web's lib/utils loads on every page, most styles render on few.
const berlinLabelRenderers = new Map<BerlinLabelStyle, Render>();

/**
 * A German label for a date or an instant on the Berlin calendar and wall
 * clock, the same on the server (UTC) and in every browser. A timestamp or a
 * Date is an instant. A `YYYY-MM-DD` calendar date parses as UTC midnight,
 * which always falls on that same Berlin day. A Date that stands for a local
 * calendar day (a picker value, a calendar view day) goes through
 * formatLocalCalendarDay instead.
 */
export function formatBerlin(value: string | Date, style: BerlinLabelStyle): string {
  let render = berlinLabelRenderers.get(style);
  if (!render) {
    render = renderer(BERLIN_LABEL_STYLES[style]);
    berlinLabelRenderers.set(style, render);
  }
  return render(new Date(value));
}
