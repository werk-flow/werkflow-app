import { describe, expect, test } from 'bun:test';

import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';
import {
  initialReservationPlace,
  proposedReservation,
  reservationPlaces,
} from '@/components/inventar/job-material-reservation-model';

const place = (id: string, name: string, isActive = true): InventoryLocation => ({
  id,
  parentLocationId: null,
  name,
  description: null,
  locationType: 'storage',
  sortOrder: 0,
  isActive,
});
const locations = [place('lager', 'Hauptlager'), place('van', 'Fahrzeug 1'), place('alt', 'Altlager', false)];
const line = (overrides: Partial<JobMaterialLine>): JobMaterialLine => ({
  id: 'line',
  jobId: 'job',
  projectId: null,
  itemId: 'fitting',
  itemName: 'Pressfitting 15 mm',
  itemType: 'material',
  unit: 'piece',
  categoryName: null,
  preferredLocationId: 'van',
  preferredLocationName: 'Fahrzeug 1',
  plannedQuantity: 8,
  takenQuantity: 0,
  usedQuantity: 0,
  returnedQuantity: 0,
  billableQuantity: 0,
  isBillable: true,
  isUnplanned: false,
  status: 'planned',
  notes: null,
  availableQuantity: 0,
  reservations: [],
  reservationShortened: false,
  stockByPlace: [],
  ...overrides,
});

describe('reservationPlaces', () => {
  test('a Lager offers its stock minus other holds, capped by what the line still plans', () => {
    const places = reservationPlaces(
      line({
        reservations: [{ locationId: 'van', quantity: 3 }],
        stockByPlace: [
          { locationId: 'lager', onHand: 10, reservedByOthers: 4 },
          { locationId: 'van', onHand: 3, reservedByOthers: 0 },
          { locationId: 'alt', onHand: 9, reservedByOthers: 0 },
        ],
      }),
      locations,
    );
    expect(places).toEqual([
      { locationId: 'van', name: 'Fahrzeug 1', free: 3, held: 3, limit: 3 },
      { locationId: 'lager', name: 'Hauptlager', free: 6, held: 0, limit: 5 },
    ]);
  });

  test('after a failed Lager read, a hold at an unnamed Lager is not offered as archived', () => {
    const holds = line({
      reservations: [
        { locationId: 'new', quantity: 2 },
        { locationId: 'alt', quantity: 1 },
      ],
    });
    const names = (locationsUnknown: boolean) =>
      reservationPlaces(holds, locations, { locationsUnknown }).map((place) => place.locationId);
    expect(names(true)).toEqual(['alt']);
    expect(names(false)).toEqual(['new', 'alt']);
  });

  test('a hold at an archived Lager stays offered, to lower or release only', () => {
    const places = reservationPlaces(line({ reservations: [{ locationId: 'alt', quantity: 2 }] }), locations);
    expect(places).toEqual([{ locationId: 'alt', name: 'Archiviertes Lager', free: 0, held: 2, limit: 2 }]);
  });

  test('a Lager whose stock other jobs hold entirely is not offered', () => {
    const places = reservationPlaces(
      line({ stockByPlace: [{ locationId: 'lager', onHand: 4, reservedByOthers: 4 }] }),
      locations,
    );
    expect(places).toEqual([]);
  });
});

test('the dialog starts where the line holds, else at its planned Lager, with the most it may hold', () => {
  const free = reservationPlaces(
    line({
      stockByPlace: [
        { locationId: 'lager', onHand: 10, reservedByOthers: 0 },
        { locationId: 'van', onHand: 2, reservedByOthers: 0 },
      ],
    }),
    locations,
  );
  const start = initialReservationPlace(line({}), free);
  expect(start?.locationId).toBe('van');
  expect(proposedReservation(start)).toBe(2);
  expect(proposedReservation(undefined)).toBe(0);
});
