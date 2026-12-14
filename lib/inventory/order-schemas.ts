import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { GoodsReceipt } from './goods-receipt-schemas';

// Orders from a wholesaler (migration 20271020140001): the states, the input
// of a manual order and the shape the order readers answer. Shared by the
// server and the office's screens; employees never reach them.

export const PURCHASE_ORDER_STATES = [
  'warenkorb',
  'bestellt',
  'teilweise_geliefert',
  'geliefert',
  'storniert',
] as const;
export type PurchaseOrderState = (typeof PURCHASE_ORDER_STATES)[number];

export const PURCHASE_ORDER_STATE_LABELS: Record<PurchaseOrderState, string> = {
  warenkorb: 'Warenkorb',
  bestellt: 'Bestellt',
  teilweise_geliefert: 'Teilweise geliefert',
  geliefert: 'Geliefert',
  storniert: 'Storniert',
};

/** A state read from the database, or null for a value this release does not know. */
export function toPurchaseOrderState(value: string): PurchaseOrderState | null {
  return PURCHASE_ORDER_STATES.find((state) => state === value) ?? null;
}

/** The states an order can still be cancelled in: nothing has arrived yet. */
export function canCancelPurchaseOrder(state: PurchaseOrderState): boolean {
  return state === 'warenkorb' || state === 'bestellt';
}

/** The states an order takes a goods receipt in: ordered, and not everything has arrived. */
export function canReceivePurchaseOrder(state: PurchaseOrderState): boolean {
  return state === 'bestellt' || state === 'teilweise_geliefert';
}

/** Where the ordered material goes: one job, one project or one Lager. */
const purchaseOrderTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('job'), id: uuidSchema }),
  z.object({ kind: z.literal('project'), id: uuidSchema }),
  z.object({ kind: z.literal('location'), id: uuidSchema }),
]);
export type PurchaseOrderTarget = z.infer<typeof purchaseOrderTargetSchema>;

export const PURCHASE_ORDER_LINE_LIMIT = 100;

/** A manual order: own articles in their base unit, as the office ordered by phone or in a shop. */
export const createPurchaseOrderInputSchema = z.object({
  /** One per dialog opening: a resend after a lost answer creates no second order. */
  operationId: uuidSchema,
  supplierId: uuidSchema,
  target: purchaseOrderTargetSchema,
  supplierOrderNumber: z.string().trim().max(100),
  kommission: z.string().trim().max(200),
  lines: z
    .array(
      z.object({
        itemId: uuidSchema,
        quantity: z.number().finite().positive().max(999999999.999).multipleOf(0.001),
        /** The unit the dialog showed; an article whose unit changed since is refused. */
        unit: z.string().trim().min(1).max(40),
      }),
    )
    .min(1)
    .max(PURCHASE_ORDER_LINE_LIMIT),
});
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderInputSchema>;

/** The orders view's URL state beside `/inventar`'s own. */
export const purchaseOrderFilterSchema = z.object({
  orderState: z.enum(['all', ...PURCHASE_ORDER_STATES]).catch('all'),
  supplier: z.union([z.literal('all'), uuidSchema]).catch('all'),
});
export type PurchaseOrderFilter = z.infer<typeof purchaseOrderFilterSchema>;

/** What the material goes to, as a list row and the order page name it. */
export type PurchaseOrderTargetLabel = {
  kind: PurchaseOrderTarget['kind'];
  id: string;
  /** „AUF-2026-12 · Bad Erdgeschoss“, a project's name or a Lager's. */
  label: string;
  href: string;
};

export type PurchaseOrderListRow = {
  id: string;
  state: PurchaseOrderState;
  supplierName: string;
  supplierOrderNumber: string | null;
  kommission: string | null;
  target: PurchaseOrderTargetLabel;
  lineCount: number;
  createdAt: string;
};

export type PurchaseOrderPage =
  | { status: 'loaded'; rows: PurchaseOrderListRow[]; total: number }
  | { status: 'failed' };

export type PurchaseOrderLine = {
  id: string;
  position: number;
  supplierArticleNumber: string | null;
  shortText: string;
  /** The own article, or null until the office picks one. */
  itemId: string | null;
  quantity: number;
  /** The unit code the line was ordered in, when it is one of the unit list. */
  unit: string | null;
  unitText: string;
  /** The quantity in the article's base unit; null when the line does not map or convert. */
  baseQuantity: number | null;
  baseUnit: string | null;
  /** What arrived so far, in the base unit. */
  receivedBaseQuantity: number;
  priceCents: number | null;
  priceQuantity: number;
};

export type PurchaseOrderDetail = {
  id: string;
  state: PurchaseOrderState;
  supplierName: string;
  supplierOrderNumber: string | null;
  kommission: string | null;
  target: PurchaseOrderTargetLabel;
  createdAt: string;
  createdByName: string;
  cancelledAt: string | null;
  cancelledByName: string | null;
  /** Material the order planned was used on its job: „Stornieren“ would be refused. */
  hasRecordedUse: boolean;
  lines: PurchaseOrderLine[];
  /** What arrived, oldest first; null when its read failed, so the order still shows. */
  receipts: GoodsReceipt[] | null;
  /** The organization's active Lager a receipt can go to. */
  locations: Array<{ id: string; name: string }>;
};

/** The order a planned job line came from, as the office sees it on the job. */
export type JobMaterialLineOrder = {
  orderId: string;
  supplierName: string;
  state: PurchaseOrderState;
  /** Ordered and arrived so far, in the line's base unit; ordered is null for a line that does not convert. */
  orderedQuantity: number | null;
  receivedQuantity: number;
};
