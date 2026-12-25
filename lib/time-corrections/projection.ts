import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import { toTimeActivitySelection, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { getLocalDayStart } from '@werkflow/domain/berlin';

import { snapshotSegments } from './snapshot-segments';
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

/** What the clock shows of the activity that runs. */
type RunningActivity = {
  startedAt: string;
  /** Null for a correction stored without the details of its activities. */
  selection: TimeActivitySelection | null;
  /** The last activity before it that is no break; null when `segments` hold none or it lacks its details. */
  before: TimeActivitySelection | null;
};

type RunningPart = Pick<TimeSegmentFact, 'kind' | 'startedAt' | 'endedAt'> &
  Pick<RunningActivity, 'selection'>;

/**
 * The activity that runs in a shift with the corrections applied. It starts with the time that its
 * correction left open, from the evening before when that goes on at midnight. `segments` are the
 * shift's live ones that the day's read holds. Null when nothing runs: the clock still counts work
 * whose deletion was approved while it ran.
 */
export function runningActivity(
  segments: readonly TimeSegmentFact[],
  applications: readonly TimeCorrectionApplicationProjection[],
): RunningActivity | null {
  const correctedIds = new Set(applications.flatMap(({ sources }) => sources.map(({ id }) => id)));
  const applicationById = new Map(applications.map((entry) => [entry.applicationId, entry]));
  const parts = segments
    .filter(({ id }) => !correctedIds.has(id))
    .map(
      (segment): RunningPart => ({
        kind: segment.kind,
        startedAt: segment.startedAt,
        endedAt: segment.endedAt,
        selection: toTimeActivitySelection(segment),
      }),
    );
  for (const application of applications.filter(({ applicationId }) => !correctedIds.has(applicationId))) {
    const replaced = replacedSegmentIds(application, applicationById);
    const last = segments.findLast(({ id }) => replaced.includes(id));
    if (!last) continue;
    const { facts } = application.snapshot;
    for (const part of snapshotSegments(facts)) {
      // Two drives that meet at midnight are one part: the later one's details go on.
      const end = part.endedAt === null ? Infinity : Date.parse(part.endedAt);
      const activity = facts.findLast(({ timestamp }) => Date.parse(timestamp) < end)?.activity;
      parts.push({
        kind: part.activityKind,
        startedAt: part.startedAt,
        // Time that a correction left open runs to the end recorded since.
        endedAt: part.endedAt ?? last.endedAt,
        selection: activity ?? null,
      });
    }
  }
  parts.sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt));
  const index = parts.findLastIndex(({ endedAt }) => endedAt === null);
  const running = parts[index];
  if (!running) return null;
  const before = parts.slice(0, index).findLast(({ kind }) => kind !== 'break');
  return { startedAt: running.startedAt, selection: running.selection, before: before?.selection ?? null };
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
const wasBreak = ({ entryType, activitySelection, correctionApplicationId }: TimeEntry): boolean =>
  correctionApplicationId !== undefined &&
  entryType === 'break_start' &&
  activitySelection !== undefined &&
  activitySelection.kind !== 'break';

/** The starts and ends of one person's real breaks inside a corrected break, which stay as they are. */
export function breaksInside(entries: readonly TimeEntry[]): ReadonlySet<TimeEntry> {
  const inside = new Set<TimeEntry>();
  let isInside = false;
  for (const [index, entry] of entries.entries()) {
    const next = entries[index + 1];
    if (wasBreak(entry)) isInside = true;
    else if (isInside && entry.entryType === 'break_start' && next?.entryType === 'break_end')
      inside.add(entry).add(next);
    else if (!inside.has(entry)) isInside = false;
  }
  return inside;
}

/**
 * One person's approved entries with a corrected break as live capture records work after work. A break
 * shares its boundaries with the time beside it: its start ends the work before it, and the work after it
 * starts where it ends. So the time before it gets an end of its own (`addedEnd`), and so does the corrected
 * time. Where the shift or the day starts or ends with the break, one entry stands for both boundaries.
 */
function withCorrectedBreaks(entries: readonly TimeEntry[]): TimeEntry[] {
  const result: TimeEntry[] = [];
  let open: TimeEntry | null = null;
  // The end of a corrected break where its shift or day ends too, or where a break follows.
  let merged: TimeEntry[] = [];
  let fromBreak = false;
  const isAt = (other: TimeEntry | undefined, type: TimeEntry['entryType'], entry: TimeEntry) =>
    other?.entryType === type && Date.parse(other.timestamp) === Date.parse(entry.timestamp);
  for (const [index, entry] of entries.entries()) {
    const starts = wasBreak(entry);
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
  if (!applied.some(wasBreak)) return applied;
  // An entry that waits for a decision or was refused is no boundary of the approved time.
  const isApproved = ({ status }: TimeEntry) => status === 'approved';
  return [
    ...applied.filter((entry) => !isApproved(entry)),
    ...[...Map.groupBy(applied.filter(isApproved), ({ userId }) => userId).values()].flatMap((own) => {
      const inside = breaksInside(own);
      return [...inside, ...withCorrectedBreaks(own.filter((entry) => !inside.has(entry)))];
    }),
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
