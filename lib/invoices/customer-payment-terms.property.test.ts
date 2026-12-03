import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  paymentTermsLabel,
  saveCustomerPaymentTermsSchema,
  type PaymentTerms,
} from './customer-payment-terms';

// Property tests (docs/technical/testing.md, "Property tests"). A customer's own terms are those of
// docs/features/customers-and-crm.md, "Zahlungsbedingungen": a Zahlungsziel of 0 to 365 days and a
// Skonto with both percent and days, its days within the Zahlungsziel, or none
// (client_payment_terms checks the same limits).

const termsArbitrary: fc.Arbitrary<PaymentTerms> = fc
  .record({
    paymentDueDays: fc.integer({ min: 0, max: 365 }),
    discount: fc.option(
      fc.record({
        basisPoints: fc.integer({ min: 1, max: 9999 }),
        share: fc.double({ min: 0, max: 1, noNaN: true }),
      }),
      { nil: null },
    ),
  })
  .filter(({ discount, paymentDueDays }) => discount === null || paymentDueDays >= 1)
  .map(({ discount, paymentDueDays }) => ({
    paymentDueDays,
    discountDays: discount === null ? null : Math.max(1, Math.floor(discount.share * paymentDueDays)),
    discountBasisPoints: discount === null ? null : discount.basisPoints,
  }));

const save = (terms: unknown) =>
  saveCustomerPaymentTermsSchema.safeParse({
    clientId: '00000000-0000-4000-8000-000000000001',
    expectedVersion: 0,
    terms,
  }).success;

describe('a customer’s own Zahlungsbedingungen', () => {
  test('every Zahlungsziel with a Skonto within it, or none, saves, and so does „wie in den Einstellungen“', () => {
    fc.assert(fc.property(termsArbitrary, (terms) => save(terms)));
    expect(save(null)).toBe(true);
  });

  test('a Skonto past the Zahlungsziel or with only one of its parts never saves', () => {
    fc.assert(
      fc.property(termsArbitrary, fc.integer({ min: 1, max: 365 }), (terms, extra) => {
        expect(save({ ...terms, discountDays: terms.paymentDueDays + extra, discountBasisPoints: 200 })).toBe(
          false,
        );
        expect(save({ ...terms, discountDays: null, discountBasisPoints: 200 })).toBe(false);
        expect(save({ ...terms, discountDays: 1, discountBasisPoints: null })).toBe(false);
      }),
    );
  });

  test('the label names the Zahlungsziel first and a Skonto exactly when there is one', () => {
    fc.assert(
      fc.property(termsArbitrary, (terms) => {
        const label = paymentTermsLabel(terms);
        expect(label.startsWith(`${String(terms.paymentDueDays)} Tag`)).toBe(true);
        expect(label.endsWith('kein Skonto')).toBe(terms.discountBasisPoints === null);
      }),
    );
  });
});
