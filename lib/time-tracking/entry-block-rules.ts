import { approvedInOrder, timeStartedAt } from '@/lib/time-accounts/legacy-intervals';
import { shiftsOf } from '@/lib/time-corrections/timeline-validation';
import type { z } from '@/lib/zod';
import type { saveEntryBlockInputSchema } from './action-schemas';
import { entryBusinessDate } from './closed-period-dates';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import {
  countsAsTime,
  getEffectiveTimeEntries,
  goesOnAsBreak,
  resumesAtBreakEnd,
  sortTimeEntries,
} from '@werkflow/domain/time-entries';
import { calculateCalendarWorkBlocks, splitIntoBlocks, type CalendarWorkBlock } from './calendar-blocks';
import { deriveCurrentClockState } from './helpers';
import type { TimeEntry } from './types';
import {
  countingInOrder,
  validateDayEntrySequence,
  validateManualEntries,
  validateTimestampUpdate,
} from './validation';
import type { TimeValidationFailure } from './validation-messages';
import { calculateBreakSessions, calculateWorkSessions, closesDayBefore } from './work-sessions';

// The rules of a direct change of a recorded block (entry-block-actions.ts).
// The day rules hold for the block as the save leaves it, never for a step
// between; a deletion takes one block and leaves the time of every other one.

export type BlockEdit = z.infer<typeof saveEntryBlockInputSchema>;

/** What a direct edit changes in the recorded entries. */
type RecordedChange = Pick<BlockEdit, 'changes' | 'removedIds'>;

/** The two entries each new break will be, as the day rules read them. */
export function newBreakEntries(edit: BlockEdit, blockEntry: TimeEntry): TimeEntry[][] {
  return edit.addedBreaks.map(({ start, end }, index) => [
    {
      ...blockEntry,
      id: `new-break-${index}-start`,
      entryType: 'break_start',
      timestamp: start,
      jobId: null,
      status: 'approved',
    },
    {
      ...blockEntry,
      id: `new-break-${index}-end`,
      entryType: 'break_end',
      timestamp: end,
      jobId: null,
      status: 'approved',
    },
  ]);
}

/** The recorded entries as the save leaves them, without its new breaks. */
export function keptEntries(recorded: readonly TimeEntry[], edit: RecordedChange): TimeEntry[] {
  const changes = new Map(edit.changes.map((change) => [change.id, change]));
  const removed = new Set(edit.removedIds);
  return recorded
    .filter((entry) => !removed.has(entry.id))
    .map((entry) => {
      const { timestamp, entryType, jobId } = changes.get(entry.id) ?? {};
      return {
        ...entry,
        timestamp: timestamp ?? entry.timestamp,
        entryType: entryType ?? entry.entryType,
        jobId: jobId === undefined ? entry.jobId : jobId,
      };
    });
}

/** Whether the entry starts work or goes on with it, and so names its job. */
const startsWork = ({ entryType }: TimeEntry) => entryType === 'clock_in' || entryType === 'break_end';

/** The entry after another one on its day, in time order. */
function nextOnDay(inOrder: readonly TimeEntry[], entry: TimeEntry): TimeEntry | undefined {
  const next = inOrder[inOrder.indexOf(entry) + 1];
  return next && entryBusinessDate(next) === entryBusinessDate(entry) ? next : undefined;
}

/**
 * Whether the save removes nothing but whole breaks, and takes no start from another block. A break
 * goes with the end recorded right after it on its day. That end stays where it becomes the block's
 * clock-out, and so does a clock-out that closed the break. A break that goes on now has no end yet.
 */
