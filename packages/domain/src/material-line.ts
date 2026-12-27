// What a job's material line still holds and what a booking on it proposes, on the web and on the phone.

type BookedQuantities = { takenQuantity: number; usedQuantity: number; returnedQuantity: number };

/**
 * Taken and neither used nor returned yet: what a worker can still use or
 * return, in the stored thousandths, so 0.3 − 0.1 reads 0.2 and not just below.
 */
export function openMaterialQuantity(line: BookedQuantities): number {
  const open = line.takenQuantity - line.usedQuantity - line.returnedQuantity;
  return Math.max(0, Math.round(open * 1000) / 1000);
}

/** The quantity a booking opens with: what is planned and not taken, or all that is still open; 1 without either. */
export function proposedMaterialQuantity(
  action: 'take' | 'use' | 'return',
  line: (BookedQuantities & { plannedQuantity: number }) | undefined,
): number {
  if (!line) return 1;
  return (
    (action === 'take'
      ? Math.max(0, line.plannedQuantity - line.takenQuantity)
      : openMaterialQuantity(line)) || 1
  );
}
