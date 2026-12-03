import { formatTaxRate } from '@/lib/document-rendering/format';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// A customer's own Zahlungsziel and Skonto, which a new invoice draft to it as
// Rechnungsempfänger starts with instead of the organization's
// (supabase/migrations/20270902100000_start_invoice_drafts_with_the_customers_payment_terms.sql;
// app_private.client_payment_terms is the one rule for the terms that apply).

/** Zahlungsziel and an optional Skonto: the fields of a customer's own terms and of an invoice draft. */
export const paymentTermsFields = {
  paymentDueDays: z.number().int().min(0).max(365),
  discountDays: z.number().int().min(1).max(365).nullable(),
  /** 200 is 2 %. */
  discountBasisPoints: z.number().int().min(1).max(9999).nullable(),
};

/** A Skonto has both parts and ends by the Zahlungsziel (the tables check the same). */
export function paymentTermsHold(terms: {
  paymentDueDays: number;
  discountDays: number | null;
  discountBasisPoints: number | null;
}): boolean {
  return (
    (terms.discountDays === null) === (terms.discountBasisPoints === null) &&
    (terms.discountDays === null || terms.discountDays <= terms.paymentDueDays)
  );
}

const paymentTermsSchema = z.object(paymentTermsFields).refine(paymentTermsHold);
export type PaymentTerms = z.output<typeof paymentTermsSchema>;

export const saveCustomerPaymentTermsSchema = z.object({
  clientId: uuidSchema,
  /** 0 while none are saved. */
  expectedVersion: z.number().int().min(0),
  /** Null: „wie in den Einstellungen“. */
  terms: paymentTermsSchema.nullable(),
});
export type SaveCustomerPaymentTermsInput = z.input<typeof saveCustomerPaymentTermsSchema>;

export const customerPaymentTermsSchema = z.object({
  /** The version a save expects; 0 while none are saved. */
  version: z.number().int().min(0),
  /** The customer's own terms; null for „wie in den Einstellungen“. */
  own: paymentTermsSchema.nullable(),
  /** The organization's, which apply without own terms. */
  organization: paymentTermsSchema,
  /** The terms a new invoice draft to this customer starts with. */
  applying: paymentTermsSchema,
});
export type CustomerPaymentTerms = z.output<typeof customerPaymentTermsSchema>;

function daysText(days: number, dative: boolean): string {
  if (days === 1) return '1 Tag';
  return `${String(days)} ${dative ? 'Tagen' : 'Tage'}`;
}

/** „30 Tage, 2 % Skonto in 7 Tagen“ or „14 Tage, kein Skonto“. */
export function paymentTermsLabel(terms: PaymentTerms): string {
  const due = daysText(terms.paymentDueDays, false);
  if (terms.discountDays === null || terms.discountBasisPoints === null) return `${due}, kein Skonto`;
  return `${due}, ${formatTaxRate(terms.discountBasisPoints)} Skonto in ${daysText(terms.discountDays, true)}`;
}
