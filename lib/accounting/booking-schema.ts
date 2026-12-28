import { z } from '@/lib/zod';

export const bookingCase = {
  purpose: z.enum([
    'revenue',
    'deposit',
    'progress',
    'expense',
    'money',
    'customer_skonto',
    'customer_reduction',
    'supplier_skonto',
    'supplier_reduction',
  ]),
  tax_category: z
    .string()
    .regex(/^[A-Z]{1,2}$/)
    .nullable(),
  tax_rate_basis_points: z.number().int().min(0).max(10000).nullable(),
};
export const accountDigits = z.string().regex(/^\d+$/);
export const bookedValues = z.object({
  document_number: z.string().min(1),
  document_date: z.iso.date(),
  account_number: accountDigits,
  contra_account_number: accountDigits,
  tax_key: z
    .string()
    .regex(/^\d{1,4}$/)
    .nullable(),
  side: z.enum(['debit', 'credit']),
  amount_cents: z.number().int().positive().max(999_999_999_999),
});

// The proposed side can be incomplete while the office still has findings to clear.
const proposed = bookedValues.extend({
  document_number: z.string().nullable(),
  document_date: z.iso.date().nullable(),
  account_number: accountDigits.nullable(),
  contra_account_number: accountDigits.nullable(),
  amount_cents: z.number().int().nonnegative().nullable(),
});
export const previewBooking = proposed
  .omit({ document_number: true, document_date: true, account_number: true })
  .extend({ ...bookingCase, purpose: bookingCase.purpose.nullable() });
