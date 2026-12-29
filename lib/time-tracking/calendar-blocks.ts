import type { InteractiveCalendarSession, TimeEntry, TimeSegmentKind, WorkSessionBreak } from './types';
import { getLocalDayEnd, isSameLocalDay } from '@werkflow/domain/berlin';
import { isMomentary } from './activity-intervals';
import { personDayKey } from './closed-period-dates';
import { entryBusinessDate, getEffectiveTimeEntries, goesOnAsBreak } from '@werkflow/domain/time-entries';
import type { BreakPolicyValues } from '@werkflow/domain/clock-state';
import {
  getAutomaticBreakRanges,
  type BreakDayPosition,
  resolveBreakPolicyAtTimestamp,
  type OrganizationTimeTrackingSettings,
} from './settings';
import { closesDayBefore } from './work-sessions';

export type CalendarBlockSegment = {
  id: string;
  type: 'work' | 'break';
  start: string;
  end: string | null;
  jobId: string | null;
};

export type CalendarWorkBlock = {
  id: string;
  userId: string;
  organizationId: string;
  jobId: string | null;
  start: string;
  end: string | null;
  startEntry: TimeEntry;
  endEntry: TimeEntry | null;
  segments: CalendarBlockSegment[];
  sourceEntries: TimeEntry[];
  /** The dialog checks a moved break end against clock-outs outside this block too. */
  dayEntries?: readonly TimeEntry[];
  sharedBreakEndId?: string;
  isOpen: boolean;
  isOnBreak: boolean;
  isComposite: boolean;
  isPending: boolean;
  /**
   * Where the block sits in its Berlin day's presence that counts toward the
   * automatic break: the steps count the whole day, as the totals do. Absent
   * when the block is the day's only counting presence.
   */
  breakDayPosition?: BreakDayPosition;
  /**
   * The time of the day's last entry: every block of the day resolves the
   * break rule there, as the totals do. Absent: the block's own end.
   */
  breakPolicyAt?: string;
};

/** Names the block's button in every view, so the focus finds the block again where it moved to. */
export function timeBlockFocusKey(block: CalendarWorkBlock): string {
  return `time-block:${block.id}`;
}

type OpenBlockState = {
  block: Omit<CalendarWorkBlock, 'end' | 'endEntry' | 'isOpen' | 'isOnBreak' | 'isComposite' | 'isPending'>;
  segmentType: 'work' | 'break';
  segmentStart: TimeEntry;
};

function buildSegmentId(startEntry: TimeEntry, endEntry: TimeEntry | null) {
  return `${startEntry.id}:${endEntry?.id ?? 'open'}`;
}

function cloneBlock(
  state: OpenBlockState,
  endEntry: TimeEntry | null,
  isOnBreak: boolean,
): CalendarWorkBlock {
  const isComposite =
    state.block.segments.length > 1 ||
    state.block.startEntry.entryType !== 'clock_in' ||
    (!!endEntry && endEntry.entryType !== 'clock_out');

  return {
    ...state.block,
    end: endEntry?.timestamp ?? null,
    endEntry,
    isOpen: endEntry === null,
    isOnBreak,
    isComposite,
    isPending: state.block.sourceEntries.some(
      (entry) => entry.status === 'pending' || Boolean(entry.pendingCorrectionRequestId),
    ),
  };
}

/** The entry belongs to the block and ends none of its segments. */
function withSourceEntry(state: OpenBlockState, entry: TimeEntry): OpenBlockState {
  return { ...state, block: { ...state.block, sourceEntries: [...state.block.sourceEntries, entry] } };
}

