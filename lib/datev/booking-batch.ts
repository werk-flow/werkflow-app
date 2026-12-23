import { addLocalMonthsClamped } from '@werkflow/domain/berlin';
import { BOOKING_COLUMNS } from './columns';
import {
  clientRefusals,
  datevFileBytes,
  isDatevDate,
  textRefusal,
  type DatevClient,
  type DatevClientField,
  type DatevFileResult,
  type DatevRefusal,
  type DatevRefusalCode,
  type DatevRow,
} from './format';

const BOOKING_BATCH = { category: 21, name: 'Buchungsstapel', version: 13, columns: BOOKING_COLUMNS };
const MAX_BOOKINGS = 99_999;
/** Ten digits before the comma. */
const MAX_AMOUNT_CENTS = 999_999_999_999;

/** One line of the file: one tax case of one document. */
export type DatevBooking = {
  /** Always above zero; the side carries the sign. */
  amountCents: number;
  /** The side of `account`. A reversal names the side it moves itself, opposite to its original. */
  side: 'debit' | 'credit';
  account: string;
  contraAccount: string;
  /** Up to four digits, written as given; null when the account decides the tax. */
  taxKey: string | null;
  /** `YYYY-MM-DD` */
  documentDate: string;
  documentNumber: string;
  text: string;
  /** Whether the document is a Stornorechnung. */
  isReversal: boolean;
};

export type DatevBookingBatch = DatevClient & {
  /** First and last day of the bookings, `YYYY-MM-DD`. DATEV advises one file per booking period. */
  periodFrom: string;
  periodTo: string;
  /** The batch's name in DATEV: letters without umlauts, digits, `_`, `.`, `/` and spaces. */
  label: string;
  /** How a Storno is booked: marked as Generalumkehr, or as a plain booking on the other side. */
  reversalStyle: 'general_reversal' | 'reversed_booking';
  bookings: readonly DatevBooking[];
};

/** The sums of the written lines, both by the side of `account`. */
export type DatevBookingTotals = { bookings: number; debitCents: number; creditCents: number };

type BookingField =
  | DatevClientField
  | 'periodFrom'
  | 'periodTo'
  | 'label'
  | 'bookings'
  | Exclude<keyof DatevBooking, 'side' | 'isReversal'>;
type BookingRefusal = DatevRefusal<BookingField>;

function patternRefusal(text: string, allowed: RegExp, maxLength: number): DatevRefusalCode | null {
  if (text === '') return 'missing';
  if (!allowed.test(text)) return 'character_not_allowed';
  return text.length > maxLength ? 'too_long' : null;
}

/** A G/L account has up to `accountLength` digits, a customer's or supplier's exactly one more. */
function bookedAccountRefusal(account: string, accountLength: number): DatevRefusalCode | null {
  const refusal = patternRefusal(account, /^\d+$/, accountLength + 1);
  if (refusal === 'too_long') return 'wrong_account_length';
  if (refusal) return refusal;
  if (/^0+$/.test(account)) return 'out_of_range';
  return account.length > accountLength && account.startsWith('0') ? 'wrong_account_length' : null;
}

/**
 * The file carries day and month only and DATEV adds the year from the fiscal year, so a date of
 * another year would silently become one of this. A day outside the period belongs to another batch.
 */
function documentDateRefusal(date: string, batch: DatevBookingBatch): DatevRefusalCode | null {
  if (!isDatevDate(date)) return 'invalid_date';
  return date < batch.periodFrom || date > batch.periodTo ? 'outside_period' : null;
}

function bookingRefusals(booking: DatevBooking, row: number, batch: DatevBookingBatch): BookingRefusal[] {
  const amountFits =
    Number.isInteger(booking.amountCents) &&
    booking.amountCents > 0 &&
    booking.amountCents <= MAX_AMOUNT_CENTS;
  const checks: [BookingField, DatevRefusalCode | null][] = [
    ['amountCents', amountFits ? null : 'out_of_range'],
    ['account', bookedAccountRefusal(booking.account, batch.accountLength)],
    ['contraAccount', bookedAccountRefusal(booking.contraAccount, batch.accountLength)],
    ['taxKey', booking.taxKey === null ? null : patternRefusal(booking.taxKey, /^\d+$/, 4)],
    ['documentDate', documentDateRefusal(booking.documentDate, batch)],
    ['documentNumber', patternRefusal(booking.documentNumber, /^[\w$&%*+\-/]+$/, 36)],
    ['text', textRefusal(booking.text, 60)],
  ];
  return checks.flatMap(([field, code]) => (code ? [{ code, field, row }] : []));
}

