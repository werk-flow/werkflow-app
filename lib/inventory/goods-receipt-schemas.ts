import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// Goods receipt of an order from a wholesaler (migration 20271204110003): the
// office's input and the receipt history the order page shows. Admin and Büro
// only; employees never reach them.

/** „Wareneingang buchen“: what arrived of one order, in base units, into one place. */
export const bookGoodsReceiptInputSchema = z.object({
  orderId: uuidSchema,
  /** One per dialog opening: a resend after a lost answer books nothing twice. */
  operationId: uuidSchema,
  /** The Lager, or null for straight onto the order's job or project. */
  locationId: uuidSchema.nullable(),
  deliveryNoteNumber: z.string().trim().max(100),
  lines: z
    .array(
      z.object({
        orderLineId: uuidSchema,
        quantity: z.number().finite().positive().max(999999999.999).multipleOf(0.001),
        /** The line's base unit, as the dialog showed it. */
        unit: z.string().trim().min(1).max(40),
      }),
    )
    .min(1)
    .max(500),
  /** Every line the dialog showed, with what it had received then; a receipt in between refuses the booking. */
  expectedReceivedLines: z
    .array(
      z.object({
        orderLineId: uuidSchema,
        receivedBaseQuantity: z.number().finite().nonnegative().max(999999999.999).multipleOf(0.001),
      }),
    )
    .min(1)
    .max(500),
});
export type BookGoodsReceiptInput = z.infer<typeof bookGoodsReceiptInputSchema>;

/** One line of a booked receipt: what arrived of an order line, and where it went. */
type GoodsReceiptLine = {
  id: string;
  position: number;
  shortText: string;
  /** The quantity in the line's base unit. */
  quantity: number;
  unit: string;
  /** The Lager's name, or null for straight onto the order's job or project. */
  locationName: string | null;
};

export type GoodsReceipt = {
  id: string;
  deliveredAt: string;
  createdByName: string;
  deliveryNoteNumber: string | null;
  /** A receipt booked from a read delivery note names its source. */
  fromDeliveryNote: boolean;
  lines: GoodsReceiptLine[];
};
