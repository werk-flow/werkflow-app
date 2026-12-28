import { afterAll, beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';
import { readerMinutes } from '@/lib/testing/fixtures/shift-ended-in-break';
import {
  DAY_MINUTES,
  MINUTE_MS,
  correctionFact,
  correctionStartArbitrary,
} from '@/lib/testing/time-correction-arbitraries';
import { createActivitySelection, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { createSegmentCorrectionSnapshot } from './segment-snapshot';
import { mergeApplicationCorrection } from './merge-proposal';
import {
  correctionTimelineWindow,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from './timeline-validation';
import type { TimeCorrectionFact } from './types';

// docs/features/time-tracking.md, "Corrections": a split changes no recorded minute. The activity
// keeps its start and end, and its two pieces meet at one time between them. A piece under a minute
// counts on no job, so a split that leaves one is refused.

const ORGANIZATION = '8b000000-0000-4000-8000-000000000001';
const RECORD = '8b000000-0000-4000-8000-000000000002';
const USER = '8b000000-0000-4000-8000-000000000003';
const SOURCE = '8b000000-0000-4000-8000-000000000004';
const OPERATION = '8b000000-0000-4000-8000-000000000005';
const JOB = '8b000000-0000-4000-8000-000000000006';

/** The day as recorded, which a split reads only for a source without an end of its own. */
const recordedSegments: Record<string, unknown>[] = [];
const tables = {
  employee_records: [{ id: RECORD, organization_id: ORGANIZATION, user_id: USER }],
  organization_members: [{ organization_id: ORGANIZATION, user_id: USER, role: 'employee' }],
  jobs: [{ id: JOB, organization_id: ORGANIZATION }],
  time_segments: recordedSegments,
};
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => createInMemoryAdmin(tables) }));
const { proposeSubmission } = await import('./submission');

// The week omits future entries. File each split after its shift and within the recording window.
beforeEach(() => setSystemTime(new Date('2026-10-17T00:00:00Z')));
afterAll(() => setSystemTime());

const KEEPS_BOUNDS = { error: 'time_correction_split_keeps_session_bounds' };
const NO_RECORDED_PAIR = { error: 'calendar_incomplete_source' };

type SourceKind = 'canonical_segment' | 'legacy_entry' | 'correction_application';
type Times = { start: number; firstEnd: number; secondStart: number; end: number };

const person = { employeeRecordId: RECORD, userId: USER };
const jobOf = (activity: TimeActivitySelection) => ('jobId' in activity ? (activity.jobId ?? null) : null);

/** The facts of one live-captured activity, as the server reads them; without an end it still runs. */
const liveFacts = (start: number, end: number | null, activity: TimeActivitySelection) => {
  const segment: TimeSegmentFact = {
    ...activity,
    id: SOURCE,
    sessionId: 'session',
    organizationId: ORGANIZATION,
    employeeRecordId: RECORD,
    startedAt: new Date(start).toISOString(),
    endedAt: end === null ? null : new Date(end).toISOString(),
  };
  const now = new Date(end ?? start + 60 * MINUTE_MS);
  return createSegmentCorrectionSnapshot(segment, [segment], USER, now).facts;
};

/** One interval of an approved correction, which holds no break. */
const approvedFacts = (start: number, end: number, activity: TimeActivitySelection) => {
  const context = { ...person, activity, activityKind: activity.kind, jobId: jobOf(activity) };
  return [
    correctionFact('approved-in', 'clock_in', start, context),
    correctionFact('approved-out', 'clock_out', end, context),
  ];
};

