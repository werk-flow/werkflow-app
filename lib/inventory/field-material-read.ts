import 'server-only';

import type { MaterialRecent, MaterialSearch, MaterialSearchQuery } from '@werkflow/contracts/material';
import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { loadInventoryPickerOptions } from './catalog-reads';
import { getJobContext } from './job-project-access';
import { INVENTORY_PICKER_PAGE_SIZE, type InventoryLocation, type InventoryPickerOption } from './types';

export async function readWebJobMaterialPicker(
  context: ActionContext,
  jobId: string,
  options: { searchTerm: string; exactItemId: string | undefined },
): Promise<ActionResult<{ items: InventoryPickerOption[]; locations: InventoryLocation[] }>> {
  const job = await getJobContext(context, jobId);
  if (!job.success) return job;
  return loadInventoryPickerOptions(createSupabaseAdminClient(), context.orgId, context.isManagerOrAbove, {
    ...options,
    itemLimit: INVENTORY_PICKER_PAGE_SIZE,
  });
}

/** Reuse the web picker’s role-specific projection, in the order chosen by the phone read. */
export async function readFieldMaterialSelection(
  context: ActionContext,
  itemIds: string[],
  matchedBarcodeByItem?: Map<string, string>,
): Promise<ActionResult<{ items: MaterialRecent['items'] }>> {
  const result = await loadInventoryPickerOptions(
    createSupabaseAdminClient(),
    context.orgId,
    context.isManagerOrAbove,
    {
      itemLimit: INVENTORY_PICKER_PAGE_SIZE,
      selection: { itemIds, ...(matchedBarcodeByItem && { matchedBarcodeByItem }) },
    },
  );
  if (!result.success) return result;
  const byId = new Map(result.items.map((item) => [item.id, item]));
  const activeLocations = new Set(result.locations.map((location) => location.id));
  const items = itemIds.flatMap((id) => {
    const item = byId.get(id);
    if (!item) return [];
    const { supplierName, supplierArticleNumber, isBillable, ...fieldItem } = item;
    const stockByLocation = fieldItem.stockByLocation.filter((stock) =>
      activeLocations.has(stock.locationId),
    );
    const availableQuantity = stockByLocation.reduce((sum, stock) => sum + stock.quantityOnHand, 0);
    return [
      {
        ...fieldItem,
        stockByLocation,
        availableQuantity,
        ...(context.isManagerOrAbove && { supplierName, supplierArticleNumber, isBillable }),
      },
    ];
  });
  return { success: true, items };
}

export async function readFieldMaterialSearch(
  context: ActionContext,
  { q, cursor }: MaterialSearchQuery,
): Promise<ActionResult<{ page: MaterialSearch }>> {
  const admin = createSupabaseAdminClient();
  const limit = INVENTORY_PICKER_PAGE_SIZE + 1;
  const pattern = `%${q}%`;
  const itemMatches = (column: 'name' | 'internal_sku' | 'manufacturer') => {
    const query = admin
      .from('inventory_items')
      .select('id')
      .eq('organization_id', context.orgId)
      .eq('is_active', true)
      .ilike(column, pattern)
      .order('id')
      .limit(limit);
    return cursor ? query.gt('id', cursor) : query;
  };
  // Embed matching barcodes so each article occupies one row in the page, however many barcodes match.
  const barcodeQuery = admin
    .from('inventory_items')
    .select('id, inventory_item_barcodes!inner(barcode_value)')
    .eq('organization_id', context.orgId)
    .eq('is_active', true)
    .eq('inventory_item_barcodes.organization_id', context.orgId)
    .ilike('inventory_item_barcodes.barcode_value', pattern)
    .order('is_primary', { referencedTable: 'inventory_item_barcodes', ascending: false })
    .order('id', { referencedTable: 'inventory_item_barcodes' })
    .limit(1, { referencedTable: 'inventory_item_barcodes' })
    .order('id')
    .limit(limit);
  const [name, sku, manufacturer, barcode] = await Promise.all([
    itemMatches('name'),
    itemMatches('internal_sku'),
    itemMatches('manufacturer'),
    cursor ? barcodeQuery.gt('id', cursor) : barcodeQuery,
  ]);
  if (name.error || sku.error || manufacturer.error || barcode.error) {
    logReadErrors(
      'readFieldMaterialSearch: item search failed',
      name.error,
      sku.error,
      manufacturer.error,
      barcode.error,
    );
    return { success: false, error: 'items_failed' };
  }

  // The first limit ids of each match set contain the first limit unique ids of their union.
  const ids = [
    ...new Set(
      [...(name.data ?? []), ...(sku.data ?? []), ...(manufacturer.data ?? []), ...(barcode.data ?? [])].map(
        ({ id }) => id,
      ),
    ),
  ].toSorted();
  const pageIds = ids.slice(0, INVENTORY_PICKER_PAGE_SIZE);
  const matchedBarcodes = new Map<string, string>();
  for (const row of barcode.data ?? []) {
    const match = row.inventory_item_barcodes[0];
    if (match) matchedBarcodes.set(row.id, match.barcode_value);
  }
  const result = await readFieldMaterialSelection(context, pageIds, matchedBarcodes);
  if (!result.success) return result;
  const nextCursor = ids.length > INVENTORY_PICKER_PAGE_SIZE ? (pageIds.at(-1) ?? null) : null;
  return { success: true, page: { items: result.items, nextCursor } };
}
