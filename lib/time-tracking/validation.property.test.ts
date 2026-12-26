import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { RECORDED_DAY_CLOCK, recordedDayArbitrary } from '@/lib/testing/time-entry-arbitraries';
import { AFTER_ALL } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { hasUnclosedLegacySequence } from '@/lib/time-accounts/legacy-projection';
import { compareTimeEntries } from './entry-order';
import type { TimeEntry, TimeEntryType } from './types';
import type { TimeValidationCode } from './validation-messages';
import { validateDayEntrySequence, validateManualEntries } from './validation';
import { calculateBreakSessions, calculateWorkSessions } from './work-sessions';

// Property tests (docs/technical/testing.md, "Property tests"). The rules come from
// docs/features/time-tracking.md, "Manual entries" and "Added time as a timeline": every entry
// passes sequence and overlap checks; a break lies between two stretches of work; rejected entries
// and pending deletions never count.

// Every process that validates runs in Europe/Berlin: the server through instrumentation.ts, a German
// user's browser by its own zone. The tests pin it, so no host zone changes a result.
const hostZone = process.env.TZ;
beforeAll(() => {
  setSystemTime(RECORDED_DAY_CLOCK);
  process.env.TZ = 'Europe/Berlin';
});
afterAll(() => {
  setSystemTime();
  if (hostZone === undefined) delete process.env.TZ;
  else process.env.TZ = hostZone;
});

const MINUTE_MS = 60_000;

const entry = (id: string, entryType: TimeEntryType, timestamp: string): TimeEntry => ({
  id,
  userId: 'person',
  organizationId: 'organization',
  entryType,
  timestamp,
  isManual: false,
  jobId: null,
  status: 'approved',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: timestamp,
  updatedAt: timestamp,
});

function extra(
  base: TimeEntry,
  entryType: TimeEntryType,
  instant: number,
  status: TimeEntry['status'] = 'approved',
): TimeEntry {
  const timestamp = new Date(instant).toISOString();
  return {
    ...base,
    id: `extra-${timestamp}`,
    entryType,
    timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
    status,
  };
}

/** The refusal of an event repeated right after itself. */
const REPEATED: Record<TimeEntryType, TimeValidationCode> = {
  clock_in: 'sequence_clock_in_while_open',
  break_end: 'sequence_break_end_not_on_break',
  break_start: 'sequence_break_start_not_working',
  clock_out: 'sequence_clock_out_while_clocked_out',
};

/** A recorded day, one of its entries and a later moment before the next entry. */
const dayWithPlaceArbitrary = recordedDayArbitrary.chain((day) =>
  fc.tuple(
    fc.constant(day),
    fc.integer({ min: 0, max: day.entries.length - 1 }),
    fc.double({ min: 0, max: 1, noNaN: true, maxExcluded: true }),
  ),
);

