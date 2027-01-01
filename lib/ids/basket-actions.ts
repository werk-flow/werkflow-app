'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { tradeUnitCodeTable } from '@/lib/inventory/trade-unit-codes';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { idsNetPriceReading } from '@/lib/wholesaler-access/known-wholesalers';
import {
  takeOverIdsBasketInputSchema,
  type TakeOverIdsBasketFailure,
  type TakeOverIdsBasketInput,
} from './basket-schemas';

// Admin and Büro take a received IDS basket over as an order, or discard it
// (migration 20271204110008). The client names the basket and one decision per
// line; take_over_ids_basket reads quantities, units, prices, article numbers,
// the supplier and the target from the stored basket alone, and rechecks the
// caller's role and organization.

/** Refusals that name a basket line; the database's detail is that line's position. */
const LINE_REFUSALS = new Set([
  'reference_matches',
  'item_not_found',
  'catalog_article_not_found',
  'unit_changed',
  'order_line_quantity_too_large',
]);

const takeOverRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'basket_not_found',
    'basket_closed',
    'nothing_to_take_over',
    'work_cancelled',
    'work_state_changing',
    'work_changed',
    'job_not_found',
    'project_not_found',
    'location_not_found',
    'supplier_not_found',
    'item_archived',
    'purchase_order_idempotency_conflict',
    ...LINE_REFUSALS,
  ]),
);
const discardRefusal = writeRefusalFor(new Set(['not_authorized', 'basket_not_found', 'basket_closed']));

/**
 * Takes a received basket over as one order in one call: the decided lines,
 * planned on the job or project where they count in the article's unit. A
 * basket already taken over answers its order.
 */
export async function takeOverIdsBasket(
  rawInput: TakeOverIdsBasketInput,
): Promise<{ success: true; orderId: string } | TakeOverIdsBasketFailure> {
  const parsed = takeOverIdsBasketInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const input = parsed.data;

  // Only the wholesaler key is read here, for how its prices read; the function locks and rechecks the basket.
  const { data: basket, error: readError } = await admin
    .from('inventory_ids_baskets')
    .select('wholesaler_key')
    .eq('organization_id', auth.context.orgId)
    .eq('id', input.basketId)
    .maybeSingle();
  if (readError) {
    logError('takeOverIdsBasket: basket read failed', readError);
    return { success: false, error: 'save_failed' };
  }
  if (!basket) return { success: false, error: 'basket_not_found' };

  const { data, error } = await admin.rpc(
    'take_over_ids_basket',
    rpcArgs('take_over_ids_basket', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_basket_id: input.basketId,
      p_decisions: input.decisions,
      p_unit_codes: tradeUnitCodeTable(),
      p_net_price: idsNetPriceReading(basket.wholesaler_key),
    }),
  );
  if (error || !data) {
    const failure = takeOverRefusal(error, 'save_failed', 'takeOverIdsBasket: take over failed');
    const position = Number(error?.details);
    return LINE_REFUSALS.has(failure.error) && Number.isInteger(position) && position > 0
      ? { ...failure, position }
      : failure;
  }
  revalidatePath('/inventar', 'layout');
  revalidatePath('/auftraege', 'layout');
  return { success: true, orderId: data };
}

/** „Verwerfen“: the basket is closed without an order and keeps its content. */
// reviewed-set: one-row — discard_ids_basket takes the shown basket; the lines of a received basket never change. The function refuses a basket already taken over, and a repeat for a discarded one (verworfen) answers success and changes nothing.
export async function discardIdsBasket(rawBasketId: string): Promise<ActionResult> {
  const basketId = uuidSchema.safeParse(rawBasketId);
  if (!basketId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { error } = await createSupabaseAdminClient().rpc(
    'discard_ids_basket',
    rpcArgs('discard_ids_basket', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_basket_id: basketId.data,
    }),
  );
  if (error) return discardRefusal(error, 'save_failed', 'discardIdsBasket: discard failed');
  revalidatePath('/inventar', 'layout');
  revalidatePath('/auftraege', 'layout');
  return { success: true };
}
