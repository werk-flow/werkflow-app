import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { readerMinutes, shiftEndedInBreak } from '@/lib/testing/fixtures/shift-ended-in-break';
import {
  MINUTE_MS,
  correctionFact,
  correctionStartArbitrary,
  oracleBerlinDate,
} from '@/lib/testing/time-correction-arbitraries';
import { proposeCalendarCorrection } from './calendar-proposal';
import { mergeApplicationCorrection, mergeCorrectionProposal } from './merge-proposal';
import {
  correctionTimelineWindow,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from './timeline-validation';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from './types';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": when recorded time ended in a break, that break and the time have one end, on
// every path that corrects it.

const snapshot = (facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({ schemaVersion: 1, facts });

/** The ways a person gives recorded time another end. */
type EndPath = 'live capture' | 'approved correction' | 'calendar';

/** A shift that ended in a break with its end moved to `newEnd` on one path; null when that refuses it. */
function moveShiftEnd(
  path: EndPath,
  { work, pause }: ReturnType<typeof shiftEndedInBreak>,
  endType: 'clock_out' | 'break_end',
  newEnd: number,
): TimeCorrectionFact[] | null {
  const patch = correctionFact('patch', endType, newEnd);
  const whole = [...work.facts, ...pause.facts];
  const factId = whole.findLast((fact) => fact.entryType === endType)?.factId;
  if (!factId) throw new Error('The shift has an end.');
  if (path === 'live capture') {
    const merged = mergeCorrectionProposal('edit', snapshot(pause.facts), snapshot([patch]));
    return merged && [...work.facts, ...merged.facts];
  }
  if (path === 'approved correction') {
    const result = mergeApplicationCorrection({
      kind: 'edit',
      before: snapshot(whole),
      proposed: snapshot([patch]),
      factId,
      newFactIdPrefix: 'new',
    });
    return result.success ? result.snapshot.facts : null;
  }
  const sourceOf = (id: string) => ({ kind: 'canonical_segment' as const, id, version: 'version' });
  const result = proposeCalendarCorrection({
    contexts: [work, pause].map(({ segment, facts }) => ({
      source: sourceOf(segment.id),
      segment,
      snapshot: snapshot(facts),
    })),
    boundaries: [work, pause].flatMap(({ segment, facts }) =>
      facts.map((fact) => ({
        source: sourceOf(segment.id),
        entryType: fact.entryType,
        originalTimestamp: fact.timestamp,
        timestamp: fact.factId === factId ? patch.timestamp : fact.timestamp,
        employeeRecordId: fact.employeeRecordId,
      })),
    ),
  });
  return result.success ? result.snapshot.facts : null;
}

/** The facts as an approval stores them, or null when the order or a day's sequence refuses them. */
function approvedFacts(facts: TimeCorrectionFact[] | null): TimeCorrectionFact[] | null {
  const inOrder = facts?.every((fact, index) => {
    const previous = facts[index - 1];
    return !previous || Date.parse(previous.timestamp) <= Date.parse(fact.timestamp);
  });
  if (!facts || !inOrder) return null;
  const split = splitCorrectionFactsAtMidnight(facts);
  const refusal = validateCorrectionTimeline({
    entries: [],
    applications: [],
    candidates: [
      {
        applicationId: 'application',
        requestId: 'request',
        appliedAt: '2026-01-01T00:00:00.000Z',
        appliedBy: 'office',
        sourceFingerprint: 'version',
        sources: [],
        snapshot: snapshot(split),
      },
    ],
    organizationId: 'org',
    affectedDays: correctionTimelineWindow(split)?.affectedDays ?? new Set(),
  });
  return refusal ? null : split;
}

describe('A new end of a shift that ended in a break', () => {
  test('counts the same work and break minutes in the weekly view and the Zeitkonto, or is refused', () => {
    fc.assert(
      fc.property(
        // The weekly view leaves out entries that lie in the future.
        correctionStartArbitrary.filter((start) => start < Date.parse('2026-01-01T00:00:00Z')),
        fc.integer({ min: 1, max: 600 }),
        fc.integer({ min: 1, max: 240 }),
        // From an hour before the break to four hours after its start.
        fc.integer({ min: -60, max: 240 }),
        fc.constantFrom<EndPath>('live capture', 'approved correction', 'calendar'),
        fc.constantFrom('clock_out' as const, 'break_end' as const),
        (start, workMinutes, breakMinutes, newBreakMinutes, path, endType) => {
          const breakStart = start + workMinutes * MINUTE_MS;
          const shiftEnd = breakStart + breakMinutes * MINUTE_MS;
          const shift = shiftEndedInBreak(start, breakStart, shiftEnd);
          const newEnd = breakStart + newBreakMinutes * MINUTE_MS;
          const facts = approvedFacts(moveShiftEnd(path, shift, endType, newEnd));
          if (facts) {
            const minutes = { work: workMinutes, rest: newBreakMinutes };
            expect(readerMinutes(facts)).toEqual({ weeklyView: minutes, timeAccount: minutes });
            expect(Date.parse(facts.at(-1)?.timestamp ?? '')).toBe(newEnd);
            return;
          }
          // Only an end that leaves nothing of the break is refused, and one on another day than the
          // recorded end, which only a correction of the live-captured break may choose.
          const movesToAnotherDay =
            path !== 'live capture' && oracleBerlinDate(newEnd - 1) !== oracleBerlinDate(shiftEnd - 1);
          expect(newBreakMinutes <= 0 || movesToAnotherDay).toBe(true);
        },
      ),
    );
  });
});