export function removesOnlyWholeBreaks(
  recorded: readonly TimeEntry[],
  { changes, removedIds }: RecordedChange,
  now = new Date(),
): boolean {
  const inOrder = sortTimeEntries(recorded.filter(countsAsTime));
  const removed = new Set(removedIds);
  const closing = new Set(changes.flatMap(({ id, entryType }) => (entryType === 'clock_out' ? [id] : [])));
  // The break end that starts the next block never goes, nor becomes the end of the one before. A start
  // still to come hides the block that runs now, so the day counts both as a whole and until now.
  const untilNow = getEffectiveTimeEntries(recorded, { referenceDate: now });
  const blocks = [...splitIntoBlocks(inOrder), ...splitIntoBlocks(untilNow)];
  const blockStarts = new Set(blocks.map(({ startEntry }) => startEntry.id));
  if (!closing.isDisjointFrom(blockStarts)) return false;
  const inWholeBreaks = inOrder.flatMap((breakStart) => {
    if (breakStart.entryType !== 'break_start' || !removed.has(breakStart.id)) return [];
    const end = nextOnDay(inOrder, breakStart);
    if (!end) return entryBusinessDate(breakStart) === formatBerlinLocalDate(now) ? [breakStart.id] : [];
    if (end.entryType === 'clock_out') return [breakStart.id];
    if (end.entryType !== 'break_end' || blockStarts.has(end.id)) return [];
    return closing.has(end.id) ? [breakStart.id] : [breakStart.id, end.id];
  });
  // Every removed entry belongs to such a break, and every such break goes whole.
  return removed.symmetricDifference(new Set(inWholeBreaks)).size === 0;
}

/** What deletes one block: the entries that go, and the ones another block needs, with their new type. */
type BlockDeletion = {
  changes: { id: string; entryType: 'clock_in' | 'clock_out'; jobId?: null }[];
  removedIds: string[];
};

/**
 * What deletes the block that starts with an entry, in the entered time that counts. An entry that
 * another block needs stays: the break end that starts the next block becomes its clock-in, the one
 * that ended the block before becomes its clock-out, and the clock-in of the next block stays as it
 * is. A block before that already lacked its end goes on lacking it.
 */
export function blockDeletion(
  startId: string,
  counted: readonly TimeEntry[],
): BlockDeletion | { error: 'stale_version' | 'invalid_input' | 'break_in_corrected_time' } {
  const inOrder = sortTimeEntries(counted.filter(countsAsTime));
  // As the calendar shows them: a start still to come ends no work that runs now.
  const blocks = splitIntoBlocks(getEffectiveTimeEntries(counted));
  const block = blocks.find(({ startEntry }) => startEntry.id === startId);
  const start = inOrder.find(({ id }) => id === startId);
  if (!block || !start) return { error: 'stale_version' };
  const startsOther = new Set(blocks.flatMap((other) => (other === block ? [] : [other.startEntry.id])));
  // The end of a day that the split puts on time that nothing ended is no recorded entry.
  const held = block.sourceEntries.filter((entry) => inOrder.includes(entry));

  // Work that runs on past midnight is more than the block the calendar shows of it.
  const next = inOrder[inOrder.findIndex((entry) => entry === held.at(-1)) + 1];
  const isCut = block.endEntry === null || !inOrder.includes(block.endEntry);
  // An end still to come is one that the calendar does not show yet.
  if (isCut && next && next.entryType !== 'clock_in')
    return { error: Date.parse(next.timestamp) > Date.now() ? 'stale_version' : 'invalid_input' };

  const changes: BlockDeletion['changes'] = held.flatMap(({ id, entryType }) =>
    entryType === 'break_end' && startsOther.has(id) ? [{ id, entryType: 'clock_in' as const }] : [],
  );
  const before = inOrder[inOrder.indexOf(start) - 1];
  const endBefore =
    start.entryType === 'break_end' ? start : resumesAtBreakEnd(before, start) ? before : null;
  if (endBefore) {
    // The database refuses a change of an entry that a correction replaced.
    if (endBefore.correctionApplicationId) return { error: 'break_in_corrected_time' };
    changes.push({ id: endBefore.id, entryType: 'clock_out', jobId: null });
  }
  return {
    changes,
    removedIds: held.map(({ id }) => id).filter((id) => !startsOther.has(id) && id !== endBefore?.id),
  };
}

type Stretch = [start: TimeEntry, end: TimeEntry | null, kind: string];

/** Pair first, including entries of the edited block that may end another block. */
function pairedWork(entries: readonly TimeEntry[]): Stretch[] {
  return calculateWorkSessions([...entries]).flatMap<Stretch>(({ clockIn, clockOut, isOrphan }) =>
    clockIn && !isOrphan ? [[clockIn, clockOut, clockIn.activityKind ?? 'work']] : [],
  );
}