function addClosedSegment(state: OpenBlockState, endEntry: TimeEntry): OpenBlockState {
  const startMs = new Date(state.segmentStart.timestamp).getTime();
  const endMs = new Date(endEntry.timestamp).getTime();

  if (startMs >= endMs) return withSourceEntry(state, endEntry);

  return {
    ...state,
    block: {
      ...state.block,
      segments: [
        ...state.block.segments,
        {
          id: buildSegmentId(state.segmentStart, endEntry),
          type: state.segmentType,
          start: state.segmentStart.timestamp,
          end: endEntry.timestamp,
          jobId: state.block.jobId,
        },
      ],
      sourceEntries: [...state.block.sourceEntries, endEntry],
    },
  };
}

function addOpenSegment(state: OpenBlockState): OpenBlockState {
  return {
    ...state,
    block: {
      ...state.block,
      segments: [
        ...state.block.segments,
        {
          id: buildSegmentId(state.segmentStart, null),
          type: state.segmentType,
          start: state.segmentStart.timestamp,
          end: null,
          jobId: state.block.jobId,
        },
      ],
    },
  };
}

function startBlock(entry: TimeEntry, jobId: string | null): OpenBlockState {
  return {
    block: {
      id: `${entry.id}-${jobId ?? 'none'}`,
      userId: entry.userId,
      organizationId: entry.organizationId,
      jobId,
      start: entry.timestamp,
      startEntry: entry,
      segments: [],
      sourceEntries: [entry],
    },
    segmentType: goesOnAsBreak(entry) ? 'break' : 'work',
    segmentStart: entry,
  };
}

function extractBreaks(entries: TimeEntry[]): WorkSessionBreak[] {
  const breaks: WorkSessionBreak[] = [];
  let currentBreakStart: TimeEntry | null = null;

  for (const entry of entries) {
    if (entry.entryType === 'break_start') {
      currentBreakStart ??= entry;
      continue;
    }

    if (currentBreakStart && (entry.entryType === 'break_end' || entry.entryType === 'clock_out')) {
      breaks.push({
        breakStart: currentBreakStart,
        breakEnd: entry.entryType === 'break_end' ? entry : null,
      });
      currentBreakStart = null;
    }
  }

  if (currentBreakStart) {
    breaks.push({
      breakStart: currentBreakStart,
      breakEnd: null,
    });
  }

  return breaks;
}

function buildSyntheticBreakEntry(
  block: CalendarWorkBlock,
  entryType: 'break_start' | 'break_end',
  timestamp: Date,
  idSuffix: string,
): TimeEntry {
  return {
    id: `${block.id}-${idSuffix}`,
    userId: block.userId,
    organizationId: block.organizationId,
    entryType,
    timestamp: timestamp.toISOString(),
    isManual: false,
    jobId: block.jobId,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp.toISOString(),
    updatedAt: timestamp.toISOString(),
  };
}

/**
 * Whether a block shows the rule's automatic breaks instead of its stamped
 * ones. Under the automatic rule the totals deduct the automatic break from
 * the day's presence, stamped breaks counted as presence, and the entry
 * dialog shows the automatic breaks too; under the manual rule the stamped
 * breaks are the breaks.
 */
function showsAutomaticBreaks(policy: BreakPolicyValues | null): policy is BreakPolicyValues {
  return policy?.breakMode === 'automatic';
}

/** The first automatic break keeps the ids it had before the second step existed. */
function autoBreakId(edge: 'start' | 'end', index: number): string {
  return index === 0 ? `auto-break-${edge}` : `auto-break-${index + 1}-${edge}`;
}

function autoSegmentId(blockId: string, part: 'work-before' | 'break', index: number): string {
  return index === 0 ? `${blockId}-auto-${part}` : `${blockId}-auto-${part}-${index + 1}`;
}

function resolveDisplayBreakPolicy(
  block: CalendarWorkBlock,
  referenceDate: Date,
  settings?: OrganizationTimeTrackingSettings | null,
) {
  if (!settings) {
    return null;
  }

  return resolveBreakPolicyAtTimestamp(
    settings,
    block.breakPolicyAt ?? (block.end ? new Date(block.end) : referenceDate),
  );
}

