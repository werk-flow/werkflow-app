import {
  entryBusinessDate,
  isEntryInClosedPeriod,
  type ClosedTimePeriod,
} from '@/lib/time-tracking/closed-period-dates';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import { UNUSUALLY_LONG_SESSION_MS } from '@/lib/time-tracking/segments';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import { getLocalDayEnd } from '@werkflow/domain/berlin';
import {
  atMidnight,
  breakThatEnds,
  canSplitAt,
  isFromClock,
  isOpenTooLong,
  isSession,
  partsOfShiftEnd,
  withBreakBoundaries,
} from './shift-end';
import { boundaryOf, correctionFactIdOf, type TimeCorrectionKind } from './types';

/** Entries as their sources hold them: beside a corrected break, those that the shown ones stand for. */
function asRecorded(entries: readonly TimeEntry[]): TimeEntry[] {
  const recorded = entries.flatMap((entry) =>
    (entry.recorded ?? [entry]).map((row) => ({
      ...row,
      pendingCorrectionRequestId: entry.pendingCorrectionRequestId,
    })),
  );
  return [...new Map(recorded.map((entry) => [entry.id, entry])).values()];
}

/** The type of the boundary that a correction of the entry changes: the server finds a live one by it. */
export const recordedTypeOf = (entry: TimeEntry): TimeEntry['entryType'] => boundaryOf(entry).entryType;

type EntrySource = { kind: NonNullable<TimeEntry['sourceKind']>; id: string };

// The source a correction changes: the canonical segment, the applied
// correction, or the entry itself.
export function correctionSource(entry: TimeEntry | undefined): EntrySource | null {
  if (!entry) return null;
  const kind = entry.correctionApplicationId ? 'correction_application' : entry.sourceKind;
  const id = entry.correctionApplicationId ?? entry.canonicalSegmentId ?? boundaryOf(entry).id;
  return kind && id ? { kind, id } : null;
}

/**
 * The source a correction of one entry changes, and for an approved
 * correction the applied fact whose interval it changes. Null when an entry
 * of an approved correction does not name its fact.
 */
function namedSource(entry: TimeEntry | undefined): (EntrySource & { factId?: string }) | null {
  const source = correctionSource(entry);
  if (!entry || source?.kind !== 'correction_application') return source;
  const factId = correctionFactIdOf(entry);
  return factId ? { ...source, factId } : null;
}

/** The source as the dialog names it: with the recorded time of the opened entry for live time. */
export function entryCorrectionTarget(
  entry: TimeEntry | undefined,
): (EntrySource & { factId?: string; originalTimestamp?: string }) | null {
  const source = namedSource(entry);
  return entry && source?.kind === 'canonical_segment'
    ? { ...source, originalTimestamp: new Date(boundaryOf(entry).timestamp).toISOString() }
    : source;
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
 * no source or no version. Null too when its source, which finds a boundary by
 * its type, holds it as another type than the entry shows (`recordedTypeOf`).
 */
export function entryCorrectionSource(
  entry: TimeEntry,
): (EntrySource & { factId?: string; version: string }) | null {
  const target = namedSource(entry);
  const version = entrySourceVersion(entry);
  if (target && !target.factId && recordedTypeOf(entry) !== entry.entryType) return null;
  return target && version ? { ...target, version } : null;
}

/**
 * Whether the entry list corrects only the entry's time, with no choice of
 * kind: a break start or end of an approved correction. Its break end also
 * starts the activity after the break, which any other kind would change
 * (`mergeApplicationCorrection`).
 */
export function correctsTimeOnly(entry: TimeEntry): boolean {
  const entryType = recordedTypeOf(entry);
  return (
    entry.correctionApplicationId !== undefined && (entryType === 'break_start' || entryType === 'break_end')
  );
}

/**
 * Whether the Verlauf's row of one activity corrects only its time: a Pause
 * of an approved correction. The server refuses any other change of a break
 * itself, also once it became another activity. A break end also starts the next activity.
 */
export function activityCorrectsTimeOnly(kind: TimeSegmentKind, entry: TimeEntry): boolean {
  return (kind === 'break' || recordedTypeOf(entry) === 'break_start') && correctsTimeOnly(entry);
}

export type SplitInterval = {
  start: TimeEntry;
  end: TimeEntry;
  /** Undefined for live time beside a break: its shift decides (`canLeaveShift`), as does `canReassign`. */
  canDelete?: boolean;
  /** Whether the interval is its whole source: the server moves a correction to another person whole. */
  canReassign?: boolean;
  /** False for corrected time beside a break that did not come from the clock (`isFromClock`). */
  canSplit?: boolean;
  /** Whether a break holds a boundary of corrected time: the server makes no other break of it. */
  besideBreak?: boolean;
};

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
  if (!edge || atMidnight(edge)) return false;
  const adjacent = first ? index + 2 : index - 2;
  const start = session[adjacent];
  const end = session[adjacent + 1];
  if (!start || !end) return false;
  if (first ? start.entryType !== 'break_end' : end.entryType !== 'break_start') return false;
  return Date.parse(start.timestamp) < Date.parse(end.timestamp);
}

