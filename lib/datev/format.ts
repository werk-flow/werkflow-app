/**
 * What both DATEV-format files share: the header line, the way a value is written, and the
 * refusal of a value that does not fit. Nothing here cuts, pads or replaces a value.
 *
 * Sources, all by DATEV and read on 2026-12-23. Pages under
 * https://developer.datev.de/de/file-formats/details/datev-format/
 *   getting-started                       lines, separators, quoting, decimal comma, CR/LF
 *   character-set                         ISO-8859-1 or code page 1252
 *   format-description                    99,999 bookings per file at most
 *   format-description/header             header version 700
 *   format-description/booking-batch      Buchungsstapel, category 21, version 13
 *   format-description/debitorskreditors  Debitoren/Kreditoren, category 16, version 5
 * and the two downloads they link under https://developer.datev.de/assets/
 *   Musterdaten_DATEV_Format_0_7f9322b9cc.zip            sample files
 *   Datev_Format_Pruefprogramm_2_2_3_0_76439824cb.zip    check program 2.2.3.0 with field definitions
 */
import { isValidIsoDate } from '@/lib/calendar/date-range';
import type { ActionFailure } from '@/lib/action-result';
import type { DatevColumn } from './columns';

const HEADER_VERSION = 700;
/** CR and LF, after the last line too. */
const LINE_END = [0x0d, 0x0a];

/** What the header of both files needs. The accountant names every value but `createdAt`. */
export type DatevClient = {
  chart: 'SKR03' | 'SKR04';
  adviserNumber: number;
  clientNumber: number;
  /** Digits of a G/L account. A customer's or supplier's account has one more. */
  accountLength: number;
  /** `YYYY-MM-DD`. DATEV reads the year of every document date from it. */
  fiscalYearStart: string;
  /** Wall-clock time `YYYY-MM-DDTHH:MM:SS.mmm` that the header names, never read from the clock. */
  createdAt: string;
};

/** The header values that can be refused; the type alone holds the chart. */
export type DatevClientField = Exclude<keyof DatevClient, 'chart'>;

export type DatevRefusalCode =
  /** A required value is empty. */
  | 'missing'
  | 'too_long'
  /** The field does not allow the character, or code page 1252 does not have it. */
  | 'character_not_allowed'
  /** No whole number, or a number outside the field's range. */
  | 'out_of_range'
  /** No real date or time in the expected form, or a year DATEV does not take. */
  | 'invalid_date'
  | 'outside_fiscal_year'
  | 'outside_period'
  /** The digits do not match the client's account length. */
  | 'wrong_account_length'
  | 'invalid_country_code'
  | 'invalid_vat_id'
  /** The account already stands in the file; DATEV would overwrite it with the second row. */
  | 'duplicate_account'
  | 'too_many_rows';

/** Where a value was refused. It never repeats the value, which can be personal data. */
export type DatevRefusal<Field extends string> = {
  code: DatevRefusalCode;
  field: Field;
  /** Index in the given list; null for a value of the whole file. */
  row: number | null;
};

/** The finished file, or every value that does not fit. */
export type DatevFileResult<Totals, Field extends string> =
  | { success: true; fileName: string; bytes: Uint8Array<ArrayBuffer>; totals: Totals }
  | (ActionFailure<'datev_values_refused'> & { refusals: DatevRefusal<Field>[] });

/**
 * The code points of code page 1252 from 0x80 to 0x9F; -1 marks the five bytes it leaves undefined.
 * As numbers, because the app's fonts must draw every character that stands in a text of the code.
 */
const CODE_PAGE_1252_FROM_0X80 = [
  0x20ac, -1, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, -1,
  0x017d, -1, -1, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, -1, 0x017e, 0x0178,
];

/**
 * The byte of a character, or null for a control character and for one code page 1252 lacks.
 * Written out because `TextEncoder` knows only UTF-8.
 */
function codePage1252Byte(character: string): number | null {
  const code = character.codePointAt(0) ?? 0;
  if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) return code;
  const index = CODE_PAGE_1252_FROM_0X80.indexOf(code);
  return index === -1 ? null : 0x80 + index;
}

/** One composed character per letter: `u` with a combining diaeresis is the same text as `ü`. */
const composed = (text: string): string => text.normalize('NFC');

