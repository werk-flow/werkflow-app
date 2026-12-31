import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';

// What the reservation dialog of a planned line offers: each active Lager
// with stock of the article, its free quantity, and what this line holds there.

export type ReservationPlace = {
  locationId: string;
  name: string;
  /** On hand minus what other lines hold. */
  free: number;
  /** What this line holds here. */
  held: number;
  /** The most this line may hold here: the free stock and the open plan, whichever is less. */
  limit: number;
};

/** The name of a Lager that is no longer active, where a hold can only be lowered. */
export const ARCHIVED_PLACE = 'Archiviertes Lager';

const stored = (quantity: number): number => Math.round(quantity * 1000) / 1000 + 0;

/** Planned and not yet taken: what a line may hold at most. */
export function openPlannedQuantity(
  line: Pick<JobMaterialLine, 'plannedQuantity' | 'takenQuantity'>,
): number {
  return stored(Math.max(0, line.plannedQuantity - line.takenQuantity));
}

/**
 * The Lager a line can reserve at, or already holds stock at, by name. After a failed Lager read
 * (`locationsUnknown`) a hold at a Lager the last read did not name stays out: it may be new, not archived.
 */
export function reservationPlaces(
  line: JobMaterialLine,
  locations: InventoryLocation[],
  { workCancelled = false, locationsUnknown = false } = {},
): ReservationPlace[] {
  const open = openPlannedQuantity(line);
  const heldTotal = line.reservations.reduce((sum, reservation) => sum + reservation.quantity, 0);
  // The last job's cancellation can leave the project's own holds in place.
  // Those holds can only go down. A cancelled job itself accepts no reservation write.
  if (workCancelled && line.jobId) return [];
  const places = locations
    .filter((location) => location.isActive)
    .flatMap((location): ReservationPlace[] => {
      const stock = line.stockByPlace.find((entry) => entry.locationId === location.id);
      const held = line.reservations.find((entry) => entry.locationId === location.id)?.quantity ?? 0;
      if (!stock && held === 0) return [];
      const free = stored(Math.max(0, (stock?.onHand ?? 0) - (stock?.reservedByOthers ?? 0)));
      if (free === 0 && held === 0) return [];
      return [
        {
          locationId: location.id,
          name: location.name,
          free,
          held,
          limit: stored(Math.min(free, open - (heldTotal - held))),
        },
      ];
    })
    .concat(
      // A hold at an archived Lager can still be lowered or released, never raised.
      line.reservations
        .filter(({ locationId }) => {
          const location = locations.find((entry) => entry.id === locationId);
          return location ? !location.isActive : !locationsUnknown;
        })
        .map((reservation) => ({
          locationId: reservation.locationId,
          name: ARCHIVED_PLACE,
          free: 0,
          held: reservation.quantity,
          limit: reservation.quantity,
        })),
    )
    .sort((left, right) => left.name.localeCompare(right.name, 'de'));
  return workCancelled
    ? places.filter((place) => place.held > 0).map((place) => ({ ...place, limit: place.held }))
    : places;
}

/**
 * The Lager the dialog starts on: where the line holds most, else its
 * planned Lager, else the one with the most free stock.
 */
export function initialReservationPlace(
  line: JobMaterialLine,
  places: ReservationPlace[],
): ReservationPlace | undefined {
  const holding = [...places].sort((left, right) => right.held - left.held)[0];
  if (holding && holding.held > 0) return holding;
  return (
    places.find((place) => place.locationId === line.preferredLocationId && place.free > 0) ??
    [...places].sort((left, right) => right.free - left.free)[0]
  );
}

/** The quantity the dialog proposes at a Lager: what the line holds there, else as much as it may. */
export function proposedReservation(place: ReservationPlace | undefined): number {
  if (!place) return 0;
  return place.held > 0 ? place.held : Math.max(0, place.limit);
}