function weekTime(entries: TimeEntry[]): Stretch[] {
  const breaks = calculateBreakSessions(entries).map<Stretch>(({ breakStart, breakEnd }) => [
    breakStart,
    breakEnd,
    'break',
  ]);
  return [...pairedWork(entries), ...breaks];
}

function approvedTime(entries: TimeEntry[]): Stretch[] {
  const approved = approvedInOrder(entries);
  return approved.flatMap<Stretch>((start, index) => {
    const end = approved[index + 1];
    if (!end || timeStartedAt(approved, index) !== 'ended') return [];
    return [[start, end, start.entryType === 'break_start' ? 'break' : (start.activityKind ?? 'work')]];
  });
}

/** A deletion may take its breaks and replace a shared boundary. A save preserves start identities too. */
function otherTime(stretches: Stretch[], without: ReadonlySet<string>, deletion = false): string {
  return JSON.stringify(
    stretches.flatMap(([start, end, kind]) => {
      const from = Date.parse(start.timestamp);
      const to = end ? Date.parse(end.timestamp) : null;
      if (without.has(start.id) || (deletion ? !end : from === to)) return [];
      return [[deletion ? null : start.id, from, to, start.jobId, kind]];
    }),
  );
}

/** Whether a deletion leaves every other block the work it counted before, and gives none new work. */
export function keepsOtherWork(
  deletion: BlockDeletion,
  startId: string,
  { recorded, kept }: { recorded: readonly TimeEntry[]; kept: readonly TimeEntry[] },
): boolean {
  const own = new Set([startId, ...deletion.removedIds]);
  return otherTime(pairedWork(recorded), own, true) === otherTime(pairedWork(kept), new Set(), true);
}

/** Resolve one block before the move. A partial edit must identify it by what changes. */
function ownStarts(edit: BlockEdit, shown: TimeEntry[][], blocks: CalendarWorkBlock[]): Set<string> {
  const named = new Set(edit.entries.map((entry) => entry.id));
  const changed = [...edit.changes.map((change) => change.id), ...edit.removedIds];
  const candidates = blocks.filter(({ sourceEntries, start, end }) =>
    changed.length
      ? changed.every((id) => sourceEntries.some((entry) => entry.id === id))
      : edit.addedBreaks.every(
          (pause) =>
            Date.parse(start) < Date.parse(pause.start) && (!end || Date.parse(pause.end) <= Date.parse(end)),
        ),
  );
  const exact = blocks.find(
    ({ sourceEntries }) =>
      named.symmetricDifference(new Set(sourceEntries.map((entry) => entry.id))).size === 0,
  );
  const own = exact ?? (candidates.length === 1 ? candidates[0] : undefined);
  // A separate clock-in can resume the same shift. Moving both recorded boundaries together
  // explicitly changes the break and the resumed work. A single shared entry never does.
  if (!own && edit.changes.length === 2 && changed.length === 2) {
    const [end, resume] = sortTimeEntries(shown.flat().filter((entry) => changed.includes(entry.id)));
    const [movedEnd, movedResume] = end && resume ? keptEntries([end, resume], edit) : [];
    if (resume && movedResume && resumesAtBreakEnd(end, resume) && resumesAtBreakEnd(movedEnd, movedResume)) {
      const pause = blocks.find((block) => block.endEntry?.id === end?.id)?.sourceEntries.at(-2);
      if (pause?.entryType === 'break_start') return new Set([pause.id, resume.id]);
    }
  }
  const starts = new Set(blocks.filter((block) => block !== own).map((block) => block.startEntry.id));
  return new Set(
    own?.sourceEntries.flatMap((entry) => {
      // A break end followed by the block's clock-out is internal even at midnight.
      const midnightEnd = entry.id === own.endEntry?.id && closesDayBefore(entry);
      return entry.canonicalSegmentId || starts.has(entry.id) || midnightEnd ? [] : [entry.id];
    }),
  );
}