/** Recorded breaks count as presence. Only a standby run interrupts the timeline of the steps. */
function breakPresence(block: CalendarWorkBlock, endMs: number) {
  const spans: { start: number; end: number }[] = [];
  let start = Date.parse(block.start);
  for (const [index, entry] of block.sourceEntries.entries()) {
    if (
      entry.activityKind !== 'standby' ||
      (entry.entryType !== 'clock_in' && entry.entryType !== 'break_end')
    )
      continue;
    const from = Date.parse(entry.timestamp);
    if (from >= endMs) break;
    const next = block.sourceEntries[index + 1];
    if (start < from) spans.push({ start, end: from });
    start = next ? Date.parse(next.timestamp) : endMs;
  }
  if (start < endMs) spans.push({ start, end: endMs });
  const countedMs = spans.reduce((sum, span) => sum + (span.end - span.start), 0);
  return { spans, countedMs };
}

function automaticBlockBreaks(block: CalendarWorkBlock, end: Date, policy: BreakPolicyValues) {
  const { spans, countedMs } = breakPresence(block, end.getTime());
  const position = block.breakDayPosition;
  let beforeMinutes = position?.beforeMinutes ?? 0;
  // Keep the day's threshold stable even when a standby boundary falls between whole minutes.
  const shownMinutes =
    (countedMs + Math.round((beforeMinutes + (position?.afterMinutes ?? 0)) * 60_000)) / 60_000;
  const ranges = spans.flatMap((span) => {
    const until = beforeMinutes + (span.end - span.start) / 60_000;
    const share = getAutomaticBreakRanges(new Date(span.start), new Date(span.end), policy, {
      countsTowardBreak: true,
      beforeMinutes,
      afterMinutes: shownMinutes - until,
      hiddenMinutes: position?.hiddenMinutes ?? 0,
    });
    beforeMinutes = until;
    return share;
  });
  const mixed = countedMs > 0 && countedMs < end.getTime() - Date.parse(block.start);
  return { ranges, mixed };
}

/** Hide momentary recorded activities, but keep every share of an automatic break split by standby or jobs. */
export function getCalendarBlockDisplaySegments(
  block: CalendarWorkBlock,
  referenceDate = new Date(),
  settings?: OrganizationTimeTrackingSettings | null,
): CalendarBlockSegment[] {
  const visible = (segment: CalendarBlockSegment) => !isMomentary(segment.start, segment.end);
  const displayPolicy = resolveDisplayBreakPolicy(block, referenceDate, settings);
  if (!showsAutomaticBreaks(displayPolicy)) return block.segments.filter(visible);
  const displayEnd = getCalendarBlockDisplayEnd(block, referenceDate);
  const { ranges: automaticBreaks } = automaticBlockBreaks(block, displayEnd, displayPolicy);

  // Without an automatic share a block keeps its own segments, unless it holds
  // a recorded break: under the automatic rule that is presence, not a break.
  const hasRecordedBreak = block.sourceEntries.some(
    (entry) => entry.entryType === 'break_start' || goesOnAsBreak(entry),
  );
  if (automaticBreaks.length === 0 && !hasRecordedBreak) {
    return block.segments.filter(visible);
  }

  // Work, then each automatic break in order, then the work after the last one.
  const segments: CalendarBlockSegment[] = [];
  let workStart = new Date(block.start);
  for (const [index, automaticBreak] of automaticBreaks.entries()) {
    if (workStart < automaticBreak.breakStart) {
      segments.push({
        id: autoSegmentId(block.id, 'work-before', index),
        type: 'work',
        start: workStart.toISOString(),
        end: automaticBreak.breakStart.toISOString(),
        jobId: block.jobId,
      });
    }
    segments.push({
      id: autoSegmentId(block.id, 'break', index),
      type: 'break',
      start: automaticBreak.breakStart.toISOString(),
      end: automaticBreak.breakEnd.toISOString(),
      jobId: block.jobId,
    });
    workStart = automaticBreak.breakEnd;
  }

  if (displayEnd > workStart) {
    segments.push({
      id: `${block.id}-auto-work-after`,
      type: 'work',
      start: workStart.toISOString(),
      end: block.end,
      jobId: block.jobId,
    });
  }

  return segments.filter((segment) => segment.type === 'break' || visible(segment));
}

