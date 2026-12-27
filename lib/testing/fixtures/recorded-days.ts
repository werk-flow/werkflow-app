import { correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import {
  endShiftBeforeLastPart,
  mergeApplicationCorrection,
  mergeCorrectionProposal,
  mergeLiveEdit,
  splitSource,
} from '@/lib/time-corrections/merge-proposal';
import {
  applyApprovedTimeCorrections,
  applyCorrectionFacts,
  openFactOf,
  recordedAfterOpenFact,
  replacedSegmentIds,
} from '@/lib/time-corrections/projection';
import { correctionSource } from '@/lib/time-corrections/entry-source';
import { breakThatEnds } from '@/lib/time-corrections/shift-end';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import {
  correctionTimelineWindow,
  exceedsLongestOpenTime,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from '@/lib/time-corrections/timeline-validation';
import type {
  TimeCorrectionApplicationProjection,
  TimeCorrectionFact,
  TimeCorrectionKind,
  TimeCorrectionSnapshot,
} from '@/lib/time-corrections/types';
import { projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { createActivitySelection, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';

/**
 * One person's recorded time, live-captured or from before live capture, with its approved
 * corrections, and a correction of it built and checked by the rules of `submitTimeCorrection`.
 */

const ORGANIZATION = 'org';

/** One activity of a shift and the instant it runs until; null while it runs. */
export type Piece = { kind: 'work' | 'break'; until: number | null; jobId?: string };

export type RecordedTime = {
  entries: TimeEntry[];
  segments: TimeSegmentFact[];
  applications: TimeCorrectionApplicationProjection[];
  /** The instant it is read and corrected at, which counts for time that still runs. */
  now: number;
};

const segmentsOf = (id: string, start: number, pieces: readonly Piece[]): TimeSegmentFact[] => {
  let from = start;
  return pieces.map(({ kind, until, jobId }, index) => {
    const segment: TimeSegmentFact = {
      ...createActivitySelection(kind, jobId),
      id: `${id}-${index}`,
      sessionId: id,
      organizationId: ORGANIZATION,
      employeeRecordId: 'person-record',
      startedAt: new Date(from).toISOString(),
      endedAt: until === null ? null : new Date(until).toISOString(),
    };
    from = until ?? from;
    return segment;
  });
};

/** The entries the clock projects from one session, read at `now`. */
function entriesOf(segments: readonly TimeSegmentFact[], now: number): TimeEntry[] {
  const row = { created_at: '2025-01-01T00:00:00+00:00', updated_at: '2025-01-01T00:00:00+00:00' };
  return projectedTransitionEntries(
    segments.map((segment) => ({ row, segment })),
    new Map([['person-record', 'person']]),
    { from: new Date(0), to: new Date(now), now: new Date(now) },
  );
}

/** A live-captured shift from `start`; one that still runs has run until `now`. */
export function liveShift(id: string, start: number, pieces: readonly Piece[], now?: number): RecordedTime {
  const segments = segmentsOf(id, start, pieces);
  const readAt = now ?? pieces.at(-1)?.until ?? start;
  return { segments, entries: entriesOf(segments, readAt), applications: [], now: readAt };
}

/** The same shift as entries from before live capture, each a source of its own: `<id>/0`, `<id>/1` and on. */
export function olderShift(id: string, start: number, pieces: readonly Piece[]): RecordedTime {
  const { entries: recorded, now } = liveShift(id, start, pieces);
  const entries = recorded.map(({ entryType, timestamp }, index) =>
    recordedEntry(`${id}/${index}`, entryType, Date.parse(timestamp)),
  );
  return { segments: [], entries, applications: [], now };
}

export const together = (...times: readonly RecordedTime[]): RecordedTime => ({
  entries: times.flatMap(({ entries }) => entries),
  segments: times.flatMap(({ segments }) => segments),
  applications: times.flatMap(({ applications }) => applications),
  now: Math.max(0, ...times.map(({ now }) => now)),
});

type Correction = {
  kind: TimeCorrectionKind;
  /** A live activity's id, an older entry's id, an applied fact by its place (`appliedFact`), or none. */
  source: string | null;
  proposed?: TimeCorrectionFact[];
  /** The recorded time of the opened live entry, as the dialog names it. */
  originalTimestamp?: string;
};

export type Candidate = { before: TimeCorrectionFact[]; application: TimeCorrectionApplicationProjection };

const snapshot = (facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({ schemaVersion: 1, facts });

/** Names one fact of an approved correction by its place in it. */
export const appliedFact = (applicationId: string, index: number | ''): string => `${applicationId}#${index}`;

function segmentFacts(time: RecordedTime, id: string): TimeCorrectionFact[] {
  const segment = time.segments.find((candidate) => candidate.id === id);
  const session = time.segments.filter(({ sessionId }) => sessionId === segment?.sessionId);
  return segment ? createSegmentCorrectionSnapshot(segment, session, 'person', new Date(time.now)).facts : [];
}

/** The facts of an approved correction and what the clock recorded after it, as the submission reads them. */
export function appliedFacts(
  time: RecordedTime,
  application: TimeCorrectionApplicationProjection,
): TimeCorrectionFact[] {
  const { facts } = application.snapshot;
  const open = openFactOf(facts);
  if (!open) return facts;
  const applicationById = new Map(time.applications.map((applied) => [applied.applicationId, applied]));
  const recorded = replacedSegmentIds(application, applicationById).flatMap((id) =>
    segmentFacts(time, id).flatMap((fact) => recordedAfterOpenFact(open, id, fact) ?? []),
  );
  return [...facts, ...recorded];
}

/** The facts a correction starts from and the source it names. */
function sourceOf(time: RecordedTime, id: string | null) {
  if (id === null) return { facts: [], sources: [] };
  if (time.segments.some((candidate) => candidate.id === id)) {
    return {
      facts: segmentFacts(time, id),
      sources: [{ kind: 'canonical_segment' as const, id, version: 'version' }],
    };
  }
  const entry = time.entries.find((candidate) => candidate.id === id);
  if (entry) {
    return {
      facts: [correctionFact(id, entry.entryType, Date.parse(entry.timestamp))],
      sources: [{ kind: 'legacy_entry' as const, id, version: 'version' }],
    };
  }
  // A second correction keeps the ids of the first, so a fact's id alone does not tell its correction.
  const applied = time.applications.find(({ applicationId }) =>
    id.startsWith(appliedFact(applicationId, '')),
  );
  const facts = applied ? appliedFacts(time, applied) : [];
  const factId = facts.find(
    (_, index) => applied && appliedFact(applied.applicationId, index) === id,
  )?.factId;
  if (!applied || factId === undefined) throw new Error(`no recorded time ${id}`);
  return {
    facts,
    sources: [{ kind: 'correction_application' as const, id: applied.applicationId, version: 'version' }],
    factId,
  };
}

/** The parts of a live shift up to the named one, as the submission reads them for a deletion. */
function liveParts(time: RecordedTime, id: string | null) {
  const named = time.segments.find((segment) => segment.id === id);
  const session = time.segments.filter(({ sessionId }) => sessionId === named?.sessionId);
  return session.slice(0, session.findIndex((segment) => segment.id === id) + 1).map((segment) => ({
    source: { kind: 'canonical_segment' as const, id: segment.id, version: 'version' },
    facts: segmentFacts(time, segment.id),
  }));
}

/** The facts a correction leaves, merged as the submission does; null when it refuses the shape. */
function mergedSnapshot(
  { kind, originalTimestamp }: Pick<Correction, 'kind' | 'originalTimestamp'>,
  before: TimeCorrectionSnapshot,
  proposed: TimeCorrectionSnapshot,
  factId: string | undefined,
  newFactIdPrefix: string,
  end: string | null,
): TimeCorrectionSnapshot | null {
  if (factId === undefined && kind !== 'split' && kind !== 'edit')
    return mergeCorrectionProposal(kind, before, proposed);
  const change =
    factId === undefined
      ? kind === 'edit'
        ? mergeLiveEdit(before, proposed, originalTimestamp)
        : splitSource(before, proposed, end, newFactIdPrefix)
      : mergeApplicationCorrection({ kind, before, proposed, factId, newFactIdPrefix, end });
  return change.success ? change.snapshot : null;
}

/** Where a break beside a source ends its last activity, as the submission reads it (`readEndAtBreak`). */
function endAtBreak(time: RecordedTime, sourceId: string | undefined): string | null {
  const all = storedEntries(clockedOut(time)).filter(({ status }) => status === 'approved');
  const last = all.findLast((entry) => correctionSource(entry)?.id === sourceId);
  const entries = all.filter(({ userId }) => userId === last?.userId);
  return (last && breakThatEnds(entries, last)?.timestamp) ?? null;
}

let candidates = 0;

const nextId = () => `candidate-${(candidates += 1)}`;

/** The facts as a filed request stores them; null when the submission refuses their times. */
function requestOf(
  applicationId: string,
  { facts: before, sources }: Pick<ReturnType<typeof sourceOf>, 'facts' | 'sources'>,
  { facts }: TimeCorrectionSnapshot,
): Candidate | null {
  const inOrder = facts.every(
    (fact, index) => Date.parse(fact.timestamp) >= Date.parse(facts[index - 1]?.timestamp ?? fact.timestamp),
  );
  if (!inOrder || exceedsLongestOpenTime(facts)) return null;
  return {
    before,
    application: {
      applicationId,
      requestId: applicationId,
      appliedAt: '2025-12-31T00:00:00.000Z',
      appliedBy: 'office',
      sourceFingerprint: 'version',
      sources,
      before: snapshot(before),
      // The ids stay as the submission stores them: the check knows the added midnights by theirs.
      snapshot: snapshot(splitCorrectionFactsAtMidnight(facts)),
    },
  };
}

/** The candidate a correction files; null when the submission refuses it before the timeline check. */
export function candidateFor(time: RecordedTime, correction: Correction): Candidate | null {
  const source = sourceOf(time, correction.source);
  const applicationId = nextId();
  if (correction.kind === 'delete') {
    const shiftEnd = endShiftBeforeLastPart(liveParts(time, correction.source), applicationId);
    if (shiftEnd) {
      const { before, changed, proposed } = shiftEnd;
      const sources = changed.map((part) => part.source);
      return requestOf(applicationId, { facts: before, sources }, snapshot(proposed));
    }
  }
  const merged = mergedSnapshot(
    correction,
    snapshot(source.facts),
    snapshot(correction.proposed ?? []),
    source.factId,
    applicationId,
    endAtBreak(time, source.sources[0]?.id),
  );
  return merged && requestOf(applicationId, source, merged);
}

/**
 * A split request that was filed while the submission still took any start, end and shape: its facts
 * are stored as they were proposed, and an approval checks them without a new merge. A split of an
 * approved correction always had to be two closed pieces, so only `candidateFor` builds it.
 */
export function storedSplit(
  time: RecordedTime,
  source: string,
  proposed: TimeCorrectionFact[],
): Candidate | null {
  const recorded = sourceOf(time, source);
  return recorded.factId === undefined ? requestOf(nextId(), recorded, snapshot(proposed)) : null;
}

/** The timeline check of one or more candidates, as filing and approval run it. */
export function refusalOf(
  time: RecordedTime,
  ...filed: readonly Candidate[]
): ReturnType<typeof validateCorrectionTimeline> {
  const window = correctionTimelineWindow(
    filed.flatMap(({ before, application }) => [...before, ...application.snapshot.facts]),
  );
  if (!window) throw new Error('A candidate has facts.');
  return validateCorrectionTimeline({
    organizationId: ORGANIZATION,
    affectedDays: window.affectedDays,
    // Time that still runs is checked as if it ended now.
    entries: clockedOut(time).entries,
    applications: time.applications,
    candidates: filed.map(({ application }) => application),
    running: new Map(
      time.segments.flatMap(({ id, kind, startedAt, endedAt }) =>
        endedAt === null ? [[id, { userId: 'person', kind, startedAt }] as const] : [],
      ),
    ),
    correctedOpenTime: new Set(
      filed.flatMap(({ before, application }) => (openFactOf(before) ? [application.applicationId] : [])),
    ),
  });
}

/** The recorded time with the candidates approved. */
export const approved = (time: RecordedTime, ...filed: readonly Candidate[]): RecordedTime => ({
  ...time,
  applications: [...time.applications, ...filed.map(({ application }) => application)],
});

/**
 * The entries that count, the approved corrections applied. `tookAwayEnd` names those that took away
 * an end they knew, which no check accepts.
 */
export const effectiveEntries = (time: RecordedTime, tookAwayEnd?: ReadonlySet<string>): TimeEntry[] =>
  applyApprovedTimeCorrections(time.entries, time.applications, ORGANIZATION, tookAwayEnd);

/** The same entries with a corrected break still stored as the break it was, as the timeline check reads them. */
export const storedEntries: typeof effectiveEntries = (time, tookAwayEnd) =>
  applyCorrectionFacts(time.entries, time.applications, ORGANIZATION, tookAwayEnd);

/** The same time once the clock ended what still runs, at the instant it is read. */
export const clockedOut = (time: RecordedTime): RecordedTime => {
  const segments = time.segments.map((segment) => ({
    ...segment,
    endedAt: segment.endedAt ?? new Date(time.now).toISOString(),
  }));
  const older = time.entries.filter(({ sourceKind }) => sourceKind === 'legacy_entry');
  const sessions = [...Map.groupBy(segments, ({ sessionId }) => sessionId).values()];
  return {
    ...time,
    segments,
    entries: [...older, ...sessions.flatMap((session) => entriesOf(session, time.now))],
  };
};

/** A proposed boundary. */
export const boundary = (
  entryType: TimeEntryType,
  instant: number,
  overrides: Partial<TimeCorrectionFact> = {},
): TimeCorrectionFact => correctionFact(`${entryType}@${instant}`, entryType, instant, overrides);
