import { expect, test } from 'bun:test';
import { JOB } from '../photos/fixtures';
import type { StoredBooking } from './booking-store';
import { articleOf, LAGER, LINE, PIPE, SEAL } from './fixtures';
import { canBookAnew, deletedWith, materialLines, placesFor, quantityOf } from './lines';

const counted = {
  id: LINE,
  ...SEAL,
  plannedQuantity: 5,
  takenQuantity: 1,
  jobTakenQuantity: 1,
  jobUsedQuantity: 0,
  jobReturnedQuantity: 0,
  preferredLocation: null,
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
  lostAt: null,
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

test('a line the pack leaves out still stands to be there while one of its bookings waits', () => {
  const pack = { materialLines: { items: [], overflow: false } };
  const refused = booking({ action: 'return', state: 'refused', reason: 'version_conflict' });
  expect(materialLines(pack, [refused, booking({})], JOB)).toMatchObject([{ gone: false }]);
  expect(materialLines(pack, [refused], JOB)).toMatchObject([{ gone: true }]);
  const take = booking({ state: 'refused', reason: 'office_changed' });
  const use = booking({ action: 'use', location: null, state: 'held' });
  expect(materialLines(pack, [take, use], JOB)).toMatchObject([{ gone: true }]);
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
  expect(placesFor('take', seal, seen, null)).toEqual([LAGER]);
  expect(placesFor('return', seal, seen, null).map(({ name }) => name)).toEqual([
    'Hauptlager',
    'Bus 3',
    'Aachen',
  ]);
  expect(placesFor('take', null, seen, null)).toEqual([
    { id: 'x', name: 'Aachen', onHand: null },
    { id: 'e0000000-0000-4000-8000-000000000002', name: 'Bus 3', onHand: null },
    { ...LAGER, onHand: null },
  ]);
  expect(placesFor('take', null, [], null)).toEqual([]);
});

test('a return without recent articles can go back to the pending take’s Lager without inventing stock', () => {
  const made = { lineId: 'new', newLine: true, ...PIPE, quantity: 0.001 };
  const line = linesOf(
    booking(made),
    booking({ ...made, newLine: false }),
    booking({ ...made, state: 'refused', location: { id: 'old', name: 'Altes Lager' } }),
  )[1];
  if (!line) throw new Error('The offline take needs a line.');
  expect(placesFor('return', null, [], line)).toEqual([{ ...LAGER, onHand: null }]);
  expect(placesFor('return', articleOf(PIPE), [], line)).toEqual(
    placesFor('return', articleOf(PIPE), [], null),
  );
  expect(placesFor('take', null, [], line)).toEqual([]);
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

test('the deletion question counts what waits for a new line, and nothing for a take that was lost', () => {
  const take = booking({ newLine: true, state: 'refused' });
  const line = [take, booking({ action: 'use', state: 'held' }), booking({ action: 'use' })];
  expect(deletedWith(take, line)).toBe(1);
  expect(deletedWith({ ...take, lostAt: '2026-12-24T12:00:00.000Z' }, line)).toBe(0);
  expect(deletedWith({ ...take, newLine: false }, line)).toBe(0);
});

test('a planned take offers its preferred Lager without any cached stock', () => {
  const item = { ...counted, preferredLocation: { id: LAGER.id, name: LAGER.name } };
  const [line] = materialLines({ materialLines: { items: [item], overflow: false } }, [], JOB);
  if (!line) throw new Error('Missing plan');
  expect(placesFor('take', null, [], line)).toEqual([{ ...LAGER, onHand: null }]);
  expect(placesFor('take', articleOf(SEAL), [], line)).toEqual([LAGER]);
});
