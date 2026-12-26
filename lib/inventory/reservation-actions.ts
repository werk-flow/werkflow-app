'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { invalidateInventory } from './write-support';

// Admin and Büro set what a planned material line holds at one Lager
// (migration 20271020100001). The database function rechecks the role and
// finds the line and the Lager only inside the caller's organization.

const reservationSchema = z.object({
  lineId: uuidSchema,
  /** The article the dialog showed; a line that holds another one now is refused. */
  itemId: uuidSchema,
  locationId: uuidSchema,
  quantity: z.number().finite().min(0).max(999999999.999).multipleOf(0.001),
});

const reservationRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'quantity_required',
    'line_not_found',
    'work_cancelled',
    'work_state_changing',
    'item_not_found',
    'location_not_found',
    'material_line_item_changed',
  ]),
);

/** A refusal at a limit names the quantity the line may still hold there. */
const LIMIT_REFUSALS = { reservation_exceeds_stock: 'stock', reservation_exceeds_plan: 'plan' } as const;
const possibleQuantitySchema = z.coerce.number().finite().nonnegative();

/**
 * Sets the line's reservation at the Lager to `quantity`; 0 releases it. A
 * quantity above the free stock or the open plan books nothing and answers
 * `limited` with what is still possible.
 */
export async function setJobMaterialReservation(
  rawInput: z.infer<typeof reservationSchema>,
): Promise<
  ActionResult<
    | { status: 'saved'; quantity: number }
    | { status: 'limited'; limit: 'stock' | 'plan'; possibleQuantity: number }
  >
> {
  const parsed = reservationSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const input = parsed.data;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'set_job_material_reservation',
    rpcArgs('set_job_material_reservation', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_line_id: input.lineId,
      p_item_id: input.itemId,
      p_location_id: input.locationId,
      p_quantity: input.quantity,
    }),
  );
  if (
    error &&
    (error.message === 'reservation_exceeds_stock' || error.message === 'reservation_exceeds_plan')
  ) {
    const possible = possibleQuantitySchema.safeParse(error.details);
    return {
      success: true,
      status: 'limited',
      limit: LIMIT_REFUSALS[error.message],
      possibleQuantity: possible.success ? possible.data : 0,
    };
  }
  if (error || data === null)
    return reservationRefusal(error, 'save_failed', 'setJobMaterialReservation: reservation failed');
  invalidateInventory();
  revalidatePath('/auftraege', 'layout');
  return { success: true, status: 'saved', quantity: Number(data) };
}
