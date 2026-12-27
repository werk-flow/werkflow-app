import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { SKR03_EXPORT } from '@/lib/testing/fixtures/accounting-export';
import { accountingExportFiles } from './export-files';

// Property tests (docs/technical/testing.md, "Property tests"). The rule: the sums that stand in the
// file are the batch's control totals, and a batch whose totals differ gives no file.

const [ITEM] = SKR03_EXPORT.items;
const itemArbitrary = fc.record({
  amount_cents: fc.oneof(fc.integer({ min: 1, max: 500_000 }), fc.integer({ min: 1, max: 999_999_999_999 })),
  side: fc.constantFrom('debit', 'credit'),
  account_number: fc.constantFrom('10001', '10002'),
  is_reversal: fc.boolean(),
});
const itemsArbitrary = fc.array(itemArbitrary, { minLength: 1, maxLength: 20 });

type Item = { side: string; amount_cents: number };
const sum = (items: readonly Item[], side: string): number =>
  items.reduce((cents, item) => cents + (item.side === side ? item.amount_cents : 0), 0);
const batchOf = (items: readonly Item[], debitError = 0) => ({
  ...SKR03_EXPORT,
  items: items.map((item) => ({ ...ITEM, ...item })),
  totals: {
    customer_invoice: {
      bookings: items.length,
      debit_cents: sum(items, 'debit') + debitError,
      credit_cents: sum(items, 'credit'),
    },
  },
});

/** Amount and side of every booking, read from the bytes without the writer. */
function bookedItems(bytes: Uint8Array | undefined): Item[] {
  const text = new TextDecoder('windows-1252').decode(bytes);
  return Array.from(text.matchAll(/^(\d+),(\d\d);"([SH])"/gm), ([, euros = '', cents = '', side]) => ({
    side: side === 'S' ? 'debit' : 'credit',
    amount_cents: Number(euros + cents),
  }));
}

describe('The files of an accounting batch', () => {
  test('hold every booking once and sum to the control totals on both sides', () => {
    fc.assert(
      fc.property(itemsArbitrary, (items) => {
        const batch = batchOf(items);
        const result = accountingExportFiles(batch);
        const booked = bookedItems(result.success ? result.files['EXTF_Buchungsstapel.csv'] : undefined);
        expect({
          bookings: booked.length,
          debit_cents: sum(booked, 'debit'),
          credit_cents: sum(booked, 'credit'),
        }).toEqual(batch.totals.customer_invoice);
      }),
    );
  });

  test('are not written when the control totals are off by any amount', () => {
    fc.assert(
      fc.property(itemsArbitrary, fc.integer({ min: 1, max: 1_000_000 }), (items, error) => {
        expect(accountingExportFiles(batchOf(items, error))).toEqual({
          success: false,
          error: 'accounting_export_totals_differ',
        });
      }),
    );
  });
});
