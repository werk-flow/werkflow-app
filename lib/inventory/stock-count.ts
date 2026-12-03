import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { INVENTORY_LOCATION_TYPES } from './types';

// A count of one stock place (migration 20270810100000): what the server
// reader answers, the action inputs, and the review the screen derives. The
// database owns the booking; this module only reads its facts.

/** More lines than one count shows; the reader reports them as an overflow. */
export const STOCK_COUNT_LINE_LIMIT = 5000;

const quantity = z.coerce.number();

const stockCountLineSchema = z.object({
  itemId: uuidSchema,
  name: z.string(),
  sku: z.string().nullable(),
  unit: z.string(),
  onHand: quantity,
  counted: quantity.nullable(),
  reviewedOnHand: quantity.nullable(),
});

export const stockCountSchema = z.object({
  id: uuidSchema,
  status: z.enum(['open', 'booked']),
  locationId: uuidSchema,
  locationName: z.string(),
  locationType: z.enum(INVENTORY_LOCATION_TYPES),
  revision: z.number().int(),
  reviewedRevision: z.number().int().nullable(),
  bookedAt: z.string().nullable(),
  bookedBy: z
    .object({
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      email: z.string().nullable(),
    })
    .nullable(),
  lines: z.array(stockCountLineSchema),
});

export type StockCount = z.infer<typeof stockCountSchema>;
export type StockCountLine = StockCount['lines'][number];

export const bookStockCountAnswerSchema = z.object({
  status: z.enum(['booked', 'changed']),
  corrections: z.number().int(),
  changedItemIds: z.array(uuidSchema),
});

export const startStockCountSchema = z.object({ locationId: uuidSchema });
export const stockCountIdSchema = z.object({ countId: uuidSchema });
export const stockCountArticleSchema = z.object({ countId: uuidSchema, itemId: uuidSchema });
export const saveStockCountLineSchema = z.object({
  countId: uuidSchema,
  itemId: uuidSchema,
  // numeric(12,3): at most nine whole digits; the action rounds to three decimals.
  counted: z.number().finite().min(0).max(999_999_999).nullable(),
  // The unit the screen shows; a quantity in another unit is refused.
  unit: z.string().min(1).max(40),
});
export const bookStockCountSchema = z.object({ countId: uuidSchema, revision: z.number().int().min(0) });

export type SaveStockCountLineInput = z.input<typeof saveStockCountLineSchema>;
export type BookStockCountInput = z.input<typeof bookStockCountSchema>;

/**
 * The review of a count: a counted line whose counted quantity differs from
 * the quantity on hand the review noted is a difference; the others match.
 * An uncounted line changes nothing.
 */
export function reviewStockCount(lines: readonly StockCountLine[]): {
  differences: StockCountLine[];
  matching: number;
  uncounted: number;
} {
  const differences: StockCountLine[] = [];
  let matching = 0;
  let uncounted = 0;
  for (const line of lines) {
    if (line.counted === null) uncounted += 1;
    else if (line.counted === (line.reviewedOnHand ?? line.onHand)) matching += 1;
    else differences.push(line);
  }
  return { differences, matching, uncounted };
}
