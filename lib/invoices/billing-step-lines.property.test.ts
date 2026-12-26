import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { lineAmountCents } from '@/lib/inventory/line-amount';
import { BILLING_SOURCE_KINDS, type ReviewedPosition } from '@/lib/orders/billing-types';
import {
  priceCentsArbitrary,
  priceQuantityArbitrary,
  quantityText,
  quantityThousandthsArbitrary,
} from '@/lib/testing/invoice-arbitraries';
import { MAX_LINE_NET_CENTS, draftAmountsOrNull } from './amounts';
import { invoiceLineOfPosition, positionsToDraft, type HeldBillingPosition } from './billing-step-lines';
import { INVOICE_KINDS } from './types';

// Property tests (docs/technical/testing.md, "Property tests"). The rule comes from
// docs/features/commercial-and-finance.md, "Invoice from a billing step": a line keeps its position's
// frozen quantity, price and VAT rate, so the invoice core gives it the amount the step froze by the
// same line rule; a draft takes no billable position another invoice bills, unless a Schlussrechnung
// deducts that Abschlagsrechnung.

const ID_PREFIX = '46200000-0000-4000-8000-0000000000';
const STEP = '46200000-0000-4000-8000-000000000070';

const positionArbitrary = fc
  .record({
    thousandths: quantityThousandthsArbitrary.filter((value) => value !== BigInt(0)),
    unitPriceCents: priceCentsArbitrary,
    priceQuantity: priceQuantityArbitrary,
    taxRateBasisPoints: fc.constantFrom(1900, 700, 0),
  })
  // A step's amount exists only inside the safe integer range; save_billing_step stores no other.
  .filter(({ thousandths, unitPriceCents, priceQuantity }) => {
    try {
      return Number.isSafeInteger(lineAmountCents(quantityText(thousandths), unitPriceCents, priceQuantity));
    } catch {
      return false;
    }
  })
  .map(({ thousandths, ...price }): ReviewedPosition => {
    const quantity = quantityText(thousandths);
    return {
      id: `${ID_PREFIX}80`,
      stepId: STEP,
      stepNumber: 1,
      sourceKind: 'auftragsumfang',
      sourceId: `${ID_PREFIX}90`,
      name: 'Kupferrohr 15 mm',
      quantity,
      unit: 'meter',
      unitLabel: 'm',
      decision: 'billable',
      exclusionReason: null,
      ...price,
      amountCents: lineAmountCents(quantity, price.unitPriceCents, price.priceQuantity),
    };
  });

describe('a reviewed position as a draft line', () => {
  test('keeps the amount the step froze, by the same line rule, or is refused beyond the largest line', () => {
    fc.assert(
      fc.property(positionArbitrary, (position) => {
        const line = invoiceLineOfPosition(position);
        expect(line).not.toBeNull();
        // Beyond the invoice's largest line amount the draft is refused, never rounded.
        const amounts = line && draftAmountsOrNull([line]);
        if (Math.abs(position.amountCents) > MAX_LINE_NET_CENTS) expect(amounts).toBeNull();
        else expect(amounts?.lineNetCents).toEqual([position.amountCents]);
      }),
    );
  });
});

describe('the positions a draft takes', () => {
  const ids = Array.from({ length: 6 }, (_, index) => `${ID_PREFIX}8${index}`);
  const positionsArbitrary = fc.array(
    fc.record({
      id: fc.constantFrom(...ids),
      decision: fc.constantFrom('billable' as const, 'excluded' as const),
      stepId: fc.constantFrom(STEP, `${ID_PREFIX}71`),
    }),
    { maxLength: 12 },
  );
  const heldArbitrary = fc.array(
    fc.record({
      positionId: fc.constantFrom(...ids),
      invoiceId: fc.constant(`${ID_PREFIX}99`),
      invoiceNumber: fc.constant(null),
      kind: fc.constantFrom(...INVOICE_KINDS),
      status: fc.constantFrom('entwurf' as const, 'ausgestellt' as const),
      submitted: fc.boolean(),
    }),
    { maxLength: 8 },
  );
  // Only a Schlussrechnung beside an Abschlagsrechnung shares a position; an Anzahlung holds none.
  const shares = (kind: string, other: string) =>
    other === 'anzahlungsrechnung' ||
    (kind !== other &&
      [kind, other].every((each) => each === 'schlussrechnung' || each === 'abschlagsrechnung'));

  test('are billable, of the step unless a Schlussrechnung, and never held by an invoice that does not deduct it', () => {
    fc.assert(
      fc.property(
        positionsArbitrary,
        heldArbitrary,
        fc.constantFrom('rechnung' as const, 'abschlagsrechnung' as const, 'schlussrechnung' as const),
        fc.boolean(),
        (shapes, held: HeldBillingPosition[], kind, finalIssued) => {
          const positions = shapes.map((shape) => ({ ...positionFixture, ...shape }));
          const taken = positionsToDraft(positions, { positions: held, finalIssued }, STEP, kind, []);
          if (typeof taken === 'string') return;
          // Beside an issued Schlussrechnung only a plain Rechnung takes anything.
          if (kind !== 'rechnung') expect(finalIssued).toBe(false);
          for (const position of taken) {
            expect(position.decision).toBe('billable');
            if (kind !== 'schlussrechnung') expect(position.stepId).toBe(STEP);
            expect(held.some((entry) => entry.positionId === position.id && !shares(kind, entry.kind))).toBe(
              false,
            );
          }
        },
      ),
    );
  });
});

const positionFixture: ReviewedPosition = {
  id: `${ID_PREFIX}80`,
  stepId: STEP,
  stepNumber: 1,
  sourceKind: 'auftragsumfang',
  sourceId: `${ID_PREFIX}90`,
  name: 'Montagepauschale',
  quantity: '1.000',
  unit: 'flat_rate',
  unitLabel: 'psch',
  decision: 'billable',
  exclusionReason: null,
  unitPriceCents: 80000,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  amountCents: 80000,
};

test('corrections never leave a draft billing more than the net quantity at the frozen price', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 999_999_999 }),
      fc.array(fc.nat({ max: 999_999_999 }), { maxLength: 8 }),
      fc.boolean(),
      fc.constantFrom(...BILLING_SOURCE_KINDS),
      priceCentsArbitrary,
      priceQuantityArbitrary,
      (original, returns, negative, sourceKind, unitPriceCents, priceQuantity) => {
        const sign = negative ? -1 : 1;
        let remaining = original;
        const corrections = returns.map((amount, index) => {
          const returned = Math.min(amount, remaining);
          remaining -= returned;
          return {
            positionId: `correction-${index}`,
            correctsPositionId: positionFixture.id,
            quantity: quantityText(BigInt(-sign * returned)),
          };
        });
        const position = {
          ...positionFixture,
          sourceKind,
          quantity: quantityText(BigInt(sign * original)),
          unitPriceCents,
          priceQuantity,
        };
        const result = positionsToDraft(
          [position],
          { positions: [], finalIssued: false },
          STEP,
          'rechnung',
          corrections,
        );
        if (remaining === 0) expect(result).toBe('nothing_billable');
        else {
          expect(typeof result).not.toBe('string');
          if (typeof result === 'string') return;
          expect(result).toHaveLength(1);
          expect(result[0]?.quantity).toBe(quantityText(BigInt(sign * remaining)));
          expect(result[0]?.unitPriceCents).toBe(unitPriceCents);
          expect(result[0]?.priceQuantity).toBe(priceQuantity);
        }
      },
    ),
  );
});
