import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { calculateInvoice } from '@/lib/invoicing/calculate';
import { berlinInstantMsArbitrary } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { billingFailureCode } from './failure';
import { assertStripeAmounts, werkflowInvoiceDraft, werkflowStornoDrafts } from './invoice-model';
import type { WerkflowSeller } from './seller';
import type { StripeRefund } from './stripe-credit-note';
import { stripeInvoiceForIssue, type StripeInvoiceForIssue } from './stripe-invoice';
import { STRIPE_INVOICE, STRIPE_INVOICE_LINES } from '@/lib/testing/fixtures/stripe-invoices';

// Property tests (docs/technical/testing.md, "Property tests"). The rule comes from
// docs/features/commercial-and-finance.md, "WerkFlow's own invoices": the original carries
// Stripe's amounts, every line exempt under § 19 UStG, and is issued only when its amounts equal
// Stripe's; a tax, discount or customer balance in Stripe stops the issue.

/** The billing failure code a call throws, or null when it returns. */
function failureOf(call: () => void): string | null {
  try {
    call();
    return null;
  } catch (error) {
    return billingFailureCode(error);
  }
}

const SELLER: WerkflowSeller = {
  seller: {
    name: 'WerkFlow Beispiel',
    address: { lines: ['Musterweg 1'], postalCode: '01234', city: 'Musterstadt', countryCode: 'DE' },
    vatId: null,
    taxNumber: '123/456/78901',
    legalRegistrationId: null,
    email: null,
  },
  creditorId: 'DE98ZZZ09999999999',
};

const stripeLineArbitrary = fc
  .record({
    amountCents: fc.oneof(fc.integer({ min: 0, max: 500_000 }), fc.integer({ min: -500_000, max: -1 })),
    quantity: fc.option(fc.integer({ min: 1, max: 200 }), { nil: null }),
    periodStart: berlinInstantMsArbitrary.map((ms) => Math.floor(ms / 1000)),
    days: fc.integer({ min: 0, max: 366 }),
  })
  .map(({ periodStart, days, ...line }) => ({
    ...line,
    description: 'WerkFlow Abo',
    periodStart,
    periodEnd: periodStart + days * 86_400,
  }));

/** A finalized Stripe invoice whose totals agree with its lines, as Stripe reports one without tax. */
const stripeInvoiceArbitrary: fc.Arbitrary<StripeInvoiceForIssue> = fc
  .tuple(
    fc.array(stripeLineArbitrary, { minLength: 1, maxLength: 8 }),
    fc.double({ min: 0, max: 1, noNaN: true }),
  )
  .map(([lines, share]) => {
    const subtotalCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
    const paidCents = Math.floor(Math.max(subtotalCents, 0) * share);
    const finalizedAt = Math.max(...lines.map((line) => line.periodStart));
    return {
      id: 'in_test',
      number: 'WF-0001',
      customerId: 'cus_test',
      organizationId: '00000000-0000-4000-8000-000000000001',
      finalizedAt,
      buyer: {
        name: 'Musterbetrieb',
        lines: ['Musterweg 2'],
        postalCode: '01234',
        city: 'Musterstadt',
        countryCode: 'DE',
        email: null,
        vatId: null,
      },
      lines,
      subtotalCents,
      taxCents: 0,
      totalCents: subtotalCents,
      paidCents,
      remainingCents: subtotalCents - paidCents,
      payment: null,
    };
  });

describe('WerkFlow’s own invoice from a Stripe invoice', () => {
  test('carries Stripe’s line amounts and totals, every line exempt, so the amount check passes', () => {
    fc.assert(
      fc.property(stripeInvoiceArbitrary, (stripe) => {
        const invoice = calculateInvoice(werkflowInvoiceDraft(stripe, SELLER));
        expect(invoice.lines.map((line) => line.netCents)).toEqual(
          stripe.lines.map((line) => line.amountCents),
        );
        expect(invoice.lines.every((line) => line.tax.category === 'E')).toBe(true);
        expect(invoice.totals.taxCents).toBe(0);
        expect(failureOf(() => assertStripeAmounts(stripe, invoice))).toBeNull();
      }),
    );
  });

  test('is not issued when any one amount Stripe reports differs from the invoice', () => {
    fc.assert(
      fc.property(
        stripeInvoiceArbitrary,
        fc.integer({ min: 1, max: 10_000 }),
        fc.constantFrom('subtotal', 'tax', 'total', 'paid', 'remaining', 'line'),
        (stripe, cents, field) => {
          const invoice = calculateInvoice(werkflowInvoiceDraft(stripe, SELLER));
          const [first, ...rest] = stripe.lines;
          if (!first) throw new Error('a Stripe invoice has a line');
          const changed: StripeInvoiceForIssue =
            field === 'subtotal'
              ? { ...stripe, subtotalCents: stripe.subtotalCents + cents }
              : field === 'tax'
                ? { ...stripe, taxCents: stripe.taxCents + cents }
                : field === 'total'
                  ? { ...stripe, totalCents: stripe.totalCents - cents }
                  : field === 'paid'
                    ? { ...stripe, paidCents: stripe.paidCents + cents }
                    : field === 'remaining'
                      ? { ...stripe, remainingCents: stripe.remainingCents - cents }
                      : { ...stripe, lines: [{ ...first, amountCents: first.amountCents + cents }, ...rest] };
          expect(failureOf(() => assertStripeAmounts(changed, invoice))).toBe(
            'werkflow_invoice_amount_mismatch',
          );
        },
      ),
    );
  });
});

