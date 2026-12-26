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
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { groupEntriesByDate } from '@/lib/time-tracking/helpers';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { entryCorrectionTarget, recordedTypeOf } from './entry-source';
import { summarizePendingTime } from './provisional-summary';

// docs/features/time-tracking.md, "Correction lifecycle": „Vorgemerkte Zeit“ is the change the week shows
// once everything that waits is approved, for a correction of any part of a shift and for any entry by
// hand (docs/technical/testing.md, "Property tests").

/** The work of the week, counted by its own sessions. */
const weekMinutes = (entries: readonly TimeEntry[]): number =>
  Object.values(groupEntriesByDate([...entries]))
    .flatMap(calculateWorkSessions)
    .reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0);

const shiftArbitrary = fc.record({
  gap: fc.integer({ min: 1, max: 120 }),
  older: fc.boolean(),
  startsWithBreak: fc.boolean(),
  lengths: fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 1, maxLength: 5 }),
});

/**
 * One to three shifts, the last one maybe still running. The week counts no older time over midnight
 * (werk-flow/werkflow-planning#1212), so only shifts of the clock are drawn there.
 */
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
        const isOlder = older && start <= 500 && index === 0;
        const isRunning = runs && !isOlder && index === shifts.length - 1;
        const pieces = lengths.map((minutes, place): Piece => {
          at += minutes * MINUTE_MS;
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

describe('„Vorgemerkte Zeit“ against the week', () => {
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
          const week = (read: RecordedTime) => weekMinutes(effectiveEntries(clockedOut(read)));
          expect(preview(time, waiting)).toBe(week(approved(time, ...waiting)) - week(time));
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
