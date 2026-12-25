import type { Tables } from '@werkflow/database-types';

// The parts of two made-up batches of get_accounting_export that the files need. The generated row types
// hold the column names; supabase/tests/accounting_exports.sql proves the function. The totals are written by hand.
// The files they must give lie under lib/datev/fixtures/export-*: built by column number from DATEV's
// description, without the writer.

type Item = Pick<
  Tables<'accounting_export_items'>,
  | 'document_date'
  | 'document_number'
  | 'account_number'
  | 'contra_account_number'
  | 'tax_key'
  | 'side'
  | 'amount_cents'
  | 'is_reversal'
>;
type Partner = Omit<
  Tables<'accounting_export_partners'>,
  'id' | 'organization_id' | 'export_id' | 'holder_id'
>;
type AccountingExportDetail = Pick<
  Tables<'accounting_exports'>,
  'id' | 'number' | 'period_from' | 'period_to' | 'fiscal_year_start' | 'covered_kinds' | 'created_at'
> & {
  mapping: Pick<
    Tables<'accounting_mapping_versions'>,
    'chart' | 'adviser_number' | 'client_number' | 'account_length' | 'reversal_style'
  >;
  totals: { customer_invoice: { bookings: number; debit_cents: number; credit_cents: number } };
  items: Item[];
  partners: Partner[];
};

const booking = (
  document_date: string,
  document_number: string,
  account_number: string,
  contra_account_number: string,
  tax_key: string | null,
  side: 'debit' | 'credit',
  amount_cents: number,
  is_reversal = false,
): Item => ({
  document_date,
  document_number,
  account_number,
  contra_account_number,
  tax_key,
  side,
  amount_cents,
  is_reversal,
});

const NO_ADDRESS = {
  street: null,
  address_addition: null,
  postal_code: null,
  city: null,
  country_code: null,
};

/**
 * January in SKR03: an invoice, one with two VAT rates for a person, an Anzahlungsrechnung, the
 * Schlussrechnung that clears it, and a Storno of the first one as a Generalumkehr.
 */
export const SKR03_EXPORT: AccountingExportDetail = {
  id: '8f106800-0000-4000-8000-000000000001',
  number: 3,
  period_from: '2026-01-01',
  period_to: '2026-01-31',
  fiscal_year_start: '2026-01-01',
  covered_kinds: ['customer_invoice'],
  // PostgreSQL leaves out the last zero of 40 milliseconds.
  created_at: '2026-02-03T07:15:30.04+00:00',
  mapping: {
    chart: 'SKR03',
    adviser_number: 1_234_567,
    client_number: 42,
    account_length: 4,
    reversal_style: 'general_reversal',
  },
  totals: { customer_invoice: { bookings: 7, debit_cents: 279_062, credit_cents: 142_800 } },
  items: [
    booking('2026-01-05', 'RE-2026-0001', '10001', '8400', null, 'debit', 119_000),
    booking('2026-01-08', 'RE-2026-0002', '10002', '8300', null, 'debit', 5_361),
    booking('2026-01-08', 'RE-2026-0002', '10002', '8400', null, 'debit', 11_901),
    booking('2026-01-12', 'RE-2026-0003', '10001', '1718', null, 'debit', 23_800),
    booking('2026-01-28', 'RE-2026-0004', '10001', '1718', null, 'credit', 23_800),
    booking('2026-01-28', 'RE-2026-0004', '10001', '8400', null, 'debit', 119_000),
    booking('2026-01-31', 'RE-2026-0005', '10001', '8400', null, 'credit', 119_000, true),
  ],
  partners: [
    {
      account_number: '10001',
      holder_kind: 'company',
      name: 'Hausverwaltung Eiche',
      first_name: null,
      street: 'Hofweg 1',
      address_addition: 'Hinterhaus',
      postal_code: '10117',
      city: 'Berlin',
      country_code: 'DE',
      vat_id: 'DE123456789',
    },
    {
      account_number: '10002',
      holder_kind: 'person',
      name: 'Mustermann',
      first_name: 'Erika',
      street: 'Beispielstraße 2',
      address_addition: '',
      postal_code: '01234',
      city: 'Örtlingen',
      country_code: 'DE',
      vat_id: null,
    },
  ],
};

/** February in SKR04 with a fiscal year from July, six digits, a tax key and a Storno as a plain booking. */
export const SKR04_EXPORT: AccountingExportDetail = {
  ...SKR03_EXPORT,
  number: 12,
  period_from: '2025-02-01',
  period_to: '2025-02-28',
  fiscal_year_start: '2024-07-01',
  // In Berlin it is the next day already.
  created_at: '2025-08-01T22:30:00+00:00',
  mapping: {
    chart: 'SKR04',
    adviser_number: 1001,
    client_number: 99_999,
    account_length: 6,
    reversal_style: 'reversed_booking',
  },
  totals: { customer_invoice: { bookings: 3, debit_cents: 1_000_000_000_004, credit_cents: 5 } },
  items: [
    booking('2025-02-01', 'R/1', '1000001', '440000', '3', 'debit', 5),
    booking('2025-02-28', 'R/2', '1000002', '4300', null, 'debit', 999_999_999_999),
    booking('2025-02-28', 'R/3', '1000001', '440000', '3', 'credit', 5, true),
  ],
  partners: [
    {
      account_number: '1000001',
      holder_kind: 'company',
      name: 'Müller & Söhne "Bad" GmbH',
      first_name: null,
      street: 'Musterplatz 3',
      address_addition: '',
      postal_code: '1010',
      city: 'Wien',
      country_code: 'AT',
      vat_id: null,
    },
    {
      ...NO_ADDRESS,
      account_number: '1000002',
      holder_kind: 'company',
      name: 'Beispiel AG',
      first_name: null,
      vat_id: 'EL999999999',
    },
  ],
};
