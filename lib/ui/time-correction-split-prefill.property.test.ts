import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import {
  buildTimeCorrectionProposedFacts,
  initialCorrectionTimes,
  validateTimeCorrectionTimes,
} from '@/components/zeiterfassung/time-correction-dialog-facts';
import { readerMinutes } from '@/lib/testing/fixtures/shift-ended-in-break';
import {
  DAY_MINUTES,
  MINUTE_MS,
  correctionFact,
  correctionStartArbitrary,
} from '@/lib/testing/time-correction-arbitraries';
import { entryCorrectionTarget, entrySplitIntervals } from '@/lib/time-corrections/entry-source';
import { mergeApplicationCorrection, splitSource } from '@/lib/time-corrections/merge-proposal';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import {
  correctionTimelineWindow,
  exceedsLongestOpenTime,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from '@/lib/time-corrections/timeline-validation';
import { correctionFactToEntry, type TimeCorrectionFact } from '@/lib/time-corrections/types';
import { createActivitySelection } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Corrections": a split keeps the recorded start and end. The dialog
// prefills it from the recorded time, so sending the form as it opens must be accepted.

// The weekly view leaves out entries that lie in the future; the drawn dates run up to 2099.
beforeAll(() => setSystemTime(new Date('2101-01-01T00:00:00Z')));
afterAll(() => setSystemTime());

const JOB = '8b000000-0000-4000-8000-000000000006';
const person = { userId: 'user', employeeRecordId: 'record' };
const application = {
  applicationId: 'earlier',
  requestId: 'earlier',
  appliedAt: '2026-01-01T00:00:00Z',
  appliedBy: 'office',
  sourceFingerprint: 'v1',
};
const RANGE = { from: '1990-01-01T00:00:00Z', to: '2101-01-01T00:00:00Z' };

type Recorded = { captured: 'live' | 'approved'; facts: TimeCorrectionFact[] };

/** One recorded activity, as live capture or an approved correction stores it: one pair per day. */
function recordedTime(
  captured: Recorded['captured'],
  start: number,
  end: number,
  activity = createActivitySelection('work'),
): Recorded {
  if (captured === 'approved') {
    const context = { ...person, activity, activityKind: activity.kind, jobId: activity.jobId ?? null };
    return {
      captured,
      facts: splitCorrectionFactsAtMidnight([
        correctionFact('in', 'clock_in', start, context),
        correctionFact('out', 'clock_out', end, context),
      ]),
    };
  }
  const segment = {
    ...activity,
    id: 'segment',
    sessionId: 'session',
    organizationId: 'org',
    employeeRecordId: person.employeeRecordId,
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(end).toISOString(),
  };
  return { captured, facts: createSegmentCorrectionSnapshot(segment, [segment], person.userId).facts };
}

const rowOf = ({ captured }: Recorded, fact: TimeCorrectionFact): TimeEntry => ({
  ...correctionFactToEntry(fact, application),
  ...(captured === 'live' && {
    correctionApplicationId: undefined,
    canonicalSegmentId: 'segment',
    sourceKind: 'canonical_segment',
  }),
});

/** The four facts the form sends as it opens on this activity; null when it asks for another split time. */
function prefilledSplit(start: TimeEntry, end: TimeEntry): TimeCorrectionFact[] | null {
  const times = initialCorrectionTimes(start.timestamp, end.timestamp);
  const errors = validateTimeCorrectionTimes('split', start.timestamp, times, end.timestamp);
  if (Object.values(errors).some((error) => error !== undefined)) return null;
  return buildTimeCorrectionProposedFacts({
    kind: 'split',
    entry: start,
    recordedEnd: end.timestamp,
    baseEmployeeRecordId: person.employeeRecordId,
    activityKind: 'work',
    jobId: 'none',
    ...times,
  }).map((fact) => ({ ...fact, userId: person.userId, isManual: false }));
}

/** The server's merge of a split, which it chooses by the kind of the source (`mergeProposal`). */
function merge({ captured, facts }: Recorded, start: TimeEntry, proposed: TimeCorrectionFact[]) {
  const [before, proposal] = [facts, proposed].map((list) => ({ schemaVersion: 1 as const, facts: list }));
  if (!before || !proposal) throw new Error('unreachable');
  if (captured === 'live') return splitSource(before, proposal, null, 'split');
  return mergeApplicationCorrection({
    kind: 'split',
    before,
    proposed: proposal,
    factId: entryCorrectionTarget(start)?.factId,
    newFactIdPrefix: 'split',
  });
}

/** The day's sequence check, which every submission passes after its merge. */
function timelineRefusal(facts: TimeCorrectionFact[]) {
  const window = correctionTimelineWindow(facts);
  if (!window) throw new Error('a split has facts');
  return validateCorrectionTimeline({
    entries: [],
    applications: [],
    candidates: [{ ...application, sources: [], snapshot: { schemaVersion: 1, facts } }],
    organizationId: 'org',
    affectedDays: window.affectedDays,
  });
}

const milliseconds = (facts: TimeCorrectionFact[]) =>
  Object.values(readerMinutes(facts)).map(({ work, rest }) =>
    [work, rest].map((minutes) => Math.round(minutes * MINUTE_MS)),
  );

/** Sends every split the dialog offers, as the form opens, and returns how many it offers. */
function sendPrefilledSplits(recorded: Recorded): number {
  const rows = recorded.facts.map((fact) => rowOf(recorded, fact));
  const offered = new Set([...entrySplitIntervals(rows, RANGE).values()].flatMap((own) => own ?? []));
  for (const { start, end } of offered) {
    const [from, to] = [Date.parse(start.timestamp), Date.parse(end.timestamp)];
    const middle = Math.floor((from + to) / 2 / MINUTE_MS) * MINUTE_MS;
    const proposed = prefilledSplit(start, end);
    // Beside its middle a very short time leaves a piece that no job counts, and the form says so.
    expect(proposed !== null).toBe(middle - from >= MINUTE_MS && to - middle >= MINUTE_MS);
    if (!proposed) continue;
    const merged = merge(recorded, start, proposed);
    if (!merged.success) throw new Error(`the prefilled split is refused: ${merged.error}`);
    const facts = splitCorrectionFactsAtMidnight(merged.snapshot.facts);
    const instants = facts.map(({ timestamp }) => Date.parse(timestamp));
    for (const instant of [from, middle, to]) expect(instants).toContain(instant);
    expect(milliseconds(facts)).toEqual(milliseconds(recorded.facts));
    expect(timelineRefusal(facts)).toBeNull();
  }
  return offered.size;
}

test('a prefilled split of one activity is accepted and keeps both ends to the second', () => {
  fc.assert(
    fc.property(
      fc.constantFrom('live' as const, 'approved' as const),
      fc.constantFrom(createActivitySelection('work'), createActivitySelection('callout', JOB)),
      correctionStartArbitrary,
      fc.tuple(fc.integer({ min: 0, max: 59 }), fc.integer({ min: 0, max: 59 })),
      fc.integer({ min: 2, max: DAY_MINUTES - 1 }),
      (captured, activity, startMinute, seconds, minutes) => {
        const start = startMinute + seconds[0] * 1000;
        const end = startMinute + minutes * MINUTE_MS + seconds[1] * 1000;
        const recorded = recordedTime(captured, start, end, activity);
        const count = sendPrefilledSplits(recorded);
        // Approved time is split within each of its days, live time whole. Live time that starts or
        // ends at midnight may go on beyond it, so the dialog offers no split there.
        const atMidnight = [start, end].some(
          (instant) =>
            instant % MINUTE_MS === 0 &&
            formatBerlinLocalDateTime(new Date(instant).toISOString()).endsWith('T00:00'),
        );
        expect(count).toBe(captured === 'approved' ? recorded.facts.length / 2 : atMidnight ? 0 : 1);
      },
    ),
  );
});

test('the prefilled time splits a forgotten clock of up to 48 hours into two pieces the server accepts', () => {
  fc.assert(
    fc.property(
      correctionStartArbitrary,
      fc.tuple(fc.integer({ min: 0, max: 59 }), fc.integer({ min: 0, max: 59 })),
      // Cut to the minute, the middle of the last two minutes below 48 hours can miss by seconds.
      fc.integer({ min: DAY_MINUTES, max: 2 * DAY_MINUTES - 2 }),
      (startMinute, seconds, minutes) => {
        const start = startMinute + seconds[0] * 1000;
        const recorded = recordedTime('live', start, startMinute + minutes * MINUTE_MS + seconds[1] * 1000);
        const [first, last] = [recorded.facts[0], recorded.facts.at(-1)];
        if (!first || !last) throw new Error('a segment has facts');
        const proposed = prefilledSplit(rowOf(recorded, first), rowOf(recorded, last));
        expect(proposed && exceedsLongestOpenTime(proposed)).toBe(false);
      },
    ),
  );
});

test('a prefilled split before or after a break over midnight is accepted and keeps the break', () => {
  const at = (day: number, time: string) => Date.parse(`2026-07-${day}T${time}Z`);
  const work = { ...person, activity: createActivitySelection('work'), activityKind: 'work' as const };
  const pause = { ...person, activity: createActivitySelection('break'), activityKind: 'break' as const };
  // From 20:00 to 04:00 with a break from 23:30 to 00:30 (Berlin); midnight is 22:00 here.
  const facts = splitCorrectionFactsAtMidnight([
    correctionFact('in', 'clock_in', at(14, '18:00:07'), work),
    correctionFact('pause', 'break_start', at(14, '21:30:23'), pause),
    correctionFact('back', 'break_end', at(14, '22:30:41'), work),
    correctionFact('out', 'clock_out', at(15, '02:00:59'), work),
  ]);
  expect(sendPrefilledSplits({ captured: 'approved', facts })).toBe(2);
});
