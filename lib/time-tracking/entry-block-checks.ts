import 'server-only';
import type { ActionFailure } from '@/lib/action-result';
import { canAdminister } from '@/lib/org/can-administer';
import type { OrgRole } from '@/lib/roles';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { changeAddsWorkOnStampedTime } from '@/lib/time-corrections/added-overlap-read';
import { isSameSourceVersion } from '@/lib/time-corrections/types';
import { formatBerlinLocalDate, getLocalDayEnd } from '@werkflow/domain/berlin';
import { brokenDayRule, keptEntries, newBreakEntries, type BlockEdit } from './entry-block-rules';
import { getUserEntriesOnDays, refuseForeignJob } from './entry-edit-checks';
import { toTimeEntries, type TimeEntry, type TimeValidationActionFailure } from './types';

// The checks of saveEntryBlock (entry-block-actions.ts) on the time recorded
// now; entry-block-rules.ts holds the day rules. The action authorizes the
// caller first.

export type BlockRefusal = ActionFailure | TimeValidationActionFailure;

const blockRefusal = (error: string): ActionFailure => ({ success: false, error });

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
