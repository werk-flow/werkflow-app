import { isValidIsoDate } from '@/lib/calendar/date-range';
import { addLocalDays } from '@werkflow/domain/berlin';
import { formatGermanDate } from '@/lib/utils';

/**
 * The most people one opening call takes: far more than one organization's
 * missing accounts, and few enough that its per-person locks stay far below
 * the database's lock table. open_time_accounts refuses a longer list too.
 */
export const OPENING_BATCH_LIMIT = 500;

/**
 * How far back an opening date may lie, in years. An opening locks every
 * month from its date to today, so the bound keeps those locks to 121; real
 * openings, imported history included, go back a few years at most.
 * open_time_accounts refuses an older date too.
 */
const OPENING_YEARS_BACK = 10;

/** The earliest opening date on `today`: the same day ten years earlier (28.02. for a 29.02.). */
export function earliestOpeningDate(today: string): string {
  const year = String(Number(today.slice(0, 4)) - OPENING_YEARS_BACK).padStart(4, '0');
  const sameDay = `${year}${today.slice(4)}`;
  return isValidIsoDate(sameDay) ? sameDay : `${year}-02-28`;
}

export const OPENING_DATE_TOO_OLD = 'Das Eröffnungsdatum darf höchstens zehn Jahre zurückliegen.';

const monthStart = (localDate: string): string => `${localDate.slice(0, 7)}-01`;

/**
 * The start date the rule and account setup proposes: the first day of the
 * oldest month without a closed period. A period counts a policy and an
 * account only from their start on, so a later start blocks that month.
 * Months before the oldest recorded time or open period need no account; with
 * neither, the current month is the first one to close. Months up to the last
 * closed period are already settled.
 */
export function suggestTimeAccountStartDate(input: {
  today: string;
  latestClosedPeriodEnd: string | null;
  /** The earliest day with recorded time or an open period, if any. */
  earliestActivityDate: string | null;
}): string {
  const currentMonth = monthStart(input.today);
  const earliest = input.earliestActivityDate ? monthStart(input.earliestActivityDate) : currentMonth;
  const candidate = earliest < currentMonth ? earliest : currentMonth;
  const afterClose = input.latestClosedPeriodEnd ? addLocalDays(input.latestClosedPeriodEnd, 1) : null;
  return afterClose && afterClose > candidate ? afterClose : candidate;
}

/**
 * Whether an account's opening date may still move: no closed period ends on
 * or after it. The database function refuses the same case
 * (`opening_date_locked`), and also any new date on or before that end.
 */
export function canCorrectOpeningDate(openedOn: string, latestClosedPeriodEnd: string | null): boolean {
  return latestClosedPeriodEnd === null || openedOn > latestClosedPeriodEnd;
}

/** Why the proposed start date is what it is, next to the date field. */
export function startDateHint(suggestedStartDate: string): string {
  return `Vorschlag ${formatGermanDate(suggestedStartDate)}: der erste Tag des ältesten Monats ohne Abschluss. Ein Monat lässt sich nur abschließen, wenn Regel und Zeitkonto spätestens an seinem ersten Tag beginnen.`;
}
