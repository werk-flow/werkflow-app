import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { recordOpenItemPayment } from './open-item-actions';

test('payments and refunds reject non-positive, fractional and unsafe cents before asking for access', async () => {
  const invalid = fc.oneof(
    fc.integer({ max: 0 }),
    fc.integer({ min: 0 }).map((n) => n + 0.5),
    fc.integer({ min: 1 }).map((n) => n + Number.MAX_SAFE_INTEGER),
  );
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('customer', 'supplier'),
      fc.constantFrom('payment' as const, 'refund' as const),
      invalid,
      async (side, kind, amountCents) => {
        const result = await recordOpenItemPayment({
          attemptKey: '40000000-0000-4000-8000-000000000001',
          invoiceId: '40000000-0000-4000-8000-000000000002',
          day: '2026-12-28',
          side,
          amountCents,
          ...(kind === 'payment' ? { kind, expectedOpenCents: 1 } : { kind, expectedCreditCents: 1 }),
        });
        expect(result).toEqual({ success: false, error: 'invalid_input' });
      },
    ),
  );
});
