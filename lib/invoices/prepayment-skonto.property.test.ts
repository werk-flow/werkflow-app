import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { prepaidShareBasisPoints, prepaymentSkontoOf, skontoBasisPointsOf } from './prepayment-skonto';
import type { InvoiceDeductionEntry } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of the tier a Schlussrechnung's
// Anzahlungsrechnungen reach (docs/features/commercial-and-finance.md, "Schlussrechnung"): the
// highest tier at or below the share prepaid, compared exactly, counting Anzahlungen only.

const tiersArbitrary = fc
  .uniqueArray(fc.integer({ min: 1, max: 10_000 }), { maxLength: 5 })
  .chain((shares) =>
    fc.tuple(
      fc.constant([...shares].sort((a, b) => a - b)),
      fc.array(fc.integer({ min: 1, max: 10_000 }), { minLength: shares.length, maxLength: shares.length }),
    ),
  )
  .map(([shares, skontos]) =>
    shares.map((share, index) => ({
      prepaymentShareBasisPoints: share,
      skontoBasisPoints: skontos[index] ?? 1,
    })),
  );

const entry = (kind: InvoiceDeductionEntry['kind'], netCents: number): InvoiceDeductionEntry => ({
  invoiceId: '98200000-0000-4000-8000-000000000002',
  invoiceNumber: 'RE-2037-001',
  issueDate: '2037-11-01',
  kind,
  taxRateBasisPoints: 1900,
  netCents,
  taxCents: 0,
});

const amounts = fc.integer({ min: -1_000_000_000, max: 1_000_000_000_000 });

describe('A Skonto für Anzahlung', () => {
  test('reaches the highest tier at or below the share its Anzahlungen prepaid, never one above it', () => {
    fc.assert(
      fc.property(tiersArbitrary, amounts, amounts, amounts, (tiers, prepaid, partial, work) => {
        const skonto = prepaymentSkontoOf({
          tiers,
          conflict: false,
          removed: false,
          deductions: [entry('anzahlungsrechnung', prepaid), entry('abschlagsrechnung', partial)],
          workNetCents: work,
        });
        // An Abschlag is no prepayment.
        expect(skonto.prepaidNetCents).toBe(prepaid);
        const share = prepaidShareBasisPoints(skonto);
        const reachable = tiers.filter((tier) => share > 0 && tier.prepaymentShareBasisPoints <= share);
        expect(skonto.reached).toEqual(reachable.at(-1) ?? null);
        // The share shown is rounded down, so it never shows a tier the exact share misses.
        if (work > 0 && prepaid > 0) {
          const exact = (BigInt(prepaid) * BigInt(10_000)) / BigInt(work);
          expect(BigInt(share)).toBe(exact);
        } else {
          expect(skonto.reached).toBeNull();
        }
        expect(skontoBasisPointsOf(skonto)).toBe(skonto.reached?.skontoBasisPoints ?? null);
      }),
    );
  });

  test('takes nothing off when the orders disagree or the office removed it', () => {
    fc.assert(
      fc.property(tiersArbitrary, amounts, amounts, fc.boolean(), (tiers, prepaid, work, conflict) => {
        const input = { tiers, deductions: [entry('anzahlungsrechnung', prepaid)], workNetCents: work };
        const removed = prepaymentSkontoOf({ ...input, conflict: false, removed: true });
        expect(skontoBasisPointsOf(removed)).toBeNull();
        expect(removed.reached).toEqual(
          prepaymentSkontoOf({ ...input, conflict: false, removed: false }).reached,
        );
        if (conflict) expect(prepaymentSkontoOf({ ...input, conflict, removed: false }).reached).toBeNull();
      }),
    );
  });
});