/** Why a text does not fit a field of `maxLength` characters, or null. */
export function textRefusal(text: string, maxLength: number): DatevRefusalCode | null {
  const characters = [...composed(text)];
  if (characters.some((character) => codePage1252Byte(character) === null)) return 'character_not_allowed';
  return characters.length > maxLength ? 'too_long' : null;
}

export function isDatevDate(date: string): boolean {
  return date.startsWith('20') && isValidIsoDate(date);
}

/** Why the values of the header do not fit, by field. */
export function clientRefusals(client: DatevClient): DatevRefusal<DatevClientField>[] {
  const inRange = (value: number, from: number, to: number): boolean =>
    Number.isInteger(value) && value >= from && value <= to;
  const [day = '', time = ''] = client.createdAt.split('T');
  const refusals: DatevRefusal<DatevClientField>[] = [];
  const refuse = (field: DatevClientField, code: DatevRefusalCode): void => {
    refusals.push({ code, field, row: null });
  };
  if (!inRange(client.adviserNumber, 1001, 9_999_999)) refuse('adviserNumber', 'out_of_range');
  if (!inRange(client.clientNumber, 1, 99_999)) refuse('clientNumber', 'out_of_range');
  if (!inRange(client.accountLength, 4, 8)) refuse('accountLength', 'out_of_range');
  if (!isDatevDate(client.fiscalYearStart)) refuse('fiscalYearStart', 'invalid_date');
  if (!isDatevDate(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}$/.test(time))
    refuse('createdAt', 'invalid_date');
  return refusals;
}

/** `YYYY-MM-DD` as the header's `YYYYMMDD`. */
const compactDate = (date: string): string => date.replaceAll('-', '');

const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** The header fields that only a file of bookings fills. */
type BatchHeader = { periodFrom: string; periodTo: string; label: string };

/**
 * The 31 header fields. Origin, exporting person and initials stay empty: DATEV allows it, and it
 * describes no value for another program. Posting type 1 and purpose 0 are DATEV's defaults;
 * `Festschreibung` 0 leaves the bookings open, so the accountant can still correct or delete them.
 */
function headerLine(
  format: { category: number; name: string; version: number },
  client: DatevClient,
  batch: BatchHeader | null,
): string {
  return [
    quoted('EXTF'),
    HEADER_VERSION,
    format.category,
    quoted(format.name),
    format.version,
    client.createdAt.replaceAll(/\D/g, ''),
    '',
    quoted(''),
    quoted(''),
    quoted(''),
    client.adviserNumber,
    client.clientNumber,
    compactDate(client.fiscalYearStart),
    client.accountLength,
    batch ? compactDate(batch.periodFrom) : '',
    batch ? compactDate(batch.periodTo) : '',
    quoted(batch?.label ?? ''),
    quoted(''),
    batch ? 1 : '',
    batch ? 0 : '',
    batch ? 0 : '',
    quoted(batch ? 'EUR' : ''),
    '',
    quoted(''),
    '',
    '',
    quoted(client.chart.slice(3)),
    '',
    '',
    quoted(''),
    quoted(''),
  ].join(';');
}

/** The values of one data line by DATEV's heading; a heading left out is an empty field. */
export type DatevRow = Readonly<Record<string, string>>;

/** The bytes of a whole file. Every value was checked before; one that slips through throws. */
export function datevFileBytes(
  format: { category: number; name: string; version: number; columns: readonly DatevColumn[] },
  client: DatevClient,
  batch: BatchHeader | null,
  rows: readonly DatevRow[],
): Uint8Array<ArrayBuffer> {
  const lines = [
    headerLine(format, client, batch),
    format.columns.map((column) => column.heading).join(';'),
    ...rows.map((row) =>
      format.columns
        .map(({ heading, isText }) => (isText ? quoted(row[heading] ?? '') : (row[heading] ?? '')))
        .join(';'),
    ),
  ].map(composed);
  // Every character is one byte, so the size is known before a file of many bookings is written.
  const bytes = new Uint8Array(lines.reduce((size, line) => size + line.length + LINE_END.length, 0));
  let offset = 0;
  for (const line of lines) {
    for (const character of line) {
      const byte = codePage1252Byte(character);
      if (byte === null) throw new Error('datev_character_not_allowed');
      bytes[offset] = byte;
      offset += 1;
    }
    bytes.set(LINE_END, offset);
    offset += LINE_END.length;
  }
  return bytes;
}
