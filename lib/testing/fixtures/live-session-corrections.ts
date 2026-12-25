import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import {
  endShiftBeforeLastPart,
  mergeApplicationCorrection,
  mergeCorrectionProposal,
} from '@/lib/time-corrections/merge-proposal';
import { correctedEntriesInWindow, openFactOf } from '@/lib/time-corrections/projection';
import { correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import { buildTimelineFacts, newTimelineRow } from '@/lib/time-corrections/timeline';
import {
  correctionTimelineWindow,
  exceedsLongestOpenTime,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from '@/lib/time-corrections/timeline-validation';
import {
  isTimeCorrectionSnapshot,
  type TimeCorrectionApplicationProjection,
  type TimeCorrectionFact,
  type TimeCorrectionSnapshot,
  type TimeCorrectionSource,
} from '@/lib/time-corrections/types';
import { projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { isBreakEndFollowedByClockIn } from '@/lib/time-tracking/transition-pairs';
import type { TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { calculateBreakSessions, calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import type { InMemoryTables } from './in-memory-admin';
import { PERIOD_ORGANIZATION } from './period-preparation-world';

/**
 * One person's live time and its approved corrections, as the clock and `submitTimeCorrection`
 * store them: segments by session, and each correction with its sources. A correction the
 * submission would refuse is refused here by the same rules, so a test holds only time that can exist.
 */

export const LIVE_RECORD = 'record-0';
export const LIVE_USER = 'user-0';

export type LiveTime = {
  segments: readonly TimeSegmentFact[];
  /** Clock entries from before live capture, beside the live sessions. */
  older?: readonly TimeEntry[];
  /** The clock-outs the clock wrote for older open time when live capture took over. */
  handOvers?: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  /** The instant that time which still runs is read, corrected and checked at; the end of `WHOLE_TIME` without it. */
  now?: number;
};

/** One activity of a session: what was done, and until when; null while it runs. */
type LivePiece = { activity: TimeActivitySelection; until: number | null };

/** The segments of one session: the pieces adjoin each other from `start` on. */
export function liveSession(id: string, start: number, pieces: readonly LivePiece[]): TimeSegmentFact[] {
  let from = start;
  return pieces.map(({ activity, until }, index) => {
    const segment: TimeSegmentFact = {
      ...activity,
      id: `${id}-${index}`,
      sessionId: id,
      organizationId: PERIOD_ORGANIZATION,
      employeeRecordId: LIVE_RECORD,
      startedAt: new Date(from).toISOString(),
      endedAt: until === null ? null : new Date(until).toISOString(),
    };
    from = until ?? from;
    return segment;
  });
}

/** Every session lies in it; running time runs until its end. */
const WHOLE_TIME = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-12-01T00:00:00Z') };

/** Older clock entries of the person. */
export const olderTime = (entries: ReadonlyArray<readonly [TimeEntryType, number]>): TimeEntry[] =>
  entries.map(([entryType, instant], index) =>
    recordedEntry(`older-${index}`, entryType, instant, {
      userId: LIVE_USER,
      organizationId: PERIOD_ORGANIZATION,
    }),
  );

/** The entries of the week before any correction: the older ones and those projected from live segments. */
function recordedEntries(time: LiveTime, window: { from: Date; to: Date }): TimeEntry[] {
  const row = { created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00' };
  const live = projectedTransitionEntries(
    time.segments.map((segment) => ({ row, segment })),
    new Map([[LIVE_RECORD, LIVE_USER]]),
    { ...window, now: new Date(time.now ?? window.to) },
  );
  return [...(time.older ?? []), ...(time.handOvers ?? []), ...live];
}

/** The facts a source of a correction stands for, as the submission records them with it. */
function replacedFacts(time: LiveTime, { kind, id }: TimeCorrectionSource): readonly TimeCorrectionFact[] {
  if (kind === 'canonical_segment') return segmentFacts(time, [id]);
  if (kind === 'correction_application')
    return time.applications.find(({ applicationId }) => applicationId === id)?.snapshot.facts ?? [];
  return (time.older ?? [])
    .filter((entry) => entry.id === id)
    .map(({ entryType, timestamp, jobId }) =>
      correctionFact(id, entryType, Date.parse(timestamp), {
        userId: LIVE_USER,
        employeeRecordId: LIVE_RECORD,
        jobId,
      }),
    );
}

/** An approved correction as it is stored, whatever today's submission says to it. */
export function storeCorrection(
  time: LiveTime,
  facts: TimeCorrectionFact[],
  sources: TimeCorrectionSource[] = [],
): LiveTime {
  if (!isTimeCorrectionSnapshot({ schemaVersion: 1, facts })) throw new Error('the readers drop these facts');
  const index = time.applications.length;
  const application: TimeCorrectionApplicationProjection = {
    applicationId: `application${index}`,
    requestId: `request${index}`,
    appliedAt: `2026-12-01T00:00:0${index % 10}.000Z`,
    appliedBy: 'office',
    sourceFingerprint: `fingerprint${index}`,
    snapshot: { schemaVersion: 1, facts },
    sources,
    before: { schemaVersion: 1, facts: sources.flatMap((source) => replacedFacts(time, source)) },
  };
  return { ...time, applications: [...time.applications, application] };
}

const runningActivities = (time: LiveTime) =>
  new Map(
    time.segments.flatMap(({ id, kind, startedAt, endedAt }) =>
      endedAt === null ? [[id, { userId: LIVE_USER, kind, startedAt }] as const] : [],
    ),
  );

/** The live time once the clock ended what still runs, at `end`; the corrections stay as approved. */
export function clockOut(time: LiveTime, end: number): LiveTime {
  const endedAt = new Date(end).toISOString();
  const ended: LiveTime = {
    ...time,
    segments: time.segments.map((segment) => ({ ...segment, endedAt: segment.endedAt ?? endedAt })),
  };
  delete ended.now;
  return ended;
}

/** Applies a proposal when the submission's own checks accept it; null when they refuse. */
function approve(
  time: LiveTime,
  before: TimeCorrectionSnapshot,
  merged: TimeCorrectionSnapshot | null,
  sources: TimeCorrectionSource[],
): LiveTime | null {
  if (!merged) return null;
  const inOrder = merged.facts.every(
    (fact, index) =>
      index === 0 || Date.parse(fact.timestamp) >= Date.parse(merged.facts[index - 1]?.timestamp ?? ''),
  );
  if (!inOrder || exceedsLongestOpenTime(merged.facts)) return null;
  const facts = splitCorrectionFactsAtMidnight(merged.facts);
  const window = correctionTimelineWindow([...before.facts, ...facts]);
  if (!window) return null;
  const corrected = storeCorrection(time, facts, sources);
  const refusal = validateCorrectionTimeline({
    organizationId: PERIOD_ORGANIZATION,
    affectedDays: window.affectedDays,
    // With a `now`, as the server checks it: time that still runs as if it ended now, and it must run on.
    entries: recordedEntries(time.now === undefined ? time : clockOut(time, time.now), WHOLE_TIME),
    applications: time.applications,
    candidates: corrected.applications.slice(-1),
    ...(time.now === undefined ? {} : { running: runningActivities(time) }),
    correctedOpenTime: new Set(
      openFactOf(before.facts)
        ? corrected.applications.slice(-1).map(({ applicationId }) => applicationId)
        : [],
    ),
  });
  return refusal ? null : corrected;
}

/** The proposal of an edit: one new time for the boundary of its type. */
const patchOf = (named: TimeCorrectionFact, to: number): TimeCorrectionSnapshot => ({
  schemaVersion: 1,
  facts: [{ ...named, factId: 'patch', timestamp: new Date(to).toISOString(), isManual: true }],
});

/** The facts a correction of live segments starts from: each segment owns its own boundaries. */
function segmentFacts(time: LiveTime, segmentIds: readonly string[]): TimeCorrectionFact[] {
  return segmentIds.flatMap((id) => {
    const segment = time.segments.find((candidate) => candidate.id === id);
    if (!segment) throw new Error(`no live segment ${id}`);
    const session = time.segments.filter(({ sessionId }) => sessionId === segment.sessionId);
    const readAt = time.now === undefined ? undefined : new Date(time.now);
    return createSegmentCorrectionSnapshot(segment, session, LIVE_USER, readAt).facts;
  });
}

/** „Zeit ändern“ on one boundary of a live segment. */
export function editSegment(
  time: LiveTime,
  segmentId: string,
  entryType: TimeEntryType,
  to: number,
): LiveTime | null {
  const before: TimeCorrectionSnapshot = { schemaVersion: 1, facts: segmentFacts(time, [segmentId]) };
  const named = before.facts.find((fact) => fact.entryType === entryType);
  if (!named) return null;
  const merged = mergeCorrectionProposal('edit', before, patchOf(named, to));
  return approve(time, before, merged, segmentSource(segmentId));
}

/** „Zeit ändern“ as an edit of `corrected`. */
export const segmentEdit = (id: string, entryType: TimeEntryType, to: number) => (time: LiveTime) =>
  editSegment(time, id, entryType, to);

/** The corrected live time; an edit that the submission refuses is a mistake of the case. */
export function corrected(time: LiveTime, ...edits: Array<(time: LiveTime) => LiveTime | null>): LiveTime {
  return edits.reduce((current, edit, index) => {
    const next = edit(current);
    if (!next) throw new Error(`edit ${index} of the case is refused`);
    return next;
  }, time);
}

const segmentSource = (id: string): TimeCorrectionSource[] => [
  { kind: 'canonical_segment', id, version: 'v1' },
];

/** „Zeit entfernen“ as a step of `corrected`. */
export const segmentDeletion = (id: string) => (time: LiveTime) => deleteSegment(time, id);

/** The stored deletion of a live segment: its boundaries go, also an end the time before it relied on. */
export const storeDeletion = (time: LiveTime, segmentId: string): LiveTime =>
  storeCorrection(time, [], segmentSource(segmentId));

/** Deletes a live segment, when the submission accepts it; the last part of a shift ends that shift. */
export function deleteSegment(time: LiveTime, segmentId: string): LiveTime | null {
  const sessionId = time.segments.find(({ id }) => id === segmentId)?.sessionId;
  const session = time.segments.filter((segment) => segment.sessionId === sessionId);
  const upToDeleted = session.slice(0, session.findIndex(({ id }) => id === segmentId) + 1);
  const shiftEnd = endShiftBeforeLastPart(
    upToDeleted.map(({ id }) => ({ id, facts: segmentFacts(time, [id]) })),
    `deletion${time.applications.length}`,
  );
  const changed = shiftEnd?.changed.map(({ id }) => id) ?? [segmentId];
  // The database applies one correction to a source.
  if (time.applications.some(({ sources }) => sources.some(({ id }) => changed.includes(id)))) return null;
  return approve(
    time,
    { schemaVersion: 1, facts: shiftEnd?.before ?? segmentFacts(time, [segmentId]) },
    { schemaVersion: 1, facts: shiftEnd?.proposed ?? [] },
    changed.flatMap(segmentSource),
  );
}

/** „Tätigkeit ändern“ of a live segment to a break, when the submission accepts it. */
export function reclassifyAsBreak(time: LiveTime, segmentId: string): LiveTime | null {
  const before: TimeCorrectionSnapshot = { schemaVersion: 1, facts: segmentFacts(time, [segmentId]) };
  const proposed: TimeCorrectionSnapshot = {
    schemaVersion: 1,
    facts: before.facts.map((fact) => ({ ...fact, activityKind: 'break' })),
  };
  return approve(
    time,
    before,
    mergeCorrectionProposal('reclassify', before, proposed),
    segmentSource(segmentId),
  );
}

/** „Auftrag ändern“ of a live segment, when the submission accepts it. */
export function reallocate(time: LiveTime, segmentId: string, jobId: string): LiveTime | null {
  const before: TimeCorrectionSnapshot = { schemaVersion: 1, facts: segmentFacts(time, [segmentId]) };
  const proposed: TimeCorrectionSnapshot = {
    schemaVersion: 1,
    facts: before.facts.map((fact) => ({ ...fact, jobId })),
  };
  return approve(
    time,
    before,
    mergeCorrectionProposal('reallocate', before, proposed),
    segmentSource(segmentId),
  );
}

/** „Zeit ändern“ on one boundary of the latest approved correction. */
export function editLatestCorrection(time: LiveTime, factIndex: number, to: number): LiveTime | null {
  const latest = time.applications.at(-1);
  const named = latest?.snapshot.facts[factIndex];
  if (!latest || !named) return null;
  const merged = mergeApplicationCorrection({
    kind: 'edit',
    before: latest.snapshot,
    proposed: patchOf(named, to),
    factId: named.factId,
    newFactIdPrefix: 'again',
  });
  return approve(time, latest.snapshot, merged.success ? merged.snapshot : null, [
    { kind: 'correction_application', id: latest.applicationId, version: latest.sourceFingerprint },
  ]);
}

/** „Zeit nachtragen“ of activities that adjoin each other, when the submission accepts them. */
export function addTime(time: LiveTime, start: number, pieces: readonly LivePiece[]): LiveTime | null {
  let from = start;
  const segments = pieces.map(({ activity, until }, index) => {
    const row = newTimelineRow(String(index), {
      kind: activity.kind,
      jobId: 'jobId' in activity ? activity.jobId : null,
      ...('travelRoute' in activity
        ? { travelRoute: activity.travelRoute, travelRole: activity.travelRole }
        : {}),
      ...('standbyContext' in activity ? { standbyContext: activity.standbyContext } : {}),
      ...('internalType' in activity ? { internalType: activity.internalType } : {}),
    });
    const segment = { row, startedAt: new Date(from), endedAt: new Date(until ?? from) };
    from = until ?? from;
    return segment;
  });
  const facts = buildTimelineFacts(segments, LIVE_RECORD).map((fact) => ({
    ...fact,
    userId: LIVE_USER,
    isManual: true,
  }));
  const nothing: TimeCorrectionSnapshot = { schemaVersion: 1, facts: [] };
  return approve(time, nothing, { schemaVersion: 1, facts }, []);
}

/** Moves an older clock entry, or deletes it without a time, when the submission accepts that. */
export function correctOlder(time: LiveTime, entryId: string, to: number | null): LiveTime | null {
  const source = { kind: 'legacy_entry' as const, id: entryId, version: 'v' };
  const facts = [...replacedFacts(time, source)];
  const moved = facts.flatMap((fact) =>
    to === null ? [] : [{ ...fact, timestamp: new Date(to).toISOString(), isManual: true }],
  );
  return approve(time, { schemaVersion: 1, facts }, { schemaVersion: 1, facts: moved }, [source]);
}

/** An added break inside recorded work, which only a direct submission files; the end names the next job. */
export function addBreak(
  time: LiveTime,
  start: number,
  end: number,
  jobs: { before: string | null; after: string | null },
): LiveTime | null {
  const who = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
  const facts = [
    correctionFact('pause', 'break_start', start, { ...who, jobId: jobs.before }),
    correctionFact('resume', 'break_end', end, { ...who, jobId: jobs.after }),
  ];
  return approve(time, { schemaVersion: 1, facts: [] }, { schemaVersion: 1, facts }, []);
}

type Days = { start: string; endExclusive: string };

export function weekEntries(time: LiveTime, days: Days): TimeEntry[] {
  const fromMs = berlinMidnightMs(days.start);
  const toMs = berlinMidnightMs(days.endExclusive);
  return correctedEntriesInWindow(
    recordedEntries(time, { from: new Date(fromMs), to: new Date(toMs) }),
    time.applications,
    PERIOD_ORGANIZATION,
    { fromMs, toMs: toMs - 1 },
  );
}

/** Whether the week shows a start without its end on the days. */
export function weekMissesEnd(time: LiveTime, days: Days): boolean {
  const entries = weekEntries(time, days);
  return (
    calculateWorkSessions(entries).some(({ clockIn, clockOut }) => clockIn && !clockOut) ||
    calculateBreakSessions(entries).some(({ breakEnd }) => !breakEnd)
  );
}

/**
 * Whether work after a break has no end before the next clock-in. The week shows neither the work nor
 * a gap. A break end that carries the activity "break" starts no work: it runs on as a break.
 */
export function workAfterBreakMissesEnd(time: LiveTime, days: Days): boolean {
  const entries = weekEntries(time, days).filter(({ status }) => status === 'approved');
  return entries.some(
    (entry, index) =>
      entry.activityKind !== 'break' &&
      isBreakEndFollowedByClockIn(entries, index) &&
      entry.timestamp !== entries[index + 1]?.timestamp,
  );
}

/**
 * Break seconds the week counts for a break that lost its end: a clock-in follows its start, and the
 * week lets it run on over that work to the next break end or clock-out.
 */
export function breakOverWorkSeconds(time: LiveTime, days: Days): number {
  const entries = weekEntries(time, days).filter(({ status }) => status === 'approved');
  const lostTheirEnd = new Set(
    entries.flatMap(({ id, entryType }, index) =>
      entryType === 'break_start' && entries[index + 1]?.entryType === 'clock_in' ? [id] : [],
    ),
  );
  return calculateBreakSessions(entries)
    .filter(({ breakStart }) => breakStart && lostTheirEnd.has(breakStart.id))
    .reduce((sum, { durationMinutes }) => sum + Math.round((durationMinutes ?? 0) * 60), 0);
}

/** Work and break seconds of the person on the days, as the week counts them. */
export function weekSeconds(time: LiveTime, days: Days) {
  const entries = weekEntries(time, days);
  const seconds = (sessions: readonly { durationMinutes: number | null }[]) =>
    sessions.reduce((sum, { durationMinutes }) => sum + Math.round((durationMinutes ?? 0) * 60), 0);
  return { work: seconds(calculateWorkSessions(entries)), rest: seconds(calculateBreakSessions(entries)) };
}

/** Work seconds of the person on the days by the job that the week shows; null for time without a job. */
export function weekSecondsByJob(time: LiveTime, days: Days): Map<string | null, number> {
  const seconds = new Map<string | null, number>();
  for (const { jobId, durationMinutes } of calculateWorkSessions(weekEntries(time, days)))
    seconds.set(jobId, (seconds.get(jobId) ?? 0) + Math.round((durationMinutes ?? 0) * 60));
  return seconds;
}

/**
 * Work minutes by job that the week shows as ended: not a piece of a live segment that runs, nor time
 * that only a midnight of such a segment ends.
 */
export function weekEndedMinutesByJob(time: LiveTime, days: Days): Map<string | null, number> {
  const running = new Set(time.segments.flatMap(({ id, endedAt }) => (endedAt === null ? [id] : [])));
  const minutes = new Map<string | null, number>();
  for (const { jobId, clockIn, clockOut, durationMinutes } of calculateWorkSessions(
    weekEntries(time, days),
  )) {
    const cut = clockOut?.entryType === 'clock_out' ? clockOut : null;
    if (!clockIn || !clockOut) continue;
    if ([clockIn, cut].some((edge) => running.has(edge?.canonicalSegmentId ?? ''))) continue;
    minutes.set(jobId, (minutes.get(jobId) ?? 0) + (durationMinutes ?? 0));
  }
  return minutes;
}

/** A timestamp as the database returns it: without a fraction when it has none. */
const databaseTimestamp = (instant: string) => instant.replace('.000Z', '+00:00').replace('Z', '+00:00');

/** The rows of the live time and its corrections. */
export function liveTimeRows(time: LiveTime): InMemoryTables {
  const organization_id = PERIOD_ORGANIZATION;
  return {
    time_entries: [...(time.older ?? []), ...(time.handOvers ?? [])].map((entry) => ({
      id: entry.id,
      organization_id,
      user_id: entry.userId,
      entry_type: entry.entryType,
      // The form of the read's filters: the in-memory admin compares text, and midnight is a boundary.
      timestamp: entry.timestamp,
      operation_id: time.handOvers?.includes(entry) ? `operation-${entry.id}` : null,
      status: entry.status,
      is_manual: false,
      job_id: entry.jobId,
      created_at: '2026-01-01T00:00:00+00:00',
      updated_at: '2026-01-01T00:00:00+00:00',
    })),
    time_segments: time.segments.map((segment) => ({
      id: segment.id,
      organization_id,
      employee_record_id: segment.employeeRecordId,
      session_id: segment.sessionId,
      kind: segment.kind,
      allocation_kind: segment.allocationKind,
      job_id: 'jobId' in segment ? segment.jobId : null,
      internal_type: 'internalType' in segment ? segment.internalType : null,
      travel_route: 'travelRoute' in segment ? segment.travelRoute : null,
      travel_role: 'travelRole' in segment ? segment.travelRole : null,
      standby_context: 'standbyContext' in segment ? segment.standbyContext : null,
      started_at: databaseTimestamp(segment.startedAt),
      ended_at: segment.endedAt === null ? null : databaseTimestamp(segment.endedAt),
      created_at: '2026-01-01T00:00:00+00:00',
      updated_at: '2026-01-01T00:00:00+00:00',
    })),
    time_correction_applications: time.applications.map((application) => ({
      id: application.applicationId,
      request_id: application.requestId,
      revision: 1,
      organization_id,
      applied_at: application.appliedAt,
      applied_by: application.appliedBy,
      source_fingerprint: application.sourceFingerprint,
      applied_snapshot: application.snapshot,
      before_snapshot: application.before,
    })),
    time_correction_request_sources: time.applications.flatMap((application) =>
      application.sources.map((source, ordinal) => ({
        organization_id,
        request_id: application.requestId,
        revision: 1,
        ordinal,
        source_kind: source.kind,
        source_version: source.version,
        time_entry_id: source.kind === 'legacy_entry' ? source.id : null,
        time_segment_id: source.kind === 'canonical_segment' ? source.id : null,
        correction_application_id: source.kind === 'correction_application' ? source.id : null,
      })),
    ),
  };
}
