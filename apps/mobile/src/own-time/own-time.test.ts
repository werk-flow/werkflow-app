import { expect, test } from 'bun:test';
import { ownTimeRangeSchema, ownTimeSchema } from '@werkflow/contracts/own-time';
import type { Answer } from '../api/field-sync-client';
import { ANNA, BEN, ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { entryOf, ownTimeAnswer } from './fixtures';
import { ownTimeRange, readOwnTime, reviewOf } from './own-time';

const binding = { userId: ANNA, organizationId: ORGANIZATION, generation: 1, signIn: 1 };
const FAILED: Answer<never> = { kind: 'failed' };
/** Reads own time from a server that answers `body`. */
const read = (body: unknown) =>
  readOwnTime(
    async (_, { path }, schema) => {
      expect(path).toBe('/api/field-sync/v1/time?from=2026-11-23&to=2027-01-06');
      const parsed = schema.safeParse(body);
      return parsed.success ? { kind: 'ok', value: parsed.data } : { kind: 'failed' };
    },
    binding,
    ownTimeRange('2026-12-23'),
  );
const daysOf = async (entries: ReturnType<typeof entryOf>[]) => {
  const answer = await read(ownTimeAnswer({ entries }));
  if (answer.kind !== 'ok') throw new Error('No own time.');
  return answer.value.days;
};
/** `value` with a field more in each of its objects, as a later server may send it. */
function withMore(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withMore);
  if (typeof value !== 'object' || value === null) return value;
  const known = Object.entries(value).map(([name, part]) => [name, withMore(part)]);
  return { ...Object.fromEntries(known), later: 1 };
}

test('the range is the one the web’s Verlauf opens with, and the server takes it', () => {
  expect(ownTimeRange('2026-12-23')).toEqual({ from: '2026-11-23', to: '2027-01-06' });
  expect(ownTimeRangeSchema.safeParse(ownTimeRange('2026-12-23')).success).toBe(true);
});

test('entries become days of activities, the newest first; only the server’s today runs', async () => {
  expect(ownTimeSchema.safeParse(ownTimeAnswer()).success).toBe(true);
  const answer = await read(ownTimeAnswer());
  if (answer.kind !== 'ok') throw new Error('No own time.');
  // This runs on another day than the answer's. By the clock of the test, nothing would run.
  expect(answer.value.days.map(({ date, intervals }) => [date, intervals.map(({ state }) => state)])).toEqual(
    [
      ['2026-12-23', ['running']],
      ['2026-12-22', ['closed']],
    ],
  );
  expect(answer.value.jobs).toEqual(ownTimeAnswer().jobs);
  expect(answer.value.account.periods.map(({ state }) => state)).toEqual(['closed', 'prepared']);
});

test('a field of a newer server loses nothing, and a value that is missing or unknown fails the read', async () => {
  expect(await read(withMore(ownTimeAnswer()))).toEqual(await read(ownTimeAnswer()));
  expect(await read({ ...ownTimeAnswer(), confirmedAt: undefined })).toEqual(FAILED);
  expect(await read(ownTimeAnswer({ entries: [entryOf('a', 'clock_nap', '2026-12-22T06:00:00Z')] }))).toEqual(
    FAILED,
  );
});

test('another person’s or organization’s time is never shown', async () => {
  expect(await read(ownTimeAnswer({ userId: BEN }))).toEqual(FAILED);
  expect(await read(ownTimeAnswer({ organizationId: OTHER_ORGANIZATION }))).toEqual(FAILED);
});

test('an activity says that a correction of either edge waits, before it says that its month is closed', async () => {
  const pendingCorrection = { requestId: 'r', kind: 'edit' };
  const reviews = async (start: object, end: object) => {
    const [day] = await daysOf([
      entryOf('a', 'clock_in', '2026-12-22T06:00:00.000Z', start),
      entryOf('b', 'clock_out', '2026-12-22T10:30:00.000Z', end),
    ]);
    return day?.intervals.map(reviewOf);
  };
  expect(await reviews({}, {})).toEqual([null]);
  expect(await reviews({}, { pendingCorrection })).toEqual(['in_review']);
  expect(await reviews({ inClosedPeriod: true }, { inClosedPeriod: true })).toEqual(['month_closed']);
  expect(await reviews({ inClosedPeriod: true }, { inClosedPeriod: true, pendingCorrection })).toEqual([
    'in_review',
  ]);
  // Rejected time never counted, so its closed month says nothing about it.
  const rejected = { status: 'rejected', inClosedPeriod: true };
  expect(await reviews(rejected, rejected)).toEqual([null]);
});
