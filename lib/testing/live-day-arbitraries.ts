import fc from 'fast-check';
import type { DailyTarget } from '@/lib/personnel/targets';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import type { clockTotalsState } from '@/lib/time-tracking/canonical-clock-state';
import {
  createActivitySelection,
  projectTimeSegmentsToLegacyTransitions,
  type TimeSegmentFact,
} from '@/lib/time-tracking/segments';
import {
  buildBreakPolicyHistoryEntry,
  currentBreakPolicy,
  type BreakPolicy,
} from '@/lib/time-tracking/settings';
import type { StandbyRuleVersion } from '@/lib/time-tracking/standby-rule';
import type { TimeActivitySelection, TimeStandbyContext } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import type { TimeEntry, WeeklyTimeDataPoint } from '@/lib/time-tracking/types';
import { buildWeeklyTimeData } from '@/lib/time-tracking/weekly';
import { automaticBreakRuleArbitrary } from './break-rule-arbitraries';

/**
 * Today as the live views see it, for tests of today's split against the week: one attendance
 * session of work, standby and tracked breaks on one Berlin day, whose last segment may still run,
 * with what it holds counted while it is built. The counts never read the modules under test.
 */

const MINUTE_MS = 60_000;

/** Monday, 7 September 2026, in Berlin (CEST): the day every live day lies in. */
export const LIVE_DAY_START = new Date('2026-09-06T22:00:00.000Z');
export const LIVE_DAY_END = new Date('2026-09-07T21:59:59.999Z');
/** 06:00 Berlin; the latest day starts half an hour later and ends by 21:30 Berlin. */
const EARLIEST_START_MS = Date.parse('2026-09-07T04:00:00.000Z');

type LiveDayKind = 'work' | 'standby' | 'break';

export type LiveDay = {
  /** The day's segments in order; the last one runs (`endedAt` null) when `running` is set. */
  segments: TimeSegmentFact[];
  /** The kind of the segment that still runs at `nowMs`, or null when the day has ended. */
  running: LiveDayKind | null;
  /** When the last segment ended, or `nowMs` while it runs. */
  endMs: number;
  nowMs: number;
  /** Everything clocked up to `nowMs`: work, standby and tracked break. */
  presenceMinutes: number;
  standbyMinutes: number;
  trackedBreakMinutes: number;
};

type LiveDayPart = { kind: LiveDayKind; minutes: number };

function segmentOf(
  id: string,
  activity: TimeActivitySelection,
  startMs: number,
  endMs: number | null,
): TimeSegmentFact {
  return {
    id,
    sessionId: 'session',
    organizationId: 'org',
    employeeRecordId: 'record',
    startedAt: new Date(startMs).toISOString(),
    endedAt: endMs === null ? null : new Date(endMs).toISOString(),
    ...activity,
  };
}

/** Builds the day from its parts in order; a break never opens the day nor follows a break. */
function liveDayOf(
  startMs: number,
  parts: readonly LiveDayPart[],
  running: boolean,
  idleMinutes: number,
): LiveDay {
  const segments: TimeSegmentFact[] = [];
  const counted = { presenceMinutes: 0, standbyMinutes: 0, trackedBreakMinutes: 0 };
  let atMs = startMs;
  let previous: LiveDayKind | null = null;
  for (const [index, part] of parts.entries()) {
    const kind: LiveDayKind =
      part.kind === 'break' && (previous === null || previous === 'break') ? 'work' : part.kind;
    const endMs = atMs + part.minutes * MINUTE_MS;
    const runs = running && index === parts.length - 1;
    segments.push(segmentOf(`segment-${index}`, createActivitySelection(kind), atMs, runs ? null : endMs));
    counted.presenceMinutes += part.minutes;
    if (kind === 'standby') counted.standbyMinutes += part.minutes;
    if (kind === 'break') counted.trackedBreakMinutes += part.minutes;
    atMs = endMs;
    previous = kind;
  }
  return {
    segments,
    running: running ? previous : null,
    endMs: atMs,
    nowMs: running ? atMs : atMs + idleMinutes * MINUTE_MS,
    ...counted,
  };
}

const partArbitrary: fc.Arbitrary<LiveDayPart> = fc.record({
  kind: fc.constantFrom<LiveDayKind>('work', 'standby', 'break'),
  minutes: fc.integer({ min: 1, max: 180 }),
});

/** One to five segments, often past eight hours, the last still running or ended up to an hour ago. */
export const liveDayArbitrary: fc.Arbitrary<LiveDay> = fc
  .tuple(
    fc.integer({ min: 0, max: 30 }),
    fc.array(partArbitrary, { minLength: 1, maxLength: 5 }),
    fc.boolean(),
    fc.integer({ min: 0, max: 60 }),
  )
  .map(([startOffset, parts, running, idleMinutes]) =>
    liveDayOf(EARLIEST_START_MS + startOffset * MINUTE_MS, parts, running, idleMinutes),
  );

