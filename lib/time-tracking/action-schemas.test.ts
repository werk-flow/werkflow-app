import { describe, expect, test } from 'bun:test';
import { getTimeEntriesInputSchema, timeEntryAuditInputSchema } from './action-schemas';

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