// A sequence of post-payment refunds cancels each standing document and replaces only the rest.
// A positive remainder on the original permits mixed positive and negative proration lines.
test('successive refunds cancel the standing amounts exactly and preserve the finalized original', () => {
  fc.assert(
    fc.property(
      stripeInvoiceArbitrary.filter((stripe) => stripe.totalCents > 0),
      fc.array(fc.integer({ min: 1, max: 1_000_000 }), { minLength: 1, maxLength: 6 }),
      (drawn, parts) => {
        const stripe = { ...drawn, paidCents: drawn.totalCents, remainingCents: 0 };
        const frozen = structuredClone(stripe);
        const original = calculateInvoice(werkflowInvoiceDraft(stripe, SELLER));
        let standing = original;
        let remaining = stripe.totalCents;
        let refunded = 0;
        const earlier: StripeRefund[] = [];
        for (const [index, part] of parts.entries()) {
          if (remaining === 0) break;
          // The last refund takes the rest, so every draw also proves the full-refund path.
          const totalCents = index === parts.length - 1 ? remaining : Math.min(part, remaining);
          const refund: StripeRefund = {
            id: `cn_${index}`,
            number: `WF-0001-CN-${index + 1}`,
            invoiceId: stripe.id,
            createdAt: stripe.finalizedAt + index + 1,
            totalCents,
          };
          const { storno, replacement } = werkflowStornoDrafts(stripe, SELLER, {
            cancelled: { number: standing.number, issueDate: standing.issueDate },
            earlier,
            refund,
            replacementNumber: `WF-0001-R${index + 1}`,
          });
          const cancelled = calculateInvoice(storno);
          expect(storno.precedingInvoice).toEqual({ number: standing.number, issueDate: standing.issueDate });
          expect(cancelled.totals.paidCents).toBe(0);
          for (const field of ['lineNetCents', 'taxCents', 'grossCents'] as const) {
            expect(cancelled.totals[field] + standing.totals[field]).toBe(0);
          }
          expect(cancelled.lines.map((line) => line.netCents)).toEqual(
            standing.lines.map((line) => 0 - line.netCents),
          );
          expect(cancelled.lines.map((line) => line.netCents)).toEqual([
            ...stripe.lines.map((line) => 0 - line.amountCents),
            ...earlier.map((entry) => entry.totalCents),
          ]);
          refunded += totalCents;
          remaining -= totalCents;
          expect(replacement === null).toBe(remaining === 0);
          if (replacement) {
            standing = calculateInvoice(replacement);
            expect(standing.lines.map((line) => line.netCents)).toEqual([
              ...stripe.lines.map((line) => line.amountCents),
              ...earlier.map((entry) => -entry.totalCents),
              -refund.totalCents,
            ]);
            expect(standing.totals.lineNetCents).toBe(remaining);
            expect(standing.totals.taxCents).toBe(0);
            expect(standing.totals.grossCents + refunded).toBe(original.totals.grossCents);
            expect(standing.totals.paidCents).toBe(remaining);
            expect(standing.totals.dueCents).toBe(0);
          }
          earlier.push(refund);
        }
        expect(refunded).toBe(original.totals.grossCents);
        expect(stripe).toEqual(frozen);
        expect(calculateInvoice(werkflowInvoiceDraft(stripe, SELLER))).toEqual(original);
      },
    ),
    {
      examples: [
        [
          stripeInvoiceForIssue({
            invoice: { ...STRIPE_INVOICE, amount_paid: STRIPE_INVOICE.total, amount_remaining: 0 },
            lines: STRIPE_INVOICE_LINES.data,
            paymentMethod: null,
            mandateReference: null,
          }),
          [10, 20, 70],
        ],
      ],
    },
  );
});
