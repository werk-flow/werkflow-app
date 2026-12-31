import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import type { StoredBooking } from '@/material/booking-store';

/**
 * A pack names quantities, not operation IDs. A line with an unanswered send might already count it.
 * Keep that line's last quantities until replay settles it and a subsequent pack can take over.
 * A booking settled during this read is just as uncertain as one still on the way.
 */
export function reconcileBookings(
  fresh: FieldWorkPack,
  previous: FieldWorkPack | null,
  bookings: readonly StoredBooking[],
  recordedBeforeRead: ReadonlySet<string>,
) {
  const counted = new Set<string>();
  // Only a truncated list can omit a line that still exists. A replaced article never counts it.
  for (const { operationId, lineId, itemId } of bookings) {
    if (!recordedBeforeRead.has(operationId)) continue;
    const line = fresh.materialLines.items.find((item) => item.id === lineId);
    if (line ? line.itemId !== itemId : !fresh.materialLines.overflow) counted.add(operationId);
  }
  const items = fresh.materialLines.items.flatMap((line) => {
    const own = bookings.filter((booking) => booking.lineId === line.id && booking.itemId === line.itemId);
    if (own.some(({ operationId }) => !recordedBeforeRead.has(operationId))) {
      const earlier = previous?.materialLines.items.find(
        ({ id, itemId }) => id === line.id && itemId === line.itemId,
      );
      if (!earlier) return [];
      const {
        takenQuantity,
        usedQuantity,
        returnedQuantity,
        jobTakenQuantity,
        jobUsedQuantity,
        jobReturnedQuantity,
      } = earlier;
      return [
        {
          ...line,
          takenQuantity,
          usedQuantity,
          returnedQuantity,
          jobTakenQuantity,
          jobUsedQuantity,
          jobReturnedQuantity,
        },
      ];
    }
    for (const { operationId } of own) counted.add(operationId);
    return [line];
  });
  return { pack: { ...fresh, materialLines: { ...fresh.materialLines, items } }, counted };
}
