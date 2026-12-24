import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { getLocalDayStart } from '@werkflow/domain/berlin';

import { snapshotSegments } from './snapshot-segments';
import {
  correctionFactToEntry,
  type TimeCorrectionApplicationProjection,
  type TimeCorrectionFact,
} from './types';

type LiveBoundary = Pick<TimeEntry, 'entryType' | 'timestamp' | 'userId' | 'correctionApplicationId'> & {
  activityKind?: TimeCorrectionFact['activityKind'] | undefined;
};

type ApplicationsById = ReadonlyMap<string, TimeCorrectionApplicationProjection>;

/** The live segments a correction replaces, itself or through the earlier corrections it corrects. */
export function replacedSegmentIds(
  application: TimeCorrectionApplicationProjection,
  applicationById: ApplicationsById,
): string[] {
  return application.sources.flatMap(({ kind, id }) => {
    if (kind === 'canonical_segment') return [id];
    const earlier = kind === 'correction_application' ? applicationById.get(id) : undefined;
    return earlier ? replacedSegmentIds(earlier, applicationById) : [];
  });
}

/**
 * The last fact of a correction that leaves its time open. Null when it ends with a clock-out, and
 * for a correction without facts: a deletion leaves nothing open.
 */
export function openFactOf(facts: readonly TimeCorrectionFact[]): TimeCorrectionFact | null {
  const last = facts
    .toSorted((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp))
    .at(-1);
  return last && last.entryType !== 'clock_out' ? last : null;
}

/**
 * Whether a live entry ends its segment or carries it on over a Berlin midnight, and is not its start.
 * One that an earlier correction kept does, whatever activity that correction gave it.
 */
function goesOnAfterStart(live: LiveBoundary): boolean {
  const { entryType, timestamp, activityKind } = live;
  if (live.correctionApplicationId || entryType === 'clock_out') return true;
  if (entryType === 'break_end') return activityKind === 'break';
  return Date.parse(timestamp) === getLocalDayStart(new Date(timestamp)).getTime();
}

/**
 * A boundary that live capture recorded of a corrected segment, as a fact of the correction that left
 * its time open at `open`; null when the correction hides it. A correction of time that still runs
 * cannot know the end, so it hides nothing after its last time. The fact counts for the correction's
 * person, activity and job, and has an id of its own, so that a next correction can name it.
 */
export function recordedAfterOpenFact(
  open: TimeCorrectionFact,
  segmentId: string,
  live: LiveBoundary,
): TimeCorrectionFact | null {
  const { entryType, timestamp } = live;
  return live.userId === open.userId &&
    Date.parse(timestamp) > Date.parse(open.timestamp) &&
    goesOnAfterStart(live)
    ? { ...open, factId: `live:${segmentId}:${timestamp}:${entryType}`, entryType, timestamp }
    : null;
}

/**
 * From when a view that starts at `viewStart` reads the approved corrections: the start of the Berlin
 * day before, since time corrected before midnight goes on after it, with its new activity.
 */
export function correctionsReadFrom(viewStart: string): string {
  return getLocalDayStart(new Date(Date.parse(viewStart) - 1)).toISOString();
}

/**
 * When a live segment starts with the corrections applied, as recorded without one: of a segment that
 * still runs, the time its correction left open, from the evening before when that goes on at midnight.
 * `shift` is the start of the corrected time that leads into it without a gap, as after a split.
 * Null when its correction left no such time for the person.
 */
export function correctedStart(
  segment: Pick<TimeSegmentFact, 'id' | 'startedAt' | 'endedAt'>,
  applications: readonly TimeCorrectionApplicationProjection[],
): { activity: string; shift: string } | null {
  const correctedIds = new Set(applications.flatMap(({ sources }) => sources.map(({ id }) => id)));
  if (!correctedIds.has(segment.id)) return { activity: segment.startedAt, shift: segment.startedAt };
  const applicationById = new Map(applications.map((entry) => [entry.applicationId, entry]));
  const inForce = applications.find(
    (application) =>
      !correctedIds.has(application.applicationId) &&
      replacedSegmentIds(application, applicationById).includes(segment.id),
  );
  const activities = snapshotSegments(inForce?.snapshot.facts ?? []);
  const position = segment.endedAt === null ? activities.findIndex(({ endedAt }) => endedAt === null) : 0;
  const own = activities[position];
  if (!own) return null;
  let shift = own.startedAt;
  for (const before of activities.slice(0, position).toReversed()) {
    if (before.endedAt === null || Date.parse(before.endedAt) !== Date.parse(shift)) break;
    shift = before.startedAt;
  }
  return { activity: own.startedAt, shift };
}

