import type { ActionFailure } from '@/lib/action-result';
import type { PurchaseOrderTargetLabel } from '@/lib/inventory/order-schemas';
import type { InventoryUnitCode } from '@/lib/inventory/units';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { ShopLinePrice } from './basket-price';

// A received IDS basket and its takeover into an order
// (werk-flow/werkflow-planning#944, migration 20271204110008): the stored
// shape the parser wrote (lib/ids/basket-xml.ts), the office's decision per
// line, and what the takeover screen and the lists show. Shared by the server
// and the office's screens; employees never reach them.

/** What the office does with one line. */
export const IDS_BASKET_CHOICES = [
  'reference',
  'gtin',
  'catalog',
  'item',
  'without_article',
  'skip',
] as const;
export type IdsBasketChoice = (typeof IDS_BASKET_CHOICES)[number];

const unitCodeSchema = z.string().regex(/^[a-z_]{1,40}$/);

/** One decision: an article only where the choice names one, never a quantity, price or article number. */
const decisionSchema = z
  .object({
    position: z.number().int().min(1).max(500),
    choice: z.enum(IDS_BASKET_CHOICES),
    itemId: uuidSchema.optional(),
    catalogArticleId: uuidSchema.optional(),
    baseUnit: unitCodeSchema.optional(),
  })
  .strict()
  .refine(
    (decision) =>
      (decision.choice === 'gtin' || decision.choice === 'item') === (decision.itemId !== undefined) &&
      (decision.choice === 'catalog') === (decision.catalogArticleId !== undefined) &&
      (decision.baseUnit === undefined || decision.itemId !== undefined),
  );
export type IdsBasketDecision = z.infer<typeof decisionSchema>;

export const takeOverIdsBasketInputSchema = z.object({
  basketId: uuidSchema,
  decisions: z.array(decisionSchema).min(1).max(500),
});
export type TakeOverIdsBasketInput = z.infer<typeof takeOverIdsBasketInputSchema>;

/** A refused takeover; a line refusal names the basket line. */
export type TakeOverIdsBasketFailure = ActionFailure & { position?: number };

const text = z.string().nullable();

/** A line as receive_ids_basket stored it. */
export const storedBasketLineSchema = z.object({
  kind: text,
  articleNumber: z.string().min(1),
  gtin: text,
  quantity: z.string().min(1),
  unitCode: z.string().min(1),
  shortText: text,
  netPrice: text,
  priceBasis: text,
  notice: text,
  errorCode: text,
  errorText: text,
  technicalClarification: z.boolean(),
  hasRawMaterialSurcharge: z.boolean(),
});
export type StoredBasketLine = z.infer<typeof storedBasketLineSchema>;

/** The order facts receive_ids_basket stored. */
export const storedBasketHeaderSchema = z.object({
  supplierOrderNumber: text,
  kommission: text,
  deliveryDate: text,
  deliveryWeek: text,
  deliveryYear: text,
  modeOfShipment: text,
  driverNote: text,
});
type StoredBasketHeader = z.infer<typeof storedBasketHeaderSchema>;

/** The states the screens tell apart; offen and fehlgeschlagen never reach them as a basket to take over. */
const IDS_BASKET_STATES = ['offen', 'empfangen', 'fehlgeschlagen', 'uebernommen', 'verworfen'] as const;
export type IdsBasketState = (typeof IDS_BASKET_STATES)[number];

/** A state read from the database, or null for a value this release does not know. */
export function toIdsBasketState(value: string): IdsBasketState | null {
  return IDS_BASKET_STATES.find((state) => state === value) ?? null;
}

/** An own article a line can map to, in its base unit. */
export type IdsBasketArticle = {
  id: string;
  name: string;
  unit: string;
  /** The purchase unit of its reference for this supplier and article number, if it has one. */
  purchaseUnit: string | null;
};

/** The server's proposal for one line, in the design's order. */
export type IdsBasketProposal =
  | { choice: 'reference' | 'gtin'; article: IdsBasketArticle }
  | { choice: 'catalog'; catalogArticle: { id: string; name: string; unit: string } }
  | { choice: 'item' };

/** The article's purchase price beside the shop's, both per the shop's price quantity. */
type IdsBasketPriceComparison = { articleCents: number; differencePermille: number | null };

export type IdsBasketLineView = {
  position: number;
  line: StoredBasketLine;
  /** The line's inventory unit, null for a code that maps to none. */
  unit: InventoryUnitCode | null;
  unitLabel: string;
  /** The shop's net price per price quantity, as the order line keeps it. */
  shopPrice: ShopLinePrice | null;
  /** Only for an article that counts in the line's unit and has a purchase price. */
  comparison: IdsBasketPriceComparison | null;
  proposal: IdsBasketProposal;
  /** What the screen starts with. */
  initialChoice: IdsBasketChoice;
  /** „ohne Artikel“: only where no reference of this supplier carries the article number. */
  withoutArticleAllowed: boolean;
};

export type IdsBasketDetail = {
  id: string;
  state: IdsBasketState;
  supplierName: string;
  target: PurchaseOrderTargetLabel;
  returnKind: 'warenkorb' | 'bestellt';
  returnFlagMissing: boolean;
  header: StoredBasketHeader;
  receivedAt: string;
  /** The order a taken-over basket became. */
  orderId: string | null;
  lines: IdsBasketLineView[];
  /**
   * „Beim Großhandel nachschlagen“: offered with the article numbers it would
   * ask for; none without such a line or a stored login of a wholesaler with
   * OMD; failed when the login could not be read.
   */
  omdLookup: { status: 'offered'; articles: number } | { status: 'none' } | { status: 'failed' };
};

/** A basket waiting for the office, as „Bestellungen“ lists it. */
type IdsWaitingBasket = {
  id: string;
  supplierName: string;
  target: PurchaseOrderTargetLabel;
  returnKind: 'warenkorb' | 'bestellt';
  returnFlagMissing: boolean;
  lineCount: number;
  receivedAt: string;
};

/** A waiting basket as an Auftrag's material section links it. */
export type IdsWaitingBasketLink = { id: string; supplierName: string };

export type IdsWaitingBaskets = { status: 'loaded'; baskets: IdsWaitingBasket[] } | { status: 'failed' };
