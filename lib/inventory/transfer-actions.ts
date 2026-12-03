'use server';

import type { ActionResult } from '@/lib/action-result';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { invalidateInventory } from './write-support';

const transferSchema = z.object({
  itemId: uuidSchema,
  fromLocationId: uuidSchema,
  toLocationId: uuidSchema,
  quantity: z.number().finite().positive().max(999999999.999).multipleOf(0.001),
  note: z.string().trim().max(2000),
  operationId: uuidSchema,
});
const transferRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'item_not_found',
    'location_not_found',
    'same_location',
    'quantity_required',
    'stock_would_go_negative',
    'stock_reserved',
    'material_idempotency_conflict',
  ]),
);

/** Office-only paired booking. The database checks objects under the caller's organization. */
export async function transferInventoryStock(
  rawInput: z.infer<typeof transferSchema>,
): Promise<ActionResult<{ transferId: string }>> {
  const parsed = transferSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const input = parsed.data;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc(
    'transfer_inventory_stock',
    rpcArgs('transfer_inventory_stock', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_item_id: input.itemId,
      p_from_location_id: input.fromLocationId,
      p_to_location_id: input.toLocationId,
      p_quantity: input.quantity,
      p_note: input.note,
      p_operation_id: input.operationId,
    }),
  );
  if (error || !data)
    return transferRefusal(error, 'transfer_failed', 'transferInventoryStock: booking failed');
  invalidateInventory();
  return { success: true, transferId: data };
}
