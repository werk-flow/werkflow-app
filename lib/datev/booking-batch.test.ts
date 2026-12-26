// check:changed scans lib/datev/fixtures/buchungsstapel-*.csv
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeBookingBatch, type DatevBooking, type DatevBookingBatch } from './booking-batch';

// The expected files are built by column number from DATEV's description and the headings of its
// sample files (sources in format.ts), without this writer.
const expectedFile = (name: string): Buffer => readFileSync(join(import.meta.dir, 'fixtures', name));

const INVOICE: DatevBooking = {
  amountCents: 119_000,
  side: 'debit',
  account: '10001',
  contraAccount: '8400',
  taxKey: null,
  documentDate: '2026-01-05',
  documentNumber: 'RE-2026/0001',
  text: 'Heizungswartung Musterstraße 1',
  isReversal: false,
};
const STORNO: DatevBooking = {
  ...INVOICE,
  side: 'credit',
  documentDate: '2026-01-31',
  documentNumber: 'ST-2026/0001',
  text: 'Storno zu RE-2026/0001',
  isReversal: true,
};
const SECOND_INVOICE = {
  ...INVOICE,
  account: '10002',
  documentDate: '2026-01-09',
  documentNumber: 'RE-2026/0002',
};

const SKR03_BATCH: DatevBookingBatch = {
  chart: 'SKR03',
  adviserNumber: 1_234_567,
  clientNumber: 42,
  accountLength: 4,
  fiscalYearStart: '2026-01-01',
  createdAt: '2026-02-03T08:15:30.042',
  periodFrom: '2026-01-01',
  periodTo: '2026-01-31',
  label: 'Rechnungsausgang 01/2026',
  reversalStyle: 'general_reversal',
  bookings: [
    INVOICE,
    { ...SECOND_INVOICE, amountCents: 10_700, contraAccount: '8300', text: 'Mustermann, "Bad oben"; 7 %' },
    { ...SECOND_INVOICE, amountCents: 5, contraAccount: '8200', taxKey: '40', text: 'Rundung – 0,05 €' },
    STORNO,
  ],
};

const SKR04_INVOICE = { ...INVOICE, account: '1000001', contraAccount: '440000', documentDate: '2025-02-01' };
const SKR04_BATCH: DatevBookingBatch = {
  chart: 'SKR04',
  adviserNumber: 1001,
  clientNumber: 99_999,
  accountLength: 6,
  fiscalYearStart: '2024-07-01',
  createdAt: '2025-08-01T00:00:00.000',
  periodFrom: '2025-02-01',
  periodTo: '2025-02-28',
  label: 'Februar 2025',
  reversalStyle: 'reversed_booking',
  bookings: [
    { ...SKR04_INVOICE, amountCents: 999_999_999_999, documentNumber: '4711', text: 'Großauftrag' },
    {
      ...SKR04_INVOICE,
      amountCents: 25_000,
      contraAccount: '4400',
      taxKey: '0009',
      documentDate: '2025-02-28',
      documentNumber: 'A$&%*+-/_z',
      text: '',
    },
    {
      ...SKR04_INVOICE,
      amountCents: 11_900,
      side: 'credit',
      documentDate: '2025-02-28',
      documentNumber: 'S-1',
      text: 'Storno',
      isReversal: true,
    },
  ],
};

function writtenFile(batch: DatevBookingBatch) {
  const result = writeBookingBatch(batch);
  if (!result.success) throw new Error(JSON.stringify(result.refusals));
  return result;
}

type Refusal = { code: string; field: string; row: number | null };
const refusalsOf = (batch: DatevBookingBatch): Refusal[] => {
  const result = writeBookingBatch(batch);
  return result.success ? [] : result.refusals;
};