/**
 * The activity a block is named by, for the segments its view shows: a break when neither they nor the
 * recorded ones hold anything else, otherwise the first work that starts in the block. Under the
 * automatic rule a recorded break can be all there is of the shown work, which is plain work then, and
 * the rule's break can cover a whole short block of work. A block whose person is on a break right now
 * is named „Pause“, under both break rules.
 */
export function shownActivityKind(
  block: CalendarWorkBlock,
  segments: readonly Pick<CalendarBlockSegment, 'type'>[],
): TimeSegmentKind {
  const shownAndRecorded = [...segments, ...getCalendarBlockDisplaySegments(block)];
  if (block.isOnBreak || (segments.length > 0 && shownAndRecorded.every(({ type }) => type === 'break')))
    return 'break';
  const firstWork = block.sourceEntries.find(
    (entry) =>
      (entry.entryType === 'clock_in' || entry.entryType === 'break_end') &&
      !goesOnAsBreak(entry) &&
      entry.id !== block.endEntry?.id,
  );
  return firstWork?.activityKind ?? 'work';
}

function getCalendarBlockDisplayEnd(block: CalendarWorkBlock, referenceDate = new Date()): Date {
  if (block.end) {
    return new Date(block.end);
  }

  const now = referenceDate.getTime();
  const start = new Date(block.start).getTime();
  return new Date(Math.max(start, now));
}

export function createSessionFromCalendarBlock(
  block: CalendarWorkBlock,
  referenceDate = new Date(),
  settings?: OrganizationTimeTrackingSettings | null,
): InteractiveCalendarSession {
  const displayEnd = getCalendarBlockDisplayEnd(block, referenceDate);
  const durationMinutes = Math.max(0, Math.round((displayEnd.getTime() - Date.parse(block.start)) / 60_000));
  const displayPolicy = resolveDisplayBreakPolicy(block, referenceDate, settings);
  const automatic = showsAutomaticBreaks(displayPolicy)
    ? automaticBlockBreaks(block, displayEnd, displayPolicy)
    : null;
  const breaks = automatic
    ? automatic.ranges.map((range, index) => ({
        breakStart: buildSyntheticBreakEntry(
          block,
          'break_start',
          range.breakStart,
          autoBreakId('start', index),
        ),
        breakEnd: buildSyntheticBreakEntry(block, 'break_end', range.breakEnd, autoBreakId('end', index)),
      }))
    : extractBreaks(block.sourceEntries);

  return {
    clockIn: block.startEntry,
    clockOut: block.endEntry,
    durationMinutes: block.isOpen ? null : durationMinutes,
    jobId: block.jobId,
    startEntryType: block.startEntry.entryType === 'clock_in' ? 'clock_in' : 'break_end',
    endEntryType:
      block.endEntry?.entryType === 'clock_out'
        ? 'clock_out'
        : block.endEntry?.entryType === 'break_start'
          ? 'break_start'
          : null,
    isOrphan: false,
    calendarBlockId: block.id,
    ...(block.sharedBreakEndId && { sharedBreakEndId: block.sharedBreakEndId }),
    sourceEntries: block.sourceEntries,
    ...(block.dayEntries ? { dayEntries: block.dayEntries } : {}),
    breaks,
    ...(displayPolicy ? { breakPolicy: displayPolicy } : {}),
    // The dialog can recompute a single continuous span. For mixed blocks it needs the projected breaks.
    ...(!automatic?.mixed && block.breakDayPosition ? { breakDayPosition: block.breakDayPosition } : {}),
    isCompositeBlock: block.isComposite,
    isOnBreakBlock: block.isOnBreak,
  };
}

