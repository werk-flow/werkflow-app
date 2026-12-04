import { formatInventoryQuantity, type InventoryStockStatus } from './types';

// `list_inventory_page` computes the same status in SQL for the filter and the
// summary counts; both must change together. Open demand comes from
// `read_inventory_open_material_demand`, which excludes cancelled work. Reservations never change the
// status: unreserved demand above `Verfügbar` is open demand above the stock.

type StockFacts = {
  /** On hand minus reserved. */
  availableQuantity: number;
  /** Open planned demand without a reservation. */
  plannedQuantity: number;
  /** Unreserved planned demand above `Verfügbar`. */
  shortfallQuantity: number;
  stockStatus: InventoryStockStatus;
};

/**
 * An item's `Verfügbar`, its unreserved planned demand, the shortfall and the
 * status. A shortfall outranks every other status, because a planned job
 * cannot get its material. An item without tracked stock has no shortfall and
 * no reservation.
 */
export function inventoryStockFacts(
  item: { trackQuantity: boolean; globalMinimumStock: number },
  totalOnHand: number,
  openPlannedQuantity: number,
  reservedQuantity: number,
): StockFacts {
  const onHand = toStoredQuantity(totalOnHand);
  const reserved = toStoredQuantity(reservedQuantity);
  const plannedQuantity = toStoredQuantity(Math.max(0, openPlannedQuantity - reserved));
  const availableQuantity = Math.max(0, toStoredQuantity(onHand - reserved));
  const shortfallQuantity = item.trackQuantity
    ? Math.max(0, toStoredQuantity(plannedQuantity - availableQuantity))
    : 0;
  return {
    availableQuantity,
    plannedQuantity,
    shortfallQuantity,
    stockStatus: stockStatus(item, onHand, shortfallQuantity),
  };
}

// Quantities are `numeric(12,3)`, which SQL sums exactly. Summed in floating
// point, 0,1 + 0,2 planned against 0,3 in stock would leave a shortfall of
// 5,6e-17 that the SQL status does not see. `+ 0` turns -0 into 0.
export function toStoredQuantity(quantity: number): number {
  return Math.round(quantity * 1000) / 1000 + 0;
}

function stockStatus(
  item: { trackQuantity: boolean; globalMinimumStock: number },
  totalOnHand: number,
  shortfallQuantity: number,
): InventoryStockStatus {
  if (!item.trackQuantity) return 'in_stock';
  if (shortfallQuantity > 0) return 'shortfall';
  if (totalOnHand <= 0) return 'out_of_stock';
  if (item.globalMinimumStock > 0 && totalOnHand <= item.globalMinimumStock) return 'low_stock';
  return 'in_stock';
}

/**
 * `Verfügbar` in words: „Fehlmenge n“ when unreserved planned demand exceeds
 * it, else the quantity. It keeps all three stored decimals, so a shortfall of
 * 0,001 never reads „Fehlmenge 0“.
 */
export function formatAvailableQuantity(
  facts: Pick<StockFacts, 'availableQuantity' | 'shortfallQuantity'>,
  unit: string,
): string {
  return facts.shortfallQuantity > 0
    ? `Fehlmenge ${formatInventoryQuantity(facts.shortfallQuantity, unit, 3)}`
    : formatInventoryQuantity(facts.availableQuantity, unit, 3);
}
