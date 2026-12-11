import 'server-only';

import { logError } from '@/lib/logging';
import { readProfileNamesById } from '@/lib/orders/billing-time-reads';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import type { GoodsReceipt } from './goods-receipt-schemas';
import { toNumber } from './types';

// The receipt history of one order and the Lager a receipt can go to
// (migration 20271204110003). Both receipt tables are server-only; the caller
// resolved Admin or Büro, and every read keeps the organization filter.

/**
 * An order's receipts, oldest first, with their lines, and the organization's
 * active Lager by name. The receipts are null when their read fails, the whole
 * answer when the Lager read fails.
 */
export async function readOrderGoodsReceipts(
  admin: AdminClient,
  orgId: string,
  orderId: string,
): Promise<{ receipts: GoodsReceipt[] | null; locations: Array<{ id: string; name: string }> } | null> {
  const [receiptsRead, linesRead, locationsRead] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_goods_receipts')
          .select('id, delivered_at, delivery_note_number, source_kind, created_by')
          .eq('organization_id', orgId)
          .eq('order_id', orderId)
          .order('created_at')
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_goods_receipt_lines')
          .select(
            'id, receipt_id, position, quantity_in_base_unit, order_line:inventory_purchase_order_lines!inner(short_text, base_unit, order_id), location:inventory_locations(name)',
          )
          .eq('organization_id', orgId)
          .eq('order_line.order_id', orderId)
          .order('receipt_id')
          .order('position')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_locations')
          .select('id, name')
          .eq('organization_id', orgId)
          .eq('is_active', true)
          .order('name')
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  if (locationsRead.error) {
    logError('readOrderGoodsReceipts: Lager read failed', locationsRead.error);
    return null;
  }
  // The history only grows; one that outgrows its read fails alone and leaves the order usable.
  const failure = receiptsRead.error ?? linesRead.error;
  if (failure) logError('readOrderGoodsReceipts: receipt read failed', failure);
  const names = failure
    ? null
    : await readProfileNamesById(receiptsRead.data.map((receipt) => receipt.created_by));
  if (!names) return { receipts: null, locations: locationsRead.data };
  return {
    receipts: receiptsRead.data.map((receipt) => ({
      id: receipt.id,
      deliveredAt: receipt.delivered_at,
      createdByName: names.get(receipt.created_by) ?? 'Ehemaliges Mitglied',
      deliveryNoteNumber: receipt.delivery_note_number,
      fromDeliveryNote: receipt.source_kind !== null,
      lines: linesRead.data
        .filter((line) => line.receipt_id === receipt.id)
        .map((line) => ({
          id: line.id,
          position: line.position,
          shortText: line.order_line.short_text,
          quantity: toNumber(line.quantity_in_base_unit),
          unit: line.order_line.base_unit ?? '',
          locationName: line.location?.name ?? null,
        })),
    })),
    locations: locationsRead.data,
  };
}
