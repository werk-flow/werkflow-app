import { z } from '@/lib/zod';
import { boundedText, nullableBoundedText } from '@/lib/validation/text';
import { uuidSchema } from '@/lib/validation/uuid';
import { INVENTORY_IMPORT_MAX_ROWS } from '@/lib/inventory/action-inputs';
import { INVENTORY_IMPORT_MODES } from '@/lib/inventory/csv-import';
import { MAX_PRICE_CENTS } from '@/lib/price-catalog/money';
import { ARTICLE_PRICE_KINDS, PRICE_QUANTITIES } from './article-price-terms';
import { INVENTORY_ITEM_TYPES } from './types';
import { OFFERED_INVENTORY_UNITS } from './units';

// Boundary schemas of the inventory Server Actions: types, ids and bounds.
// The value rules inside the actions (names, units, quantities) keep their own
// error codes for the forms.

const optionalId = uuidSchema.nullable().optional();
const amount = z.number().finite();
const optionalAmount = amount.nullable().optional();

export const pickerSearchSchema = boundedText(200);
export const optionalItemIdSchema = uuidSchema.optional();

export const createInventoryLocationSchema = z.object({
  name: boundedText(200),
  description: nullableBoundedText(2000),
  locationType: boundedText(40).optional(),
  parentLocationId: optionalId,
});

const articleFields = z.strictObject({
  name: boundedText(300),
  itemType: boundedText(40),
  description: nullableBoundedText(5000),
  categoryId: optionalId,
  unit: boundedText(40),
  internalSku: nullableBoundedText(200),
  manufacturer: nullableBoundedText(300),
  isBillable: z.boolean(),
  globalMinimumStock: amount.optional(),
  globalTargetStock: optionalAmount,
  trackIndividualAssets: z.boolean().optional(),
  notes: nullableBoundedText(5000),
});

export const createInventoryItemSchema = articleFields.extend({
  attemptKey: uuidSchema.optional(),
  supplierId: optionalId,
  supplierName: nullableBoundedText(300),
  supplierArticleNumber: nullableBoundedText(200),
  purchasePriceCents: optionalAmount,
  salePriceCents: optionalAmount,
  trackQuantity: z.boolean().optional(),
  barcode: nullableBoundedText(200),
  initialLocationId: optionalId,
  initialQuantity: optionalAmount,
});

const editedFields = articleFields
  .extend({
    itemType: z.enum(INVENTORY_ITEM_TYPES),
    primaryBarcode: nullableBoundedText(200),
  })
  .partial();

export const updateInventoryItemSchema = editedFields.extend({
  id: uuidSchema,
  // The supplier catalog can supply a longer name than the dialog accepts for a new one.
  expected: editedFields.extend({
    name: z
      .string()
      .refine((name) => [...name].length <= 500)
      .optional(),
  }),
});
export type UpdateInventoryItemInput = z.infer<typeof updateInventoryItemSchema>;

/** A quantity as `numeric(12,3)` holds it. */
const conversionQuantity = z.number().finite().max(999_999_999.999);

// Compare a stored number as read. Its outer spaces do not count towards the database limit.
const shownArticleNumber = z
  .string()
  .refine((number) => [...number.trim()].length <= 200)
  .nullable();

/** One supplier reference of an article: a supplier of the organization, or a new one by name. */
export const saveArticleSupplierSchema = z.object({
  itemId: uuidSchema,
  // The base unit the dialog showed; a changed article unit refuses the save.
  unit: boundedText(40),
  referenceId: uuidSchema.nullable(),
  // Every reference the article had when the dialog opened; any change since then refuses the save.
  shownReferences: z.array(
    z.object({
      id: uuidSchema,
      supplierId: uuidSchema,
      supplierArticleNumber: shownArticleNumber,
      purchaseUnit: z.string().max(40).nullable(),
      packQuantity: conversionQuantity,
      baseQuantity: conversionQuantity,
      isPreferred: z.boolean(),
    }),
  ),
  supplierId: uuidSchema.nullable(),
  supplierName: nullableBoundedText(300),
  supplierArticleNumber: nullableBoundedText(200),
  // A unit the forms offer; null sells in the article's base unit.
  purchaseUnit: z
    .string()
    .refine((code) => OFFERED_INVENTORY_UNITS.some((unit) => unit.code === code))
    .nullable(),
  packQuantity: conversionQuantity,
  baseQuantity: conversionQuantity,
  isPreferred: z.boolean(),
});

/** The reference to remove, with the supplier and article number the dialog showed as they were read. */
export const removeArticleSupplierSchema = z.object({
  referenceId: uuidSchema,
  expectedSupplierId: uuidSchema,
  expectedSupplierArticleNumber: shownArticleNumber,
});

