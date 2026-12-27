import { describe, expect, test } from 'bun:test';
import { addLocalDays } from '@werkflow/domain/berlin';
import fc from 'fast-check';
import { writeBookingBatch, type DatevBooking, type DatevBookingBatch } from './booking-batch';

// Property tests (docs/technical/testing.md, "Property tests"). The rules: the sums of a file equal
// its control totals, and a value stands in the file whole or is refused. A reader of its own takes
// the file apart again; it shares no code with the writer.

const accountArbitrary = fc.oneof(
  fc.integer({ min: 1, max: 9_999 }).map(String),
  fc.integer({ min: 10_000, max: 99_999 }).map(String),
);
const bookingArbitrary: fc.Arbitrary<DatevBooking> = fc.record({
  amountCents: fc.oneof(fc.integer({ min: 1, max: 500_000 }), fc.integer({ min: 1, max: 999_999_999_999 })),
  side: fc.constantFrom('debit', 'credit'),
  account: accountArbitrary,
  contraAccount: accountArbitrary,
  taxKey: fc.option(fc.stringMatching(/^\d{1,4}$/)),
  documentDate: fc.integer({ min: 0, max: 364 }).map((days) => addLocalDays('2025-07-01', days)),
  documentNumber: fc.stringMatching(/^[A-Za-z0-9_$&%*+/-]{1,36}$/),
  text: fc.stringMatching(/^[ -~äöüÄÖÜß€–„“é]{0,60}$/),
  isReversal: fc.boolean(),
});
const batchOf = (bookings: readonly DatevBooking[]): DatevBookingBatch => ({
  chart: 'SKR03',
  adviserNumber: 1001,
  clientNumber: 1,
  accountLength: 4,
  fiscalYearStart: '2025-07-01',
  createdAt: '2026-07-01T12:00:00.000',
  periodFrom: '2025-07-01',
  periodTo: '2026-06-30',
  label: 'Probe',
  reversalStyle: 'general_reversal',
  bookings,
});
const batchArbitrary = fc.array(bookingArbitrary, { minLength: 1, maxLength: 20 }).map(batchOf);

/** The fields of every data line, read with DATEV's separators, quotation marks and line ends. */
function readLines(bytes: Uint8Array): string[][] {
  const lines = new TextDecoder('windows-1252').decode(bytes).split('\r\n');
  expect(lines.pop()).toBe('');
  return lines
    .slice(2)
    .map((line) =>
      Array.from(line.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;"]*))/g), ([, text, bare]) =>
        text === undefined ? (bare ?? '') : text.replaceAll('""', '"'),
      ),
    );
}

function writtenFile(batch: DatevBookingBatch) {
  const result = writeBookingBatch(batch);
  if (!result.success) throw new Error(JSON.stringify(result.refusals));
  return result;
}

const centsOf = (amount: string | undefined): number => Number((amount ?? '').replace(',', ''));

describe('A Buchungsstapel', () => {
  test('sums to its control totals and to the bookings it was given, on both sides', () => {
    fc.assert(
      fc.property(batchArbitrary, (batch) => {
        const { bytes, totals } = writtenFile(batch);
        const lines = readLines(bytes);
        const written = (side: string): number =>
          lines.filter((line) => line[1] === side).reduce((sum, line) => sum + centsOf(line[0]), 0);
        const given = (side: DatevBooking['side']): number =>
          batch.bookings
            .filter((booking) => booking.side === side)
            .reduce((sum, b) => sum + b.amountCents, 0);
        expect(totals).toEqual({
          bookings: lines.length,
          debitCents: written('S'),
          creditCents: written('H'),
        });
        expect(totals).toEqual({
          bookings: batch.bookings.length,
          debitCents: given('debit'),
          creditCents: given('credit'),
        });
      }),
    );
  });

  test('carries every value whole, in 125 fields, one line per booking in the given order', () => {
    fc.assert(
      fc.property(batchArbitrary, (batch) => {
        const lines = readLines(writtenFile(batch).bytes);
        expect(lines.map((line) => line.length)).toEqual(batch.bookings.map(() => 125));
        expect(lines.map((line) => [6, 7, 8, 9, 10, 13, 113, 117].map((index) => line[index]))).toEqual(
          batch.bookings.map((booking) => [
            booking.account,
            booking.contraAccount,
            booking.taxKey ?? '',
            booking.documentDate.slice(8) + booking.documentDate.slice(5, 7),
            booking.documentNumber,
            booking.text,
            '0',
            booking.isReversal ? '1' : '0',
          ]),
        );
      }),
    );
  });

  test('is the same bytes for the same values, and the style of a Storno changes no sum', () => {
    fc.assert(
      fc.property(batchArbitrary, (batch) => {
        const file = writtenFile(batch);
        expect(writtenFile(structuredClone(batch))).toEqual(file);
        const reversed = writtenFile({ ...batch, reversalStyle: 'reversed_booking' });
        expect(reversed.totals).toEqual(file.totals);
        expect(readLines(reversed.bytes).every((line) => line[117] === '0')).toBe(true);
      }),
    );
  });

  test('takes any text whole or refuses it, never cut or replaced', () => {
    fc.assert(
      fc.property(bookingArbitrary, fc.string({ unit: 'binary', maxLength: 70 }), (booking, text) => {
        const result = writeBookingBatch(batchOf([{ ...booking, text }]));
        if (result.success) expect(readLines(result.bytes)[0]?.[13]).toBe(text.normalize('NFC'));
        else expect(result.refusals.map(({ field }) => field)).toEqual(['text']);
      }),
    );
  });

  test('takes a document number exactly when each character is one DATEV names', () => {
    const allowed = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_$&%*+-/');
    fc.assert(
      fc.property(bookingArbitrary, fc.string({ maxLength: 40 }), (booking, documentNumber) => {
        const fits =
          documentNumber.length > 0 &&
          documentNumber.length <= 36 &&
          [...documentNumber].every((character) => allowed.has(character));
        const result = writeBookingBatch(batchOf([{ ...booking, documentNumber }]));
        expect(result.success).toBe(fits);
        if (result.success) expect(readLines(result.bytes)[0]?.[10]).toBe(documentNumber);
      }),
    );
  });
});
