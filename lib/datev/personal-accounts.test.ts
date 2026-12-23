// check:changed scans lib/datev/fixtures/debitoren-kreditoren-*.csv
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  writePersonalAccounts,
  type DatevPersonalAccount,
  type DatevPersonalAccounts,
} from './personal-accounts';

// The expected files are built by column number from DATEV's description and the headings of its
// sample files (sources in format.ts), without this writer.
const expectedFile = (name: string): Buffer => readFileSync(join(import.meta.dir, 'fixtures', name));

const ADDRESS = {
  street: 'Musterstraße 1',
  addition: 'Hinterhaus; 2. OG',
  postalCode: '12345',
  city: 'Musterstadt',
  countryCode: 'DE',
};
const COMPANY: DatevPersonalAccount = {
  account: '10001',
  holder: { kind: 'company', name: 'Beispiel & Söhne "Haustechnik" GmbH' },
  address: ADDRESS,
  vatId: 'DE123456789',
};
const PERSON: DatevPersonalAccount = {
  account: '10002',
  holder: { kind: 'person', lastName: 'Mustermann', firstName: 'Erika' },
  address: { ...ADDRESS, street: 'Beispielweg 7a', addition: '', postalCode: '01234', city: 'Örtlingen' },
  vatId: null,
};
const SKR03_FILE: DatevPersonalAccounts = {
  chart: 'SKR03',
  adviserNumber: 1_234_567,
  clientNumber: 42,
  accountLength: 4,
  fiscalYearStart: '2026-01-01',
  createdAt: '2026-02-03T08:15:30.042',
  accounts: [
    COMPANY,
    PERSON,
    {
      account: '70001',
      holder: { kind: 'company', name: 'Muster-Großhandel AG' },
      address: null,
      vatId: null,
    },
  ],
};
const SKR04_FILE: DatevPersonalAccounts = {
  chart: 'SKR04',
  adviserNumber: 1001,
  clientNumber: 99_999,
  accountLength: 6,
  fiscalYearStart: '2024-07-01',
  createdAt: '2025-08-01T00:00:00.000',
  accounts: [
    {
      account: '1000001',
      holder: { kind: 'company', name: 'Probebau Œuvre GmbH' },
      address: { street: 'Musterplatz 3', addition: '', postalCode: '1010', city: 'Wien', countryCode: 'AT' },
      vatId: 'EL999999999',
    },
  ],
};

describe('A Debitoren/Kreditoren file', () => {
  test.each([
    ['SKR03', SKR03_FILE, 'debitoren-kreditoren-skr03.csv', 3],
    ['SKR04', SKR04_FILE, 'debitoren-kreditoren-skr04.csv', 1],
  ] as const)('for %s is the expected file, byte for byte', (_chart, input, fixture, accounts) => {
    const result = writePersonalAccounts(input);
    if (!result.success) throw new Error(JSON.stringify(result.refusals));
    expect(Buffer.from(result.bytes).equals(expectedFile(fixture))).toBe(true);
    expect(result.fileName).toBe('EXTF_DebKred_Stamm.csv');
    expect(result.totals).toEqual({ accounts });
  });
});

type Refusal = { code: string; field: string; row: number | null };
const refusalsOf = (file: DatevPersonalAccounts): Refusal[] => {
  const result = writePersonalAccounts(file);
  return result.success ? [] : result.refusals;
};

describe('A Debitoren/Kreditoren file refuses', () => {
  const withAddress = (change: Partial<typeof ADDRESS>) => ({ address: { ...ADDRESS, ...change } });
  const company = (name: string) => ({ holder: { kind: 'company' as const, name } });
  const person = (lastName: string, firstName: string) => ({
    holder: { kind: 'person' as const, lastName, firstName },
  });
  const cases: [string, Partial<DatevPersonalAccount>, string, string][] = [
    ['a missing account', { account: '' }, 'account', 'missing'],
    ['an account with a letter', { account: 'D0001' }, 'account', 'character_not_allowed'],
    ['a G/L account', { account: '8400' }, 'account', 'wrong_account_length'],
    ['an account one digit too long', { account: '100001' }, 'account', 'wrong_account_length'],
    ['an account that starts with zero', { account: '01000' }, 'account', 'wrong_account_length'],
    ['a company without a name', company(' '), 'name', 'missing'],
    ['a company name of 51 characters', company('ü'.repeat(51)), 'name', 'too_long'],
    ['a person without a last name', person('', 'Erika'), 'lastName', 'missing'],
    ['a last name of 31 characters', person('a'.repeat(31), ''), 'lastName', 'too_long'],
    ['a first name of 31 characters', person('Muster', 'a'.repeat(31)), 'firstName', 'too_long'],
    ['a street of 37 characters', withAddress({ street: 'a'.repeat(37) }), 'street', 'too_long'],
    ['an addition of 37 characters', withAddress({ addition: 'a'.repeat(37) }), 'addition', 'too_long'],
    [
      'a postal code with letters',
      withAddress({ postalCode: '1012 AB' }),
      'postalCode',
      'character_not_allowed',
    ],
    ['a postal code of eleven digits', withAddress({ postalCode: '1'.repeat(11) }), 'postalCode', 'too_long'],
    ['a city of 31 characters', withAddress({ city: 'a'.repeat(31) }), 'city', 'too_long'],
    ['a city code page 1252 lacks', withAddress({ city: 'Łódź' }), 'city', 'character_not_allowed'],
    ['a country name', withAddress({ countryCode: 'Deutschland' }), 'countryCode', 'invalid_country_code'],
    ['a VAT id without a country', { vatId: '123456789' }, 'vatId', 'invalid_vat_id'],
    ['a VAT id with spaces', { vatId: 'DE 123 456 789' }, 'vatId', 'invalid_vat_id'],
    [
      'a VAT id of 14 characters after the country',
      { vatId: `DE${'1'.repeat(14)}` },
      'vatId',
      'invalid_vat_id',
    ],
    ['a Greek VAT id under GR', { vatId: 'GR999999999' }, 'vatId', 'invalid_vat_id'],
    ['an account that stands twice', { account: PERSON.account }, 'account', 'duplicate_account'],
  ];
  test.each(cases)('%s', (_name, change, field, code) => {
    const accounts = [PERSON, { ...COMPANY, ...change }];
    expect(refusalsOf({ ...SKR03_FILE, accounts })).toEqual([{ code, field, row: 1 }]);
  });

  test('a file without accounts and a header value out of range', () => {
    expect(refusalsOf({ ...SKR03_FILE, clientNumber: 0, accounts: [] })).toEqual([
      { code: 'out_of_range', field: 'clientNumber', row: null },
      { code: 'missing', field: 'accounts', row: null },
    ]);
  });
});
