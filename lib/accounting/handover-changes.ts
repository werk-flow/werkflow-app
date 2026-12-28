import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

import {
  bookedValues,
  bookingCase,
  previewBooking,
  proposedBooking,
  accountingMappingFields,
} from './booking-schema';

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
function settingChange<T extends z.ZodType>(value: T) {
  return z.object({ before: value, after: value }).optional();
}
const settings = z
  .strictObject({
    chart: settingChange(accountingMappingFields.chart),
    adviser_number: settingChange(accountingMappingFields.adviser_number),
    client_number: settingChange(accountingMappingFields.client_number),
    account_length: settingChange(accountingMappingFields.account_length),
    fiscal_year_start_month: settingChange(accountingMappingFields.fiscal_year_start_month),
    reversal_style: settingChange(accountingMappingFields.reversal_style),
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
    after: proposedBooking.nullable(),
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
