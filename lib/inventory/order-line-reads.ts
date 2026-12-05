import 'server-only';

import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { toPurchaseOrderState, type JobMaterialLineOrder } from './order-schemas';
import { toNumber } from './types';

// The wholesaler order behind a planned job line, for the office's job and
// project material (migration 20271020140001). Kept apart from ./order-reads,
// so the material readers load no caller resolution of their own.

/**
 * The order each planned job line came from, by line id, for the office's
 * view of a job or project; null when the read fails. Lines planned by hand
 * have none.
 */
export async function readJobMaterialLineOrders(
  admin: AdminClient,
  orgId: string,
  lines: ReadonlyArray<{ id: string; source_kind: string | null; source_id: string | null }>,
): Promise<Map<string, JobMaterialLineOrder> | null> {
  const bySource = new Map(
    lines.flatMap((line) =>
      line.source_kind === 'purchase_order_line' && line.source_id
        ? [[line.source_id, line.id] as const]
        : [],
    ),
  );
  if (bySource.size === 0) return new Map();
  const { data, error } = await readInBatches([...bySource.keys()], (batch) =>
    admin
      .from('inventory_purchase_order_lines')
      .select(
        'id, quantity_in_base_unit, received_quantity_in_base_unit, order:inventory_purchase_orders(id, state, supplier:inventory_suppliers(name))',
      )
      .eq('organization_id', orgId)
      .in('id', [...batch]),
  );
  if (error) {
    logError('readJobMaterialLineOrders: read failed', error);
    return null;
  }
  const orders = new Map<string, JobMaterialLineOrder>();
  for (const row of data) {
    const lineId = bySource.get(row.id);
    const state = row.order ? toPurchaseOrderState(row.order.state) : null;
    if (!lineId || !row.order?.supplier || !state) continue;
    orders.set(lineId, {
      orderId: row.order.id,
      supplierName: row.order.supplier.name,
      state,
      orderedQuantity: row.quantity_in_base_unit === null ? null : toNumber(row.quantity_in_base_unit),
      receivedQuantity: toNumber(row.received_quantity_in_base_unit),
    });
  }
  return orders;
}