/** The split of a source as the dialog and the phone send it. */
async function split(
  kind: SourceKind,
  facts: TimeCorrectionFact[],
  times: Times,
  activity = createActivitySelection('work'),
  named = facts[0],
) {
  const source = { kind, id: SOURCE, ...(named ? { factId: named.factId } : {}) };
  const piece = (entryType: 'clock_in' | 'clock_out', instant: number) => ({
    factId: `${entryType}-${instant}`,
    employeeRecordId: RECORD,
    entryType,
    timestamp: new Date(instant).toISOString(),
    activityKind: activity.kind,
    jobId: jobOf(activity),
  });
  const result = await proposeSubmission({
    submission: {
      organizationId: ORGANIZATION,
      subjectEmployeeRecordId: RECORD,
      kind: 'split',
      reason: 'Zeit aufteilen',
      source,
      proposedFacts: [
        piece('clock_in', times.start),
        piece('clock_out', times.firstEnd),
        piece('clock_in', times.secondStart),
        piece('clock_out', times.end),
      ],
      operationId: OPERATION,
    },
    subject: { id: RECORD, userId: USER, role: 'employee' },
    sourceInputs: [source],
    contexts: [{ source: { kind, id: SOURCE, version: 'v1' }, snapshot: { schemaVersion: 1, facts } }],
  });
  return result.success ? result.proposed.facts : { error: result.error };
}

/** The day's sequence check, which every submission passes after its proposal. */
const timelineRefusal = (facts: TimeCorrectionFact[]) =>
  validateCorrectionTimeline({
    entries: [],
    applications: [],
    candidates: [
      {
        applicationId: SOURCE,
        requestId: OPERATION,
        appliedAt: '2026-01-01T00:00:00.000Z',
        appliedBy: USER,
        sourceFingerprint: 'v1',
        sources: [],
        snapshot: { schemaVersion: 1, facts },
      },
    ],
    organizationId: ORGANIZATION,
    affectedDays: correctionTimelineWindow(facts)?.affectedDays ?? new Set(),
  });

const at = (time: string, day = '14') => Date.parse(`2026-10-${day}T${time}Z`);
const work = createActivitySelection('work');
const wholeMorning = {
  start: at('05:00'),
  firstEnd: at('07:00'),
  secondStart: at('07:00'),
  end: at('10:00'),
};
const times = (facts: TimeCorrectionFact[] | { error: string }) =>
  Array.isArray(facts) ? facts.map((fact) => [fact.entryType, fact.timestamp.slice(5, 19)]) : facts;

