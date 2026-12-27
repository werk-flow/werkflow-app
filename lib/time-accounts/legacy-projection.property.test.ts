import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { berlinMonth, legacyEntriesAround, yearMonthArbitrary } from '@/lib/testing/time-account-arbitraries';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { correctedEntriesInWindow } from '@/lib/time-corrections/projection';
import { ALL_TIME, oracleBerlinDate, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateBreakSessions, calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { buildLegacyIntervals } from './legacy-intervals';
import { legacyBookingGaps } from './legacy-projection';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Period close": a period is one Berlin calendar month, so every recorded entry, a corrected one
// included, belongs to exactly one period; an approved correction replaces the entries it names; a
// missing clock-out blocks the close („Fehlende Buchung“).

const monthTurnArbitrary = yearMonthArbitrary.chain(({ year, month }) => {
  const first = berlinMonth(year, month);
  const second = berlinMonth(year, month + 1);
  const turn = berlinMidnightMs(second.start);
  return fc.record({
    first: fc.constant(first),
    second: fc.constant(second),
    entries: legacyEntriesAround(turn),
    corrected: legacyEntriesAround(turn),
    replaced: fc.nat({ max: 3 }),
  });
});

/** One approved correction that replaces the first `replaced` entries with the corrected facts. */
function correction(entries: readonly TimeEntry[], corrected: readonly TimeEntry[], replaced: number) {
  const application: TimeCorrectionApplicationProjection = {
    applicationId: 'application-1',
    requestId: 'request-1',
    appliedAt: '2000-01-01T00:00:00.000Z',
    appliedBy: 'user-2',
    sourceFingerprint: 'fingerprint-1',
    snapshot: {
      schemaVersion: 1,
      facts: corrected.map((entry, index) => ({
        factId: `fact-${index}`,
        employeeRecordId: 'record-1',
        userId: entry.userId,
        entryType: entry.entryType,
        timestamp: entry.timestamp,
        jobId: entry.jobId,
        activityKind: entry.activityKind ?? null,
        isManual: true,
      })),
    },
    sources: entries
      .slice(0, replaced)
      .map((entry) => ({ kind: 'legacy_entry', id: entry.id, version: '1' })),
  };
  return application;
}

/** A period's window, as the period sources pass it: up to the instant before its last midnight. */
const windowOf = (from: string, to: string) => ({
  fromMs: berlinMidnightMs(from),
  toMs: berlinMidnightMs(to) - 1,
});

/** Whether an entry counts from the first midnight on and before the last; an end at midnight closes the day before. */
const countsBetween = (entry: TimeEntry, from: string, to: string): boolean => {
  const at = Date.parse(entry.timestamp);
  return ['clock_out', 'break_end'].includes(entry.entryType)
    ? at > berlinMidnightMs(from) && at <= berlinMidnightMs(to)
    : at >= berlinMidnightMs(from) && at < berlinMidnightMs(to);
};

describe('Entries projected into a period', () => {
  test('lie between the Berlin midnights of its month, and two months share none', () => {
    fc.assert(
      fc.property(monthTurnArbitrary, ({ first, second, entries, corrected, replaced }) => {
        const applications = [correction(entries, corrected, replaced)];
        const project = (from: string, to: string) =>
          correctedEntriesInWindow(entries, applications, 'org-1', windowOf(from, to));
        const months = [first, second].map((month) => project(month.start, month.endExclusive));
        for (const [index, month] of [first, second].entries())
          for (const entry of months[index] ?? [])
            expect(countsBetween(entry, month.start, month.endExclusive)).toBe(true);
        const ids = (projected: readonly TimeEntry[]) => projected.map((entry) => entry.id).sort();
        expect(ids(months.flat())).toEqual(ids(project(first.start, second.endExclusive)));
      }),
    );
  });

  test('leave out every entry an approved correction replaced, and carry its facts instead', () => {
    fc.assert(
      fc.property(monthTurnArbitrary, ({ first, second, entries, corrected, replaced }) => {
        const projected = correctedEntriesInWindow(
          entries,
          [correction(entries, corrected, replaced)],
          'org-1',
          windowOf(first.start, second.endExclusive),
        );
        const inWindow = (entry: TimeEntry) => countsBetween(entry, first.start, second.endExclusive);
        const replacedIds = new Set(entries.slice(0, replaced).map((entry) => entry.id));
        const kept = entries.filter((entry) => !replacedIds.has(entry.id) && inWindow(entry));
        expect(
          projected
            .filter((entry) => entry.id.startsWith('entry-'))
            .map((entry) => entry.id)
            .sort(),
        ).toEqual(kept.map((entry) => entry.id).sort());
        expect(
          projected
            .filter((entry) => !entry.id.startsWith('entry-'))
            .map((entry) => [entry.timestamp, entry.entryType, entry.jobId])
            .sort(),
        ).toEqual(
          // The facts themselves, not only their times: a clock-out stays a clock-out on its job.
          corrected
            .filter(inWindow)
            .map((entry) => [entry.timestamp, entry.entryType, entry.jobId])
            .sort(),
        );
      }),
    );
  });
});

/** The Berlin day an entry belongs to; an end at midnight belongs to the day before. */
const dayOf = ({ entryType, timestamp }: TimeEntry): string =>
  oracleBerlinDate(Date.parse(timestamp) - (['clock_out', 'break_end'].includes(entryType) ? 1 : 0));

describe('A sequence without its clock-out', () => {
  test('is open exactly when an entry starts time that its Berlin day does not end, in any read order', () => {
    fc.assert(
      fc.property(
        monthTurnArbitrary.chain(({ entries }) =>
          fc.tuple(fc.constant(entries), fc.shuffledSubarray(entries, { minLength: entries.length })),
        ),
        ([entries, shuffled]) => {
          const counted = entries.filter(({ status }) => status === 'approved');
          const last = counted.at(-1);
          const lacksItsEnd = counted.some((entry, index) => {
            const next = counted[index + 1];
            if (entry.entryType === 'clock_out' || !next) return false;
            const distance = Date.parse(next.timestamp) - Date.parse(entry.timestamp);
            // A clock-in less than a minute after a break end goes on with that work.
            if (entry.entryType === 'break_end' && next.entryType === 'clock_in') return distance >= 60_000;
            if (dayOf(entry) !== dayOf(next)) return distance > 0;
            if (next.entryType === 'clock_out') return false;
            const isBreak = entry.entryType === 'break_start';
            // Work ends at a break start, a break at a break end.
            return next.entryType === 'clock_in' || (next.entryType === 'break_end') !== isBreak;
          });
          const open = (last !== undefined && last.entryType !== 'clock_out') || lacksItsEnd;
          expect(legacyBookingGaps(entries, ALL_TIME).missingEnd).toBe(open);
          expect(legacyBookingGaps(shuffled, ALL_TIME).missingEnd).toBe(open);
        },
      ),
    );
  });
});

/** Every entry a correction can store: a clock-in and a break end start work or go on as a break. */
const STORED = [
  { entryType: 'clock_in', activityKind: 'work' },
  { entryType: 'clock_in', activityKind: 'break' },
  { entryType: 'break_start', activityKind: 'break' },
  { entryType: 'break_end', activityKind: 'work' },
  { entryType: 'break_end', activityKind: 'break' },
  { entryType: 'clock_out', activityKind: 'work' },
] as const;

describe('Corrected entries of one day', () => {
  test('count the work and break of the week, or a missing end blocks', () => {
    const sequence = fc.array(
      fc.record({
        stored: fc.constantFrom(...STORED),
        // Half a minute too: a clock-in that soon after a break end goes on with its work.
        minutes: fc.oneof(fc.integer({ min: 0, max: 90 }), fc.constant(0.5)),
      }),
      { minLength: 1, maxLength: 8 },
    );
    fc.assert(
      fc.property(sequence, (draws) => {
        let now = berlinMidnightMs('2026-11-06') + 60 * 60_000;
        const entries = draws
          .map(({ stored: { entryType, activityKind }, minutes }, index) =>
            recordedEntry(`correction:${index}`, entryType, (now += minutes * 60_000), { activityKind }),
          )
          .sort(compareTimeEntries);
        if (legacyBookingGaps(entries, ALL_TIME).missingEnd) return;
        const intervals = buildLegacyIntervals(entries, 'record-1');
        const counted = (isBreak: boolean) =>
          intervals
            .filter(({ activityKind }) => (activityKind === 'break') === isBreak)
            .reduce((sum, { startedAt, endedAt }) => sum + Date.parse(endedAt) - Date.parse(startedAt), 0);
        const week = (sessions: readonly { durationMinutes: number | null }[]) =>
          sessions.reduce((sum, { durationMinutes }) => sum + Math.round((durationMinutes ?? 0) * 60_000), 0);
        expect({ work: counted(false), rest: counted(true) }).toEqual({
          work: week(calculateWorkSessions(entries)),
          rest: week(calculateBreakSessions(entries)),
        });
      }),
      {
        // Time that goes on as a break counts up to a clock-in half a minute later.
        examples: [
          [
            [
              { stored: STORED[0], minutes: 0 },
              { stored: STORED[2], minutes: 60 },
              { stored: STORED[4], minutes: 30 },
              { stored: STORED[0], minutes: 0.5 },
              { stored: STORED[5], minutes: 60 },
            ],
          ],
        ],
      },
    );
  });
});