describe('A Buchungsstapel', () => {
  test('for SKR03 with a Generalumkehr is the expected file, byte for byte', () => {
    const file = writtenFile(SKR03_BATCH);
    expect(Buffer.from(file.bytes).equals(expectedFile('buchungsstapel-skr03.csv'))).toBe(true);
    expect(file.fileName).toBe('EXTF_Buchungsstapel.csv');
    expect(file.totals).toEqual({ bookings: 4, debitCents: 129_705, creditCents: 119_000 });
  });

  test('for SKR04 with a reversed booking and a fiscal year from July is the expected file, byte for byte', () => {
    const file = writtenFile(SKR04_BATCH);
    expect(Buffer.from(file.bytes).equals(expectedFile('buchungsstapel-skr04.csv'))).toBe(true);
    expect(file.totals).toEqual({ bookings: 3, debitCents: 1_000_000_024_999, creditCents: 11_900 });
  });

  test('takes a letter with a separate accent as the same letter', () => {
    const decomposed = { ...INVOICE, text: 'Büro'.normalize('NFD') };
    expect(writtenFile({ ...SKR03_BATCH, bookings: [decomposed] }).bytes).toEqual(
      writtenFile({ ...SKR03_BATCH, bookings: [{ ...INVOICE, text: 'Büro' }] }).bytes,
    );
  });
});

