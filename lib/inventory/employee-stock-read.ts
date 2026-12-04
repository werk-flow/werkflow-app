import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { InventoryLocation } from './types';

const pageSchema = z.coerce.number().int().min(1).max(1_000_000).catch(1);
const pagesSchema = z.record(uuidSchema, pageSchema);
const stockSchema = z.object({
  placePage: z.number().int().positive(),
  placeTotal: z.number().int().nonnegative(),
  places: z
    .array(
      z.object({
        id: uuidSchema,
        name: z.string(),
        page: z.number().int().positive(),
        total: z.number().int().nonnegative(),
        rows: z
          .array(
            z.object({
              id: uuidSchema,
              quantity: z.number(),
              item: z.object({ id: uuidSchema, name: z.string(), unit: z.string() }),
            }),
          )
          .max(LIST_PAGE_SIZE),
      }),
    )
    .max(12),
});
export type EmployeeInventoryStock = z.infer<typeof stockSchema> & {
  locations: Pick<InventoryLocation, 'id' | 'name' | 'isActive'>[];
};

/** One server page of active places and their stock, with complete lightweight destinations. */
export async function readEmployeeInventoryStock(
  admin: AdminClient,
  orgId: string,
  params: Record<string, string | string[] | undefined>,
): Promise<ActionResult<{ stock: EmployeeInventoryStock }>> {
  const pages = pagesSchema.parse(
    Object.fromEntries(
      Object.entries(params)
        .filter(
          ([key]) =>
            key.startsWith('stock_page_') && uuidSchema.safeParse(key.slice('stock_page_'.length)).success,
        )
        .map(([key, value]) => [key.slice('stock_page_'.length), value]),
    ),
  );
  const [locations, result] = await Promise.all([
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
    admin.rpc('list_employee_inventory_stock', {
      p_organization_id: orgId,
      p_pages: pages,
      p_place_page: pageSchema.parse(params.stock_places_page),
    }),
  ]);
  const error = locations.error ?? result.error;
  if (error) {
    logReadErrors('readEmployeeInventoryStock: read failed', error);
    return { success: false, error: error.code === 'row_overflow' ? 'row_overflow' : 'inventory_failed' };
  }
  const parsed = stockSchema.safeParse(result.data);
  if (!parsed.success) {
    logReadErrors('readEmployeeInventoryStock: invalid stock page', { code: 'invalid_stock_page' });
    return { success: false, error: 'inventory_failed' };
  }
  return {
    success: true,
    stock: {
      ...parsed.data,
      locations: locations.data.map((location) => ({ id: location.id, name: location.name, isActive: true })),
    },
  };
}