const DAY_END_ID = '-day-end';

/** Whether the calendar made the entry up to close a day whose clock-out is missing (`dayEndClockOut`). */
export function isMadeUpDayEnd({ id }: Pick<TimeEntry, 'id'>): boolean {
  return id.endsWith(DAY_END_ID);
}

/** The synthetic clock_out that closes a segment still open at the end of its own Berlin day. */
function dayEndClockOut(segmentStart: TimeEntry): TimeEntry {
  return {
    ...segmentStart,
    id: `${segmentStart.id}${DAY_END_ID}`,
    entryType: 'clock_out',
    timestamp: getLocalDayEnd(new Date(segmentStart.timestamp)).toISOString(),
    createdAt: segmentStart.updatedAt,
    updatedAt: segmentStart.updatedAt,
  };
}

/** Whether the next entry is a clock-in on the entry's Berlin day. */
function isFollowedByClockIn(entries: readonly TimeEntry[], index: number): boolean {
  const [entry, next] = [entries[index], entries[index + 1]];
  return (
    entry !== undefined &&
    next?.entryType === 'clock_in' &&
    isSameLocalDay(new Date(entry.timestamp), new Date(next.timestamp))
  );
}

/** A simultaneous clock-out ends the break's block before any change of job. */
function endsAtClockOut(entries: readonly TimeEntry[], index: number): boolean {
  const [entry, next] = [entries[index], entries[index + 1]];
  return (
    entry !== undefined &&
    next?.entryType === 'clock_out' &&
    Date.parse(next.timestamp) === Date.parse(entry.timestamp) &&
    entryBusinessDate(next) === entryBusinessDate(entry)
  );
}

/** Whether a break goes on after the entry: at a break start, or at a break end that itself carries a break. */
function leavesBreakRunning(entry: TimeEntry): boolean {
  return entry.entryType === 'break_start' || (entry.entryType === 'break_end' && goesOnAsBreak(entry));
}

function runningBlock(state: OpenBlockState): CalendarWorkBlock {
  return cloneBlock(addOpenSegment(state), null, state.segmentType === 'break');
}

/**
 * A person's entries that count, in time order, split into blocks: also the ones the calendar leaves
 * out, which are a block shorter than a minute and an earlier day's work that nothing ended.
 */
export function splitIntoBlocks(effectiveEntries: readonly TimeEntry[]): CalendarWorkBlock[] {
  const blocks: CalendarWorkBlock[] = [];
  let current: OpenBlockState | null = null;

  const closeCurrentAtBoundary = (boundaryEntry: TimeEntry) => {
    if (!current) return;
    current = addClosedSegment(current, boundaryEntry);
    blocks.push(cloneBlock(current, boundaryEntry, false));
    current = null;
  };

  for (let index = 0; index < effectiveEntries.length; index += 1) {
    const entry = effectiveEntries[index];
    if (!entry) continue;
    if (current && entryBusinessDate(current.segmentStart) !== entryBusinessDate(entry)) {
      closeCurrentAtBoundary(dayEndClockOut(current.segmentStart));
    }

    // The block keeps one break up to the entry that ends it; the midnight that closes the day ends it too.
    if (current?.segmentType === 'break' && leavesBreakRunning(entry) && !closesDayBefore(entry)) {
      current = withSourceEntry(current, entry);
      continue;
    }

    switch (entry.entryType) {
      case 'clock_in':
        if (current) {
          closeCurrentAtBoundary(entry);
        }
        current = startBlock(entry, entry.jobId ?? null);
        break;
      case 'break_start':
        if (!current) {
          break;
        }
        current = addClosedSegment(current, entry);
        current = {
          ...current,
          segmentType: 'break',
          segmentStart: entry,
        };
        break;
      case 'break_end':
        if (!current || current.segmentType !== 'break') {
          break;
        }

        current = addClosedSegment(current, entry);

        if (endsAtClockOut(effectiveEntries, index)) {
          current = { ...current, segmentStart: entry };
          break;
        }

        // Work without an end shows no time, so the block ends with its break before any clock-in of the
        // day, and at the midnight that closes the day.
        if (isFollowedByClockIn(effectiveEntries, index) || closesDayBefore(entry)) {
          blocks.push(cloneBlock(current, entry, false));
          current = null;
          break;
        }

        if ((entry.jobId ?? null) !== current.block.jobId) {
          blocks.push({ ...cloneBlock(current, entry, false), sharedBreakEndId: entry.id });
          current = startBlock(entry, entry.jobId ?? null);
        } else {
          current = {
            ...current,
            segmentType: 'work',
            segmentStart: entry,
          };
        }
        break;
      case 'clock_out':
        if (!current) {
          break;
        }
        current = addClosedSegment(current, entry);
        blocks.push(cloneBlock(current, entry, false));
        current = null;
        break;
    }
  }

  if (current) blocks.push(runningBlock(current));
  return blocks;
}