describe('A Buchungsstapel refuses', () => {
  const batchCases: [string, Partial<DatevBookingBatch>, string, string][] = [
    ['an adviser number below 1001', { adviserNumber: 1000 }, 'adviserNumber', 'out_of_range'],
    ['an adviser number of eight digits', { adviserNumber: 10_000_000 }, 'adviserNumber', 'out_of_range'],
    ['client number 0', { clientNumber: 0 }, 'clientNumber', 'out_of_range'],
    ['a client number of six digits', { clientNumber: 100_000 }, 'clientNumber', 'out_of_range'],
    ['a client number that is not whole', { clientNumber: 1.5 }, 'clientNumber', 'out_of_range'],
    ['an account length of three', { accountLength: 3 }, 'accountLength', 'out_of_range'],
    ['an account length of nine', { accountLength: 9 }, 'accountLength', 'out_of_range'],
    [
      'a fiscal year start that is no date',
      { fiscalYearStart: '2026-02-30' },
      'fiscalYearStart',
      'invalid_date',
    ],
    [
      'a fiscal year of another century',
      { fiscalYearStart: '1999-01-01' },
      'fiscalYearStart',
      'invalid_date',
    ],
    ['a creation time without seconds', { createdAt: '2026-02-03T08:15' }, 'createdAt', 'invalid_date'],
    ['a creation time with a zone', { createdAt: '2026-02-03T08:15:30.042Z' }, 'createdAt', 'invalid_date'],
    [
      'a creation time with more after it',
      { createdAt: '2026-02-03T08:15:30.042T9' },
      'createdAt',
      'invalid_date',
    ],
    ['a creation time at hour 24', { createdAt: '2026-02-03T24:00:00.000' }, 'createdAt', 'invalid_date'],
    ['a period start that is no date', { periodFrom: '01.01.2026' }, 'periodFrom', 'invalid_date'],
    ['a period that ends before it starts', { periodTo: '2025-12-31' }, 'periodTo', 'invalid_date'],
    [
      'a period from before the fiscal year',
      { periodFrom: '2025-12-31' },
      'periodFrom',
      'outside_fiscal_year',
    ],
    ['a period into the next fiscal year', { periodTo: '2027-01-01' }, 'periodTo', 'outside_fiscal_year'],
    ['an empty label', { label: '' }, 'label', 'missing'],
    ['a label of 31 characters', { label: 'a'.repeat(31) }, 'label', 'too_long'],
    ['a label with an umlaut', { label: 'März 2026' }, 'label', 'character_not_allowed'],
    ['a label with a hyphen', { label: 'RE-2026' }, 'label', 'character_not_allowed'],
    ['a batch without bookings', { bookings: [] }, 'bookings', 'missing'],
    [
      'a batch of 100,000 bookings',
      { bookings: Array.from({ length: 100_000 }, () => INVOICE) },
      'bookings',
      'too_many_rows',
    ],
    [
      'a sum that whole cents cannot hold exactly',
      { bookings: Array.from({ length: 9_008 }, () => ({ ...INVOICE, amountCents: 999_999_999_999 })) },
      'bookings',
      'out_of_range',
    ],
  ];
  test.each(batchCases)('%s', (_name, change, field, code) => {
    expect(refusalsOf({ ...SKR03_BATCH, ...change })).toEqual([{ code, field, row: null }]);
  });

  const bookingCases: [string, Partial<DatevBooking>, string, string][] = [
    ['an amount of zero', { amountCents: 0 }, 'amountCents', 'out_of_range'],
    ['a negative amount', { amountCents: -1 }, 'amountCents', 'out_of_range'],
    ['a part of a cent', { amountCents: 0.5 }, 'amountCents', 'out_of_range'],
    ['an amount that is no number', { amountCents: Number.NaN }, 'amountCents', 'out_of_range'],
    ['an amount of eleven digits', { amountCents: 1_000_000_000_000 }, 'amountCents', 'out_of_range'],
    ['a missing account', { account: '' }, 'account', 'missing'],
    ['an account with a letter', { account: '1000A' }, 'account', 'character_not_allowed'],
    ['an account of zeros', { account: '0000' }, 'account', 'out_of_range'],
    ['an account two digits too long', { account: '100001' }, 'account', 'wrong_account_length'],
    ['a padded G/L account', { contraAccount: '08400' }, 'contraAccount', 'wrong_account_length'],
    ['a missing contra account', { contraAccount: '' }, 'contraAccount', 'missing'],
    ['an empty tax key', { taxKey: '' }, 'taxKey', 'missing'],
    ['a tax key with a letter', { taxKey: 'U19' }, 'taxKey', 'character_not_allowed'],
    ['a tax key of five digits', { taxKey: '00009' }, 'taxKey', 'too_long'],
    ['a document date that is no date', { documentDate: '2026-01-32' }, 'documentDate', 'invalid_date'],
    ['a document date before the period', { documentDate: '2025-12-31' }, 'documentDate', 'outside_period'],
    ['a document date after the period', { documentDate: '2026-02-01' }, 'documentDate', 'outside_period'],
    ['a missing document number', { documentNumber: '' }, 'documentNumber', 'missing'],
    ['a document number of 37 characters', { documentNumber: '1'.repeat(37) }, 'documentNumber', 'too_long'],
    ['a text of 61 characters', { text: 'ä'.repeat(61) }, 'text', 'too_long'],
    ['a text with a line break', { text: 'Bad\noben' }, 'text', 'character_not_allowed'],
    ['a text with a letter code page 1252 lacks', { text: 'Łódź' }, 'text', 'character_not_allowed'],
    ['a text with an emoji', { text: 'Bad 🛁' }, 'text', 'character_not_allowed'],
    ['a text with half a character', { text: 'Bad \ud83d' }, 'text', 'character_not_allowed'],
  ];
  test.each(bookingCases)('%s', (_name, change, field, code) => {
    const bookings = [INVOICE, { ...INVOICE, ...change }];
    expect(refusalsOf({ ...SKR03_BATCH, bookings })).toEqual([{ code, field, row: 1 }]);
  });

  test.each([' ', '.', ',', ';', ':', 'Ä', 'ß', '#', '(', '"'])('%p in a document number', (character) => {
    const booking = { ...INVOICE, documentNumber: `RE${character}1` };
    expect(refusalsOf({ ...SKR03_BATCH, bookings: [booking] })).toEqual([
      { code: 'character_not_allowed', field: 'documentNumber', row: 0 },
    ]);
  });

  test('every line that does not fit in one answer, a header that does not fit alone', () => {
    const bookings = [
      { ...INVOICE, amountCents: 0, text: 'a'.repeat(61) },
      INVOICE,
      { ...INVOICE, documentNumber: 'RE 1' },
    ];
    expect(refusalsOf({ ...SKR03_BATCH, bookings })).toEqual([
      { code: 'out_of_range', field: 'amountCents', row: 0 },
      { code: 'too_long', field: 'text', row: 0 },
      { code: 'character_not_allowed', field: 'documentNumber', row: 2 },
    ]);
    expect(refusalsOf({ ...SKR03_BATCH, clientNumber: 0, label: '', bookings })).toEqual([
      { code: 'out_of_range', field: 'clientNumber', row: null },
      { code: 'missing', field: 'label', row: null },
    ]);
  });
});