describe('A split of recorded time without a break', () => {
  const sources = [
    ['live-captured time', 'canonical_segment', liveFacts(at('05:00'), at('10:00'), work)],
    ['an approved interval', 'correction_application', approvedFacts(at('05:00'), at('10:00'), work)],
  ] as const;

  test.each(sources)('keeps the start and end of %s', async (_, kind, facts) => {
    expect(times(await split(kind, [...facts], wholeMorning))).toEqual([
      ['clock_in', '10-14T05:00:00'],
      ['clock_out', '10-14T07:00:00'],
      ['clock_in', '10-14T07:00:00'],
      ['clock_out', '10-14T10:00:00'],
    ]);
  });

  test.each(sources)('cannot add a split point to %s more than ten years back', async (_, kind, facts) => {
    setSystemTime(new Date('2036-10-15T00:00:00Z'));
    expect(await split(kind, [...facts], wholeMorning)).toEqual({ error: 'recorded_time_too_old' });
  });

  test.each(sources)('that ends %s earlier is refused', async (_, kind, facts) => {
    const change = { ...wholeMorning, firstEnd: at('05:30'), secondStart: at('05:30'), end: at('06:00') };
    expect(await split(kind, [...facts], change)).toEqual(KEEPS_BOUNDS);
  });

  test.each(sources)('that starts %s later is refused', async (_, kind, facts) => {
    expect(await split(kind, [...facts], { ...wholeMorning, start: at('06:00') })).toEqual(KEEPS_BOUNDS);
  });

  test.each(sources)('that leaves a gap in %s is refused', async (_, kind, facts) => {
    expect(await split(kind, [...facts], { ...wholeMorning, secondStart: at('08:00') })).toEqual({
      error: 'invalid_shape',
    });
  });

  test('keeps the seconds of a start and end that the dialog names to the minute', async () => {
    for (const facts of [
      liveFacts(at('05:00:17'), at('10:00:41'), work),
      approvedFacts(at('05:00:17'), at('10:00:41'), work),
    ]) {
      const kind = facts[0]?.factId === 'approved-in' ? 'correction_application' : 'canonical_segment';
      expect(times(await split(kind, facts, wholeMorning))).toEqual([
        ['clock_in', '10-14T05:00:17'],
        ['clock_out', '10-14T07:00:00'],
        ['clock_in', '10-14T07:00:00'],
        ['clock_out', '10-14T10:00:41'],
      ]);
    }
  });

  test('that leaves 59 seconds before the split time is refused, and one that leaves a minute is not', async () => {
    const change = { ...wholeMorning, firstEnd: at('05:01'), secondStart: at('05:01') };
    for (const [start, isAccepted] of [
      ['05:00:01', false],
      ['05:00:00', true],
    ] as const) {
      const live = await split('canonical_segment', liveFacts(at(start), at('10:00'), work), change);
      const approved = await split(
        'correction_application',
        approvedFacts(at(start), at('10:00'), work),
        change,
      );
      for (const facts of [live, approved]) {
        if (isAccepted) expect(facts).toHaveLength(4);
        else expect(facts).toEqual(KEEPS_BOUNDS);
      }
    }
  });

  test('over midnight keeps the start and end of the whole time, not of one day', async () => {
    // Berlin is UTC+2 on this date, so midnight is 22:00 here.
    const night = liveFacts(at('20:00'), at('02:00', '15'), work);
    const bothDays = {
      start: at('20:00'),
      firstEnd: at('23:00'),
      secondStart: at('23:00'),
      end: at('02:00', '15'),
    };
    expect(times(await split('canonical_segment', night, bothDays))).toEqual([
      ['clock_in', '10-14T20:00:00'],
      ['clock_out', '10-14T22:00:00'],
      ['clock_in', '10-14T22:00:00'],
      ['clock_out', '10-14T23:00:00'],
      ['clock_in', '10-14T23:00:00'],
      ['clock_out', '10-15T02:00:00'],
    ]);
    const firstDay = { ...bothDays, firstEnd: at('21:00'), secondStart: at('21:00'), end: at('22:00') };
    expect(await split('canonical_segment', night, firstDay)).toEqual(KEEPS_BOUNDS);
  });

  test('of an approved shift over three days, around the 23 hours of the spring clock change, splits the middle day', async () => {
    // From 23:59 on 28 March to one second into 30 March (Berlin).
    const [start, end] = [Date.parse('2026-03-28T22:59:00Z'), Date.parse('2026-03-29T22:00:01Z')];
    const recorded = splitCorrectionFactsAtMidnight(approvedFacts(start, end, work));
    const middle = {
      start: Date.parse('2026-03-28T23:00:00Z'),
      firstEnd: Date.parse('2026-03-29T10:00:00Z'),
      secondStart: Date.parse('2026-03-29T10:00:00Z'),
      end: Date.parse('2026-03-29T22:00:00Z'),
    };
    expect(times(await split('correction_application', recorded, middle, work, recorded[2]))).toEqual([
      ['clock_in', '03-28T22:59:00'],
      ['clock_out', '03-28T23:00:00'],
      ['clock_in', '03-28T23:00:00'],
      ['clock_out', '03-29T10:00:00'],
      ['clock_in', '03-29T10:00:00'],
      ['clock_out', '03-29T22:00:00'],
      ['clock_in', '03-29T22:00:00'],
      ['clock_out', '03-29T22:00:01'],
    ]);
  });

  test('is refused for time that still runs, which has no end to keep, and for time another correction replaced', async () => {
    const running = liveFacts(at('05:00'), null, work);
    const startedAt = new Date(at('05:00')).toISOString();
    const segment = {
      id: SOURCE,
      organization_id: ORGANIZATION,
      session_id: 'session',
      employee_record_id: RECORD,
      kind: 'work',
      allocation_kind: 'unallocated',
      job_id: null,
      started_at: startedAt,
      ended_at: null,
      created_at: startedAt,
      updated_at: startedAt,
    };
    recordedSegments.push(segment);
    expect(await split('canonical_segment', running, wholeMorning)).toEqual(NO_RECORDED_PAIR);
    recordedSegments.length = 0;
    // An approved correction that replaced the time leaves nothing of it in the day.
    expect(await split('canonical_segment', running, wholeMorning)).toEqual({
      error: 'time_correction_stale_source',
    });
  });

  test('is refused for a live-captured break right after midnight, which would become work in the week', async () => {
    // From 00:00 to 00:30 (Berlin). It starts a day, so it holds a clock-in and a clock-out of its own.
    const pause = createActivitySelection('break');
    const facts = liveFacts(at('22:00'), at('22:30'), pause);
    const change = { start: at('22:00'), firstEnd: at('22:15'), secondStart: at('22:15'), end: at('22:30') };
    expect(await split('canonical_segment', facts, change, pause)).toEqual(NO_RECORDED_PAIR);
  });

  test.each(['clock_in', 'clock_out'] as const)(
    'is refused for an older %s, which holds only one end of its time',
    async (entryType) => {
      const instant = entryType === 'clock_in' ? wholeMorning.start : wholeMorning.end;
      const entry = correctionFact('entry', entryType, instant, { ...person, activityKind: null });
      delete entry.activity;
      expect(await split('legacy_entry', [entry], wholeMorning)).toEqual(NO_RECORDED_PAIR);
    },
  );
});

