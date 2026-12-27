// check:changed scans lib/datev/fixtures/export-*/*.csv
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKR03_EXPORT, SKR04_EXPORT } from '@/lib/testing/fixtures/accounting-export';
import { accountingExportFiles } from './export-files';

describe('The files of an accounting batch', () => {
  test.each([
    ['SKR03 with a Generalumkehr', SKR03_EXPORT, 'export-skr03', 'DATEV_3_2026-01-01_2026-01-31.zip'],
    ['SKR04 with a reversed booking', SKR04_EXPORT, 'export-skr04', 'DATEV_12_2025-02-01_2025-02-28.zip'],
  ])('for %s are the expected files, byte for byte', (_name, batch, folder, fileName) => {
    const result = accountingExportFiles(batch);
    if (!result.success) throw new Error(JSON.stringify(result));
    expect(result.fileName).toBe(fileName);
    expect(Object.keys(result.files)).toEqual(['EXTF_Buchungsstapel.csv', 'EXTF_DebKred_Stamm.csv']);
    for (const [name, bytes] of Object.entries(result.files))
      expect(
        Buffer.from(bytes).equals(readFileSync(join(import.meta.dir, 'fixtures', folder, name))),
        name,
      ).toBe(true);
  });

  test.each(['customer_payment', 'supplier_invoice', 'supplier_payment'])(
    'are refused as a whole when the batch covers %s, even without an entry of it',
    (kind) => {
      expect(accountingExportFiles({ ...SKR03_EXPORT, covered_kinds: ['customer_invoice', kind] })).toEqual({
        success: false,
        error: 'accounting_export_kind_not_supported',
      });
    },
  );

  test.each(['bookings', 'debit_cents', 'credit_cents'] as const)(
    'are refused when the lines differ from the control total %s',
    (total) => {
      const stated = SKR03_EXPORT.totals.customer_invoice;
      const totals = { customer_invoice: { ...stated, [total]: stated[total] + 1 } };
      expect(accountingExportFiles({ ...SKR03_EXPORT, totals })).toEqual({
        success: false,
        error: 'accounting_export_totals_differ',
      });
    },
  );

  test('name the file and the place of a value that DATEV would not take, never the value', () => {
    const [first, ...others] = SKR03_EXPORT.items;
    const items = [{ ...first, document_number: 'RE 2026.1' }, ...others];
    expect(accountingExportFiles({ ...SKR03_EXPORT, items })).toMatchObject({
      error: 'datev_values_refused',
      file: 'bookings',
      refusals: [{ code: 'character_not_allowed', field: 'documentNumber', row: 0 }],
    });
    // An address without its country is not left out without a word.
    const [company, person] = SKR03_EXPORT.partners;
    const partners = [company, { ...person, country_code: null }];
    expect(accountingExportFiles({ ...SKR03_EXPORT, partners })).toMatchObject({
      error: 'datev_values_refused',
      file: 'accounts',
      refusals: [{ code: 'invalid_country_code', field: 'countryCode', row: 1 }],
    });
  });
});
