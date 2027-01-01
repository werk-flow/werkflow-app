import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  appliedFact,
  appliedFacts,
  approved,
  boundary,
  candidateFor,
  clockedOut,
  effectiveEntries,
  liveShift,
  olderShift,
  refusalOf,
  together,
  type Candidate,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { fullWindow } from '@/lib/testing/fixtures/pending-time';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { calculateEmployeePeriod } from '@/lib/time-accounts/calculation';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import type { TimeAccountPolicy } from '@/lib/time-accounts/types';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { readCorrectedSessions } from './corrected-sessions';
import { entryCorrectionTarget, recordedTypeOf } from './entry-source';
import { summarizePendingTime } from './provisional-summary';

// docs/features/time-tracking.md, "Correction lifecycle": „Vorgemerkte Zeit“ is the change the Zeitkonto counts
// once everything that waits is approved, for a correction of any part of a shift and for any entry by
// hand (docs/technical/testing.md, "Property tests").

const policy: TimeAccountPolicy = {
  id: 'policy',
  version: 1,
  effectiveFrom: '2020-01-01',
  vacationTreatment: 'paid',
  sicknessTreatment: 'paid',
  warningRules: [],
  nightWindow: null,
  creditRules: (['work', 'callout', 'break'] as const).map((activityKind) => ({
    activityKind,
    percentage: 100,
  })),
  supplementRules: [],
};

/** The work a month's preparation stores: uncorrected sessions by their segments, all other time by its entries. */
function zeitkontoMinutes(time: RecordedTime): number {
  const { segments, entries: recorded, applications, now } = clockedOut(time);
  const row = { created_at: '2025-01-01T00:00:00+00:00', updated_at: '2025-01-01T00:00:00+00:00' };
  const to = new Date(now + 7 * 24 * 60 * MINUTE_MS);
  const { entries, uncorrected } = readCorrectedSessions({
    segments: segments.map((segment) => ({ row, segment })),
    olderEntries: recorded.filter(({ sourceKind }) => sourceKind === 'legacy_entry'),
    applications,
    organizationId: 'org',
    userByEmployee: new Map([['person-record', 'person']]),
    window: { from: new Date(0), to, now: to },
  });
  const { activityBuckets } = calculateEmployeePeriod({
    employeeRecordId: 'person-record',
    periodStart: '2019-12-01',
    periodEnd: '2026-01-31',
    accountOpenedOn: '2019-12-01',
    previousBalanceMinutes: 0,
    policy,
    standbyRules: [],
    publicHolidayDates: new Set(),
    dailyTargets: [],
    accountEvents: [],
    activityIntervals: [
      ...uncorrected.map(({ segment }) => ({
        sourceId: `segment:${segment.id}`,
        startedAt: segment.startedAt,
        endedAt: segment.endedAt ?? '',
        activityKind: segment.kind,
        allocationKind: segment.allocationKind,
      })),
      ...buildLegacyIntervals(entries, 'person-record'),
    ],
  });
  return activityBuckets
    .filter(({ activityKind }) => activityKind !== 'break')
    .reduce((sum, { sourceMinutes }) => sum + sourceMinutes, 0);
}

const shiftArbitrary = fc.record({
  gap: fc.integer({ min: 1, max: 120 }),
  older: fc.boolean(),
  startsWithBreak: fc.boolean(),
  /** In seconds: the clock stamps no whole minutes. */
  lengths: fc.array(fc.integer({ min: 60, max: 6000 }), { minLength: 1, maxLength: 5 }),
});

/** One to three shifts, also over midnight, the last one maybe still running. */
const recordedArbitrary = fc
  .record({
    date: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
    start: fc.oneof(fc.integer({ min: 120, max: 500 }), fc.integer({ min: 900, max: 1380 })),
    shifts: fc.array(shiftArbitrary, { minLength: 1, maxLength: 3 }),
    runs: fc.boolean(),
  })
  .map(({ date, start, shifts, runs }): RecordedTime => {
    let at = berlinMidnightMs(date) + start * MINUTE_MS;
    return together(
      ...shifts.map(({ gap, older, startsWithBreak, lengths }, index) => {
        const from = at + gap * MINUTE_MS;
        at = from;
        const isOlder = older && index === 0;
        const isRunning = runs && !isOlder && index === shifts.length - 1;
        const pieces = lengths.map((seconds, place): Piece => {
          at += seconds * 1000;
          return {
            kind: (place % 2 === 0) === startsWithBreak ? 'break' : 'work',
            until: isRunning && place === lengths.length - 1 ? null : at,
          };
        });
        const id = `shift-${index}`;
        return isOlder ? olderShift(id, from, pieces) : liveShift(id, from, pieces, at);
      }),
    );
  });