type Counted = { week: TimeEntry[][]; period: TimeEntry[][] };

/** Explain a refusal only when a moved boundary proves which other entry it touches. */
function otherTimeReason(
  edit: BlockEdit,
  blocks: CalendarWorkBlock[],
  week: Stretch[],
): TimeValidationFailure {
  const general: TimeValidationFailure = { error: 'block_changes_other_time' };
  const times = new Map(edit.changes.map(({ id, timestamp }) => [id, timestamp]));
  const moved = blocks.flatMap((block) => {
    const time = times.get(block.startEntry.id);
    return time && Date.parse(time) !== Date.parse(block.startEntry.timestamp) ? [{ block, time }] : [];
  });
  const [move] = moved;
  if (!move || moved.length !== 1) return general;
  const { block, time } = move;
  const start = block.startEntry;
  const previous = blocks.find(({ endEntry }) => endEntry?.id === start.id);
  if (!previous || start.status !== 'approved') return general;
  if (start.entryType === 'break_end' && previous.sourceEntries.at(-2)?.status === 'approved')
    return { error: 'block_moves_shared_break_end' };

  // Two consecutive clock-ins: moving the second across the first gives the first its end.
  const earlier = previous.startEntry;
  if (
    start.entryType === 'clock_in' &&
    earlier.entryType === 'clock_in' &&
    earlier.status === 'approved' &&
    previous.sourceEntries.length === 2 &&
    !earlier.canonicalSegmentId &&
    !earlier.correctionApplicationId &&
    formatBerlinLocalDate(time) === entryBusinessDate(earlier) &&
    Date.parse(time) < Date.parse(earlier.timestamp) &&
    week.some(
      ([entry, end]) => entry.id === earlier.id && end && block.sourceEntries.some(({ id }) => id === end.id),
    )
  )
    return { error: 'block_contains_missing_end' };
  return general;
}

/** Why a save would change time counted from another start, or null when it preserves it. */
export function otherTimeRefusal(
  edit: BlockEdit,
  before: Counted,
  after: Counted,
  newBreaks: TimeEntry[][],
): TimeValidationFailure | null {
  const blocks = before.week.flatMap((day) => splitIntoBlocks(countingInOrder(day)));
  const own = ownStarts(edit, before.week, blocks);
  const saved = new Set([...own, ...newBreaks.flat().map((entry) => entry.id)]);
  // A clock-in moved to a break end still has its end when it resumes a completed shift.
  const ended = (time: Counted) => {
    const shifts = time.week.flatMap((day) => shiftsOf(countingInOrder(day), () => true));
    const closed = shifts.flatMap(({ entries, ended }) => (ended ? entries : []));
    return new Set(closed.filter((entry) => entry.entryType === 'clock_in').map((entry) => entry.id));
  };
  const week = after.week.flatMap(weekTime);
  // A new break explicitly interrupts the work at its time, even when a correction
  // moved that work there. Compare through the break to the original end. In the
  // Zeitkonto the break must interrupt the same start as in the week.
  const resumes = new Map(newBreaks.map(([pause, resume]) => [pause?.id, resume?.id]));
  const startId = ([start]: Stretch) => start.id;
  const weekByStart = resumes.size ? Map.groupBy(week, startId) : null;
  const throughBreaks = (time: Stretch[]) => {
    if (!weekByStart) return time;
    const byStart = time === week ? weekByStart : Map.groupBy(time, startId);
    return time.map<Stretch>(([start, end, kind]) => {
      if (kind !== 'work' || saved.has(start.id)) return [start, end, kind];
      let current = start;
      while (end) {
        const pause = end.id;
        const resume = resumes.get(pause);
        const next = resume && byStart.get(resume)?.[0];
        if (!next || !weekByStart.get(current.id)?.some(([, stop]) => stop?.id === pause)) break;
        [current, end] = next;
      }
      return [start, end, kind];
    });
  };
  const preserved =
    ended(before).isSubsetOf(ended(after)) &&
    otherTime(before.week.flatMap(weekTime), own) === otherTime(throughBreaks(week), saved) &&
    otherTime(before.period.flatMap(approvedTime), own) ===
      otherTime(throughBreaks(after.period.flatMap(approvedTime)), saved);
  return preserved ? null : otherTimeReason(edit, blocks, week);
}

