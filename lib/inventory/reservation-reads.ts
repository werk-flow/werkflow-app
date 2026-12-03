import 'server-only';

import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { toNumber } from './types';

// The reads of stock reservations (migration 20271020090000). Both tables are
// server-only; the callers authorize Admin or Büro for anything beyond
// `Verfügbar`, which the server derives without naming a reservation.

/** One reservation: a planned line holds `quantity` of its article at a Lager. */
export type StockReservation = {
  lineId: string;
  itemId: string;
  locationId: string;
  quantity: number;
};

/** Every reservation of the given articles, across all Lager, or `null` when the read fails. */
export async function readItemReservations(
  admin: AdminClient,
  orgId: string,
  itemIds: string[],
): Promise<StockReservation[] | null> {
  const { data, error } = await readInBatches(itemIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_reservations')
          .select('id, job_material_line_id, item_id, location_id, quantity')
          .eq('organization_id', orgId)
          .in('item_id', [...batch])
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (error) return null;
  return data.map((row) => ({
    lineId: row.job_material_line_id,
    itemId: row.item_id,
    locationId: row.location_id,
    quantity: toNumber(row.quantity),
  }));
}

/**
 * The lines whose latest reservation change was a take for other work
 * („Reservierung gekürzt“), or `null` when the read fails. A new reservation
 * or a release by hand acknowledges it.
 */
export async function readShortenedLineIds(
  admin: AdminClient,
  orgId: string,
  lineIds: string[],
): Promise<Set<string> | null> {
  const { data, error } = await readInBatches(lineIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_reservation_events')
          .select('id, job_material_line_id, kind, created_at')
          .eq('organization_id', orgId)
          .in('job_material_line_id', [...batch])
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (error) return null;
  const latestKind = new Map<string, string>();
  for (const event of data) {
    if (!latestKind.has(event.job_material_line_id)) latestKind.set(event.job_material_line_id, event.kind);
  }
  return new Set([...latestKind].filter(([, kind]) => kind === 'shortened').map(([lineId]) => lineId));
}

/** The reserved quantity per `itemId:locationId` and per article. */
export function sumReservations(reservations: StockReservation[]): {
  byPlace: Map<string, number>;
  byItem: Map<string, number>;
} {
  const byPlace = new Map<string, number>();
  const byItem = new Map<string, number>();
  for (const reservation of reservations) {
    const place = `${reservation.itemId}:${reservation.locationId}`;
    byPlace.set(place, (byPlace.get(place) ?? 0) + reservation.quantity);
    byItem.set(reservation.itemId, (byItem.get(reservation.itemId) ?? 0) + reservation.quantity);
  }
  return { byPlace, byItem };
}
