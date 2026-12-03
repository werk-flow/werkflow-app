import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const pagesSchema = z.record(uuidSchema, z.coerce.number().int().min(1).max(1_000_000).catch(1));
const stockSchema = z.object({
  overflow: z.boolean(),
  locations: z
    .array(
      z.object({
        id: uuidSchema,
        name: z.string(),
        isActive: z.literal(true),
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
    .max(LIST_ROW_CAP),
});
export type EmployeeInventoryStock = z.infer<typeof stockSchema>;

/** Each active place carries one server page of stock facts, with no office metadata. */
export async function readEmployeeInventoryStock(
  admin: AdminClient,
  orgId: string,
  params: Record<string, string | string[] | undefined>,
): Promise<ActionResult<{ stock: EmployeeInventoryStock }>> {
  const pages = pagesSchema.catch({}).parse(
    Object.fromEntries(
      Object.entries(params)
        .filter(([key]) => key.startsWith('stock_page_'))
        .map(([key, value]) => [key.slice('stock_page_'.length), value]),
    ),
  );
  const result = await admin.rpc('list_employee_inventory_stock', {
    p_organization_id: orgId,
    p_pages: pages,
  });
  if (result.error) {
    logReadErrors('readEmployeeInventoryStock: read failed', result.error);
    return { success: false, error: 'inventory_failed' };
  }
  const parsed = stockSchema.safeParse(result.data);
  if (!parsed.success) {
    logReadErrors('readEmployeeInventoryStock: invalid stock page', { code: 'invalid_stock_page' });
    return { success: false, error: 'inventory_failed' };
  }
  return parsed.data.overflow
    ? { success: false, error: 'row_overflow' }
    : { success: true, stock: parsed.data };
}