const correctionArbitrary = fc.record({
  place: fc.nat(),
  kind: fc.constantFrom('edit' as const, 'reclassify' as const, 'delete' as const, 'split' as const),
  activityKind: fc.constantFrom('work' as const, 'callout' as const, 'break' as const),
  minutes: fc.integer({ min: -90, max: 90 }),
});
type Correction = typeof correctionArbitrary extends fc.Arbitrary<infer Value> ? Value : never;

/** The correction of an entry the week lists, as its dialog files it; null when the server refuses it. */
function filed(time: RecordedTime, waiting: readonly Candidate[], draw: Correction): Candidate | null {
  const entries = effectiveEntries(time);
  const index = draw.place % entries.length;
  const [entry, next] = [entries[index], entries[index + 1]];
  const target = entryCorrectionTarget(entry);
  if (!entry || !target) return null;
  const earlier = time.applications.find(({ applicationId }) => applicationId === target.id);
  const source = earlier
    ? appliedFact(
        target.id,
        appliedFacts(time, earlier).findIndex(({ factId }) => factId === target.factId),
      )
    : target.id;
  const at = Date.parse(entry.timestamp);
  const type = recordedTypeOf(entry);
  const middle = at + draw.minutes * MINUTE_MS;
  if (draw.kind === 'split' && !(next && middle > at && middle < Date.parse(next.timestamp))) return null;
  const proposed = {
    edit: () => [boundary(type, middle)],
    reclassify: () => [boundary(type, at, { activityKind: draw.activityKind })],
    delete: () => [],
    split: () => [
      boundary('clock_in', at),
      boundary('clock_out', middle),
      boundary('clock_in', middle),
      boundary('clock_out', Date.parse(next?.timestamp ?? '')),
    ],
  }[draw.kind]();
  const candidate = candidateFor(time, { kind: draw.kind, source, proposed });
  if (!candidate || refusalOf(time, ...waiting, candidate) !== null) return null;
  // The database lets one correction replace a source (`time_correction_applied_sources`).
  const replaced = [...time.applications, ...waiting.map(({ application }) => application)].flatMap(
    ({ sources }) => sources.map(({ id }) => id),
  );
  return candidate.application.sources.some(({ id }) => replaced.includes(id)) ? null : candidate;
}

/** What the overview says while the corrections and entries by hand wait. */
function preview(
  time: RecordedTime,
  waiting: readonly Candidate[],
  byHand: readonly TimeEntry[] = [],
): number {
  const { entries, applications } = clockedOut(time);
  const summary = summarizePendingTime({
    organizationId: 'org',
    window: fullWindow,
    userId: 'person',
    corrections: waiting.map(({ before, application }) => ({
      id: application.requestId,
      sources: application.sources,
      revision: {
        revision: 1,
        reason: 'Vergessen',
        beforeSnapshot: { schemaVersion: 1, facts: before },
        proposedSnapshot: application.snapshot,
        createdBy: 'person',
        createdAt: application.appliedAt,
      },
    })),
    submissions: byHand.map((entry) => [entry]),
    recorded: { entries: [...entries, ...byHand], applications },
  });
  return summary.proposedMinutes - summary.beforeMinutes;
}

describe('„Vorgemerkte Zeit“ against the Zeitkonto', () => {
  test('is what the approval of the waiting corrections changes', () => {
    fc.assert(
      fc.property(
        recordedArbitrary,
        fc.array(correctionArbitrary, { maxLength: 3 }),
        fc.array(correctionArbitrary, { minLength: 1, maxLength: 4 }),
        (recorded, earlier, draws) => {
          let time = recorded;
          for (const draw of earlier) {
            const candidate = filed(time, [], draw);
            if (candidate) time = approved(time, candidate);
          }
          const waiting: Candidate[] = [];
          for (const draw of draws) {
            const candidate = filed(time, waiting, draw);
            if (candidate) waiting.push(candidate);
          }
          fc.pre(waiting.length > 0);
          expect(preview(time, waiting)).toBe(
            zeitkontoMinutes(approved(time, ...waiting)) - zeitkontoMinutes(time),
          );
        },
      ),
    );
  });

  test('is nothing for starts by hand that miss their end, whatever was recorded between them', () => {
    fc.assert(
      fc.property(
        recordedArbitrary.filter(({ entries }) => entries[0]?.entryType === 'clock_in'),
        fc.integer({ min: 1, max: 2000 }),
        fc.integer({ min: 1, max: 2000 }),
        (time, before, after) => {
          const first = Date.parse(time.entries[0]?.timestamp ?? '');
          const starts = [first - before * MINUTE_MS, time.now + after * MINUTE_MS].map((instant, index) =>
            recordedEntry(`by-hand-${index}`, 'clock_in', instant, { status: 'pending', isManual: true }),
          );
          expect(preview(time, [], starts)).toBe(0);
        },
      ),
    );
  });
});
