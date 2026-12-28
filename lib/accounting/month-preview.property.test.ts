import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { parseMonthPreview } from './month-preview';

test('customer debit adds and credit subtracts, and a one-cent discrepancy fails the read', () => {
  const amount = fc.integer({ min: 1, max: 999_999_999_999 });
  fc.assert(
    fc.property(amount, amount, (debit, credit) => {
      const id = '98760000-0000-4000-8000-000000000001';
      const booking = {
        purpose: 'revenue',
        tax_category: 'S',
        tax_rate_basis_points: 1900,
        contra_account_number: '8400',
        tax_key: null,
        problems: [],
      };
      const sum_cents = debit - credit;
      const preview = {
        period_from: '2026-01-01',
        period_to: '2026-01-31',
        covered_kinds: ['customer_invoice'],
        changes: null,
        replaces_export_id: null,
        findings: [],
        fingerprint: 'ab'.repeat(32),
        document_count: 1,
        sum_cents,
        totals: {
          customer_invoice: {
            documents: 1,
            bookings: 2,
            debit_cents: debit,
            credit_cents: credit,
            open_change_cents: sum_cents,
          },
        },
        documents: [
          {
            kind: 'customer_invoice',
            source_id: id,
            invoice_id: id,
            is_reversal: false,
            document_date: '2026-01-05',
            document_number: 'RE-1',
            invoice_kind: 'schlussrechnung',
            sum_cents,
            partner: { client_id: id, supplier_id: null, name: 'Muster', account_number: '10088' },
            bookings: [
              { ...booking, side: 'debit', amount_cents: debit },
              { ...booking, purpose: 'deposit', side: 'credit', amount_cents: credit },
            ],
          },
        ],
      };
      expect(parseMonthPreview(preview).sum_cents).toBe(sum_cents);
      expect(() => parseMonthPreview({ ...preview, sum_cents: sum_cents + 1 })).toThrow(
        'accounting_preview_invalid',
      );
    }),
  );
});
