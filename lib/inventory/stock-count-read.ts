import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { uuidSchema } from '@/lib/validation/uuid';
import { STOCK_COUNT_LINE_LIMIT, stockCountSchema, type StockCount } from './stock-count';

/**
 * One count of the caller's organization with its lines, for Admin and Büro.
 * More lines than one count shows fail as `too_many_lines` instead of a cut list.
 */
export async function readInventoryStockCount(
  rawCountId: string,
): Promise<ActionResult<{ count: StockCount }, string>> {
  const countId = uuidSchema.safeParse(rawCountId);
  if (!countId.success) return { success: false, error: 'count_not_found' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;

  const { data, error } = await createSupabaseAdminClient().rpc(
    'read_inventory_stock_count',
    rpcArgs('read_inventory_stock_count', {
      p_organization_id: auth.context.orgId,
      p_stock_count_id: countId.data,
    }),
  );
  if (error) {
    logError('readInventoryStockCount: read failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (data === null) return { success: false, error: 'count_not_found' };
  const count = stockCountSchema.safeParse(data);
  if (!count.success) {
    logError('readInventoryStockCount: unexpected answer shape');
    return { success: false, error: 'load_failed' };
  }
  if (count.data.lines.length > STOCK_COUNT_LINE_LIMIT) return { success: false, error: 'too_many_lines' };
  return { success: true, count: count.data };
}
