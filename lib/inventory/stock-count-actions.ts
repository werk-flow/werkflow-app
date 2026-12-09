'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import {
  bookStockCountAnswerSchema,
  bookStockCountSchema,
  saveStockCountLineSchema,
  startStockCountSchema,
  stockCountArticleSchema,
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
  'unit_changed',
  'stock_reserved',
]);

const countRefusal = writeRefusalFor(COUNT_REFUSALS);

/** The articles whose stock changed since the review, as count_changed names them in its detail. */
const changedItemIdsSchema = z.array(uuidSchema);
/** The revision a review gave; the booking names it. */
const reviewRevisionSchema = z.number().int().nonnegative();

function changedItemIdsOf(detail: string | undefined): string[] {
  // An unreadable detail names no article; the screen still reviews again.
  try {
    return changedItemIdsSchema.parse(JSON.parse(detail ?? '[]'));
  } catch {
    // best-effort: the refusal itself reaches the caller, only the marks are lost
    return [];
  }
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
  if (error) return countRefusal(error, 'save_failed', 'startInventoryStockCount: start failed');
  const countId = uuidSchema.safeParse(data);
  if (!countId.success) {
    logError('startInventoryStockCount: unexpected answer shape');
    return { success: false, error: 'save_failed' };
  }
  return { success: true, countId: countId.data };
}

/** Saves one counted quantity, or clears it to „nicht gezählt“ (null). */
export async function saveInventoryStockCountLine(rawInput: SaveStockCountLineInput): Promise<ActionResult> {
  const parsed = saveStockCountLineSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { countId, itemId, counted, unit } = parsed.data;
  return writeLine(countId, itemId, counted === null ? null : Math.round(counted * 1000) / 1000, unit);
}

/** „Artikel hinzufügen“: the article joins the count as „nicht gezählt“; a line it has stays as it is. */
export async function addInventoryStockCountArticle(rawInput: {
  countId: string;
  itemId: string;
}): Promise<ActionResult> {
  const parsed = stockCountArticleSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  return writeLine(parsed.data.countId, parsed.data.itemId, null, null);
}

async function writeLine(
  countId: string,
  itemId: string,
  counted: number | null,
  /** The unit the screen shows; null adds the article without a quantity. */
  unit: string | null,
): Promise<ActionResult> {
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { error } = await createSupabaseAdminClient().rpc(
    'save_inventory_stock_count_line',
    rpcArgs('save_inventory_stock_count_line', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_stock_count_id: countId,
      p_item_id: itemId,
      p_counted_quantity: counted,
      p_add: unit === null,
      p_unit: unit,
    }),
  );
  if (error) return countRefusal(error, 'save_failed', 'saveInventoryStockCountLine: save failed');
  revalidateCount(countId);
  return { success: true };
}

/** Notes the quantity on hand of every counted article for the review. */
export async function reviewInventoryStockCount(rawInput: {
  countId: string;
}): Promise<ActionResult<{ revision: number }>> {
  const parsed = stockCountIdSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;

  const { data, error } = await createSupabaseAdminClient().rpc(
    'review_inventory_stock_count',
    rpcArgs('review_inventory_stock_count', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_stock_count_id: parsed.data.countId,
    }),
  );
  if (error) return countRefusal(error, 'save_failed', 'reviewInventoryStockCount: review failed');
  revalidateCount(parsed.data.countId);
  const revision = reviewRevisionSchema.safeParse(data);
  if (!revision.success) {
    logError('reviewInventoryStockCount: unexpected answer shape');
    return { success: false, error: 'save_failed' };
  }
  return { success: true, revision: revision.data };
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
  // The stock of these articles changed since the review: nothing was written.
  if (error?.message === 'count_changed')
    return {
      success: true,
      status: 'changed',
      corrections: 0,
      changedItemIds: changedItemIdsOf(error.details),
    };
  if (error) return countRefusal(error, 'save_failed', 'bookInventoryStockCount: booking failed');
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
  if (error) return countRefusal(error, 'save_failed', 'discardInventoryStockCount: discard failed');
  invalidateInventory();
  return { success: true };
}
