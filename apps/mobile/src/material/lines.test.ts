import { expect, test } from 'bun:test';
import { JOB } from '../photos/fixtures';
import type { StoredBooking } from './booking-store';
import { articleOf, LAGER, LINE, PIPE, SEAL } from './fixtures';
import { canBookAnew, materialLines, placesFor, quantityOf } from './lines';

const counted = {
  id: LINE,
  ...SEAL,
  plannedQuantity: 5,
  takenQuantity: 1,
  usedQuantity: 0,
  returnedQuantity: 0,
};
type Pack = NonNullable<Parameters<typeof materialLines>[0]>;
const booking = (change: Partial<StoredBooking>): StoredBooking => ({
  operationId: crypto.randomUUID(),
  lineId: LINE,
  jobId: JOB,
  jobLabel: 'Auftrag 1',
  action: 'take',
  newLine: false,
  ...SEAL,
  quantity: 1,
  location: LAGER,
  note: null,
  capturedAt: '2026-12-24T12:00:00.000Z',
  state: 'waiting',
  reason: null,
  ...change,
});
/** The lines of a job whose pack holds only `counted`. */
const linesOf = (...booked: StoredBooking[]) => {
  const pack: Pick<Pack, 'materialLines'> = { materialLines: { items: [counted], overflow: false } };
  return materialLines(pack, booked, JOB);
};

test('a line keeps the server’s quantities apart from what waits here, and only the open quantity counts both', () => {
  const [line] = linesOf(
    booking({ quantity: 3 }),
    booking({ action: 'use', quantity: 2, state: 'held' }),
    booking({ quantity: 9, state: 'refused', reason: 'version_conflict' }),
  );
  expect(line?.counted).toEqual(counted);
  expect(line?.open).toBe(2);
  expect(line?.bookings).toHaveLength(3);
});

test('a line made here can be booked on until the server refuses the take that makes it', () => {
  const made = { lineId: 'new', newLine: true, ...PIPE };
  expect(linesOf(booking(made))[1]).toMatchObject({ id: 'new', counted: null, stands: true, open: 1 });
  const refused = linesOf(
    booking({ ...made, state: 'refused' }),
    booking({ ...made, newLine: false, action: 'use', state: 'held' }),
  );
  expect(refused[1]).toMatchObject({ stands: false, open: 0 });
});

test('a booking about an article the office replaced on the line stands by itself', () => {
  const lines = linesOf(booking({ ...PIPE, state: 'refused', reason: 'office_changed' }));
  expect(lines.map(({ name, bookings }) => [name, bookings.length])).toEqual([
    ['Dichtung', 0],
    ['Rohr', 1],
  ]);
});

test('another job’s bookings stay out', () => {
  expect(linesOf(booking({ jobId: 'another' }))[0]?.bookings).toEqual([]);
});

test('a take offers only a Lager with stock, a return the article’s own first, and an unknown stock every one seen', () => {
  const seal = articleOf(SEAL);
  const elsewhere = { locationId: 'x', locationName: 'Aachen', quantityOnHand: 4 };
  const seen = [seal, { ...articleOf(PIPE), stockByLocation: [elsewhere] }];
  expect(placesFor('take', seal, seen)).toEqual([LAGER]);
  expect(placesFor('return', seal, seen).map(({ name }) => name)).toEqual(['Hauptlager', 'Bus 3', 'Aachen']);
  expect(placesFor('take', null, seen)).toEqual([
    { id: 'x', name: 'Aachen', onHand: null },
    { id: 'e0000000-0000-4000-8000-000000000002', name: 'Bus 3', onHand: null },
    { ...LAGER, onHand: null },
  ]);
  expect(placesFor('take', null, [])).toEqual([]);
});

test('a typed quantity counts in thousandths, and only one the contract takes', () => {
  expect(quantityOf('1,5')).toBe(1.5);
  expect(quantityOf('0,1234')).toBe(0.123);
  for (const typed of ['', '0', '-1', 'x', '0,0001', '1000000000'])
    expect(quantityOf(typed), typed).toBeNull();
});

test('a refused booking is offered anew only where another try can help', () => {
  expect(canBookAnew({ action: 'take', reason: 'forbidden' })).toBe(false);
  expect(canBookAnew({ action: 'take', reason: 'not_found' })).toBe(true);
  expect(canBookAnew({ action: 'use', reason: 'office_changed' })).toBe(false);
  expect(canBookAnew({ action: 'use', reason: 'version_conflict' })).toBe(true);
});
