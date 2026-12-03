import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import type { InventoryOverviewItem } from './types';

export type EmployeeInventoryStock = {
  locations: Array<{ id: string; name: string; isActive: boolean }>;
  rows: Array<{
    id: string;
    locationId: string;
    quantity: number;
    item: Pick<InventoryOverviewItem, 'id' | 'name' | 'unit'>;
  }>;
};

/** Complete stock facts only. The page authorizes the active member before calling this reader. */
export async function readEmployeeInventoryStock(
  admin: AdminClient,
  orgId: string,
): Promise<ActionResult<{ stock: EmployeeInventoryStock }>> {
  const [locations, items, stocks] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_locations')
          .select('id,name')
          .eq('organization_id', orgId)
          .eq('is_active', true)
          .order('name')
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_items')
          .select('id,name,unit')
          .eq('organization_id', orgId)
          .eq('is_active', true)
          .eq('track_quantity', true)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_stock_levels')
          .select('id,item_id,location_id,quantity_on_hand')
          .eq('organization_id', orgId)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  const error = locations.error ?? items.error ?? stocks.error;
  if (error) {
    logReadErrors('readEmployeeInventoryStock: read failed', error);
    return { success: false, error: error.code === 'row_overflow' ? 'row_overflow' : 'inventory_failed' };
  }
  const byItemId = new Map(items.data.map((item) => [item.id, item]));
  const activeLocations = new Set(locations.data.map((location) => location.id));
  const rows = stocks.data
    .flatMap((stock) => {
      const item = byItemId.get(stock.item_id);
      return item && activeLocations.has(stock.location_id)
        ? [
            {
              id: stock.id,
              locationId: stock.location_id,
              quantity: stock.quantity_on_hand,
              item: { id: item.id, name: item.name, unit: item.unit },
            },
          ]
        : [];
    })
    .sort(
      (left, right) => left.item.name.localeCompare(right.item.name, 'de') || left.id.localeCompare(right.id),
    );
  return {
    success: true,
    stock: {
      locations: locations.data.map((location) => ({ id: location.id, name: location.name, isActive: true })),
      rows,
    },
  };
}