function periodRefusals(batch: DatevBookingBatch): BookingRefusal[] {
  const { fiscalYearStart, periodFrom, periodTo } = batch;
  const refusals: BookingRefusal[] = [];
  if (!isDatevDate(periodFrom)) refusals.push({ code: 'invalid_date', field: 'periodFrom', row: null });
  if (!isDatevDate(periodTo) || periodTo < periodFrom)
    refusals.push({ code: 'invalid_date', field: 'periodTo', row: null });
  if (refusals.length > 0 || !isDatevDate(fiscalYearStart)) return refusals;
  if (periodFrom < fiscalYearStart)
    refusals.push({ code: 'outside_fiscal_year', field: 'periodFrom', row: null });
  if (periodTo >= addLocalMonthsClamped(fiscalYearStart, 12))
    refusals.push({ code: 'outside_fiscal_year', field: 'periodTo', row: null });
  return refusals;
}

function bookingTotals(bookings: readonly DatevBooking[]): DatevBookingTotals {
  const totals = { bookings: bookings.length, debitCents: 0, creditCents: 0 };
  for (const { side, amountCents } of bookings)
    totals[side === 'debit' ? 'debitCents' : 'creditCents'] += amountCents;
  return totals;
}

function batchRefusals(batch: DatevBookingBatch, totals: DatevBookingTotals): BookingRefusal[] {
  const refusals: BookingRefusal[] = [...clientRefusals(batch), ...periodRefusals(batch)];
  // DATEV's expression allows no hyphen here, although it allows one in a document number.
  const label = patternRefusal(batch.label, /^[\w./ ]+$/, 30);
  if (label) refusals.push({ code: label, field: 'label', row: null });
  if (batch.bookings.length === 0) refusals.push({ code: 'missing', field: 'bookings', row: null });
  if (batch.bookings.length > MAX_BOOKINGS)
    refusals.push({ code: 'too_many_rows', field: 'bookings', row: null });
  // Whole cents that JavaScript cannot count exactly would make a control total lie.
  if (totals.debitCents > Number.MAX_SAFE_INTEGER || totals.creditCents > Number.MAX_SAFE_INTEGER)
    refusals.push({ code: 'out_of_range', field: 'bookings', row: null });
  // The lines are read against the header, so a header that does not fit is reported alone.
  if (refusals.length > 0) return refusals;
  return batch.bookings.flatMap((booking, row) => bookingRefusals(booking, row, batch));
}

function bookingRow(booking: DatevBooking, reversalStyle: DatevBookingBatch['reversalStyle']): DatevRow {
  const cents = String(booking.amountCents).padStart(3, '0');
  const [, month = '', day = ''] = booking.documentDate.split('-');
  return {
    'Umsatz (ohne Soll/Haben-Kz)': `${cents.slice(0, -2)},${cents.slice(-2)}`,
    'Soll/Haben-Kennzeichen': booking.side === 'debit' ? 'S' : 'H',
    Konto: booking.account,
    'Gegenkonto (ohne BU-Schlüssel)': booking.contraAccount,
    'BU-Schlüssel': booking.taxKey ?? '',
    Belegdatum: `${day}${month}`,
    'Belegfeld 1': booking.documentNumber,
    Buchungstext: booking.text,
    // Left empty, DATEV would lock the whole batch on import.
    Festschreibung: '0',
    // DATEV's sample file marks the reversal and also turns the side; the caller turned it already.
    'Generalumkehr (GU)': booking.isReversal && reversalStyle === 'general_reversal' ? '1' : '0',
  };
}

/** The Buchungsstapel of a batch with the sums of its lines, or every value DATEV would not take. */
export function writeBookingBatch(
  batch: DatevBookingBatch,
): DatevFileResult<DatevBookingTotals, BookingField> {
  const totals = bookingTotals(batch.bookings);
  const refusals = batchRefusals(batch, totals);
  if (refusals.length > 0) return { success: false, error: 'datev_values_refused', refusals };
  const rows = batch.bookings.map((booking) => bookingRow(booking, batch.reversalStyle));
  return {
    success: true,
    fileName: 'EXTF_Buchungsstapel.csv',
    bytes: datevFileBytes(BOOKING_BATCH, batch, batch, rows),
    totals,
  };
}
