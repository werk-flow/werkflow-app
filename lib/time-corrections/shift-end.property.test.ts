import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { resizedBlockUpdates } from '@/lib/calendar/day-layout';
import { readerMinutes, shiftEndedInBreak } from '@/lib/testing/fixtures/shift-ended-in-break';
import {
  MINUTE_MS,
  correctionFact,
  correctionStartArbitrary,
  oracleBerlinDate,
} from '@/lib/testing/time-correction-arbitraries';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { proposeCalendarCorrection } from './calendar-proposal';
import { mergeApplicationCorrection, mergeCorrectionProposal } from './merge-proposal';
import {
  correctionTimelineWindow,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from './timeline-validation';
import { createActivitySelection } from '@/lib/time-tracking/segments';
import { correctionFactToEntry, type TimeCorrectionFact, type TimeCorrectionSnapshot } from './types';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": when recorded time ended in a break, that break and the time have one end, on
// every path that corrects it. A corrected start counts the same in both views too, or is refused.

const snapshot = (facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({ schemaVersion: 1, facts });

/** The ways a person gives recorded time another end. */
type EndPath = 'live capture' | 'approved correction' | 'calendar';

type EndedInBreak = ReturnType<typeof shiftEndedInBreak>;

/** The calendar's proposal for a live-captured shift with each fact at `timeOf`; null when refused. */
function proposeInCalendar(
  { work, pause }: EndedInBreak,
  timeOf: (fact: TimeCorrectionFact) => string,
): TimeCorrectionFact[] | null {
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
        timestamp: timeOf(fact),
        employeeRecordId: fact.employeeRecordId,
      })),
    ),
  });
  return result.success ? result.snapshot.facts : null;
}

