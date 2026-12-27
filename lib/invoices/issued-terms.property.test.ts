import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { parseDays, parsePercentBasisPoints } from './draft-form';
import { issuedTerms } from './issued-terms';

// Property test (docs/technical/testing.md, "Property tests") of an issued invoice's terms in words
// (docs/features/commercial-and-finance.md): the draft's own parser reads every stored term back out of
// the words, whichever of them the invoice states.

const orNull = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: null });
const day = fc
  .integer({ min: 0, max: 20_000 })
  .map((offset) => new Date(Date.UTC(2000, 0, 1 + offset)).toISOString().slice(0, 10));
const german = (iso: string) => iso.split('-').reverse().join('.');
const reference = fc.constantFrom('', 'BE-4711', 'KST 900');

test('an issued invoice states each stored term once, none it does not have, and no day to pay by without a debt', () => {
  fc.assert(
    fc.property(
      fc.record({
        serviceStart: orNull(day),
        serviceEnd: orNull(day),
        paymentDueDays: fc.integer({ min: 0, max: 365 }),
        discountBasisPoints: orNull(fc.integer({ min: 1, max: 9999 })),
        discountDays: orNull(fc.integer({ min: 1, max: 365 })),
        orderReference: reference,
        buyerReference: reference,
        grossCents: fc.integer({ min: -100_000, max: 100_000 }),
      }),
      (terms) => {
        const words = new Map(issuedTerms(terms).map(({ label, value }) => [label, value]));
        const numberIn = (text: string | undefined, pattern: RegExp) => pattern.exec(text ?? '')?.[1] ?? '';

        const days = [terms.serviceStart, terms.serviceEnd].filter((value) => value !== null).map(german);
        const stated = [...(words.get('Leistung') ?? '').matchAll(/\d\d\.\d\d\.\d{4}/g)].map(
          ([text]) => text,
        );
        expect(stated).toEqual([...new Set(days)]);
        expect(words.get('Bestell-Nr.') ?? '').toBe(terms.orderReference);
        expect(words.get('Referenz') ?? '').toBe(terms.buyerReference);
        expect([...words.values()]).not.toContain('');

        // Only an invoice that asks for money says by when.
        const due = words.get('Zahlungsziel');
        const skonto = words.get('Skonto');
        if (terms.grossCents <= 0) {
          expect([due, skonto]).toEqual([undefined, undefined]);
          return;
        }
        expect(due === 'sofort' ? 0 : parseDays(numberIn(due, /^(\d+) Tage?$/), 1)).toBe(
          terms.paymentDueDays,
        );
        expect(parsePercentBasisPoints(numberIn(skonto, /^([\d,]+)\s%/))).toBe(terms.discountBasisPoints);
        expect(parseDays(numberIn(skonto, /in (\d+) Tag(?:en)?$/), 1)).toBe(terms.discountDays);
      },
    ),
  );
});
