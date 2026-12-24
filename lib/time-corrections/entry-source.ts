import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import { correctionFactIdOf, type TimeCorrectionKind } from './types';

type EntrySource = { kind: NonNullable<TimeEntry['sourceKind']>; id: string };

// The source a correction changes: the canonical segment, the applied
// correction, or the entry itself.
export function correctionSource(entry: TimeEntry | undefined): EntrySource | null {
  if (!entry) return null;
  const kind = entry.correctionApplicationId ? 'correction_application' : entry.sourceKind;
  const id = entry.correctionApplicationId ?? entry.canonicalSegmentId ?? entry.id;
  return kind && id ? { kind, id } : null;
}

/**
 * The source a correction of one entry changes, and for an approved
 * correction the applied fact whose interval it changes. Null when an entry
 * of an approved correction does not name its fact.
 */
export function entryCorrectionTarget(
  entry: TimeEntry | undefined,
): (EntrySource & { factId?: string }) | null {
  const source = correctionSource(entry);
  if (!entry || source?.kind !== 'correction_application') return source;
  const factId = correctionFactIdOf(entry);
  return factId ? { ...source, factId } : null;
}

/**
 * The version a correction records for an entry's source: an applied
 * correction's fingerprint, else the entry's or segment's last change.
 * The database compares it under the source's lock when it files a request.
 */
export function entrySourceVersion(entry: TimeEntry): string | undefined {
  return entry.correctionSourceFingerprint ?? entry.sourceVersion;
}

/**
 * The source a correction of one entry names, as a correction request's
 * `source` takes it, with the version it rests on. Null when the entry names
 * no source or no version.
 */
export function entryCorrectionSource(
  entry: TimeEntry,
): (EntrySource & { factId?: string; version: string }) | null {
  const target = entryCorrectionTarget(entry);
  const version = entrySourceVersion(entry);
  return target && version ? { ...target, version } : null;
}

/**
 * Whether the entry list corrects only the entry's time, with no choice of
 * kind: a break start or end of an approved correction. Its break end also
 * starts the activity after the break, which any other kind would change
 * (`mergeApplicationCorrection`).
 */
export function correctsTimeOnly(entry: TimeEntry): boolean {
  return (
    entry.correctionApplicationId !== undefined &&
    (entry.entryType === 'break_start' || entry.entryType === 'break_end')
  );
}

/**
 * Whether the Verlauf's row of one activity corrects only its time: a Pause
 * of an approved correction. The server refuses any other change of a break
 * itself. A break end also starts the next activity.
 */
export function activityCorrectsTimeOnly(kind: TimeSegmentKind, entry: TimeEntry): boolean {
  return kind === 'break' && correctsTimeOnly(entry);
}

export type SplitInterval = { start: TimeEntry; end: TimeEntry; canDelete: boolean };

// Mirror isSession in merge-proposal on the loaded transitions.
function isCompleteCorrectionSession(facts: readonly Pick<TimeEntry, 'entryType'>[]): boolean {
  return (
    facts.length >= 2 &&
    facts.every(({ entryType }, index) => {
      if (index === 0) return entryType === 'clock_in';
      if (index === facts.length - 1) return entryType === 'clock_out';
      return entryType === (index % 2 === 1 ? 'break_start' : 'break_end');
    })
  );
}

// As in deleteSessionActivity, removing work also removes its adjacent break.
// Only an outer activity can go, and the work across that break must remain.
function canDeleteSessionActivity(
  session: readonly Pick<TimeEntry, 'entryType' | 'timestamp'>[],
  index: number,
) {
  if (session.length === 2) return true;
  const first = index === 0;
  if (!first && index !== session.length - 2) return false;
  const edge = first ? session[0] : session.at(-1);
  if (!edge || isMidnightBoundary(edge)) return false;
  const adjacent = first ? index + 2 : index - 2;
  const start = session[adjacent];
  const end = session[adjacent + 1];
  if (!start || !end) return false;
  if (first ? start.entryType !== 'break_end' : end.entryType !== 'break_start') return false;
  return Date.parse(start.timestamp) < Date.parse(end.timestamp);
}

// A null value marks a whole-session boundary that has no activity to split.
type HistoryIntervals = Map<string, SplitInterval | null>;

function indexApplication(entries: TimeEntry[], intervals: HistoryIntervals) {
  let from = 0;
  for (const [index, entry] of entries.entries()) {
    if (entry.entryType !== 'clock_out') continue;
    const session = entries.slice(from, index + 1);
    from = index + 1;
    if (!isCompleteCorrectionSession(session)) continue;
    // Even when a shift starts or ends on a break, its outer boundaries
    // can move the whole session. A real activity below adds its other choices.
    if (session.length === entries.length && session[0]) {
      intervals.set(session[0].id, null);
      intervals.set(entry.id, null);
    }
    for (let i = 0; i < session.length - 1; i += 2) {
      const start = session[i];
      const end = session[i + 1];
      // A final break can end at clock-out without resuming work.
      if (
        !start ||
        !end ||
        start.activityKind === 'break' ||
        Date.parse(start.timestamp) >= Date.parse(end.timestamp)
      )
        continue;
      const interval = { start, end, canDelete: canDeleteSessionActivity(session, i) };
      intervals.set(start.id, interval);
      if (end.entryType === 'clock_out') intervals.set(end.id, interval);
    }
  }
}

