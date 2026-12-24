import 'server-only';
import { formatBerlinLocalDate, getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, mapInWindows, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { readSessionsWhole } from '@/lib/time-corrections/corrected-sessions';
import { openFactOf } from '@/lib/time-corrections/projection';
import { correctionDayOwner } from '@/lib/time-corrections/timeline-validation';
import {
  correctionFactIdOf,
  type TimeCorrectionApplicationProjection,
  type TimeCorrectionFact,
} from '@/lib/time-corrections/types';
import { CANONICAL_SEGMENT_COLUMNS, type CanonicalSegment, toCanonicalSegment } from './canonical-entries';
import { personDayKey } from './closed-period-dates';
import { splitSegmentAtLocalDayBoundaries } from './segments';
import { type TimeEntry, toTimeEntries } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days up to this far apart share one read, so a job corrected every week needs one a month. */
const SPAN_MS = 31 * DAY_MS;
/** A span of that length holds this many people's time well inside `LIST_ROW_CAP`. */
const PEOPLE_PER_READ = 25;

/** One person's Berlin day, from its midnight to the next. */
type PersonDay = { key: string; userId: string; from: number; to: number };

function personDay(userId: string, instant: Date): PersonDay {
  return {
    key: `${userId}:${formatBerlinLocalDate(instant)}`,
    userId,
    from: getLocalDayStart(instant).getTime(),
    to: getLocalDayEnd(instant).getTime() + 1,
  };
}

/** A day that a correction touches: its entries as the week pairs them. */
type CorrectedDay = {
  entries: TimeEntry[];
  /** The live segments whose time of the day is among `entries`. */
  segmentIds: ReadonlySet<string>;
  /** Those of them that still run: their time on an earlier day ends at a midnight only. */
  runningIds: ReadonlySet<string>;
  /** The earlier days on which corrected time began that live capture carried on into this day. */
  startedOn: ReadonlySet<string>;
};

export type CorrectedJobDays = ReadonlyMap<string, CorrectedDay>;

type CorrectedDaysScope = {
  organizationId: string;
  projectionTime: string;
  /** The approved corrections with the facts that count (`keepEffectiveFacts`). */
  applications: readonly TimeCorrectionApplicationProjection[];
  recordByUser: ReadonlyMap<string, string>;
};

/** The live segments each correction changes, also through the corrections it corrects. */
function correctedSegmentsOf(
  applications: readonly TimeCorrectionApplicationProjection[],
): Map<TimeCorrectionApplicationProjection, string[]> {
  const byId = new Map(applications.map((application) => [application.applicationId, application]));
  const segmentsOf = (application: TimeCorrectionApplicationProjection | undefined): string[] =>
    (application?.sources ?? []).flatMap(({ kind, id }) => {
      if (kind === 'canonical_segment') return [id];
      return kind === 'correction_application' ? segmentsOf(byId.get(id)) : [];
    });
  return new Map(applications.map((application) => [application, segmentsOf(application)]));
}

/**
 * The facts of a correction that belong to time without an end: its last start, and the day pieces
 * before it that only a midnight cut off.
 */
function openFacts(facts: readonly TimeCorrectionFact[]): readonly TimeCorrectionFact[] {
  let from = facts.length - 1;
  if (!facts[from] || facts[from]?.entryType === 'clock_out') return [];
  for (; from >= 2; from -= 2) {
    const [end, start] = [facts[from - 1], facts[from]];
    if (end?.entryType !== 'clock_out' || start?.entryType !== 'clock_in') break;
    const midnight = getLocalDayStart(new Date(start.timestamp)).getTime();
    if (Date.parse(end.timestamp) !== midnight || Date.parse(start.timestamp) !== midnight) break;
  }
  return facts.slice(from);
}

/** The live segment that still runs behind each fact of corrected running time, by correction. */
function runningSegments(
  segmentsByCorrection: ReadonlyMap<TimeCorrectionApplicationProjection, string[]>,
  corrected: ReadonlyMap<string, CanonicalSegment>,
): Map<string, { segmentId: string; factIds: ReadonlySet<string> }> {
  return new Map(
    [...segmentsByCorrection].flatMap(([{ applicationId, snapshot }, segmentIds]) => {
      const segmentId = segmentIds.find((id) => corrected.get(id)?.segment.endedAt === null);
      if (!segmentId) return [];
      return [
        [applicationId, { segmentId, factIds: new Set(openFacts(snapshot.facts).map((f) => f.factId)) }],
      ];
    }),
  );
}

/** The person's days a segment has time on. */
function segmentDays({ segment }: CanonicalSegment, userId: string, now: Date): PersonDay[] {
  const pieces = splitSegmentAtLocalDayBoundaries(segment, new Date(0), now, now);
  return pieces.map(({ startedAt }) => personDay(userId, new Date(startedAt)));
}

/**
 * Whether a correction can reach one of the days, by what is stored with it: a day of a fact, or of
 * a fact it replaced, and the day after one whose time no stored end closes, since it may run on over
 * midnight. So a job whose days no correction reaches needs no read of corrected segments.
 */
function canReach(
  { snapshot, before }: TimeCorrectionApplicationProjection,
  dayKeys: ReadonlySet<string>,
): boolean {
  if (!before) return true;
  const dayOf = (fact: TimeCorrectionFact) => personDay(fact.userId, correctionDayOwner(fact));
  return [snapshot.facts, before.facts].some((stored) => {
    const facts = stored.toSorted((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    return facts.some((fact, index) => {
      const day = dayOf(fact);
      if (dayKeys.has(day.key)) return true;
      const next = facts[index + 1];
      const isClosed = fact.entryType === 'clock_out' || (next && dayOf(next).key === day.key);
      return !isClosed && dayKeys.has(personDay(fact.userId, new Date(day.to)).key);
    });
  });
}

type TouchedDay = { day: PersonDay; segments: Set<CanonicalSegment>; startedOn: Set<string> };

/**
 * Each day a correction touches, with the live segments corrected there: a day of one of its facts,
 * and a day a corrected segment had time on. A correction of time that still ran names its job on
 * the days up to its approval only; the later days of the segment have that job's time too
 * (`recordedAfterOpenFact`), and name the day of the correction's last start in `startedOn`.
 */
function touchedDays(
  scope: CorrectedDaysScope,
  segmentsByCorrection: ReadonlyMap<TimeCorrectionApplicationProjection, string[]>,
  corrected: ReadonlyMap<string, CanonicalSegment>,
  userByRecord: ReadonlyMap<string, string>,
): Map<string, TouchedDay> {
  const days = new Map<string, TouchedDay>();
  const touch = (day: PersonDay, segments: readonly CanonicalSegment[]): TouchedDay => {
    const known = days.get(day.key) ?? { day, segments: new Set(), startedOn: new Set() };
    for (const segment of segments) known.segments.add(segment);
    days.set(day.key, known);
    return known;
  };
  const now = new Date(scope.projectionTime);
  for (const segment of corrected.values()) {
    const userId = userByRecord.get(segment.segment.employeeRecordId);
    if (!userId) continue;
    for (const day of segmentDays(segment, userId, now)) touch(day, [segment]);
  }
  for (const [{ snapshot }, segmentIds] of segmentsByCorrection) {
    const segments = segmentIds.flatMap((id) => corrected.get(id) ?? []);
    for (const fact of snapshot.facts) touch(personDay(fact.userId, correctionDayOwner(fact)), segments);
    const open = openFactOf(snapshot.facts);
    if (!open) continue;
    const start = personDay(open.userId, correctionDayOwner(open));
    for (const segment of segments)
      for (const day of segmentDays(segment, open.userId, now))
        if (day.from > start.from) touch(day, [segment]).startedOn.add(start.key);
  }
  return days;
}

/**
 * The corrections that decide one day, so that a day does not replay all of a job's history: those
 * with a fact on the day or a source among its time, and every later correction of these.
 */
function correctionsByDay(applications: readonly TimeCorrectionApplicationProjection[]) {
  const collect = (keysOf: (application: TimeCorrectionApplicationProjection) => Iterable<string>) => {
    const index = new Map<string, TimeCorrectionApplicationProjection[]>();
    for (const application of applications)
      for (const key of new Set(keysOf(application)))
        index.set(key, [...(index.get(key) ?? []), application]);
    return index;
  };
  const byDay = collect(({ snapshot }) =>
    snapshot.facts.map((fact) => personDay(fact.userId, correctionDayOwner(fact)).key),
  );
  const bySource = collect(({ sources }) => sources.map(({ id }) => id));
  return (dayKey: string, sourceIds: readonly string[]): TimeCorrectionApplicationProjection[] => {
    const found = new Set([
      ...(byDay.get(dayKey) ?? []),
      ...sourceIds.flatMap((id) => bySource.get(id) ?? []),
    ]);
    // A set visits what is added while it is walked.
    for (const { applicationId } of found)
      for (const later of bySource.get(applicationId) ?? []) found.add(later);
    return [...found];
  };
}

/** The days in runs of at most `SPAN_MS`, with the people whose time each run reads. */
function readSpans(days: readonly PersonDay[]): Array<{ from: number; to: number; userIds: Set<string> }> {
  const spans: Array<{ from: number; to: number; userIds: Set<string> }> = [];
  for (const { userId, from, to } of days.toSorted((left, right) => left.from - right.from)) {
    const last = spans.at(-1);
    if (last && to - last.from <= SPAN_MS) {
      last.to = Math.max(last.to, to);
      last.userIds.add(userId);
    } else {
      spans.push({ from, to, userIds: new Set([userId]) });
    }
  }
  return spans;
}

async function readSpanTime(
  admin: AdminClient,
  scope: CorrectedDaysScope,
  span: ReturnType<typeof readSpans>[number],
) {
  const [from, to] = [new Date(span.from).toISOString(), new Date(span.to).toISOString()];
  const records = [...span.userIds].flatMap((userId) => scope.recordByUser.get(userId) ?? []);
  const [segments, entries] = await Promise.all([
    readInBatches(
      records,
      (batch) =>
        readCompleteRows(
          (first, last) =>
            admin
              .from('time_segments')
              .select(CANONICAL_SEGMENT_COLUMNS)
              .eq('organization_id', scope.organizationId)
              .in('employee_record_id', [...batch])
              .lt('started_at', to)
              .or(`ended_at.is.null,ended_at.gt.${from}`)
              .order('started_at')
              .order('id')
              .range(first, last),
          LIST_ROW_CAP,
        ),
      PEOPLE_PER_READ,
    ),
    readInBatches(
      [...span.userIds],
      (batch) =>
        readCompleteRows(
          (first, last) =>
            admin
              .from('time_entries')
              .select('*')
              .eq('organization_id', scope.organizationId)
              .in('user_id', [...batch])
              .gte('timestamp', from)
              .lte('timestamp', to)
              .neq('status', 'rejected')
              .order('timestamp')
              .order('id')
              .range(first, last),
          LIST_ROW_CAP,
        ),
      PEOPLE_PER_READ,
    ),
  ]);
  return {
    segments: segments.data.map(toCanonicalSegment),
    entries: toTimeEntries(entries.data),
    error: segments.error ?? entries.error,
  };
}

/** The live segments with time on each day, by the segment's id: one over midnight has several days. */
function segmentsByDay(
  segments: readonly CanonicalSegment[],
  userByRecord: ReadonlyMap<string, string>,
  now: Date,
): Map<string, Map<string, CanonicalSegment>> {
  const days = new Map<string, Map<string, CanonicalSegment>>();
  for (const segment of segments) {
    const userId = userByRecord.get(segment.segment.employeeRecordId);
    if (!userId) continue;
    for (const { key } of segmentDays(segment, userId, now)) {
      const day = days.get(key) ?? new Map<string, CanonicalSegment>();
      days.set(key, day.set(segment.segment.id, segment));
    }
  }
  return days;
}

/** The segments that the corrections change; null when the read fails. */
async function readCorrectedSegments(
  admin: AdminClient,
  organizationId: string,
  segmentIds: readonly string[],
): Promise<Map<string, CanonicalSegment> | null> {
  const { data, error } = await readInBatches(segmentIds, (batch) =>
    admin
      .from('time_segments')
      .select(CANONICAL_SEGMENT_COLUMNS)
      .eq('organization_id', organizationId)
      .in('id', [...batch]),
  );
  if (error) {
    logError('Error fetching corrected time segments for job:', error);
    return null;
  }
  return new Map(data.map((row) => [row.id, toCanonicalSegment(row)]));
}

/**
 * The days of `dayKeys` that an approved correction touches, and the later days into which their
 * corrected time ran on, each read whole: the sessions, the older entries and the correction facts
 * of the person's day, paired as in the week (`readSessionsWhole`), also the live sessions that no
 * correction names: an added break may lie in one. A correction names the job on the job's own facts only, and a corrected segment stores only
 * its own boundaries, so the neighbours, a break or another job's work, are needed to know where the
 * job's time begins and ends. The entries name every job of the day: a caller returns only its own
 * job's time (`jobTimePairs`).
 * Corrected time that still runs names its live segment, as uncorrected running time does, so a
 * reader tells a day's piece of it from ended time. Null when a read fails.
 */
export async function readCorrectedJobDays(
  admin: AdminClient,
  scope: CorrectedDaysScope,
  dayKeys: ReadonlySet<string>,
): Promise<CorrectedJobDays | null> {
  const { applications, organizationId, recordByUser } = scope;
  const segmentsByCorrection = correctedSegmentsOf(applications);
  const userByRecord = new Map([...recordByUser].map(([userId, record]) => [record, userId]));
  const corrected = await readCorrectedSegments(
    admin,
    organizationId,
    [...segmentsByCorrection].flatMap(([application, ids]) => (canReach(application, dayKeys) ? ids : [])),
  );
  if (!corrected) return null;
  const touched = [...touchedDays(scope, segmentsByCorrection, corrected, userByRecord).values()].filter(
    ({ day, startedOn }) => [day.key, ...startedOn].some((key) => dayKeys.has(key)),
  );
  const reads = await mapInWindows(
    readSpans(touched.map(({ day }) => day)),
    (span) => readSpanTime(admin, scope, span),
    ({ error }) => error !== null,
  );
  const failed = reads.find(({ error }) => error);
  if (failed) {
    logError('Error fetching the days of corrected time for job:', failed.error);
    return null;
  }
  // Two spans that meet at a midnight both read an entry on it.
  const older = new Map(reads.flatMap(({ entries }) => entries.map((entry) => [entry.id, entry] as const)));
  const entriesByDay = Map.groupBy(older.values(), personDayKey);
  const liveByDay = segmentsByDay(
    reads.flatMap(({ segments }) => segments),
    userByRecord,
    new Date(scope.projectionTime),
  );
  const now = Date.parse(scope.projectionTime);
  const running = runningSegments(segmentsByCorrection, corrected);
  const correctionsOf = correctionsByDay(applications);
  return new Map(
    touched.map(({ day, segments: ownCorrected, startedOn }) => {
      const ofDay = liveByDay.get(day.key)?.values() ?? [];
      const segments = [
        ...new Map([...ofDay, ...ownCorrected].map((segment) => [segment.segment.id, segment])).values(),
      ];
      const olderEntries = entriesByDay.get(day.key) ?? [];
      const entries = readSessionsWhole({
        segments,
        olderEntries,
        handOvers: [],
        applications: correctionsOf(day.key, [
          ...segments.map(({ segment }) => segment.id),
          ...olderEntries.map(({ id }) => id),
        ]),
        organizationId,
        userByEmployee: userByRecord,
        // One day at a time, so a day reads the same whichever jobs the request names.
        window: { from: new Date(day.from), to: new Date(Math.min(day.to, now + 1)), now: new Date(now) },
      });
      return [
        day.key,
        {
          // A segment over midnight has the same entry ids on each of its days.
          entries: entries.flatMap((entry) => {
            if (personDayKey(entry) !== day.key) return [];
            if (entry.canonicalSegmentId) return [{ ...entry, id: `${entry.id}@${day.from}` }];
            const open = running.get(entry.correctionApplicationId ?? '');
            return open?.factIds.has(correctionFactIdOf(entry) ?? '')
              ? [{ ...entry, canonicalSegmentId: open.segmentId }]
              : [entry];
          }),
          segmentIds: new Set(segments.map(({ segment }) => segment.id)),
          runningIds: new Set(segments.flatMap(({ segment: { id, endedAt } }) => (endedAt ? [] : [id]))),
          startedOn,
        },
      ];
    }),
  );
}
