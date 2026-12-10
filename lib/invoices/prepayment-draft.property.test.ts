import { expect, test } from 'bun:test';
import fc from 'fast-check';
import type { AcceptedScopeSection } from '@/lib/offers/accepted-scope';
import { taxRateBasisPoints } from '@/lib/invoicing/calculate';
import { draftAmounts } from './amounts';
import { prepaymentDraftLines } from './prepayment-draft';
import { INVOICE_TAX_RATES } from './types';

test('each deposit VAT rate reaches the exact share and adds less than one cent', () => {
  fc.assert(
    fc.property(
      fc.tuple(
        fc.integer({ min: 1_000_000_000, max: 1_000_000_000_000 }),
        fc.integer({ min: -900_000_000, max: 2_000_000_000 }),
        fc.integer({ min: -99_999_999, max: 500_000_000 }),
      ),
      fc.integer({ min: 1, max: 10_000 }),
      (nets, share) => {
        const netCents = nets.reduce((sum, net) => sum + net, 0);
        const scope: AcceptedScopeSection[] = [
          {
            number: '1',
            title: 'Arbeiten',
            netCents,
            positions: [
              {
                kind: 'adjustment',
                number: '1.1',
                name: 'Zuschlag',
                description: '',
                adjustment: { direction: 'zuschlag' },
                amountCents: netCents,
                taxSplit: INVOICE_TAX_RATES.map((rate, index) => ({
                  taxRateBasisPoints: rate,
                  amountCents: nets[index] ?? 0,
                })),
              },
            ],
          },
        ];
        const lines = prepaymentDraftLines([{ offerNumber: 'ANG-2037-012', scope, changes: [] }], share);
        if (!lines) throw new Error('Deposit lines did not fit in the draft.');
        const amounts = draftAmounts(lines);
        for (const [index, rate] of INVOICE_TAX_RATES.entries()) {
          const rounded =
            amounts.taxSubtotals.find((row) => taxRateBasisPoints(row.tax) === rate)?.basisCents ?? 0;
          const excess = BigInt(rounded) * BigInt(10_000) - BigInt(nets[index] ?? 0) * BigInt(share);
          expect(excess).toBeGreaterThanOrEqual(BigInt(0));
          expect(excess).toBeLessThan(BigInt(10_000));
        }
      },
    ),
  );
});