type HistoryRange = { from: string; to: string };

function isMidnightBoundary(entry: Pick<TimeEntry, 'timestamp'>) {
  return (
    Date.parse(entry.timestamp) % 60_000 === 0 &&
    formatBerlinLocalDateTime(entry.timestamp).endsWith('T00:00')
  );
}

/** A split replaces the entire segment. Only join consecutive day pieces,
 * and never assume a boundary at midnight or the window edge is the real one. */
function wholeSegment(entries: TimeEntry[], range: HistoryRange): SplitInterval | undefined {
  const start = entries[0];
  const end = entries.at(-1);
  if (
    !start ||
    !end ||
    start.entryType !== 'clock_in' ||
    end.entryType !== 'clock_out' ||
    Date.parse(start.timestamp) <= Date.parse(range.from) ||
    Date.parse(end.timestamp) >= Date.parse(range.to) ||
    isMidnightBoundary(start) ||
    isMidnightBoundary(end)
  )
    return;
  for (let i = 1; i < entries.length - 1; i += 2) {
    const close = entries[i];
    const open = entries[i + 1];
    if (
      close?.entryType !== 'clock_out' ||
      open?.entryType !== 'clock_in' ||
      close.timestamp !== open.timestamp ||
      !isMidnightBoundary(close)
    )
      return;
  }
  return { start, end, canDelete: true };
}

/** Group by what the server replaces, before the view filters rows. A legacy
 * entry owns only one boundary and cannot replace a pair. */
export function entrySplitIntervals(entries: readonly TimeEntry[], range: HistoryRange): HistoryIntervals {
  const intervals: HistoryIntervals = new Map();
  const sources = Map.groupBy(entries, (entry) =>
    entry.correctionApplicationId ? 'application:' + entry.correctionApplicationId : entry.canonicalSegmentId,
  );
  for (const [id, source] of sources) {
    if (!id || source.some((entry) => entry.status !== 'approved' || entry.pendingCorrectionRequestId))
      continue;
    source.sort(compareTimeEntries);
    if (source[0]?.correctionApplicationId) {
      indexApplication(source, intervals);
    } else {
      const interval = wholeSegment(source, range);
      if (interval) for (const entry of source) intervals.set(entry.id, interval);
    }
  }
  return intervals;
}

export type HistoryWindow = { entries: readonly TimeEntry[]; range: HistoryRange };

// Deleting a stamped segment removes only its own transitions. Across a break
// that either breaks the sequence or removes the close of a finished shift.
// A clipped shift does not prove either outcome.
function sharesStampedShift(entry: TimeEntry, { entries, range }: HistoryWindow): boolean {
  const id = entry.canonicalSegmentId;
  if (!id || entry.correctionApplicationId || entry.isManual) return false;
  const rows = entries
    .filter((row) => row.userId === entry.userId && row.status === 'approved')
    .sort(compareTimeEntries)
    // The same segment clocks out and back in at midnight, even while still running.
    .filter((row, i, sorted) => {
      if (!row.canonicalSegmentId || (row.entryType !== 'clock_in' && row.entryType !== 'clock_out'))
        return true;
      const adjacent = sorted[row.entryType === 'clock_in' ? i - 1 : i + 1];
      return adjacent?.canonicalSegmentId !== row.canonicalSegmentId || adjacent.timestamp !== row.timestamp;
    });
  let start = -1;
  for (const [i, row] of rows.entries()) {
    if (row.entryType === 'clock_in') start = i;
    if (start < 0 || row.entryType !== 'clock_out') continue;
    const session = rows.slice(start, i + 1);
    start = -1;
    if (session.length <= 2 || !session.some((e) => e.canonicalSegmentId === id)) continue;
    const first = session[0];
    if (
      first &&
      Date.parse(first.timestamp) > Date.parse(range.from) &&
      Date.parse(row.timestamp) < Date.parse(range.to) &&
      isCompleteCorrectionSession(session) &&
      session.every((e) => e.canonicalSegmentId && !e.correctionApplicationId && !e.isManual) &&
      session.some((e) => e.canonicalSegmentId !== id)
    )
      return true;
  }
  return false;
}

export function canChooseEntryCorrectionKind(
  entry: TimeEntry,
  interval: SplitInterval | null | undefined,
  isOffice: boolean,
  kind: TimeCorrectionKind,
  history?: HistoryWindow,
): boolean {
  // The server refuses what does not leave running time running for its person (`stopsRunningActivity`).
  if (entry.isRunning && (kind === 'delete' || kind === 'split' || kind === 'reassign')) return false;
  // The history passes null when it cannot prove the bounds. Other callers omit the interval.
  if (kind === 'split') return interval !== null;
  const resumes = entry.entryType === 'break_end' && entry.correctionApplicationId !== undefined;
  // Reassignment moves the whole session. The action after a break names only one activity.
  if (kind === 'reassign') return isOffice && !resumes;
  if (interval === null && entry.correctionApplicationId) return kind === 'edit';
  if (kind === 'delete') return interval?.canDelete ?? (!history || !sharesStampedShift(entry, history));
  return true;
}
