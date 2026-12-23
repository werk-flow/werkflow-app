import 'server-only';
import type { ActionFailure } from '@/lib/action-result';
import { canAdminister } from '@/lib/org/can-administer';
import type { OrgRole } from '@/lib/roles';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { changeAddsWorkOnStampedTime } from '@/lib/time-corrections/added-overlap-read';
import { isSameSourceVersion } from '@/lib/time-corrections/types';
import type { z } from '@/lib/zod';
import { formatBerlinLocalDate, getLocalDayEnd } from '@werkflow/domain/berlin';
import type { saveEntryBlockInputSchema } from './action-schemas';
import { getUserEntriesOnDays, refuseForeignJob } from './entry-edit-checks';
import { countsAsTime, sortTimeEntries } from './effective-entries';
import { toTimeEntries, type TimeEntry, type TimeValidationActionFailure } from './types';
import { validateDayEntrySequence, validateManualEntries, validateTimestampUpdate } from './validation';
import type { TimeValidationFailure } from './validation-messages';

// The checks of saveEntryBlock (entry-block-actions.ts) on the time recorded
// now: the day rules hold for the block as the save leaves it, never for a step
// between. The action authorizes the caller first.

export type BlockEdit = z.infer<typeof saveEntryBlockInputSchema>;
export type BlockRefusal = ActionFailure | TimeValidationActionFailure;

const blockRefusal = (error: string): ActionFailure => ({ success: false, error });

/** The two entries each new break will be, as the day rules read them. */
function newBreakEntries(edit: BlockEdit, blockEntry: TimeEntry): TimeEntry[][] {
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
function keptEntries(recorded: readonly TimeEntry[], edit: BlockEdit): TimeEntry[] {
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

/** Whether the removed entries are whole breaks: each start goes with the end recorded right after it. */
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
      removed.has(counterpart.entry.id)
    );
  });
}

/** The day rule the saved block breaks, or null when every touched day keeps them. */
function brokenDayRule(
  edit: BlockEdit,
  days: ReadonlySet<string>,
  entries: { recorded: TimeEntry[]; kept: TimeEntry[]; newBreaks: TimeEntry[][] },
  allowFutureTimestamps: boolean,
): TimeValidationFailure | null {
  const { recorded, kept, newBreaks } = entries;
  const saved = [...kept, ...newBreaks.flat()];
  for (const { id, timestamp } of edit.changes) {
    const rule = timestamp ? validateTimestampUpdate(saved, id, new Date(timestamp)) : null;
    if (rule && !rule.valid) return rule.failure;
  }
  for (const newBreak of newBreaks) {
    const others = saved.filter((entry) => !newBreak.includes(entry));
    const rule = validateManualEntries(others, newBreak, { allowFutureTimestamps });
    if (!rule.valid) return rule.failure;
  }
  // A save that only removes whole breaks or changes a job may leave a day that
  // was out of order before as it is.
  const keepsOrder =
    newBreaks.length === 0 &&
    !edit.changes.some(({ timestamp, entryType }) => timestamp ?? entryType) &&
    removesWholeBreaks(recorded, edit.removedIds);
  for (const day of days) {
    const onDay = (entry: TimeEntry) => formatBerlinLocalDate(entry.timestamp) === day;
    const rule = validateDayEntrySequence(saved.filter(onDay));
    if (!rule.valid && (!keepsOrder || validateDayEntrySequence(recorded.filter(onDay)).valid))
      return rule.failure;
  }
  return null;
}

/** What a save changes in the block recorded now: its new breaks, and every time it reads or writes. */
type EditedBlock = { success: true; newBreaks: TimeEntry[][]; writtenTimes: string[] };

/** Reads the named entries of the person, and refuses a foreign, missing or since changed one. */
export async function readEditedBlock(
  admin: AdminClient,
  edit: BlockEdit,
): Promise<EditedBlock | ActionFailure> {
  const block = await readInBatches(
    edit.entries.map((entry) => entry.id),
    (batch) =>
      admin
        .from('time_entries')
        .select('*')
        .eq('organization_id', edit.organizationId)
        .eq('user_id', edit.userId)
        .in('id', [...batch]),
  );
  if (block.error) return blockRefusal('load_failed');
  const blockRows = new Map(block.data.map((row) => [row.id, row]));
  const [blockEntry] = toTimeEntries(block.data);
  if (!blockEntry || edit.entries.some((entry) => !blockRows.has(entry.id)))
    return blockRefusal('entry_not_found');
  const isStale = edit.entries.some(
    (entry) => !isSameSourceVersion(entry.version, blockRows.get(entry.id)?.updated_at ?? ''),
  );
  if (isStale) return blockRefusal('stale_version');

  const writtenIds = [...edit.changes.map((change) => change.id), ...edit.removedIds];
  if (writtenIds.some((id) => !blockRows.has(id))) return blockRefusal('invalid_input');
  const newBreaks = newBreakEntries(edit, blockEntry);
  return {
    success: true,
    newBreaks,
    writtenTimes: [
      ...writtenIds.flatMap((id) => blockRows.get(id)?.timestamp ?? []),
      ...edit.changes.flatMap((change) => change.timestamp ?? []),
      ...newBreaks.flat().map((entry) => entry.timestamp),
    ],
  };
}

/** The rule of a touched day or of a job the edit breaks, or null when it may be written. */
export async function refuseBlockEdit(
  admin: AdminClient,
  edit: BlockEdit,
  { newBreaks, writtenTimes }: EditedBlock,
  callerRole: OrgRole,
): Promise<BlockRefusal | null> {
  const { organizationId, userId } = edit;
  const days = new Map(writtenTimes.map((time) => [formatBerlinLocalDate(time), new Date(time)]));
  // A clock-out at midnight lies on the next day and closes the written one.
  const dayRows = await getUserEntriesOnDays(
    admin,
    userId,
    organizationId,
    [...days.values()].flatMap((day) => [day, new Date(getLocalDayEnd(day).getTime() + 1)]),
  );
  if (!dayRows) return blockRefusal('fetch_failed');
  const recorded = toTimeEntries(dayRows);
  const kept = keptEntries(recorded, edit);
  const rule = brokenDayRule(
    edit,
    new Set(days.keys()),
    { recorded, kept, newBreaks },
    canAdminister(callerRole),
  );
  if (rule) return { success: false, ...rule };

  const change = {
    organizationId,
    userId,
    days: [...days.values()],
    before: recorded,
    after: [...kept, ...newBreaks.flat()],
  };
  if (await changeAddsWorkOnStampedTime(admin, change)) return blockRefusal('overlapping_time_block');

  for (const jobId of new Set(edit.changes.flatMap((entry) => entry.jobId ?? []))) {
    const jobRefusal = await refuseForeignJob(admin, organizationId, jobId);
    if (jobRefusal) return jobRefusal;
  }
  return null;
}
