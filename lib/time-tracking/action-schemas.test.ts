import { describe, expect, test } from 'bun:test';
import {
  addManualEntryInputSchema,
  getTimeEntriesInputSchema,
  saveEntryBlockInputSchema,
  timeEntryAuditInputSchema,
} from './action-schemas';

const organizationId = '8b000000-0000-4000-8000-000000000001';
const from = '2026-10-14T22:00:00.000Z';
const to = '2026-10-15T21:59:59.999Z';

describe.each([
  ['time entries', getTimeEntriesInputSchema],
  ['audit events', timeEntryAuditInputSchema],
])('The window of a read of %s', (_read, schema) => {
  test('takes the instants every caller sends', () => {
    expect(schema.safeParse({ organizationId, from, to }).success).toBe(true);
    expect(
      schema.safeParse({ organizationId, from: '2026-10-15T00:00:00+02:00', to: '2026-10-15T23:59:59+02:00' })
        .success,
    ).toBe(true);
  });

  // A day or a wall time names another instant in each time zone, so neither bounds a window.
  test.each(['', 'gestern', '2026-13-01T00:00:00.000Z', '2026-10-15', '2026-10-15T00:00'])(
    'refuses %p as either bound',
    (bound) => {
      expect(schema.safeParse({ organizationId, from: bound, to }).success).toBe(false);
      expect(schema.safeParse({ organizationId, from, to: bound }).success).toBe(false);
    },
  );
});

const userId = '8b000000-0000-4000-8000-000000000002';
const start = { entryType: 'clock_in', timestamp: from };
const end = { entryType: 'clock_out', timestamp: to };

test('manual time takes one start, one end or the form’s ordered pair', () => {
  const accepts = (entries: (typeof start)[]) =>
    addManualEntryInputSchema.safeParse({ organizationId, targetUserId: userId, entries }).success;
  for (const entries of [[start], [end], [start, end]]) expect(accepts(entries)).toBe(true);
  for (const entries of [[], [start, start], [end, end], [end, start], [start, end, start]])
    expect(accepts(entries)).toBe(false);
});

test('the calendar moves entries, adds and removes breaks, and can request just one clock-out', () => {
  const ids = [1, 2, 3].map((n) => `8b000000-0000-4000-8000-00000000001${n}`);
  const [first, pause, id] = ids;
  const block = {
    organizationId,
    userId,
    entries: ids.map((id) => ({ id, version: from })),
    addedBreaks: [],
    removedIds: [],
  };
  const close = { id, entryType: 'clock_out', jobId: null };
  const removal = { ...block, removedIds: [pause] };
  for (const edit of [
    { ...block, changes: [{ id: first, timestamp: from }] },
    { ...block, changes: [], addedBreaks: [{ start: from, end: to }] },
    { ...block, changes: [], removedIds: [pause, id] },
    { ...removal, changes: [close] },
    { ...removal, changes: [{ ...close, timestamp: to }] },
  ])
    expect(saveEntryBlockInputSchema.safeParse(edit).success).toBe(true);
  expect(
    saveEntryBlockInputSchema.safeParse({ ...removal, changes: [close, { ...close, id: first }] }).success,
  ).toBe(false);
  for (const entryType of ['clock_in', 'break_start', 'break_end'])
    expect(
      saveEntryBlockInputSchema.safeParse({ ...removal, changes: [{ ...close, entryType }] }).success,
    ).toBe(false);
});