describe('A day’s entry sequence', () => {
  test('is valid when every start is closed in order, in any input order', () => {
    fc.assert(
      fc.property(
        recordedDayArbitrary.chain((day) =>
          fc.shuffledSubarray(day.entries, { minLength: day.entries.length }),
        ),
        (entries) => {
          expect(validateDayEntrySequence(entries)).toEqual({ valid: true });
        },
      ),
    );
  });

  test('ignores any rejected entry or pending deletion', () => {
    fc.assert(
      fc.property(
        dayWithPlaceArbitrary,
        fc.constantFrom<TimeEntryType>('clock_in', 'clock_out', 'break_start', 'break_end'),
        fc.constantFrom<TimeEntry['status']>('rejected', 'pending_delete'),
        ([day, index, share], entryType, status) => {
          const base = day.entries[index];
          if (!base) throw new Error('index within the day');
          const next = day.entries[index + 1];
          const from = Date.parse(base.timestamp);
          const instant =
            from + Math.floor(((next ? Date.parse(next.timestamp) : from + MINUTE_MS) - from) * share);
          expect(validateDayEntrySequence([...day.entries, extra(base, entryType, instant, status)])).toEqual(
            {
              valid: true,
            },
          );
        },
      ),
    );
  });

  test('refuses a second start inside running work, a break inside a break and an end that closes nothing', () => {
    fc.assert(
      fc.property(dayWithPlaceArbitrary, ([day, index, share]) => {
        const base = day.entries[index];
        const next = day.entries[index + 1];
        if (!base) throw new Error('index within the day');
        const from = Date.parse(base.timestamp);
        const to = next ? Date.parse(next.timestamp) : from + MINUTE_MS;
        const instant = from + Math.floor((to - from) * share);
        // The same event again: a clock-in after a clock-in, a break end after a break end. A clock-in
        // right after a break end is the legacy way to resume (`isBreakEndFollowedByClockIn`), so it is no case.
        const result = validateDayEntrySequence([...day.entries, extra(base, base.entryType, instant)]);
        expect(result.valid).toBe(false);
        if (!result.valid) expect(result.failure.error).toBe(REPEATED[base.entryType]);
      }),
    );
  });
});

/** What the week counts for the entries of one day, and what the Zeitkonto counts. */
const minutesOf = (entries: TimeEntry[]) => {
  const week = (sessions: readonly { durationMinutes: number | null }[]) =>
    sessions.reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0);
  const account = (onBreak: boolean) =>
    buildLegacyIntervals(entries, 'record')
      .filter(({ activityKind }) => (activityKind === 'break') === onBreak)
      .reduce(
        (sum, { startedAt, endedAt }) => sum + (Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS,
        0,
      );
  return {
    week: { work: week(calculateWorkSessions(entries)), rest: week(calculateBreakSessions(entries)) },
    zeitkonto: { work: account(false), rest: account(true) },
  };
};