/** The entry since which the person's clock runs: it reads today's entries as they are recorded, without corrections. */
function runningSince(recorded: readonly TimeEntry[]): TimeEntry | undefined {
  const { isClockedIn, statusStartedAt } = deriveCurrentClockState([...recorded]);
  return isClockedIn
    ? getEffectiveTimeEntries(recorded, { sameLocalDayOnly: true }).findLast(
        ({ entryType, timestamp }) => entryType !== 'clock_out' && timestamp === statusStartedAt,
      )
    : undefined;
}

/**
 * Why a change of one block may not leave the person's clock as it would, or null: it starts or stops
 * no time but that of the block. An earlier block of today that lacks its end would run again as soon
 * as nothing follows it, also under a live session, which hides it only until the session ends.
 * `shown` is the time of each touched day as the calendar shows it now, before the change.
 */
export function brokenClock(
  namedIds: ReadonlySet<string>,
  {
    recorded,
    kept,
    shown,
  }: { recorded: readonly TimeEntry[]; kept: readonly TimeEntry[]; shown: readonly TimeEntry[][] },
): TimeValidationFailure | { error: 'invalid_input' } | null {
  const [before, after] = [runningSince(recorded), runningSince(kept)];
  if (before?.id === after?.id) return null;
  // What runs from the entry where a block ends is the work after it, also where that entry is the block's.
  const bounds = new Set(
    shown
      .flatMap((entries) => splitIntoBlocks(getEffectiveTimeEntries(entries)))
      .flatMap(({ startEntry, endEntry }) => [startEntry.id, endEntry?.id]),
  );
  const [first] = sortTimeEntries(recorded.filter(({ id }) => namedIds.has(id)));
  const isOwn = ({ id }: TimeEntry) => namedIds.has(id) && (id === first?.id || !bounds.has(id));
  if (after && !isOwn(after)) {
    const block = shown
      .flatMap((entries) => calculateCalendarWorkBlocks(entries))
      .find(
        ({ startEntry, sourceEntries }) =>
          startEntry.id === after.id ||
          (after.entryType !== 'clock_in' && sourceEntries.some(({ id }) => id === after.id)),
      );
    return block
      ? { error: 'earlier_block_without_end', at: block.start }
      : { error: 'hidden_block_without_end' };
  }
  return before && !isOwn(before) ? { error: 'invalid_input' } : null;
}

/**
 * Why a new time may not go to a start without an end, or null. Such time counts nothing until a
 * correction adds its end, so its start stays on its day, before the next recorded time and outside
 * other work: anywhere else it would take the end of other time.
 */
function brokenMissingEnd(
  { changes }: RecordedChange,
  { recorded, kept }: { recorded: readonly TimeEntry[]; kept: readonly TimeEntry[] },
): TimeValidationFailure | null {
  const [before, after] = [recorded, kept].map((entries) => sortTimeEntries(entries.filter(countsAsTime)));
  if (!before || !after) return null;
  const isEnd = (entry: TimeEntry | undefined) => entry !== undefined && entry.entryType !== 'clock_in';
  for (const { id, timestamp } of changes) {
    const start = before.find((entry) => entry.id === id);
    const moved = after.find((entry) => entry.id === id);
    if (!timestamp || !start || !moved || !startsWork(start)) continue;
    const next = nextOnDay(before, start);
    if (
      isEnd(next) ||
      (next && resumesAtBreakEnd(start, next)) ||
      (closesDayBefore(start) && moved.entryType === 'clock_out')
    )
      continue;
    const nextAfter = after.find((entry) => entry.id === next?.id);
    if (
      entryBusinessDate(moved) !== entryBusinessDate(start) ||
      (nextAfter && Date.parse(moved.timestamp) >= Date.parse(nextAfter.timestamp))
    )
      return { error: 'start_without_end_moved' };
    if (isEnd(nextOnDay(after, moved))) return { error: 'sequence_clock_in_while_open', at: moved.timestamp };
  }
  return null;
}

