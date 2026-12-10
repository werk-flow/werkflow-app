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
