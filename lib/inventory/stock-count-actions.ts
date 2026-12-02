'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import {
  bookStockCountAnswerSchema,
  bookStockCountSchema,
  saveStockCountLineSchema,
  startStockCountSchema,
  stockCountIdSchema,
  type BookStockCountInput,
  type SaveStockCountLineInput,
} from './stock-count';
import { invalidateInventory } from './write-support';

// The Server Actions of a stock count (migration 20270810100000). Only Admin
// and Büro count; each action passes the caller's organization and actor to
// one database function, which rechecks the role and finds the count, the
// location and the article only inside that organization.

/** The refusals the count functions raise that the screen names. */
const COUNT_REFUSALS = new Set([
  'not_authorized',
  'invalid_input',
  'count_not_found',
  'count_booked',
  'location_not_found',
  'item_not_found',
]);

function stockCountFailure(label: string, error: { code?: string; message?: string }): ActionResult<never> {
  const message = error.message ?? '';
  if (COUNT_REFUSALS.has(message)) return { success: false, error: message };
  logError(label, error);
  return { success: false, error: 'save_failed' };
}

function revalidateCount(countId: string): void {
  revalidatePath(`/inventar/zaehlung/${countId}`);
}

/** Opens the open count of a Lager or vehicle, or starts one. */
export async function startInventoryStockCount(rawInput: {
  locationId: string;
}): Promise<ActionResult<{ countId: string }>> {
  const parsed = startStockCountSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;

  const { data, error } = await createSupabaseAdminClient().rpc(
    'start_inventory_stock_count',
    rpcArgs('start_inventory_stock_count', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_location_id: parsed.data.locationId,
    }),
  );
  if (error) return stockCountFailure('startInventoryStockCount: start failed', error);
  return { success: true, countId: data };
}

/** Saves one counted quantity, or „nicht gezählt“ (null), which also adds an article. */
export async function saveInventoryStockCountLine(rawInput: SaveStockCountLineInput): Promise<ActionResult> {
  const parsed = saveStockCountLineSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { countId, itemId, counted } = parsed.data;

  const { error } = await createSupabaseAdminClient().rpc(
    'save_inventory_stock_count_line',
    rpcArgs('save_inventory_stock_count_line', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_stock_count_id: countId,
      p_item_id: itemId,
      p_counted_quantity: counted === null ? null : Math.round(counted * 1000) / 1000,
    }),
  );
  if (error) return stockCountFailure('saveInventoryStockCountLine: save failed', error);
  revalidateCount(countId);
  return { success: true };
}

/** Notes the quantity on hand of every counted article for the review. */
export async function reviewInventoryStockCount(rawInput: { countId: string }): Promise<ActionResult> {
  const parsed = stockCountIdSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;

  const { error } = await createSupabaseAdminClient().rpc(
    'review_inventory_stock_count',
    rpcArgs('review_inventory_stock_count', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_stock_count_id: parsed.data.countId,
    }),
  );
  if (error) return stockCountFailure('reviewInventoryStockCount: review failed', error);
  revalidateCount(parsed.data.countId);
  return { success: true };
}

/**
 * Books the reviewed differences in one call and closes the count. A count
 * changed since the review books nothing and answers `changed` with the
 * articles whose stock moved; a repeat confirm books once.
 */
export async function bookInventoryStockCount(
  rawInput: BookStockCountInput,
): Promise<ActionResult<{ status: 'booked' | 'changed'; corrections: number; changedItemIds: string[] }>> {
  const parsed = bookStockCountSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;

  const { data, error } = await createSupabaseAdminClient().rpc(
    'book_inventory_stock_count',
    rpcArgs('book_inventory_stock_count', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_stock_count_id: parsed.data.countId,
      p_revision: parsed.data.revision,
    }),
  );
  // A stock row created while the booking ran: nothing was written.
  if (error?.message === 'count_changed')
    return { success: true, status: 'changed', corrections: 0, changedItemIds: [] };
  if (error) return stockCountFailure('bookInventoryStockCount: booking failed', error);
  const answer = bookStockCountAnswerSchema.safeParse(data);
  if (!answer.success) {
    logError('bookInventoryStockCount: unexpected answer shape');
    return { success: false, error: 'save_failed' };
  }
  revalidateCount(parsed.data.countId);
  if (answer.data.status === 'booked') invalidateInventory();
  const { status, corrections, changedItemIds } = answer.data;
  return { success: true, status, corrections, changedItemIds };
}

/** Deletes an open count with its entries. */
export async function discardInventoryStockCount(rawInput: { countId: string }): Promise<ActionResult> {
  const parsed = stockCountIdSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;

  const { error } = await createSupabaseAdminClient().rpc(
    'discard_inventory_stock_count',
    rpcArgs('discard_inventory_stock_count', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_stock_count_id: parsed.data.countId,
    }),
  );
  if (error) return stockCountFailure('discardInventoryStockCount: discard failed', error);
  invalidateInventory();
  return { success: true };
}