/** A price the office enters: cents per price quantity of base units, from a Berlin day on. */
export const addArticlePriceSchema = z.object({
  itemId: uuidSchema,
  // The base unit the dialog showed the amount in; a changed article unit refuses the price.
  unit: boundedText(40),
  kind: z.enum(ARTICLE_PRICE_KINDS),
  amountCents: z.number().int().min(0).max(MAX_PRICE_CENTS),
  priceQuantity: z.literal(PRICE_QUANTITIES),
  validFrom: z.iso.date(),
});

export type SaveArticleSupplierInput = z.input<typeof saveArticleSupplierSchema>;
export type RemoveArticleSupplierInput = z.input<typeof removeArticleSupplierSchema>;
export type AddArticlePriceInput = z.input<typeof addArticlePriceSchema>;

export const adjustInventoryStockSchema = z.object({
  operationId: uuidSchema.optional(),
  itemId: uuidSchema,
  locationId: uuidSchema,
  direction: z.enum(['add', 'remove']).optional(),
  quantityDelta: amount.optional(),
  quantity: amount.optional(),
  reason: nullableBoundedText(2000),
});

const materialLineFields = {
  itemId: uuidSchema,
  preferredLocationId: optionalId,
  plannedQuantity: amount,
  notes: nullableBoundedText(2000),
};

const materialPlanFields = { ...materialLineFields, operationId: uuidSchema };
export const createJobMaterialLineSchema = z.strictObject({ ...materialPlanFields, jobId: uuidSchema });
export const createProjectMaterialLineSchema = z.strictObject({
  ...materialPlanFields,
  projectId: uuidSchema,
});

const materialEditFields = z.strictObject(materialLineFields).partial();

export const updateJobMaterialLineSchema = z
  .strictObject({
    lineId: uuidSchema,
    ...materialEditFields.shape,
    expected: materialEditFields,
  })
  .refine(({ expected, ...input }) => {
    const keys = Object.keys(input).filter((key) => key !== 'lineId');
    return (
      keys.length === Object.keys(expected).length &&
      keys.every((key) => Object.hasOwn(expected, key)) &&
      !Object.values(input).includes(undefined) &&
      !Object.values(expected).includes(undefined)
    );
  });

// One booking's operation id: the dialog creates it per position when it opens
// and sends it with every press, so a retry books once.
const operationId = uuidSchema;

const takeMaterialFields = {
  operationId,
  lineId: optionalId,
  // The article the dialog showed; a line that holds another one by now refuses the take.
  itemId: uuidSchema,
  locationId: uuidSchema,
  quantity: amount,
  reason: nullableBoundedText(2000),
};

export const takeJobMaterialSchema = z.object({ ...takeMaterialFields, jobId: uuidSchema });
export const takeProjectMaterialSchema = z.object({ ...takeMaterialFields, projectId: uuidSchema });

export const returnJobMaterialSchema = z.object({
  operationId,
  lineId: uuidSchema,
  locationId: uuidSchema,
  quantity: amount,
  reason: nullableBoundedText(2000),
});

export const recordJobMaterialUseSchema = z.object({
  operationId,
  lineId: uuidSchema,
  quantity: amount,
  note: nullableBoundedText(2000),
});

export const materialConsumptionTargetSchema = z.union([
  z.object({ jobId: uuidSchema }),
  z.object({ projectId: uuidSchema }),
]);

const importRowSchema = z.object({
  name: boundedText(300),
  itemType: boundedText(40).optional(),
  categoryName: nullableBoundedText(200),
  locationName: nullableBoundedText(200),
  unit: nullableBoundedText(40),
  quantity: optionalAmount,
  minimumStock: optionalAmount,
  targetStock: optionalAmount,
  internalSku: nullableBoundedText(200),
  barcode: nullableBoundedText(200),
  manufacturer: nullableBoundedText(300),
  supplierName: nullableBoundedText(300),
  supplierArticleNumber: nullableBoundedText(200),
  purchasePriceCents: optionalAmount,
  salePriceCents: optionalAmount,
  isBillable: z.boolean().nullable().optional(),
  notes: nullableBoundedText(5000),
});

const contentHashSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const previewInventoryImportSchema = z.object({
  fileName: boundedText(300),
  // The SHA-256 of the file's bytes, which finds a repeated file.
  contentHash: contentHashSchema,
  mode: z.enum(INVENTORY_IMPORT_MODES),
  // Keyed by the row fields, so a client cannot send an unbounded mapping.
  columnMapping: z.partialRecord(importRowSchema.keyof(), boundedText(200)),
  // One spreadsheet import, every row of the file in its order.
  rows: z.array(importRowSchema).min(1).max(INVENTORY_IMPORT_MAX_ROWS),
});

export const bookInventoryImportSchema = z.object({ batchId: uuidSchema });

export const inventoryImportRepeatSchema = z.object({ contentHash: contentHashSchema });