/** A shift that ended in a break with its end moved to `newEnd` on one path; null when that refuses it. */
function moveShiftEnd(
  path: EndPath,
  shift: EndedInBreak,
  endType: 'clock_out' | 'break_end',
  newEnd: number,
): TimeCorrectionFact[] | null {
  const { work, pause } = shift;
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
  return proposeInCalendar(shift, (fact) => (fact.factId === factId ? patch.timestamp : fact.timestamp));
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

/** The end of a shift dragged to `newEnd` in the calendar, with every boundary that drag moves. */
function dragShiftEnd(shift: EndedInBreak, newEnd: number): TimeCorrectionFact[] | null {
  const entries = [...shift.work.facts, ...shift.pause.facts].map((fact) => ({
    ...correctionFactToEntry(fact, {
      applicationId: 'application',
      appliedAt: '2026-01-01T00:00:00.000Z',
      appliedBy: 'office',
      sourceFingerprint: 'version',
    }),
    id: fact.factId,
  }));
  const updates = resizedBlockUpdates({
    sourceEntries: entries,
    clockInId: entries.findLast((entry) => entry.entryType === 'clock_in')?.id ?? '',
    clockOutId: entries.at(-1)?.id ?? null,
    edge: 'end',
    newTimestamp: new Date(newEnd).toISOString(),
    userId: 'person',
  });
  return proposeInCalendar(
    shift,
    (fact) => updates.find((update) => update.entryId === fact.factId)?.newTimestamp ?? fact.timestamp,
  );
}

describe('The dragged end of a calendar block that ended in a break', () => {
  test('adds break, or work before a break of a minute that work led to, the same in both views', () => {
    fc.assert(
      fc.property(
        // The weekly view leaves out entries that lie in the future.
        berlinDateArbitrary.filter((localDate) => localDate < '2026-01-01'),
        fc.integer({ min: 1, max: 600 }),
        // The start of the break, in minutes after midnight.
        fc.oneof(fc.constant(0), fc.integer({ min: -90, max: 90 })),
        fc.oneof(fc.constant(1), fc.integer({ min: 1, max: 120 })),
        fc.integer({ min: 1, max: 240 }),
        (localDate, workMinutes, minutesAfterMidnight, breakMinutes, newBreakMinutes) => {
          const breakStart = berlinMidnightMs(localDate) + minutesAfterMidnight * MINUTE_MS;
          const shiftEnd = breakStart + breakMinutes * MINUTE_MS;
          const newEnd = breakStart + newBreakMinutes * MINUTE_MS;
          const shift = shiftEndedInBreak(breakStart - workMinutes * MINUTE_MS, breakStart, shiftEnd);
          const facts = approvedFacts(dragShiftEnd(shift, newEnd));
          if (!facts) {
            expect(oracleBerlinDate(newEnd - 1)).not.toBe(oracleBerlinDate(shiftEnd - 1));
            return;
          }
          // A break from midnight on has no work before it on its day, so only the break can grow.
          const added = breakMinutes === 1 && minutesAfterMidnight !== 0 ? newBreakMinutes - 1 : 0;
          const minutes = { work: workMinutes + added, rest: newBreakMinutes - added };
          expect(readerMinutes(facts)).toEqual({ weeklyView: minutes, timeAccount: minutes });
        },
      ),
    );
  });
});

/** A break of a drawn shift. `next` is the next recorded fact, or null when the shift ended in it. */
type DrawnBreak = { start: number; end: number; next: number | null };

/**
 * A shift of 1 to 3 pieces of work with a break after each, or after each but the last. One of its
 * facts lies at or near a Berlin midnight, so most shifts run over it or have a break up to it.
 */
const shiftArbitrary = fc
  .tuple(
    // The weekly view leaves out entries that lie in the future.
    berlinDateArbitrary.filter((localDate) => localDate < '2026-01-01'),
    fc.nat(),
    fc.oneof(fc.constant(0), fc.integer({ min: -90, max: 90 })),
    fc.array(fc.tuple(fc.integer({ min: 1, max: 240 }), fc.integer({ min: 1, max: 120 })), {
      minLength: 1,
      maxLength: 3,
    }),
    fc.option(fc.integer({ min: 1, max: 240 }), { nil: null }),
  )
  .map(([localDate, anchor, minutesAfterMidnight, pieces, lastWork]) => {
    const lengths = [...pieces.flat(), ...(lastWork === null ? [] : [lastWork])];
    const minutesBefore = lengths
      .slice(0, anchor % (lengths.length + 1))
      .reduce((sum, minutes) => sum + minutes, 0);
    const start = berlinMidnightMs(localDate) + (minutesAfterMidnight - minutesBefore) * MINUTE_MS;
    const onBreak = { activityKind: 'break' as const, activity: createActivitySelection('break') };
    const breaks: DrawnBreak[] = [];
    const facts = [correctionFact('in', 'clock_in', start)];
    let cursor = start;
    for (const [index, [workMinutes, breakMinutes]] of pieces.entries()) {
      const breakStart = cursor + workMinutes * MINUTE_MS;
      cursor = breakStart + breakMinutes * MINUTE_MS;
      const following = pieces[index + 1]?.[0] ?? lastWork;
      const next = following === null ? null : cursor + following * MINUTE_MS;
      breaks.push({ start: breakStart, end: cursor, next });
      facts.push(
        correctionFact(`start-${index}`, 'break_start', breakStart, onBreak),
        // The end of a break starts the work after it; a shift that ends in a break has none.
        correctionFact(`end-${index}`, 'break_end', cursor, next === null ? onBreak : {}),
      );
    }
    const end = cursor + (lastWork ?? 0) * MINUTE_MS;
    facts.push(correctionFact('out', 'clock_out', end, lastWork === null ? onBreak : {}));
    return { facts, breaks };
  });

/** A shift with one fact moved on one path; null when that refuses it. */
function moveFact(
  path: EndPath,
  facts: TimeCorrectionFact[],
  { factId, entryType }: Pick<TimeCorrectionFact, 'factId' | 'entryType'>,
  newTime: number,
): TimeCorrectionFact[] | null {
  const patch = correctionFact('patch', entryType, newTime);
  if (path === 'live capture')
    return mergeCorrectionProposal('edit', snapshot(facts), snapshot([patch]))?.facts ?? null;
  if (path === 'approved correction') {
    const result = mergeApplicationCorrection({
      kind: 'edit',
      before: snapshot(facts),
      proposed: snapshot([patch]),
      factId,
      newFactIdPrefix: 'new',
    });
    return result.success ? result.snapshot.facts : null;
  }
  const source = { kind: 'correction_application' as const, id: 'application', version: 'version' };
  const result = proposeCalendarCorrection({
    contexts: [{ source, snapshot: snapshot(facts) }],
    boundaries: facts.map((fact) => ({
      source,
      entryType: fact.entryType,
      originalTimestamp: fact.timestamp,
      timestamp: fact.factId === factId ? patch.timestamp : fact.timestamp,
      employeeRecordId: fact.employeeRecordId,
    })),
  });
  return result.success ? result.snapshot.facts : null;
}

describe('A new end of a break', () => {
  test('removes no recorded fact and counts the same in both views, or is refused', () => {
    fc.assert(
      fc.property(
        shiftArbitrary,
        fc.nat(),
        // From an hour before the start of the break to five hours after it.
        fc.integer({ min: -60, max: 300 }),
        fc.constantFrom<EndPath>('live capture', 'approved correction', 'calendar'),
        ({ facts, breaks }, pick, newBreakMinutes, path) => {
          const target = pick % breaks.length;
          const pause = breaks[target];
          if (!pause) throw new Error('The shift has a break.');
          const newEnd = pause.start + newBreakMinutes * MINUTE_MS;
          const recorded = splitCorrectionFactsAtMidnight(facts);
          const result = approvedFacts(
            moveFact(path, recorded, { factId: `end-${target}`, entryType: 'break_end' }, newEnd),
          );

          if (result) {
            const at = (fact: TimeCorrectionFact) => `${fact.entryType}@${Date.parse(fact.timestamp)}`;
            const kept = new Set(result.map(at));
            const missing = facts.filter((fact) => !kept.has(at(fact))).map((fact) => fact.factId);
            // One break end moved, with the clock-out when the shift ended in that break.
            const oneEnd = breaks.map(({ next }, index) =>
              next === null ? [`end-${index}`, 'out'] : [`end-${index}`],
            );
            expect(oneEnd.some((end) => missing.every((factId) => end.includes(factId)))).toBe(true);
            const { weeklyView, timeAccount } = readerMinutes(result);
            expect(weeklyView).toEqual(timeAccount);
          }

          // An end between the start of its break and the next fact, on the day of the recorded end,
          // is taken. A live-captured source names no entry, so there only its first break counts,
          // and a break over midnight only when it is the shift's one end.
          const sameDay = (left: number, right: number) => oracleBerlinDate(left) === oracleBerlinDate(right);
          const named =
            path !== 'live capture' ||
            (target === 0 && sameDay(pause.start, pause.end - 1)) ||
            (breaks.length === 1 && pause.next === null);
          const fits =
            pause.start < newEnd &&
            (pause.next === null || newEnd < pause.next) &&
            sameDay(newEnd - 1, pause.end - 1);
          if (!named || !fits) return;
          const before = readerMinutes(recorded).timeAccount;
          const added = (newEnd - pause.end) / MINUTE_MS;
          const minutes = {
            work: before.work - (pause.next === null ? 0 : added),
            rest: before.rest + added,
          };
          expect(result && readerMinutes(result)).toEqual({ weeklyView: minutes, timeAccount: minutes });
        },
      ),
    );
  });
});

/**
 * The labels stored facts may carry at one shift: a clock-out may name either activity, and live
 * capture names a clock-in that a break starts at after the break, not after work.
 */
function relabelled(
  facts: TimeCorrectionFact[],
  closing: 'as split' | 'work' | 'break',
  leadsNameBreak: boolean,
): TimeCorrectionFact[] {
  return facts.map((fact, index) => {
    const next = facts[index + 1];
    if (fact.entryType === 'clock_out' && closing !== 'as split') return { ...fact, activityKind: closing };
    const leads =
      fact.entryType === 'clock_in' && next?.entryType === 'break_start' && next.timestamp === fact.timestamp;
    return leads && leadsNameBreak ? { ...fact, activityKind: 'break' } : fact;
  });
}

describe('A new start of work or a break', () => {
  test('moves exactly its minutes in both views, or is refused', () => {
    fc.assert(
      fc.property(
        shiftArbitrary,
        fc.nat(),
        fc.oneof(
          fc.integer({ min: 1, max: 15 }),
          fc.integer({ min: -120, max: 120 }).filter((minutes) => minutes !== 0),
        ),
        fc.boolean(),
        fc.constantFrom<EndPath>('live capture', 'approved correction', 'calendar'),
        fc.constantFrom('as split' as const, 'work' as const, 'break' as const),
        fc.boolean(),
        ({ facts, breaks }, pick, movedMinutes, preferMidnight, path, closing, leadsNameBreak) => {
          const recorded = relabelled(splitCorrectionFactsAtMidnight(facts), closing, leadsNameBreak);
          // The calendar drags the start of a block, never the start of a break in it. A live-captured
          // source names no entry, so there the first of its type counts.
          const starts = recorded.filter(
            ({ entryType }) =>
              entryType === 'clock_in' || (entryType === 'break_start' && path !== 'calendar'),
          );
          const atMidnight = starts.filter(({ factId }) => factId.includes('@'));
          const pool = preferMidnight && atMidnight.length ? atMidnight : starts;
          const picked = pool[pick % pool.length];
          const start =
            path === 'live capture'
              ? recorded.find(({ entryType }) => entryType === picked?.entryType)
              : picked;
          if (!start) throw new Error('The shift has a start.');
          const index = recorded.indexOf(start);
          const newStart = Date.parse(start.timestamp) + movedMinutes * MINUTE_MS;
          const result = approvedFacts(moveFact(path, recorded, start, newStart));

          const [previous, next] = [recorded[index - 1], recorded[index + 1]];
          const startsBreak = start.entryType === 'break_start' || start.activityKind === 'break';
          // Work before the start of a break grows; a clock-in that is that start leaves none.
          const afterWork =
            start.entryType === 'break_start' &&
            !(previous?.activityKind === 'break' && previous.timestamp === start.timestamp);
          const before = readerMinutes(recorded).timeAccount;
          const minutes = {
            work: before.work + (afterWork ? movedMinutes : startsBreak ? 0 : -movedMinutes),
            rest: before.rest - (startsBreak ? movedMinutes : 0),
          };
          if (result) expect(readerMinutes(result)).toEqual({ weeklyView: minutes, timeAccount: minutes });

          // A start between the facts around it is taken on its own day. A break over midnight starts
          // on the day before, so at 00:00 neither its clock-in nor its break start moves.
          const instant = Date.parse(start.timestamp);
          const joinsBreak = breaks.some((pause) => pause.start < instant && instant < pause.end);
          if (joinsBreak) return expect(result).toBeNull();
          const fits =
            (!previous || Date.parse(previous.timestamp) < newStart) &&
            next !== undefined &&
            newStart < Date.parse(next.timestamp) &&
            oracleBerlinDate(newStart) === oracleBerlinDate(Date.parse(start.timestamp));
          if (fits) expect(result).not.toBeNull();
        },
      ),
    );
  });
});
