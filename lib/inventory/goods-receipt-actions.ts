'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { bookGoodsReceiptInputSchema, type BookGoodsReceiptInput } from './goods-receipt-schemas';

// Admin and Büro book what arrived of an order (migration 20271020230000).
// book_goods_receipt rechecks the role and finds the order, its lines and the
// Lager only inside the caller's organization.

const receiptRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'order_not_found',
    'order_not_receivable',
    'order_line_not_found',
    'order_line_unmapped',
    'receipt_unit_mismatch',
    'receipt_unit_changed',
    'receipt_exceeds_order',
    'receipt_order_changed',
    'location_not_found',
    'item_archived',
    'item_not_tracked',
    'work_changed',
    'work_cancelled',
    'material_line_not_found',
    'material_line_cancelled',
    'goods_receipt_idempotency_conflict',
  ]),
);

/**
 * Books one receipt of an order, every line into one Lager or straight onto
 * the order's job or project. A resend under the same operation id books once.
 */
export async function bookGoodsReceipt(
  rawInput: BookGoodsReceiptInput,
): Promise<ActionResult<{ receiptId: string }>> {
  const parsed = bookGoodsReceiptInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const input = parsed.data;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'book_goods_receipt',
    rpcArgs('book_goods_receipt', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_order_id: input.orderId,
      p_operation_id: input.operationId,
      p_lines: input.lines.map((line) => ({
        orderLineId: line.orderLineId,
        quantity: line.quantity,
        unit: line.unit,
        locationId: input.locationId,
      })),
      p_expected_received_lines: input.expectedReceivedLines,
      p_delivered_at: null,
      p_delivery_note_number: input.deliveryNoteNumber || null,
      // Only a server function reading a delivery note names a Kommission and a source.
      p_kommission: null,
      p_source_kind: null,
      p_source_id: null,
    }),
  );
  if (error || !data) return receiptRefusal(error, 'save_failed', 'bookGoodsReceipt: booking failed');
  revalidatePath('/inventar', 'layout');
  revalidatePath('/auftraege', 'layout');
  return { success: true, receiptId: data };
}