/** The day as the week reads it once it ends at `nowMs`: the running segment closed then. */
function endedAtNow(day: LiveDay): TimeSegmentFact[] {
  const now = new Date(day.nowMs).toISOString();
  return day.segments.map((segment) => (segment.endedAt === null ? { ...segment, endedAt: now } : segment));
}

/** Standby minutes that still end before Berlin midnight after any live day. */
export const standbyAfterArbitrary = fc.integer({ min: 1, max: 140 });

/** The same day with one more standby segment right after it, still running or just ended, at its place. */
export function withStandbyAfter(
  day: LiveDay,
  minutes: number,
  running: boolean,
  standbyContext: TimeStandbyContext = 'unspecified',
): LiveDay {
  const endMs = day.endMs + minutes * MINUTE_MS;
  return {
    segments: [
      ...endedAtNow({ ...day, nowMs: day.endMs }),
      segmentOf(
        'standby-after',
        { kind: 'standby', allocationKind: 'none', standbyContext },
        day.endMs,
        running ? null : endMs,
      ),
    ],
    running: running ? 'standby' : null,
    endMs,
    nowMs: endMs,
    presenceMinutes: day.presenceMinutes + minutes,
    standbyMinutes: day.standbyMinutes + minutes,
    trackedBreakMinutes: day.trackedBreakMinutes,
  };
}

/** A standby rule that counts standby without a call-out on every day of the fixtures. */
export const STANDBY_COUNTS: StandbyRuleVersion[] = [
  {
    effectiveFrom: '1970-01-01',
    countsAsWorkingTime: true,
    recordedAt: '1970-01-01T00:00:00.000Z',
    carriedOver: false,
  },
];

/**
 * Any break rule: automatic in up to two steps, or manual. Its history is empty, so today's rule
 * holds. Standby without a call-out counts or does not, as an organization's standby rule says.
 */
export const liveDayPolicyArbitrary: fc.Arbitrary<BreakPolicy> = fc
  .tuple(automaticBreakRuleArbitrary, fc.boolean(), fc.boolean())
  .map(([rule, manual, standbyCounts]) => ({
    ...rule,
    breakMode: manual ? 'manual' : 'automatic',
    breakPolicyHistory: [],
    standbyRules: standbyCounts ? STANDBY_COUNTS : [],
  }));

/**
 * A live day whose rule an admin changed between its first minute and `nowMs`: during the day,
 * or after its last entry while nobody runs. The earlier version holds from the first recorded one.
 */
export const liveDayWithRuleChangeArbitrary: fc.Arbitrary<{ day: LiveDay; policy: BreakPolicy }> =
  liveDayArbitrary.chain((day) =>
    fc
      .tuple(
        liveDayPolicyArbitrary,
        liveDayPolicyArbitrary,
        fc.integer({ min: Date.parse(day.segments[0]?.startedAt ?? ''), max: day.nowMs }),
      )
      .map(([earlier, later, changeMs]) => ({
        day,
        policy: {
          ...currentBreakPolicy(later),
          standbyRules: later.standbyRules,
          breakPolicyHistory: [
            buildBreakPolicyHistoryEntry(earlier, new Date(0).toISOString()),
            buildBreakPolicyHistoryEntry(later, new Date(changeMs).toISOString()),
          ],
        },
      })),
  );

/** A known target of up to ten hours, or an unknown one. */
export const liveDayTargetArbitrary: fc.Arbitrary<number | undefined> = fc.option(
  fc.integer({ min: 0, max: 600 }),
  { nil: undefined },
);

/** The live day's target row, as the week reads it. */
export function liveDayTarget(targetMinutes: number): DailyTarget {
  return {
    date: '2026-09-07',
    weekday: 0,
    targetMinutes,
    baseTargetMinutes: targetMinutes,
    source: 'schedule',
    outsideEmployment: null,
    isHoliday: false,
    holidayName: null,
    isClosureDay: false,
    closureLabel: null,
    absence: null,
  };
}

/**
 * The week's split of the live day once it has ended at `nowMs`, with the approved corrections
 * applied (`correct`); an unknown target leaves the week without one.
 */
export function weekDayOf(
  day: LiveDay,
  policy: BreakPolicy,
  target: number | undefined,
  correct: (entries: TimeEntry[]) => TimeEntry[] = (entries) => entries,
): WeeklyTimeDataPoint | undefined {
  const [weekDay] = buildWeeklyTimeData(
    correct(liveDayEntriesOf(endedAtNow(day))),
    LIVE_DAY_START,
    policy,
    target === undefined ? undefined : [liveDayTarget(target)],
  );
  return weekDay;
}