describe('A manual pair of clock-in and clock-out', () => {
  test('that is taken counts the same in the week and the Zeitkonto, or a missing end blocks', () => {
    fc.assert(
      fc.property(
        dayWithPlaceArbitrary,
        fc.integer({ min: 1, max: 90 }),
        fc.boolean(),
        ([day, index, share], minutes, beforeTheDay) => {
          // Every shift but the last lost its clock-out.
          const recorded = day.entries.filter(
            ({ entryType }, place) => entryType !== 'clock_out' || place === day.entries.length - 1,
          );
          const [base, next] = [day.entries[index], day.entries[index + 1]];
          if (!base) throw new Error('index within the day');
          const from = Date.parse(base.timestamp);
          const span = (next ? Date.parse(next.timestamp) : from + 60 * MINUTE_MS) - from;
          // Time after a missing end is refused, so half of the pairs lie before all of the day.
          const [first] = day.entries;
          const start =
            beforeTheDay && first
              ? Date.parse(first.timestamp) - (minutes + 1) * MINUTE_MS
              : from + Math.floor((span * share) / MINUTE_MS) * MINUTE_MS;
          const pair = (['clock_in', 'clock_out'] as const).map((entryType, end) => ({
            entryType,
            timestamp: new Date(start + end * minutes * MINUTE_MS).toISOString(),
          }));
          if (!validateManualEntries(recorded, pair).valid) return;
          const added = pair.map(({ entryType, timestamp }) => extra(base, entryType, Date.parse(timestamp)));
          const taken = [...recorded, ...added].sort(compareTimeEntries);
          if (hasUnclosedLegacySequence(taken, AFTER_ALL)) return;
          const { week, zeitkonto } = minutesOf(taken);
          expect(week).toEqual(zeitkonto);
        },
      ),
    );
  });

  test('is refused inside recorded work and taken in a free gap of the same day', () => {
    fc.assert(
      fc.property(dayWithPlaceArbitrary, ([day, index]) => {
        const base = day.entries[index];
        const next = day.entries[index + 1];
        if (!base) throw new Error('index within the day');
        // A gap between two entries of the day; after the last one the pair could leave the day.
        if (!next) return;
        const from = Date.parse(base.timestamp);
        const to = Date.parse(next.timestamp);
        fc.pre(to - from >= 3 * MINUTE_MS && base.entryType !== 'break_start');
        const pair = [
          { entryType: 'clock_in' as const, timestamp: new Date(from + MINUTE_MS).toISOString() },
          { entryType: 'clock_out' as const, timestamp: new Date(to - MINUTE_MS).toISOString() },
        ];
        const working = base.entryType === 'clock_in' || base.entryType === 'break_end';
        expect(validateManualEntries(day.entries, pair).valid).toBe(!working);
      }),
    );
  });

  test('is refused in the future and across Berlin days', () => {
    fc.assert(
      fc.property(recordedDayArbitrary, fc.integer({ min: 1, max: 600 }), (day, minutes) => {
        const later = RECORDED_DAY_CLOCK.getTime() + minutes * MINUTE_MS;
        const future = [
          { entryType: 'clock_in' as const, timestamp: new Date(later).toISOString() },
          { entryType: 'clock_out' as const, timestamp: new Date(later + MINUTE_MS).toISOString() },
        ];
        expect(validateManualEntries(day.entries, future)).toEqual({
          valid: false,
          failure: { error: 'manual_entry_in_future' },
        });
        const [first] = day.entries;
        if (!first) throw new Error('a recorded day has entries');
        const start = Date.parse(first.timestamp);
        const overnight = [
          { entryType: 'clock_in' as const, timestamp: new Date(start).toISOString() },
          { entryType: 'clock_out' as const, timestamp: new Date(start + 26 * 60 * MINUTE_MS).toISOString() },
        ];
        expect(validateManualEntries(day.entries, overnight)).toEqual({
          valid: false,
          failure: { error: 'manual_entries_span_days' },
        });
      }),
    );
  });

  test('is taken an hour after a recorded entry in the repeated autumn hour', () => {
    // 02:10–02:59 in summer time, then the pair 02:30–02:59 in winter time, an hour later.
    const recorded = [
      entry('in', 'clock_in', '2026-10-25T00:10:00.000Z'),
      entry('out', 'clock_out', '2026-10-25T00:59:00.000Z'),
    ];
    const pair = [
      { entryType: 'clock_in' as const, timestamp: '2026-10-25T01:30:00.000Z' },
      { entryType: 'clock_out' as const, timestamp: '2026-10-25T01:59:00.000Z' },
    ];
    expect(validateManualEntries(recorded, pair)).toEqual({ valid: true });
  });

  test('is taken on the day after an end at midnight, which closes its own day', () => {
    // 11 March starts at 23:00 UTC of the day before.
    const midnight = '2026-03-10T23:00:00.000Z';
    const recorded = [
      entry('in', 'clock_in', '2026-03-10T19:00:00.000Z'),
      entry('out', 'clock_out', midnight),
    ];
    const pairFrom = (start: string) => [
      { entryType: 'clock_in' as const, timestamp: start },
      { entryType: 'clock_out' as const, timestamp: '2026-03-11T09:00:00.000Z' },
    ];
    expect(validateManualEntries(recorded, pairFrom('2026-03-11T07:00:00.000Z'))).toEqual({ valid: true });
    // The minute of the end itself stays taken.
    expect(validateManualEntries(recorded, pairFrom(midnight))).toEqual({
      valid: false,
      failure: { error: 'entry_minute_taken', at: midnight },
    });
  });

  test('or a start alone is refused while the work of its day runs', () => {
    const start = [{ entryType: 'clock_in' as const, timestamp: '2026-03-10T20:00:00.000Z' }];
    expect(validateManualEntries([entry('in', 'clock_in', '2026-03-10T19:00:00.000Z')], start)).toEqual({
      valid: false,
      failure: { error: 'clock_in_while_working' },
    });
  });
});