// A null value marks a whole-session boundary that has no activity to split.
type HistoryIntervals = Map<string, SplitInterval | null>;

/** `stored` holds the correction's own entries, `entries` also the boundaries of a break beside them. */
function indexApplication(stored: TimeEntry[], entries: TimeEntry[], intervals: HistoryIntervals) {
  let from = 0;
  const storedTypeOf = new Map(stored.map(({ id, entryType }) => [id, entryType]));
  for (const [index, entry] of entries.entries()) {
    if (entry.entryType !== 'clock_out') continue;
    const session = entries.slice(from, index + 1);
    const isWhole = isSession(stored.slice(from, index + 1));
    from = index + 1;
    if (!isSession(session)) continue;
    // Even when a shift starts or ends on a break, its outer boundaries
    // can move the whole session. A real activity below adds its other choices.
    if (isWhole && session.length === entries.length && session[0]) {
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
      const interval = {
        start,
        end,
        canDelete: isWhole && canDeleteSessionActivity(session, i),
        canReassign: isWhole && session.length === entries.length,
        canSplit: isWhole || isFromClock(start.activitySelection, start.isManual),
        besideBreak: storedTypeOf.get(start.id) !== 'clock_in' || storedTypeOf.get(end.id) !== 'clock_out',
      };
      intervals.set(start.id, interval);
      if (end.entryType === 'clock_out') intervals.set(end.id, interval);
    }
  }
}

type HistoryRange = { from: string; to: string };

/** A split replaces the entire segment. Only join consecutive day pieces,
 * and never assume a boundary at midnight or the window edge is the real one. */
function wholeSegment(
  stored: TimeEntry[],
  entries: TimeEntry[],
  range: HistoryRange,
): SplitInterval | undefined {
  const start = entries[0];
  const end = entries.at(-1);
  if (
    !start ||
    !end ||
    start.entryType !== 'clock_in' ||
    end.entryType !== 'clock_out' ||
    Date.parse(start.timestamp) <= Date.parse(range.from) ||
    Date.parse(end.timestamp) >= Date.parse(range.to) ||
    atMidnight(start) ||
    atMidnight(end)
  )
    return;
  for (let i = 1; i < entries.length - 1; i += 2) {
    const close = entries[i];
    const open = entries[i + 1];
    if (
      close?.entryType !== 'clock_out' ||
      open?.entryType !== 'clock_in' ||
      close.timestamp !== open.timestamp ||
      !atMidnight(close)
    )
      return;
  }
  const isWhole = stored[0]?.entryType === 'clock_in' && stored.at(-1)?.entryType === 'clock_out';
  return isWhole ? { start, end, canDelete: true, canReassign: true } : { start, end };
}

/** Group by what the server replaces, before the view filters rows. A legacy
 * entry owns only one boundary and cannot replace a pair. */
export function entrySplitIntervals(entries: readonly TimeEntry[], range: HistoryRange): HistoryIntervals {
  const intervals: HistoryIntervals = new Map();
  const recorded = asRecorded(entries);
  const approvedOf = Map.groupBy(
    recorded.filter(({ status }) => status === 'approved').sort(compareTimeEntries),
    ({ userId }) => userId,
  );
  const sources = Map.groupBy(recorded, (entry) =>
    entry.correctionApplicationId ? 'application:' + entry.correctionApplicationId : entry.canonicalSegmentId,
  );
  for (const [id, source] of sources) {
    if (!id || source.some((entry) => entry.status !== 'approved' || entry.pendingCorrectionRequestId))
      continue;
    source.sort(compareTimeEntries);
    const last = source.at(-1);
    const end = last && breakThatEnds(approvedOf.get(last.userId) ?? [], last);
    const whole = withBreakBoundaries(source, end?.timestamp ?? null);
    if (source[0]?.correctionApplicationId) {
      indexApplication(source, whole, intervals);
    } else {
      const interval = wholeSegment(source, whole, range);
      if (interval) for (const entry of source) intervals.set(entry.id, interval);
    }
  }
  return intervals;
}

export type HistoryWindow = {
  entries: readonly TimeEntry[];
  range: HistoryRange;
  /** The server refuses a correction of any source that reaches into one of these. */
  closedPeriods?: readonly ClosedTimePeriod[];
};

const holdsClosedMonth = (rows: readonly TimeEntry[], { closedPeriods = [] }: HistoryWindow): boolean =>
  rows.some((row) => isEntryInClosedPeriod(row, closedPeriods));

/**
 * Whether the dialog can name a time to the minute that splits the interval into two pieces the
 * server accepts (`canSplitAt`, `isOpenTooLong`): the last full minute that leaves a second piece and
 * that the first piece may run to.
 */