/** A person's recorded blocks; a block shorter than a minute is left out, as the day would show it as „08:15–08:15“. */
export function calculateCalendarWorkBlocks(entries: TimeEntry[]): CalendarWorkBlock[] {
  const effectiveEntries = getEffectiveTimeEntries(entries);
  const blocks = splitIntoBlocks(effectiveEntries);
  // Work that nothing ended runs only on its own day.
  const isShown = ({ isOpen, segments }: CalendarWorkBlock) => {
    const openSince = segments.at(-1)?.start;
    return !isOpen || (openSince !== undefined && isSameLocalDay(new Date(openSince), new Date()));
  };
  return withBreakDayPositions(blocks.filter(isShown), effectiveEntries);
}

/**
 * The shown blocks, a block shorter than a minute left out, each with its
 * place in the same person's counted presence that day and the time the day's
 * rule is resolved at: its last recorded entry, as the totals do, never an end
 * the calendar made up. The left-out blocks still count toward the steps.
 */
function withBreakDayPositions(
  blocks: CalendarWorkBlock[],
  sortedEntries: readonly TimeEntry[],
  now = Date.now(),
): CalendarWorkBlock[] {
  const entriesByDay = Map.groupBy(sortedEntries, personDayKey);
  type DayTotals = { shownMs: number; hiddenMs: number };
  const days = new Map<string, DayTotals>();
  const positioned = blocks.flatMap((block) => {
    const key = personDayKey(block.startEntry);
    const day = days.get(key) ?? { shownMs: 0, hiddenMs: 0 };
    const { countedMs } = breakPresence(block, block.end ? Date.parse(block.end) : now);
    days.set(key, day);
    if (isMomentary(block.start, block.end)) {
      day.hiddenMs += countedMs;
      return [];
    }
    const beforeMs = day.shownMs;
    day.shownMs += countedMs;
    return [{ block, key, day, beforeMs, countedMs }];
  });
  return positioned.map(({ block, key, day, beforeMs, countedMs }) => {
    const dayEntries = entriesByDay.get(key) ?? [];
    const beforeMinutes = beforeMs / 60_000;
    // The dialog adds these two values first. Give it the remainder of the exact day total
    // so three separately rounded durations cannot put the day just below a threshold.
    const throughMinutes = beforeMinutes + countedMs / 60_000;
    return {
      ...block,
      breakDayPosition: {
        countsTowardBreak: countedMs > 0 || (block.isOpen && block.startEntry.activityKind !== 'standby'),
        beforeMinutes,
        afterMinutes: day.shownMs / 60_000 - throughMinutes,
        hiddenMinutes: day.hiddenMs / 60_000,
      },
      dayEntries,
      breakPolicyAt: dayEntries.at(-1)?.timestamp ?? block.start,
    };
  });
}