/** The day's segments as the week and the member status read them: projected clock entries carrying their activity. */
export function liveDayEntriesOf(segments: TimeSegmentFact[], now: Date = new Date()): TimeEntry[] {
  const kindOf = new Map(segments.map((fact) => [fact.id, fact.kind]));
  const standbyContextById = new Map(
    segments.flatMap((fact) => (fact.kind === 'standby' ? [[fact.id, fact.standbyContext] as const] : [])),
  );
  return projectTimeSegmentsToLegacyTransitions(segments, LIVE_DAY_START, LIVE_DAY_END, now).map(
    (point, index) => ({
      id: `${point.segmentId}:${index}`,
      userId: 'user',
      organizationId: 'org',
      entryType: point.entryType,
      timestamp: point.timestamp,
      isManual: false,
      jobId: null,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: point.timestamp,
      updatedAt: point.timestamp,
      activityKind: kindOf.get(point.segmentId),
      standbyContext: standbyContextById.get(point.segmentId),
      canonicalSegmentId: point.segmentId,
      sourceKind: 'canonical_segment',
    }),
  );
}

/**
 * An approved correction that reclassifies one closed segment of the day, work as standby or
 * standby as work, at the same times: it replaces the segment's entries with facts of the other
 * activity, as the week and the clock read them.
 */
export function reclassification(
  segments: TimeSegmentFact[],
  segmentId: string,
  now: Date,
): TimeCorrectionApplicationProjection {
  const replaced = liveDayEntriesOf(segments, now).filter((entry) => entry.canonicalSegmentId === segmentId);
  return {
    applicationId: `reclassify-${segmentId}`,
    requestId: `request-${segmentId}`,
    appliedAt: now.toISOString(),
    appliedBy: 'office',
    sourceFingerprint: segmentId,
    snapshot: {
      schemaVersion: 1,
      facts: replaced.map((entry, index) => ({
        factId: `fact-${index}`,
        employeeRecordId: 'record',
        userId: entry.userId,
        entryType: entry.entryType,
        timestamp: entry.timestamp,
        jobId: null,
        activityKind: entry.activityKind === 'standby' ? 'work' : 'standby',
        isManual: false,
      })),
    },
    sources: [{ kind: 'canonical_segment', id: segmentId, version: segmentId }],
  };
}

/** A live day with one closed work or standby segment to reclassify. */
export const liveDayWithReclassifiableSegmentArbitrary: fc.Arbitrary<{ day: LiveDay; segmentId: string }> =
  liveDayArbitrary
    .map((day) => ({
      day,
      candidates: day.segments.filter((fact) => fact.endedAt !== null && fact.kind !== 'break'),
    }))
    .filter(({ candidates }) => candidates.length > 0)
    .chain(({ day, candidates }) =>
      fc.constantFrom(...candidates).map((fact) => ({ day, segmentId: fact.id })),
    );

/**
 * Today's clock state as the server builds it: `totals` are `clockTotalsState` of the day's
 * segments (a server-only module the caller loads), and the last segment may still run.
 */
export function liveClockStateOf(
  segments: readonly TimeSegmentFact[],
  totals: ReturnType<typeof clockTotalsState>,
  fetchedAtMs: number,
): LiveClockState {
  const running = segments.find((fact) => fact.endedAt === null) ?? null;
  const onBreak = running?.kind === 'break';
  return {
    ...totals,
    organizationId: 'org',
    status: running === null ? 'clocked_out' : onBreak ? 'on_break' : 'working',
    isClockedIn: running !== null,
    isOnBreak: onBreak,
    clockInTime: segments[0]?.startedAt ?? null,
    statusStartedAt: running?.startedAt ?? null,
    breakStartTime: onBreak ? running.startedAt : null,
    activeJobId: null,
    activeJobInfo: null,
    captureModel: 'canonical',
    sessionId: 'session',
    sessionVersion: 1,
    currentSegmentId: running?.id ?? null,
    // A running standby keeps its place, as the server's state does: on site it always counts.
    currentActivity: running
      ? running.kind === 'standby'
        ? { kind: 'standby', allocationKind: 'none', standbyContext: running.standbyContext }
        : createActivitySelection(running.kind)
      : null,
    resumeActivity: null,
    resumeJobInfo: null,
    recoveryMeasuredFrom: running ? (segments[0]?.startedAt ?? null) : null,
    recoveryReason: null,
    legacyOpen: false,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
  };
}