describe('A split of an approved night shift with a break over midnight', () => {
  // From 20:00 to 04:00, with a break from 23:30 to 00:30 (Berlin); midnight is 22:00 here.
  const pause = { ...person, activity: createActivitySelection('break'), activityKind: 'break' as const };
  const job = { ...person, activity: work, activityKind: work.kind };
  const night = splitCorrectionFactsAtMidnight([
    correctionFact('in', 'clock_in', at('18:00'), job),
    correctionFact('pause', 'break_start', at('21:30'), pause),
    correctionFact('back', 'break_end', at('22:30'), job),
    correctionFact('out', 'clock_out', at('02:00', '15'), job),
  ]);

  test.each([
    ['before', 'in', at('18:00'), at('20:00'), at('21:30')],
    ['after', 'back', at('22:30'), at('00:00', '15'), at('02:00', '15')],
  ] satisfies Array<[string, string, number, number, number]>)(
    '%s the break keeps every recorded time, and the break still cannot start at a new time after midnight',
    async (_, factId, start, splitAt, end) => {
      const named = night.find((fact) => fact.factId === factId);
      const change = { start, firstEnd: splitAt, secondStart: splitAt, end };
      const facts = await split('correction_application', night, change, work, named);
      if (!Array.isArray(facts)) throw new Error(`the split is refused: ${facts.error}`);
      const recordedTimes = times(night);
      if (!Array.isArray(recordedTimes)) throw new Error('unreachable');
      const splitTime = new Date(splitAt).toISOString().slice(5, 19);
      expect(times(facts)).toEqual(expect.arrayContaining(recordedTimes));
      expect(facts).toHaveLength(night.length + 2);
      expect(facts.filter(({ timestamp }) => timestamp.slice(5, 19) === splitTime)).toHaveLength(2);
      expect(readerMinutes(facts)).toEqual({
        weeklyView: { work: 420, rest: 60 },
        timeAccount: { work: 420, rest: 60 },
      });
      expect(timelineRefusal(facts)).toBeNull();

      const dayTwoPause = facts.find(
        ({ entryType, timestamp }) => entryType === 'break_start' && Date.parse(timestamp) === at('22:00'),
      );
      if (!dayTwoPause) throw new Error('the break goes on from midnight');
      const moved = { ...dayTwoPause, timestamp: new Date(at('22:10')).toISOString() };
      expect(
        mergeApplicationCorrection({
          kind: 'edit',
          before: { schemaVersion: 1, facts },
          proposed: { schemaVersion: 1, facts: [moved] },
          factId: dayTwoPause.factId,
          newFactIdPrefix: OPERATION,
        }),
      ).toMatchObject({ success: false, error: 'correction_crosses_midnight' });
    },
  );
});

const ACTIVITIES: TimeActivitySelection[] = [
  work,
  createActivitySelection('work', JOB),
  createActivitySelection('callout', JOB),
  {
    kind: 'travel',
    allocationKind: 'unallocated',
    jobId: null,
    travelRoute: 'site_to_company',
    travelRole: 'passenger',
  },
  { kind: 'standby', allocationKind: 'none', standbyContext: 'remote' },
  { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'training' },
];

const minuteOf = (instant: number) => Math.floor(instant / MINUTE_MS) * MINUTE_MS;

/**
 * Approved time as it is stored, one interval per day, and the interval of one day to split: the
 * first with a minute inside, or the last when `later` is drawn. A shift under 24 hours can touch
 * three days, because the day of the spring clock change has 23 hours.
 */
