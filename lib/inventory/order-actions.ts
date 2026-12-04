'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { createPurchaseOrderInputSchema, type CreatePurchaseOrderInput } from './order-schemas';
import { INVENTORY_UNITS } from './units';

// Admin and Büro record and cancel orders from a wholesaler (migration
// 20271020140001). The database functions recheck the role and find the
// supplier, target and articles only inside the caller's organization.

const createRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'supplier_not_found',
    'job_not_found',
    'project_not_found',
    'location_not_found',
    'work_cancelled',
    'item_not_found',
    'unit_changed',
    'purchase_order_idempotency_conflict',
  ]),
);
const cancelRefusal = writeRefusalFor(
  new Set(['not_authorized', 'order_not_found', 'order_not_cancellable', 'material_use_recorded']),
);

function revalidateOrderViews(): void {
  revalidatePath('/inventar', 'layout');
  revalidatePath('/auftraege', 'layout');
}

/**
 * Records a manual order: own articles in their base unit. A line of an order
 * for a job or project is planned there at once. A resend under the same
 * operation id answers the first order.
 */
export async function createPurchaseOrder(
  rawInput: CreatePurchaseOrderInput,
): Promise<ActionResult<{ orderId: string }>> {
  const parsed = createPurchaseOrderInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const input = parsed.data;
  const admin = createSupabaseAdminClient();

  // The unit of each article as the order states it; an article of another organization stays unknown here.
  const itemIds = [...new Set(input.lines.map((line) => line.itemId))];
  const { data: items, error: itemsError } = await readInBatches(itemIds, (batch) =>
    admin
      .from('inventory_items')
      .select('id, unit')
      .eq('organization_id', auth.context.orgId)
      .in('id', [...batch]),
  );
  if (itemsError) {
    logError('createPurchaseOrder: article read failed', itemsError);
    return { success: false, error: 'save_failed' };
  }
  const units = new Map(items.map((item) => [item.id, item.unit]));
  // An article whose unit changed since the dialog showed it would count the quantity in another unit.
  if (input.lines.some((line) => units.has(line.itemId) && units.get(line.itemId) !== line.unit))
    return { success: false, error: 'unit_changed' };
  const lines = input.lines.map((line) => {
    const known = INVENTORY_UNITS.find((definition) => definition.code === line.unit);
    return {
      itemId: line.itemId,
      quantity: line.quantity,
      unit: known?.code ?? null,
      unitText: known?.label ?? line.unit,
    };
  });

  const target = input.target;
  const { data, error } = await admin.rpc(
    'create_purchase_order',
    rpcArgs('create_purchase_order', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_operation_id: input.operationId,
      p_supplier_id: input.supplierId,
      p_job_id: target.kind === 'job' ? target.id : null,
      p_project_id: target.kind === 'project' ? target.id : null,
      p_location_id: target.kind === 'location' ? target.id : null,
      p_state: 'bestellt',
      p_supplier_order_number: input.supplierOrderNumber,
      p_kommission: input.kommission,
      p_lines: lines,
    }),
  );
  if (error || !data) return createRefusal(error, 'save_failed', 'createPurchaseOrder: create failed');
  revalidateOrderViews();
  return { success: true, orderId: data };
}

/** Cancels an order before anything arrived and removes what it planned on its job or project. */
export async function cancelPurchaseOrder(rawOrderId: string): Promise<ActionResult> {
  const orderId = uuidSchema.safeParse(rawOrderId);
  if (!orderId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { error } = await createSupabaseAdminClient().rpc(
    'cancel_purchase_order',
    rpcArgs('cancel_purchase_order', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_order_id: orderId.data,
    }),
  );
  if (error) return cancelRefusal(error, 'save_failed', 'cancelPurchaseOrder: cancel failed');
  revalidateOrderViews();
  return { success: true };
}