const canSplit = ({ start, end, canSplit: isAllowed = true }: SplitInterval): boolean => {
  if (!isAllowed) return false;
  const from = new Date(start.timestamp);
  const until = new Date(end.timestamp);
  const longest = Math.max(from.getTime() + UNUSUALLY_LONG_SESSION_MS, getLocalDayEnd(from).getTime() + 1);
  const at = new Date(Math.floor(Math.min(longest, until.getTime() - 60_000) / 60_000) * 60_000);
  const second = { entryType: 'clock_in' as const, timestamp: at.toISOString() };
  return canSplitAt(from, at, until) && !isOpenTooLong(second, end);
};

/** Whether two entries are boundaries of one source: one segment, one correction, or the entry itself. */
const isOneSource = (left: TimeEntry, right: TimeEntry): boolean => {
  const [source, other] = [correctionSource(left), correctionSource(right)];
  return source !== null && source.kind === other?.kind && source.id === other.id;
};

/** Whether entries are whole shifts, of which only the last may still be open, and only when `mayStayOpen`. */
function areShifts(entries: readonly TimeEntry[], mayStayOpen: boolean): boolean {
  let shift: Pick<TimeEntry, 'entryType'>[] = [];
  for (const [index, entry] of entries.entries()) {
    // Older time may clock in again after a break, which goes on with the shift.
    if (entry.entryType === 'clock_in' && entries[index - 1]?.entryType === 'break_end') continue;
    shift.push(entry);
    if (entry.entryType !== 'clock_out') continue;
    if (!isSession(shift)) return false;
    shift = [];
  }
  return !shift.length || (mayStayOpen && isSession([...shift, { entryType: 'clock_out' }]));
}

/**
 * Whether the server accepts that a clock or older entry's source leaves its shift, deleted or moved
 * to another person: whole shifts must remain, and an ended one keeps an end. The last part of an
 * uncorrected live shift can also go, since the shift then ends before it (`partsOfShiftEnd`).
 * True when the window cuts off or does not explain the shift: only the server can answer then.
 */
function canLeaveShift(entry: TimeEntry, kind: 'delete' | 'reassign', history: HistoryWindow): boolean {
  const rows = asRecorded(history.entries)
    .filter((row) => row.userId === entry.userId && row.status === 'approved')
    .sort(compareTimeEntries);
  const first = rows.find((row) => isOneSource(row, entry));
  const last = rows.findLast((row) => isOneSource(row, entry));
  if (!first || !last) return true;
  // The server checks each day by itself, so a clock-out missing on another day does not count here.
  const [firstDay, lastDay] = [entryBusinessDate(first), entryBusinessDate(last)];
  const days = rows.filter((row) => {
    const day = entryBusinessDate(row);
    return firstDay <= day && day <= lastDay;
  });
  const from = days.slice(0, days.indexOf(first)).findLastIndex((row) => row.entryType === 'clock_out') + 1;
  const close = days.findIndex((row, index) => index >= days.indexOf(last) && row.entryType === 'clock_out');
  const isOpen = close < 0;
  const shift = days.slice(from, isOpen ? undefined : close + 1);
  if (!areShifts(shift, isOpen)) return true;
  const [own = [], others = []] = [true, false].map((mine) =>
    shift.filter((row) => isOneSource(row, entry) === mine),
  );
  // One open shift may not become two, one for each person.
  const staysOpen = others.length > 0 && others.at(-1)?.entryType !== 'clock_out';
  if (areShifts(others, isOpen)) return kind === 'delete' || areShifts(own, isOpen && !staysOpen);
  if (kind === 'reassign') return false;
  const parts: { facts: TimeEntry[] }[] = [];
  for (const row of rows.slice(0, rows.indexOf(last) + 1)) {
    const part = parts.at(-1);
    if (part?.facts[0] && isOneSource(part.facts[0], row)) part.facts.push(row);
    else parts.push({ facts: [row] });
  }
  const changed = partsOfShiftEnd(parts)?.flatMap(({ facts }) => facts);
  return (
    changed !== undefined &&
    changed.every((row) => correctionSource(row)?.kind === 'canonical_segment') &&
    !holdsClosedMonth(changed, history)
  );
}

/** Whether the dialog offers a kind of correction for an entry: what the server then accepts. */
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
  if (kind === 'split') return interval === undefined || (interval !== null && canSplit(interval));
  if ((kind === 'delete' || kind === 'reassign') && history) {
    const own = history.entries.filter((row) => isOneSource(row, entry));
    if (holdsClosedMonth(own, history)) return false;
  }
  const resumes = recordedTypeOf(entry) === 'break_end' && entry.correctionApplicationId !== undefined;
  // Reassignment moves the whole session. The action after a break names only one activity.
  if (kind === 'reassign') {
    if (!isOffice || resumes) return false;
    if (interval?.canReassign !== undefined) return interval.canReassign;
    if (entry.correctionApplicationId || !history) return true;
    return canLeaveShift(entry, kind, history);
  }
  if (interval === null && entry.correctionApplicationId) return kind === 'edit';
  if (kind === 'delete') return interval?.canDelete ?? (!history || canLeaveShift(entry, kind, history));
  return true;
}
