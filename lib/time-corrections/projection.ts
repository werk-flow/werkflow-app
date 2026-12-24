import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import { toTimeActivitySelection, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { getLocalDayStart } from '@werkflow/domain/berlin';

import { snapshotSegments, type SnapshotSegment } from './snapshot-segments';
import {
  addedEnd,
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

/** What a clock names for a part of a correction; null when its facts lack the details of the kind. */
function selectionOf(
  { startedAt, activityKind, jobId }: SnapshotSegment,
  facts: readonly TimeCorrectionFact[],
): TimeActivitySelection | null {
  const recorded = facts.findLast(
    ({ timestamp, activity }) => timestamp === startedAt && activity?.kind === activityKind,
  )?.activity;
  if (recorded) return recorded;
  if (activityKind === 'break') return { kind: 'break', allocationKind: 'none' };
  if (activityKind !== 'work' && activityKind !== 'callout') return null;
  return jobId
    ? { kind: activityKind, allocationKind: 'job', jobId }
    : { kind: activityKind, allocationKind: 'unallocated', jobId: null };
}

/** An activity of the shift and what the clock names for it; null where that is not known. */
type ShiftPart = Pick<SnapshotSegment, 'activityKind' | 'startedAt' | 'endedAt'> & {
  selection: TimeActivitySelection | null;
};

type RunningShift = {
  /** Since when the shift counts. */
  shift: string;
  /** Since when the running activity counts. */
  activity: string;
  /** The running activity; null when nothing runs or a correction lacks its details. */
  selection: TimeActivitySelection | null;
  /** The last activity before the running one that is no break; null when `segments` hold none. */
  before: TimeActivitySelection | null;
};

/**
 * A running shift with the corrections applied: what runs, since when, and what ran before it. The
 * shift starts with the time that leads into the activity without a gap, whichever live segment or
 * correction holds it, as the week shows the block. `segments` are its live ones that the day's read holds.
 */
export function runningShift(
  recordedStart: string,
  segments: readonly TimeSegmentFact[],
  applications: readonly TimeCorrectionApplicationProjection[],
): RunningShift {
  const correctedIds = new Set(applications.flatMap(({ sources }) => sources.map(({ id }) => id)));
  const applicationById = new Map(applications.map((entry) => [entry.applicationId, entry]));
  const parts = segments
    .filter(({ id }) => !correctedIds.has(id))
    .map(
      (segment): ShiftPart => ({
        activityKind: segment.kind,
        startedAt: segment.startedAt,
        endedAt: segment.endedAt,
        selection: toTimeActivitySelection(segment),
      }),
    );
  for (const application of applications.filter(({ applicationId }) => !correctedIds.has(applicationId))) {
    const replaced = replacedSegmentIds(application, applicationById);
    const last = segments.findLast(({ id }) => replaced.includes(id));
    if (!last) continue;
    // Time that a correction left open runs to the end recorded since.
    const { facts } = application.snapshot;
    for (const part of snapshotSegments(facts))
      parts.push({ ...part, endedAt: part.endedAt ?? last.endedAt, selection: selectionOf(part, facts) });
  }
  const readFrom = segments[0]?.startedAt ?? recordedStart;
  // The segments that ended before the day's read count as one part.
  if (Date.parse(recordedStart) < Date.parse(readFrom))
    parts.push({ activityKind: 'work', startedAt: recordedStart, endedAt: readFrom, selection: null });
  parts.sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt));
  const running = parts.findLastIndex(({ endedAt }) => endedAt === null);
  const activity = parts[running];
  // The clock still counts work whose deletion was approved while it ran.
  if (!activity)
    return {
      shift: recordedStart,
      activity: segments.at(-1)?.startedAt ?? recordedStart,
      selection: null,
      before: null,
    };
  const earlier = parts.slice(0, running);
  let first = activity;
  for (const part of earlier.toReversed()) {
    // Work and a break beside it share one boundary, so a correction of it leaves no gap.
    const shareBoundary = (part.activityKind === 'break') !== (first.activityKind === 'break');
    if (!shareBoundary && Date.parse(part.endedAt ?? '') < Date.parse(first.startedAt)) break;
    first = part;
  }
  return {
    shift: first.startedAt,
    activity: activity.startedAt,
    selection: activity.selection,
    before: earlier.findLast(({ activityKind }) => activityKind !== 'break')?.selection ?? null,
  };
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

/** Whether a correction made another activity of a recorded break. Its facts keep the types of the break. */
const wasBreak = ({ entryType, activitySelection }: TimeEntry): boolean =>
  entryType === 'break_start' && activitySelection !== undefined && activitySelection.kind !== 'break';

/**
 * One person's approved entries with a corrected break as live capture records work after work. A break
 * shares its boundaries with the time beside it: its start ends the work before it, and the work after it
 * starts where it ends. So the time before it gets an end of its own (`addedEnd`), and so does the corrected
 * time. Where the shift or the day starts or ends with the break, one entry stands for both boundaries.
 */
function withCorrectedBreaks(entries: readonly TimeEntry[], corrected: ReadonlySet<TimeEntry>): TimeEntry[] {
  const result: TimeEntry[] = [];
  let open: TimeEntry | null = null;
  // The end of a corrected break where its shift or day ends too, or where a break follows.
  let merged: TimeEntry[] = [];
  let fromBreak = false;
  const isAt = (other: TimeEntry | undefined, type: TimeEntry['entryType'], entry: TimeEntry) =>
    other?.entryType === type && Date.parse(other.timestamp) === Date.parse(entry.timestamp);
  for (const [index, entry] of entries.entries()) {
    const starts = corrected.has(entry) && wasBreak(entry);
    if (starts || (fromBreak && entry.entryType === 'break_end')) {
      fromBreak = starts;
      const next = entries[index + 1];
      if (!starts && (isAt(next, 'clock_out', entry) || isAt(next, 'break_start', entry))) {
        merged = [entry];
        continue;
      }
      const lead: TimeEntry | undefined =
        starts && isAt(open ?? undefined, 'clock_in', entry) ? result.pop() : undefined;
      if (open && !lead) {
        const { activityKind, activitySelection, jobId } = open;
        result.push(addedEnd(entry, { activityKind, activitySelection, jobId }));
      }
      open = {
        ...entry,
        entryType: 'clock_in',
        recorded: [...(lead?.recorded ?? (lead ? [lead] : [])), ...merged, entry],
      };
      result.push(open);
      merged = [];
      continue;
    }
    const closes = entry.entryType === 'clock_out';
    if (closes) fromBreak = false;
    result.push(merged.length ? { ...entry, recorded: [...merged, entry] } : entry);
    merged = [];
    open = closes ? null : entry;
  }
  return result;
}

/**
 * The entries with the corrections applied: each correction replaces its sources by its own facts,
 * and what live capture recorded after an open one stays (`recordedAfterCorrection`). A corrected
 * break keeps the entry types of the break, so a further correction can apply to the result.
 */
export function applyCorrectionFacts(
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
 * The entries as they count, with the corrections applied and each corrected break as what it became.
 * `asRecorded` gives the entries that a further correction applies to.
 */
export function applyApprovedTimeCorrections(
  ...[entries, ...corrections]: Parameters<typeof applyCorrectionFacts>
): TimeEntry[] {
  const applied = applyCorrectionFacts(entries, ...corrections);
  const recorded = new Set(entries);
  const corrected = new Set(applied.filter((entry) => !recorded.has(entry)));
  if (![...corrected].some(wasBreak)) return applied;
  // An entry that waits for a decision or was refused is no boundary of the approved time.
  const isApproved = ({ status }: TimeEntry) => status === 'approved';
  return [
    ...applied.filter((entry) => !isApproved(entry)),
    ...[...Map.groupBy(applied.filter(isApproved), ({ userId }) => userId).values()].flatMap((own) =>
      withCorrectedBreaks(own, corrected),
    ),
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
