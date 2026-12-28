import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

import { bookedValues, bookingCase, previewBooking } from './booking-schema';
import { documentRef, previewPartner } from './month-findings';
const proposed = bookedValues.extend({
  ...documentRef.pick({ document_number: true, document_date: true }).shape,
  account_number: previewPartner.shape.account_number,
  ...previewBooking.pick({ contra_account_number: true, amount_cents: true }).shape,
});
const nullableText = z.string().nullable();
const partnerValues = z.object({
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
const mappingSettings = {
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
