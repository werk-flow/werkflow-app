import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  DAY_MINUTES,
  MINUTE_MS,
  clockMinutes,
  correctionFact,
  openTimeArbitrary,
  openTimeFacts,
  type OpenTime,
} from '@/lib/testing/time-correction-arbitraries';
import { createActivitySelection } from '@/lib/time-tracking/segments';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { TimeSegmentKind } from '@/lib/time-tracking/types';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { mergeApplicationCorrection, mergeCorrectionProposal } from './merge-proposal';
import { splitCorrectionFactsAtMidnight } from './timeline-validation';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": a guided `Zeitkorrektur` covers edit, activity reclassification, job reallocation
// and employee reassignment. Each kind changes only what it names: an edit the times, a
// reclassification the activity, a reallocation the job, a reassignment the person; the recorded
// minutes of the other kinds stay as they are.

const ACTIVITIES: TimeActivitySelection[] = [
  createActivitySelection('work', 'job-a'),
  createActivitySelection('work'),
  createActivitySelection('callout', 'job-b'),
  createActivitySelection('travel', 'job-a'),
  createActivitySelection('standby'),
  createActivitySelection('internal_activity'),
];

/** The fields of a fact that name its activity, job and person. */
const contextOf = (activity: TimeActivitySelection, userId = 'person'): Partial<TimeCorrectionFact> => ({
  activity,
  activityKind: activity.kind,
  jobId: 'jobId' in activity ? (activity.jobId ?? null) : null,
  userId,
  employeeRecordId: `${userId}-record`,
});

/** Recorded open time with one activity, as stored or as split at Berlin midnight. */
const sourceArbitrary = fc
  .tuple(openTimeArbitrary(DAY_MINUTES), fc.constantFrom(...ACTIVITIES), fc.boolean())
  .map(([time, activity, split]) => {
    const facts = openTimeFacts(time, 'source', contextOf(activity));
    return {
      time,
      activity,
      before: { schemaVersion: 1 as const, facts: split ? splitCorrectionFactsAtMidnight(facts) : facts },
    };
  });

/** Recorded work without a break from `start` to `end`, split at Berlin midnight. */
function splitWorkSource(start: string, end: string) {
  const [from, to] = [Date.parse(start), Date.parse(end)];
  const time: OpenTime = {
    start: from,
    end: to,
    break: null,
    workMinutes: (to - from) / MINUTE_MS,
    breakMinutes: 0,
  };
  const activity = createActivitySelection('work', 'job-a');
  const facts = openTimeFacts(time, 'source', contextOf(activity));
  return {
    time,
    activity,
    before: { schemaVersion: 1 as const, facts: splitCorrectionFactsAtMidnight(facts) },
  };
}

