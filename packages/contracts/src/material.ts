import { isStorableText } from './storable-text';
import { uuidSchema } from './uuid';
import { z } from './zod';

const fieldArticleSchema = z.strictObject({
  id: uuidSchema,
  itemType: z.string(),
  name: z.string(),
  unit: z.string(),
  internalSku: z.string().nullable(),
  manufacturer: z.string().nullable(),
  primaryBarcode: z.string().nullable(),
  categoryName: z.string().nullable(),
  availableQuantity: z.number(),
  stockByLocation: z.array(
    z.strictObject({ locationId: uuidSchema, locationName: z.string(), quantityOnHand: z.number() }),
  ),
});

/** Office callers also see the supplier and billability details of the web picker. */
const materialArticleSchema = z.union([
  fieldArticleSchema,
  fieldArticleSchema.extend({
    supplierName: z.string().nullable(),
    supplierArticleNumber: z.string().nullable(),
    isBillable: z.boolean(),
  }),
]);

export const materialRecentSchema = z.strictObject({
  items: z.array(materialArticleSchema),
  overflow: z.boolean(),
});
export type MaterialRecent = z.infer<typeof materialRecentSchema>;

export const materialSearchQuerySchema = z.strictObject({
  q: z.string().trim().min(1).max(80),
  cursor: uuidSchema.optional(),
});
export type MaterialSearchQuery = z.infer<typeof materialSearchQuerySchema>;

export const materialSearchSchema = z.strictObject({
  items: z.array(materialArticleSchema),
  nextCursor: uuidSchema.nullable(),
});
export type MaterialSearch = z.infer<typeof materialSearchSchema>;

/** One id, one line: an id is compared in its canonical lowercase form, as Postgres stores it. */
const idSchema = uuidSchema.transform((value) => value.toLowerCase());
/**
 * A quantity in the article's base unit, as the web's material dialog books
 * it. The ledger's `numeric(12,3)` holds nine integer digits; a larger one
 * could never book and would hold the device's queue as a retry.
 */
const bookingQuantitySchema = z.number().finite().positive().max(999_999_999);
const bookingNoteSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(isStorableText, { message: 'unstorable_text' })
  .nullable();

/**
 * The payload of `material.booking`: a take, use or return on a job's
 * material line (decision record 0010, the material booking amendment). A
 * take names the article the device saw. With `newLine` it takes an article
 * the job never planned onto a new line whose id the device made, `lineId`;
 * without, it books on the existing line `lineId`, and a line whose article
 * the office replaced meanwhile refuses it. A use and a return name a line of
 * the caller's job, also one an earlier take of the device created, and the
 * article the device saw on it.
 */
export const materialBookingPayloadSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('take'),
    jobId: idSchema,
    lineId: idSchema,
    itemId: idSchema,
    newLine: z.boolean(),
    locationId: idSchema,
    quantity: bookingQuantitySchema,
    note: bookingNoteSchema,
  }),
  z.strictObject({
    action: z.literal('use'),
    lineId: idSchema,
    itemId: idSchema,
    quantity: bookingQuantitySchema,
    note: bookingNoteSchema,
  }),
  z.strictObject({
    action: z.literal('return'),
    lineId: idSchema,
    itemId: idSchema,
    locationId: idSchema,
    quantity: bookingQuantitySchema,
    note: bookingNoteSchema,
  }),
]);
export type MaterialBookingPayload = z.infer<typeof materialBookingPayloadSchema>;
