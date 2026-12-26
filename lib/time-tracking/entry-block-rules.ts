import type { z } from '@/lib/zod';
import type { saveEntryBlockInputSchema } from './action-schemas';
import { entryBusinessDate } from './closed-period-dates';
import { countsAsTime, goesOnAsBreak, sortTimeEntries } from '@werkflow/domain/time-entries';
import type { TimeEntry } from './types';
import { validateDayEntrySequence, validateManualEntries, validateTimestampUpdate } from './validation';
import type { TimeValidationFailure } from './validation-messages';

// The day rules of saveEntryBlock (entry-block-actions.ts): they hold for the
// block as the save leaves it, never for a step between.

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

/** Whether the removed entries are whole breaks: each start goes with the end recorded right after it on its day. */
function removesWholeBreaks(recorded: readonly TimeEntry[], removedIds: readonly string[]): boolean {
  const removed = new Set(removedIds);
  const inOrder = sortTimeEntries(recorded.filter(countsAsTime));
  return inOrder.every((entry, index) => {
    if (!removed.has(entry.id)) return true;
    const counterpart =
      entry.entryType === 'break_start'
        ? { entry: inOrder[index + 1], entryType: 'break_end' }
        : { entry: inOrder[index - 1], entryType: 'break_start' };
    return (
      (entry.entryType === 'break_start' || entry.entryType === 'break_end') &&
      counterpart.entry?.entryType === counterpart.entryType &&
      entryBusinessDate(counterpart.entry) === entryBusinessDate(entry) &&
      removed.has(counterpart.entry.id)
    );
  });
}

/**
 * The last clock-in or break end before an instant, as `save_time_entry_block` looks for the work a
 * new break interrupts. Two of one type at one instant are both answered: the function may take either.
 */
function lastStartsBefore(entries: readonly TimeEntry[], instant: string): TimeEntry[] {
  const starts = sortTimeEntries(
    entries.filter(
      (entry) =>
        countsAsTime(entry) &&
        (entry.entryType === 'clock_in' || entry.entryType === 'break_end') &&
        Date.parse(entry.timestamp) < Date.parse(instant),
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
 * the kept ones without them.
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
    const rule = timestamp ? validateTimestampUpdate(saved, id, new Date(timestamp)) : null;
    if (rule && !rule.valid) return rule.failure;
  }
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
    newBreaks.length === 0 &&
    !edit.changes.some(({ timestamp, entryType }) => timestamp ?? entryType) &&
    removesWholeBreaks(recorded, edit.removedIds);
  for (const day of days) {
    const onDay = (entry: TimeEntry) => entryBusinessDate(entry) === day;
    const rule = validateDayEntrySequence(saved.filter(onDay), recorded.filter(onDay));
    if (!rule.valid && (!keepsOrder || validateDayEntrySequence(recorded.filter(onDay)).valid))
      return rule.failure;
  }
  return null;
}
