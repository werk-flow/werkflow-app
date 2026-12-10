import 'server-only';

import type { MaterialRecent } from '@werkflow/contracts/material';
import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readAllRows } from '@/lib/supabase/query-batches';
import { readFieldMaterialSelection } from './field-material-read';
import { INVENTORY_PICKER_PAGE_SIZE } from './types';

const RECENT_MATERIAL_DAYS = 30;
const RECENT_ARTICLE_LIMIT = INVENTORY_PICKER_PAGE_SIZE;
const DAY_MS = 86_400_000;

export async function readFieldMaterialRecent(
  context: ActionContext,
): Promise<ActionResult<{ recent: MaterialRecent }>> {
  const admin = createSupabaseAdminClient();
  const now = new Date();
  const since = new Date(now.getTime() - RECENT_MATERIAL_DAYS * DAY_MS).toISOString();
  const until = now.toISOString();
  const [takes, uses] = await Promise.all([
    readAllRows(
      (from, to) =>
        admin
          .from('inventory_movements')
          .select('item_id, created_at, inventory_items!inner()')
          .eq('organization_id', context.orgId)
          .eq('actor_id', context.userId)
          .eq('inventory_items.organization_id', context.orgId)
          .eq('inventory_items.is_active', true)
          .eq('movement_type', 'job_take')
          .gte('created_at', since)
          .lte('created_at', until)
          .order('id')
          .range(from, to),
      { cap: LIST_ROW_CAP },
    ),
    readAllRows(
      (from, to) =>
        admin
          .from('job_material_use_events')
          .select('item_id, created_at, inventory_items!inner()')
          .eq('organization_id', context.orgId)
          .eq('actor_id', context.userId)
          .eq('inventory_items.organization_id', context.orgId)
          .eq('inventory_items.is_active', true)
          .is('corrects_event_id', null)
          .gte('created_at', since)
          .lte('created_at', until)
          .order('id')
          .range(from, to),
      { cap: LIST_ROW_CAP },
    ),
  ]);
  if (takes.error || uses.error) {
    logReadErrors('readFieldMaterialRecent: booking read failed', takes.error, uses.error);
    return { success: false, error: 'items_failed' };
  }
  // An incomplete history cannot establish the latest use of each article.
  if (takes.overflow || uses.overflow) return { success: true, recent: { items: [], overflow: true } };
  const newestFirst = [...takes.data, ...uses.data].toSorted(
    (left, right) =>
      Date.parse(right.created_at) - Date.parse(left.created_at) || left.item_id.localeCompare(right.item_id),
  );
  const ids = [...new Set(newestFirst.map(({ item_id }) => item_id))];
  const result = await readFieldMaterialSelection(context, ids.slice(0, RECENT_ARTICLE_LIMIT));
  if (!result.success) return result;
  return { success: true, recent: { items: result.items, overflow: ids.length > RECENT_ARTICLE_LIMIT } };
}