const snapshot = (facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({ schemaVersion: 1, facts });
const timeOf = (facts: readonly TimeCorrectionFact[]) =>
  facts.map(({ factId, entryType, timestamp }) => ({ factId, entryType, timestamp }));

describe('A correction of recorded time', () => {
  test('that reassigns changes only the person', () => {
    fc.assert(
      fc.property(sourceArbitrary, ({ before }) => {
        const patch = correctionFact(
          'patch',
          'clock_in',
          0,
          contextOf(createActivitySelection('callout'), 'new'),
        );
        expect(mergeCorrectionProposal('reassign', before, snapshot([patch]))).toEqual(
          snapshot(before.facts.map((fact) => ({ ...fact, userId: 'new', employeeRecordId: 'new-record' }))),
        );
      }),
    );
  });

  test('that reallocates changes only the job of work, call-out and travel', () => {
    fc.assert(
      fc.property(sourceArbitrary, fc.constantFrom('job-new', null), ({ before }, jobId) => {
        const patch = correctionFact('patch', 'clock_in', 0, { jobId });
        const merged = mergeCorrectionProposal('reallocate', before, snapshot([patch]));
        expect(timeOf(merged?.facts ?? [])).toEqual(timeOf(before.facts));
        for (const [index, fact] of (merged?.facts ?? []).entries()) {
          const recorded = before.facts[index];
          if (!recorded) throw new Error('A reallocation keeps every recorded fact.');
          expect(fact).toMatchObject({ userId: recorded.userId, activityKind: recorded.activityKind });
          const allocated = ['work', 'callout', 'travel'].includes(fact.activityKind ?? '');
          expect(fact.jobId).toBe(allocated ? jobId : recorded.jobId);
          // The nested selection moves with the job; travel keeps its route and role.
          expect<unknown>(fact.activity).toEqual(
            allocated && recorded.activity
              ? {
                  ...recorded.activity,
                  ...(jobId === null
                    ? { allocationKind: 'unallocated', jobId: null }
                    : { allocationKind: 'job', jobId }),
                }
              : recorded.activity,
          );
        }
      }),
    );
  });

  test('that reclassifies changes only the activity, or is refused for an activity that needs details', () => {
    fc.assert(
      fc.property(
        sourceArbitrary.filter(({ time }) => time.break === null),
        fc.constantFrom<TimeSegmentKind>(
          'work',
          'callout',
          'break',
          'travel',
          'standby',
          'internal_activity',
        ),
        ({ before, activity }, kind) => {
          // The patch names another person, which a reclassification must not take over.
          const patch = correctionFact('patch', 'clock_in', 0, {
            activityKind: kind,
            employeeRecordId: 'other-record',
            userId: 'other',
          });
          const merged = mergeCorrectionProposal('reclassify', before, snapshot([patch]));
          // Travel, standby and internal time need details the transition form cannot supply.
          const refused = kind !== activity.kind && ['travel', 'standby', 'internal_activity'].includes(kind);
          expect(merged === null).toBe(refused);
          if (!merged) return;
          expect(timeOf(merged.facts)).toEqual(timeOf(before.facts));
          // The nested selection names the new activity, which the approved projection copies; work,
          // call-out and travel keep the recorded job, any other activity has none.
          const recordedJob = 'jobId' in activity ? (activity.jobId ?? null) : null;
          const jobId = ['work', 'callout', 'travel'].includes(kind) ? recordedJob : null;
          const selection = kind === activity.kind ? activity : createActivitySelection(kind, jobId);
          expect(
            merged.facts.map((fact) => [fact.userId, fact.employeeRecordId, fact.activityKind, fact.jobId]),
          ).toEqual(before.facts.map((fact) => [fact.userId, fact.employeeRecordId, kind, jobId]));
          for (const fact of merged.facts) expect<unknown>(fact.activity).toEqual(selection);
        },
      ),
    );
  });
});

/** A stretch of a night: work, a break inside open time, or a gap that clocks out. */
type Stretch = { kind: 'work' | 'break' | 'gap'; from: number; to: number };

/**
 * Recorded time over a Berlin midnight: 2–4 pieces of work, each with its own activity, with a break
 * or a gap between two, split at midnight as an approved correction stores it.
 */
const nightArbitrary = fc
  .tuple(
    berlinDateArbitrary,
    fc.integer({ min: 1, max: 5 * 60 }),
    fc.array(
      fc.record({
        minutes: fc.integer({ min: 1, max: 120 }),
        activity: fc.constantFrom(...ACTIVITIES),
        pause: fc.constantFrom('break' as const, 'gap' as const),
        pauseMinutes: fc.integer({ min: 1, max: 60 }),
      }),
      { minLength: 2, maxLength: 4 },
    ),
  )
  .map(([localDate, minutesBefore, pieces]) => {
    const midnight = berlinMidnightMs(localDate);
    let cursor = midnight - minutesBefore * MINUTE_MS;
    const stretches: Stretch[] = [];
    const facts: TimeCorrectionFact[] = [];
    const add = (kind: Stretch['kind'], to: number) => {
      stretches.push({ kind, from: cursor, to });
      cursor = to;
    };
    for (const [index, { minutes, activity, pause, pauseMinutes }] of pieces.entries()) {
      const resumes = stretches.at(-1)?.kind === 'break';
      facts.push(
        correctionFact(`${index}-in`, resumes ? 'break_end' : 'clock_in', cursor, contextOf(activity)),
      );
      const isLast = index === pieces.length - 1;
      // The last piece ends after midnight, whatever the pieces before it took.
      add('work', (isLast ? Math.max(cursor, midnight) : cursor) + minutes * MINUTE_MS);
      const onBreak = !isLast && pause === 'break';
      facts.push(
        correctionFact(
          `${index}-out`,
          onBreak ? 'break_start' : 'clock_out',
          cursor,
          contextOf(onBreak ? createActivitySelection('break') : activity),
        ),
      );
      if (!isLast) add(pause, cursor + pauseMinutes * MINUTE_MS);
    }
    return { before: snapshot(splitCorrectionFactsAtMidnight(facts)), stretches };
  });

/** The minutes an edit leaves: from the kept start to the new end, or from the new start to the kept end. */
const editedMinutes = (from: number, to: number, time: OpenTime): number =>
  (to - from) / MINUTE_MS - time.breakMinutes;

describe('An edit of recorded time', () => {
  test('with a new start and end takes those times and keeps the activity, job and person', () => {
    fc.assert(
      fc.property(
        sourceArbitrary.filter(({ time }) => time.break === null),
        openTimeArbitrary(DAY_MINUTES),
        fc.constantFrom(...ACTIVITIES),
        ({ before, activity }, edit, proposedActivity) => {
          const proposal = snapshot([
            correctionFact('start', 'clock_in', edit.start, contextOf(proposedActivity)),
            correctionFact('end', 'clock_out', edit.end, contextOf(proposedActivity)),
          ]);
          const merged = mergeCorrectionProposal('edit', before, proposal);
          expect(merged?.facts.map((fact) => [fact.entryType, fact.timestamp])).toEqual([
            ['clock_in', new Date(edit.start).toISOString()],
            ['clock_out', new Date(edit.end).toISOString()],
          ]);
          for (const fact of merged?.facts ?? []) expect(fact).toMatchObject(contextOf(activity));
        },
      ),
    );
  });

  test('of only the end or only the start moves that boundary and keeps the rest of the time', () => {
    fc.assert(
      fc.property(
        sourceArbitrary,
        fc.boolean(),
        fc.integer({ min: 1, max: DAY_MINUTES }),
        fc.constantFrom(...ACTIVITIES),
        ({ before, time, activity }, movesEnd, minutes, proposedActivity) => {
          // The new boundary keeps the break inside the time, as the form's order check does. A new
          // start stays before the next fact: the break, or the first 00:00 join of split time.
          const nextAfterStart = before.facts[1];
          if (!nextAfterStart) throw new Error('Recorded time has a start and an end.');
          const moved = movesEnd
            ? (time.break?.end ?? time.start) + minutes * MINUTE_MS
            : Date.parse(nextAfterStart.timestamp) - minutes * MINUTE_MS;
          const patch = correctionFact(
            'patch',
            movesEnd ? 'clock_out' : 'clock_in',
            moved,
            contextOf(proposedActivity),
          );
          const merged = mergeCorrectionProposal('edit', before, snapshot([patch]));
          if (!merged) throw new Error('An edit of one boundary always merges.');
          const minutesLeft = movesEnd
            ? editedMinutes(time.start, moved, time)
            : editedMinutes(moved, time.end, time);
          expect(clockMinutes(merged.facts)).toEqual({ work: minutesLeft, rest: time.breakMinutes });
          // The edited boundary is the requested time; the other keeps the recorded one.
          const instants = merged.facts.map((fact) => Date.parse(fact.timestamp));
          expect([Math.min(...instants), Math.max(...instants)]).toEqual(
            movesEnd ? [time.start, moved] : [moved, time.end],
          );
          for (const fact of merged.facts.filter((item) => item.activityKind !== 'break'))
            expect(fact).toMatchObject(contextOf(activity));
        },
      ),
      {
        examples: [
          // A shift from 20:00 to 02:00 Berlin, split at midnight, whose start moves to 21:00.
          [
            splitWorkSource('2026-01-15T19:00:00Z', '2026-01-16T01:00:00Z'),
            false,
            180,
            createActivitySelection('work'),
          ],
        ],
      },
    );
  });

  test('of only the end of overnight time with a break drops the time after the new end', () => {
    const at = (iso: string) => Date.parse(iso);
    const time: OpenTime = {
      start: at('2026-01-15T19:00:00Z'),
      end: at('2026-01-16T00:00:00Z'),
      break: { start: at('2026-01-15T20:00:00Z'), end: at('2026-01-15T20:30:00Z') },
      workMinutes: 270,
      breakMinutes: 30,
    };
    const activity = createActivitySelection('work', 'job-a');
    const before = snapshot(
      splitCorrectionFactsAtMidnight(openTimeFacts(time, 'source', contextOf(activity))),
    );
    const patch = correctionFact('patch', 'clock_out', at('2026-01-15T22:00:00Z'), contextOf(activity));
    const merged = mergeCorrectionProposal('edit', before, snapshot([patch]));
    expect(clockMinutes(merged?.facts ?? [])).toEqual({ work: 150, rest: 30 });
  });

  test('of only the end of overnight time with breaks and gaps ends it there and keeps all before it', () => {
    fc.assert(
      fc.property(nightArbitrary, fc.nat(), ({ before, stretches }, draw) => {
        const first = stretches[0];
        const last = stretches.at(-1);
        if (!first || !last) throw new Error('A night has a stretch.');
        // Any minute after the start, up to an hour after the recorded end.
        const newEnd = first.from + (1 + (draw % ((last.to - first.from) / MINUTE_MS + 60))) * MINUTE_MS;
        // An end inside a gap closes nothing; merge-proposal.test.ts holds that case.
        fc.pre(!stretches.some(({ kind, from, to }) => kind === 'gap' && from < newEnd && newEnd <= to));
        const patch = correctionFact(
          'patch',
          'clock_out',
          newEnd,
          contextOf(createActivitySelection('work')),
        );
        const merged = mergeCorrectionProposal('edit', before, snapshot([patch]));
        const minutesOf = (kind: Stretch['kind']) =>
          stretches
            .filter((stretch) => stretch.kind === kind)
            // The last stretch runs to the new end, also when that is later than the recorded one.
            .map(({ from, to }, index, all) => {
              const until = kind === 'work' && index === all.length - 1 ? newEnd : Math.min(to, newEnd);
              return Math.max(0, until - from) / MINUTE_MS;
            })
            .reduce((sum, minutes) => sum + minutes, 0);
        expect(clockMinutes(merged?.facts ?? [])).toEqual({
          work: minutesOf('work'),
          rest: minutesOf('break'),
        });
        expect(merged?.facts.at(-1)).toMatchObject({
          entryType: 'clock_out',
          timestamp: new Date(newEnd).toISOString(),
        });
        // Everything before the new end stays as it was recorded.
        expect(merged?.facts.slice(0, -1)).toEqual(
          before.facts.slice(0, -1).filter((fact) => Date.parse(fact.timestamp) < newEnd),
        );
      }),
    );
  });
});

// "Corrections": a correction of time that came from an approved correction changes exactly the
// interval it names. Every other interval of the application stays as it was, or it is refused, and
// no application ends with facts of two people.

const BREAK = createActivitySelection('break');

/** One activity of a drawn interval: the facts that start and end it, and whether it is a break. */
type DrawnActivity = { opening: number; closing: number; pause: boolean };

/**
 * An approved correction of 1–3 separate intervals in time order. Each is a session of 1–3 pieces
 * of work, each piece its own activity, with a break between two pieces, as a forgotten day's
 * timeline stores them: the break start names the break, the break end the piece after it, the
 * clock-out the last piece.
 */
const applicationArbitrary = fc
  .array(
    fc.tuple(
      fc.integer({ min: 1, max: 60 }),
      fc.array(fc.tuple(fc.integer({ min: 10, max: 60 }), fc.constantFrom(...ACTIVITIES)), {
        minLength: 1,
        maxLength: 3,
      }),
      fc.integer({ min: 5, max: 20 }),
    ),
    { minLength: 1, maxLength: 3 },
  )
  .map((shapes) => {
    // 02:00 in Berlin: at most 14 hours, so no interval reaches midnight.
    let cursor = Date.parse('2026-10-14T00:00:00.000Z');
    const facts: TimeCorrectionFact[] = [];
    const intervals = shapes.map(([gap, pieces, pauseMinutes], index) => {
      const from = facts.length;
      const activities: DrawnActivity[] = [];
      cursor += gap * MINUTE_MS;
      for (const [piece, [minutes, activity]] of pieces.entries()) {
        const id = `i${index}-p${piece}`;
        if (piece === 0) {
          facts.push(correctionFact(`${id}-in`, 'clock_in', cursor, contextOf(activity)));
        } else {
          facts.push(correctionFact(`${id}-bs`, 'break_start', cursor, contextOf(BREAK)));
          activities.push({ opening: facts.length - 1, closing: facts.length, pause: true });
          cursor += pauseMinutes * MINUTE_MS;
          facts.push(correctionFact(`${id}-be`, 'break_end', cursor, contextOf(activity)));
        }
        activities.push({ opening: facts.length - 1, closing: facts.length, pause: false });
        cursor += minutes * MINUTE_MS;
      }
      const last = pieces.at(-1)?.[1];
      if (!last) throw new Error('A session has a piece of work.');
      facts.push(correctionFact(`i${index}-out`, 'clock_out', cursor, contextOf(last)));
      return { from, to: facts.length, activities };
    });
    return { before: snapshot(facts), intervals };
  });

/**
 * The application with a drawn target fact, the interval that holds it, and the activity it names:
 * the one it starts, or for a clock-out the one it ends.
 */
const targetedApplicationArbitrary = fc.tuple(applicationArbitrary, fc.nat()).map(([application, draw]) => {
  const target = draw % application.before.facts.length;
  const interval = application.intervals.find(({ from, to }) => target >= from && target < to);
  const fact = application.before.facts[target];
  const activity = interval?.activities.find(({ opening, closing }) =>
    fact?.entryType === 'clock_out' ? closing === target : opening === target,
  );
  if (!interval || !fact || !activity) throw new Error('Every fact lies in an activity of an interval.');
  return { ...application, target, fact, interval, activity };
});

const correctApplication = (
  kind: Parameters<typeof mergeApplicationCorrection>[0]['kind'],
  before: TimeCorrectionSnapshot,
  factId: string,
  proposed: TimeCorrectionFact[],
) =>
  mergeApplicationCorrection({ kind, before, proposed: snapshot(proposed), factId, newFactIdPrefix: 'new' });

type CorrectionKind = Parameters<typeof mergeApplicationCorrection>[0]['kind'];

/** The proposal the dialog sends for a kind on the named activity. */
function proposalFor(
  kind: CorrectionKind,
  facts: readonly TimeCorrectionFact[],
  { activity, fact }: { activity: DrawnActivity; fact: TimeCorrectionFact },
  newKind: TimeSegmentKind,
): TimeCorrectionFact[] {
  const opening = facts[activity.opening];
  const closing = facts[activity.closing];
  if (!opening || !closing) throw new Error('An activity has a start and an end.');
  const middle = new Date((Date.parse(opening.timestamp) + Date.parse(closing.timestamp)) / 2).toISOString();
  const piece = (entryType: TimeCorrectionFact['entryType'], timestamp: string) => ({
    ...fact,
    factId: `piece-${entryType}-${timestamp}`,
    entryType,
    timestamp,
  });
  if (kind === 'delete') return [];
  if (kind === 'split') {
    return [
      piece('clock_in', opening.timestamp),
      piece('clock_out', middle),
      piece('clock_in', middle),
      piece('clock_out', closing.timestamp),
    ];
  }
  if (kind === 'reassign') return [{ ...fact, employeeRecordId: 'other-record', userId: 'other' }];
  if (kind === 'reclassify') return [{ ...fact, activityKind: newKind }];
  if (kind === 'reallocate') return [{ ...fact, jobId: 'job-new' }];
  return [{ ...fact, timestamp: new Date(Date.parse(fact.timestamp) + MINUTE_MS).toISOString() }];
}

const KINDS: CorrectionKind[] = ['edit', 'delete', 'split', 'reclassify', 'reallocate', 'reassign'];
const NEW_KINDS: TimeSegmentKind[] = ['work', 'callout', 'break'];

/** The facts of a result's named interval, and every fact before and after it. */
function partsOf(result: TimeCorrectionFact[], before: TimeCorrectionSnapshot, from: number, to: number) {
  const after = result.length - (before.facts.length - to);
  return { head: result.slice(0, from), changed: result.slice(from, after), tail: result.slice(after) };
}

describe('A correction of one interval of an approved correction', () => {
  test('that edits changes only the time of the fact it names', () => {
    fc.assert(
      fc.property(
        targetedApplicationArbitrary,
        fc.integer({ min: 1, max: 5 }),
        ({ before, target, fact }, minutes) => {
          const timestamp = new Date(Date.parse(fact.timestamp) + minutes * MINUTE_MS).toISOString();
          const result = correctApplication('edit', before, fact.factId, [
            { ...fact, factId: 'patch', timestamp },
          ]);
          expect(result).toEqual({
            success: true,
            snapshot: snapshot(before.facts.with(target, { ...fact, timestamp })),
          });
        },
      ),
    );
  });

  test('of any kind keeps every other interval as it was and the application one person’s', () => {
    fc.assert(
      fc.property(
        targetedApplicationArbitrary,
        fc.constantFrom(...KINDS),
        fc.constantFrom(...NEW_KINDS),
        (application, kind, newKind) => {
          const { before, fact, interval } = application;
          const proposed = proposalFor(kind, before.facts, application, newKind);
          const result = correctApplication(kind, before, fact.factId, proposed);
          if (!result.success) return;
          const { facts } = result.snapshot;
          const { head, tail } = partsOf(facts, before, interval.from, interval.to);
          expect(head).toEqual(before.facts.slice(0, interval.from));
          expect(tail).toEqual(before.facts.slice(interval.to));
          expect(new Set(facts.map((item) => item.factId)).size).toBe(facts.length);
          expect(new Set(facts.map((item) => `${item.employeeRecordId}:${item.userId}`)).size).toBeLessThan(
            2,
          );
        },
      ),
    );
  });

  test('that reassigns moves an application of one interval whole, and refuses part of one', () => {
    fc.assert(
      fc.property(targetedApplicationArbitrary, ({ before, fact, intervals }) => {
        const result = correctApplication('reassign', before, fact.factId, [
          { ...fact, employeeRecordId: 'other-record', userId: 'other' },
        ]);
        expect(result).toEqual(
          intervals.length === 1
            ? {
                success: true,
                snapshot: snapshot(
                  before.facts.map((item) => ({
                    ...item,
                    employeeRecordId: 'other-record',
                    userId: 'other',
                  })),
                ),
              }
            : { success: false, error: 'time_correction_multiple_intervals' },
        );
      }),
    );
  });

  test('that deletes removes its activity, and a break that would start or end the session with it', () => {
    fc.assert(
      fc.property(targetedApplicationArbitrary, ({ before, fact, interval, activity }) => {
        const result = correctApplication('delete', before, fact.factId, []);
        const facts = before.facts;
        const pieces = interval.activities.filter((item) => !item.pause);
        const isFirst = activity === pieces[0];
        const isLast = activity === pieces.at(-1);
        if (activity.pause || (!isFirst && !isLast)) {
          expect(result).toEqual({ success: false, error: 'time_correction_multiple_intervals' });
          return;
        }
        if (!result.success) throw new Error(result.error);
        const { changed } = partsOf(result.snapshot.facts, before, interval.from, interval.to);
        const shape = (items: readonly TimeCorrectionFact[]) =>
          items.map((item) => [item.entryType, item.timestamp, item.activity]);
        if (isFirst && isLast) {
          expect(changed).toEqual([]);
        } else if (isFirst) {
          // The session starts when the break after the activity ends, with the piece after it.
          const resume = facts[activity.closing + 1];
          if (!resume) throw new Error('A break has an end.');
          expect(shape(changed)).toEqual(
            shape([{ ...resume, entryType: 'clock_in' }, ...facts.slice(activity.closing + 2, interval.to)]),
          );
          expect(changed.slice(1)).toEqual(facts.slice(activity.closing + 2, interval.to));
        } else {
          // The session ends when the break before the activity begins, with the piece before it.
          const pause = facts[activity.opening - 1];
          const previous = interval.activities.find((item) => item.closing === activity.opening - 1);
          const previousOpening = previous && facts[previous.opening];
          if (!pause || !previousOpening) throw new Error('A break follows a piece of work.');
          expect(changed.slice(0, -1)).toEqual(facts.slice(interval.from, activity.opening - 1));
          expect(shape(changed.slice(-1))).toEqual([
            ['clock_out', pause.timestamp, previousOpening.activity],
          ]);
        }
      }),
    );
  });

  test('that splits adds its split time and keeps the stored activity, job and every break', () => {
    fc.assert(
      fc.property(targetedApplicationArbitrary, (application) => {
        const { before, fact, interval, activity } = application;
        const proposed = proposalFor('split', before.facts, application, 'work');
        const result = correctApplication('split', before, fact.factId, proposed);
        if (activity.pause) {
          expect(result).toEqual({ success: false, error: 'time_correction_multiple_intervals' });
          return;
        }
        if (!result.success) throw new Error(result.error);
        const { changed } = partsOf(result.snapshot.facts, before, interval.from, interval.to);
        const opening = before.facts[activity.opening];
        const middle = proposed[1]?.timestamp;
        const splitEnd = proposed[3]?.timestamp;
        if (!opening || !middle || !splitEnd)
          throw new Error('A split has a start, a split time and an end.');
        const context = (item: TimeCorrectionFact) => [item.activityKind, item.activity, item.jobId];
        const added = changed.filter((item) => item.factId.startsWith('new:'));
        expect(added.map((item) => [item.entryType, item.timestamp])).toEqual(
          interval.activities.length === 1
            ? [
                ['clock_in', opening.timestamp],
                ['clock_out', middle],
                ['clock_in', middle],
                ['clock_out', splitEnd],
              ]
            : [
                ['clock_out', middle],
                ['clock_in', middle],
              ],
        );
        for (const item of added) expect(context(item)).toEqual(context(opening));
        // Inside a session every stored fact stays, the breaks among them.
        if (interval.activities.length > 1) {
          expect(changed.filter((item) => !item.factId.startsWith('new:'))).toEqual(
            before.facts.slice(interval.from, interval.to),
          );
        }
      }),
    );
  });

  test('that reallocates or reclassifies changes only the facts that carry its activity', () => {
    fc.assert(
      fc.property(
        targetedApplicationArbitrary,
        fc.constantFrom('reallocate' as const, 'reclassify' as const),
        fc.constantFrom(...NEW_KINDS),
        (application, kind, newKind) => {
          const { before, fact, interval, activity } = application;
          const proposed = proposalFor(kind, before.facts, application, newKind);
          const result = correctApplication(kind, before, fact.factId, proposed);
          const session = interval.activities.length > 1;
          if (activity.pause || (session && kind === 'reclassify' && newKind === 'break')) {
            expect(result).toEqual({ success: false, error: 'time_correction_multiple_intervals' });
            return;
          }
          if (!result.success) throw new Error(result.error);
          const { changed } = partsOf(result.snapshot.facts, before, interval.from, interval.to);
          const closing = before.facts[activity.closing];
          // The activity's start carries it, and the clock-out that ends it; a whole pair is both.
          const carriers = new Set([
            activity.opening,
            ...(closing?.entryType === 'clock_out' ? [activity.closing] : []),
          ]);
          const carriesJob = new Set(['work', 'callout', 'travel']);
          changed.forEach((item, offset) => {
            const index = interval.from + offset;
            const stored = before.facts[index];
            if (!stored) throw new Error('A reallocation or reclassification keeps every fact.');
            expect([item.factId, item.entryType, item.timestamp]).toEqual([
              stored.factId,
              stored.entryType,
              stored.timestamp,
            ]);
            if (!carriers.has(index)) expect(item).toEqual(stored);
            else if (kind === 'reclassify') expect(item.activityKind).toBe(newKind);
            else if (carriesJob.has(item.activityKind ?? '')) expect(item.jobId).toBe('job-new');
            else expect(item).toEqual(stored);
          });
        },
      ),
    );
  });
});

test('a same-kind and same-job split of a clock segment keeps every stored activity detail', () => {
  fc.assert(
    fc.property(
      fc.constantFrom<TimeActivitySelection>(
        {
          kind: 'travel',
          allocationKind: 'job',
          jobId: 'job-a',
          travelRoute: 'home_to_site',
          travelRole: 'driver',
        },
        {
          kind: 'travel',
          allocationKind: 'unallocated',
          jobId: null,
          travelRoute: 'site_to_company',
          travelRole: 'passenger',
        },
        { kind: 'standby', allocationKind: 'none', standbyContext: 'remote' },
        { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'training' },
      ),
      fc.integer({ min: 1, max: 119 }),
      (activity, minutes) => {
        const start = Date.parse('2026-10-14T08:00:00Z');
        const context = contextOf(activity);
        const before = snapshot([
          correctionFact('in', 'clock_in', start, context),
          correctionFact('out', 'clock_out', start + 120 * MINUTE_MS, context),
        ]);
        const bare = { ...context };
        delete bare.activity;
        const proposal = snapshot([
          correctionFact('p0', 'clock_in', start, bare),
          correctionFact('p1', 'clock_out', start + minutes * MINUTE_MS, bare),
          correctionFact('p2', 'clock_in', start + minutes * MINUTE_MS, bare),
          correctionFact('p3', 'clock_out', start + 120 * MINUTE_MS, bare),
        ]);
        const merged = mergeCorrectionProposal('split', before, proposal);
        expect(merged?.facts.map((fact) => fact.activity)).toEqual([activity, activity, activity, activity]);
        expect(timeOf(merged?.facts ?? [])).toEqual(timeOf(proposal.facts));
        expect(clockMinutes(merged?.facts ?? [])).toEqual({ work: 120, rest: 0 });
      },
    ),
  );
});