function approvedDay(start: number, end: number, activity: TimeActivitySelection, later: boolean) {
  const recorded = splitCorrectionFactsAtMidnight(approvedFacts(start, end, activity));
  const days = recorded.flatMap((opening, index) => {
    const closing = recorded[index + 1];
    if (opening.entryType !== 'clock_in' || !closing) return [];
    const [from, to] = [Date.parse(opening.timestamp), Date.parse(closing.timestamp)];
    return minuteOf(to) - minuteOf(from) >= 2 * MINUTE_MS ? [{ opening, from, to }] : [];
  });
  const day = days.at(later ? -1 : 0);
  if (!day) throw new Error('five minutes over at most three days leave a minute inside one of them');
  return { recorded, ...day };
}

/**
 * Recorded time with seconds and a split of it that may move any of its times. Live time is split
 * whole, over midnight too; approved time is split within one day's interval.
 */
const splitArbitrary = fc
  .record({
    kind: fc.constantFrom('canonical_segment' as const, 'correction_application' as const),
    activity: fc.constantFrom(...ACTIVITIES),
    startMinute: correctionStartArbitrary,
    seconds: fc.tuple(fc.integer({ min: 0, max: 59 }), fc.integer({ min: 0, max: 59 })),
    minutes: fc.integer({ min: 5, max: DAY_MINUTES - 1 }),
    later: fc.boolean(),
    // The first minute inside is drawn often: after a start with seconds it leaves too short a piece.
    splitDraw: fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 4, arbitrary: fc.nat() }),
    // Most drawings keep a time, so accepted splits are common.
    moved: fc.record({
      start: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, fc.integer({ min: -90, max: 90 })),
      gap: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, fc.integer({ min: 0, max: 90 })),
      end: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, fc.integer({ min: -90, max: 90 })),
    }),
  })
  .map(({ kind, activity, startMinute, seconds, minutes, later, splitDraw, moved }) => {
    const start = startMinute + seconds[0] * 1000;
    const end = startMinute + minutes * MINUTE_MS + seconds[1] * 1000;
    const source =
      kind === 'canonical_segment'
        ? { recorded: liveFacts(start, end, activity), opening: undefined, from: start, to: end }
        : approvedDay(start, end, activity, later);
    const [fromMinute, toMinute] = [minuteOf(source.from), minuteOf(source.to)];
    const minutesInside = (toMinute - fromMinute) / MINUTE_MS - 1;
    const splitAt = fromMinute + (1 + (splitDraw % minutesInside)) * MINUTE_MS;
    return {
      kind,
      activity,
      recorded: source.recorded,
      named: source.opening,
      recordedMinutes: (end - start) / MINUTE_MS,
      proposal: {
        start: fromMinute + moved.start * MINUTE_MS,
        firstEnd: splitAt,
        secondStart: splitAt + moved.gap * MINUTE_MS,
        end: toMinute + moved.end * MINUTE_MS,
      },
      isAccepted:
        moved.start === 0 && moved.gap === 0 && moved.end === 0 && splitAt - source.from >= MINUTE_MS,
    };
  });

test('an accepted split keeps the minutes of the week and of the Zeitkonto, and any other is refused', async () => {
  await fc.assert(
    fc.asyncProperty(
      splitArbitrary,
      async ({ kind, activity, recorded, named, recordedMinutes, proposal, isAccepted }) => {
        setSystemTime(new Date(proposal.end + 2 * 24 * 60 * MINUTE_MS));
        const facts = await split(kind, recorded, proposal, activity, named);
        expect(Array.isArray(facts)).toBe(isAccepted);
        if (!Array.isArray(facts)) return;
        for (const minutes of Object.values(readerMinutes(facts))) {
          expect(minutes.work).toBeCloseTo(recordedMinutes, 6);
          expect(minutes.rest).toBe(0);
        }
        expect(timelineRefusal(facts)).toBeNull();
        // Both pieces stay the recorded activity, with a drive's route and role.
        for (const fact of facts) expect(fact.activity).toEqual(activity);
        expect(new Set(facts.map((fact) => fact.factId)).size).toBe(facts.length);
      },
    ),
  );
});