/**
 * The last clock-in or break end before an instant, as `save_time_entry_block` looks for the work a
 * new break interrupts. Two of one type at one instant are both answered: the function may take either.
 */
function lastStartsBefore(entries: readonly TimeEntry[], instant: string): TimeEntry[] {
  const starts = sortTimeEntries(
    entries.filter(
      (entry) =>
        countsAsTime(entry) && startsWork(entry) && Date.parse(entry.timestamp) < Date.parse(instant),
    ),
  );
  const last = starts.at(-1);
  return starts.filter(
    ({ entryType, timestamp }) =>
      entryType === last?.entryType && Date.parse(timestamp) === Date.parse(last.timestamp),
  );
}

/**
 * Why a new break may not interrupt the time that counts there, or null. The break is for work. The
 * work after it is stored as plain work on the job of the last recorded start, also of one that a
 * correction replaced, so it must be what a correction left there. Where no correction changed the
 * start, the order of the day alone decides.
 */
function brokenInterruption(
  [breakStart, breakEnd]: readonly TimeEntry[],
  { kept, stored }: { kept: readonly TimeEntry[]; stored: readonly TimeEntry[] },
): TimeValidationFailure | null {
  const interrupted = breakEnd && lastStartsBefore(kept, breakEnd.timestamp).at(-1);
  if (!breakStart || !interrupted) return null;
  if (goesOnAsBreak(interrupted))
    return { error: 'sequence_break_start_not_working', at: breakStart.timestamp };
  const taken = lastStartsBefore(stored, breakEnd.timestamp);
  const isCorrected =
    interrupted.correctionApplicationId !== undefined ||
    taken.some((start) => !kept.some(({ id }) => id === start.id));
  const goesOnAsBefore =
    (interrupted.activityKind ?? 'work') === 'work' &&
    taken.length > 0 &&
    taken.every(
      (start) =>
        start.jobId === interrupted.jobId && entryBusinessDate(start) === entryBusinessDate(breakStart),
    );
  return goesOnAsBefore || !isCorrected ? null : { error: 'break_in_corrected_time' };
}

/**
 * The day rule a direct edit breaks, or null when every touched day keeps them. The entries are the
 * time that counts, with the approved corrections applied (`enteredTimeThatCounts`); `stored` are
 * the kept ones without them. The edit passed `removesOnlyWholeBreaks` before.
 */
export function brokenDayRule(
  edit: RecordedChange,
  days: ReadonlySet<string>,
  entries: { recorded: TimeEntry[]; kept: TimeEntry[]; stored: TimeEntry[]; newBreaks?: TimeEntry[][] },
  allowFutureTimestamps = false,
): TimeValidationFailure | null {
  const { recorded, kept, newBreaks = [] } = entries;
  const saved = [...kept, ...newBreaks.flat()];
  for (const { id, timestamp } of edit.changes) {
    const rule = timestamp ? validateTimestampUpdate(saved, id, new Date(timestamp), recorded) : null;
    if (rule && !rule.valid) return rule.failure;
  }
  const missingEnd = brokenMissingEnd(edit, entries);
  if (missingEnd) return missingEnd;
  for (const newBreak of newBreaks) {
    const others = saved.filter((entry) => !newBreak.includes(entry));
    const rule = validateManualEntries(others, newBreak, { allowFutureTimestamps });
    if (!rule.valid) return rule.failure;
    const interruption = brokenInterruption(newBreak, entries);
    if (interruption) return interruption;
  }
  // A save that only removes whole breaks or changes a job may leave a day that
  // was out of order before as it is.
  const keepsOrder =
    newBreaks.length === 0 && !edit.changes.some(({ timestamp, entryType }) => timestamp ?? entryType);
  for (const day of days) {
    const onDay = (entry: TimeEntry) => entryBusinessDate(entry) === day;
    const rule = validateDayEntrySequence(saved.filter(onDay), recorded.filter(onDay));
    if (!rule.valid && (!keepsOrder || validateDayEntrySequence(recorded.filter(onDay)).valid))
      return rule.failure;
  }
  return null;
}