/** What `recordedAfterOpenFact` keeps for one correction. A deletion has no fact and hides everything. */
function recordedAfterCorrection(
  application: TimeCorrectionApplicationProjection,
  entries: readonly TimeEntry[],
  applicationById: ApplicationsById,
): TimeEntry[] {
  const open = openFactOf(application.snapshot.facts);
  if (!open) return [];
  const segmentIds = new Set(replacedSegmentIds(application, applicationById));
  const correctedIds = new Set(application.sources.map(({ id }) => id));
  return entries.flatMap((entry) => {
    const { canonicalSegmentId: segmentId, correctionApplicationId = '' } = entry;
    if (!segmentId || !(segmentIds.has(segmentId) || correctedIds.has(correctionApplicationId))) return [];
    const fact = recordedAfterOpenFact(open, segmentId, entry);
    return fact ? [{ ...correctionFactToEntry(fact, application), canonicalSegmentId: segmentId }] : [];
  });
}

function isSuppressed(
  entry: TimeEntry,
  suppressedLegacyIds: ReadonlySet<string>,
  suppressedSegmentIds: ReadonlySet<string>,
  suppressedApplicationIds: ReadonlySet<string>,
): boolean {
  return (
    suppressedLegacyIds.has(entry.id) ||
    (entry.canonicalSegmentId ? suppressedSegmentIds.has(entry.canonicalSegmentId) : false) ||
    (entry.correctionApplicationId ? suppressedApplicationIds.has(entry.correctionApplicationId) : false)
  );
}

/**
 * The entries with the corrections applied: each correction replaces its sources by its own facts,
 * and what live capture recorded after an open one stays (`recordedAfterCorrection`).
 */
export function applyApprovedTimeCorrections(
  entries: readonly TimeEntry[],
  applications: readonly TimeCorrectionApplicationProjection[],
  organizationId: string,
  /** Corrections that took away an end they knew: the end does not come back. */
  tookAwayEnd: ReadonlySet<string> = new Set(),
): TimeEntry[] {
  const suppressedLegacyIds = new Set<string>();
  const suppressedSegmentIds = new Set<string>();
  const suppressedApplicationIds = new Set<string>();

  for (const application of applications) {
    for (const source of application.sources) {
      if (source.kind === 'legacy_entry') suppressedLegacyIds.add(source.id);
      if (source.kind === 'canonical_segment') suppressedSegmentIds.add(source.id);
      if (source.kind === 'correction_application') {
        suppressedApplicationIds.add(source.id);
      }
    }
  }

  const applicationById = new Map(applications.map((entry) => [entry.applicationId, entry]));
  const correctedEntries = applications.flatMap((application) =>
    suppressedApplicationIds.has(application.applicationId)
      ? []
      : [
          ...application.snapshot.facts.map((fact) => correctionFactToEntry(fact, application)),
          ...(tookAwayEnd.has(application.applicationId)
            ? []
            : recordedAfterCorrection(application, entries, applicationById)),
        ].map((entry) => ({ ...entry, organizationId })),
  );

  return [
    ...entries.filter(
      (entry) => !isSuppressed(entry, suppressedLegacyIds, suppressedSegmentIds, suppressedApplicationIds),
    ),
    ...correctedEntries,
  ].sort(compareTimeEntries);
}

/**
 * The entries with the approved corrections applied, then only those inside
 * the window, its ends included, and the clock-out at the next midnight that
 * closes its last day (`isInEntryWindow`): a corrected fact outside it never
 * pairs with an entry inside.
 */
export function correctedEntriesInWindow(
  entries: readonly TimeEntry[],
  applications: readonly TimeCorrectionApplicationProjection[],
  organizationId: string,
  window: { fromMs: number; toMs: number },
): TimeEntry[] {
  return applyApprovedTimeCorrections(entries, applications, organizationId).filter((entry) =>
    isInEntryWindow(entry, window),
  );
}
