import { uuidSchema } from '@/lib/validation/uuid';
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

const nullableText = z.string().nullable();
export const partnerValues = z.object({
  holder_kind: z.enum(['company', 'person']),
  name: nullableText,
  first_name: nullableText,
  street: nullableText,
  address_addition: nullableText,
  postal_code: nullableText,
  city: nullableText,
  country_code: nullableText,
  vat_id: nullableText,
});
export const mappingSettings = {
  chart: z.enum(['SKR03', 'SKR04']),
  adviser_number: z.number().int().min(1001).max(9999999),
  client_number: z.number().int().min(1).max(99999),
  account_length: z.number().int().min(4).max(8),
  fiscal_year_start_month: z.number().int().min(1).max(12),
  reversal_style: z.enum(['general_reversal', 'reversed_booking']),
};

function settingChange<T extends z.ZodType>(value: T) {
  return z.object({ before: value, after: value }).optional();
}
const settings = z
  .strictObject({
    chart: settingChange(mappingSettings.chart),
    adviser_number: settingChange(mappingSettings.adviser_number),
    client_number: settingChange(mappingSettings.client_number),
    account_length: settingChange(mappingSettings.account_length),
    fiscal_year_start_month: settingChange(mappingSettings.fiscal_year_start_month),
    reversal_style: settingChange(mappingSettings.reversal_style),
  })
  .refine((changes) =>
    Object.values(changes).every((pair) => pair !== undefined && pair.before !== pair.after),
  );

// SQL compares the frozen file with the plan. A document label need not match either booking number.
const changedBooking = z
  .object({
    ...bookingCase,
    purpose: previewBooking.shape.purpose,
    before: bookedValues.nullable(),
    after: proposed.nullable(),
  })
  .refine(({ before, after }) => JSON.stringify(before) !== JSON.stringify(after));
const changedDocument = z.object({
  source_id: uuidSchema,
  is_reversal: z.boolean(),
  document_number: nullableText,
  bookings: z.array(changedBooking).min(1),
});
const cards = z.array(partnerValues).min(1).nullable();
const changedPartner = z
  .object({ holder_id: uuidSchema, before: cards, after: cards })
  .refine(({ before, after }) => JSON.stringify(before) !== JSON.stringify(after));

export const handoverChangesSchema = z
  .object({
    is_changed: z.boolean(),
    unchanged_count: z.number().int().nonnegative(),
    documents: z.array(changedDocument),
    partners: z.array(changedPartner),
    settings,
  })
  .refine(
    (change) =>
      change.is_changed ===
      Boolean(change.documents.length || change.partners.length || Object.keys(change.settings).length),
  );
