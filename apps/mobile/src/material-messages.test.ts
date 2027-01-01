import { expect, test } from 'bun:test';
import type { StoredBooking } from './material/booking-store';
import { articleOf, LAGER, PIPE, SEAL } from './material/fixtures';
import { articleFacts, bookingLine, deletionQuestion, refusal } from './material-messages';

const booking: StoredBooking = {
  operationId: '1',
  lineId: '2',
  jobId: '3',
  jobLabel: 'Auftrag 1',
  action: 'take',
  newLine: true,
  ...PIPE,
  quantity: 0.125,
  location: LAGER,
  note: null,
  capturedAt: '2026-12-24T12:00:00.000Z',
  state: 'refused',
  reason: 'version_conflict',
  lostAt: null,
};

test('a booking says what was booked where, to the thousandth', () => {
  expect(bookingLine(booking)).toBe('0,125 Meter entnommen · Hauptlager');
  expect(bookingLine({ ...booking, action: 'use', location: null })).toBe('0,125 Meter verbraucht');
});

test('each code of the server has its own reason, and one this app does not know says what failed', () => {
  const codes = ['forbidden', 'not_found', 'idempotency_conflict', 'office_changed', 'version_conflict'];
  const reasons = [...codes, 'invalid', 'something_new'].map((reason) =>
    refusal({ action: 'use', reason, lostAt: null }),
  );
  expect(new Set(reasons).size).toBe(7);
  expect(reasons.at(-1)).toBe('Der Verbrauch konnte nicht gebucht werden.');
  expect(refusal(booking)).toStartWith('Der Bestand in diesem Lager reicht nicht aus.');
});

test('the question before a deletion names what goes with it', () => {
  expect(deletionQuestion(booking, 0).message).toBe('Rohr: 0,125 Meter entnommen · Hauptlager.');
  expect(deletionQuestion(booking, 1).message).toEndWith('wird mit gelöscht.');
});

test('an article says what tells it apart and where it lies', () => {
  const seal = { ...articleOf(SEAL), internalSku: 'D-34', categoryName: 'Dichtungen' };
  expect(articleFacts(seal)).toEqual(['SKU D-34 · Dichtungen', 'Hauptlager: 12 Stück · Bus 3: 0 Stück']);
  expect(articleFacts({ ...articleOf(SEAL), stockByLocation: [] })).toEqual(['Noch keinem Lager zugeordnet']);
});
