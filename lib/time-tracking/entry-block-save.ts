import 'server-only';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { canAdminister } from '@/lib/org/can-administer';
import type { OrgRole } from '@/lib/roles';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { changeAddsWorkOnStampedTime } from '@/lib/time-corrections/added-overlap-read';
import { readCorrectionTimelineRevision } from '@/lib/time-corrections/timeline-server';
import { isSameSourceVersion } from '@/lib/time-corrections/types';
import type { z } from '@/lib/zod';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { saveEntryBlockInputSchema } from './action-schemas';
import { timeEntryBatchFailure, touchesClosedTimePeriod } from './closed-periods';
import { getUserEntriesOnDays, refuseForeignJob } from './entry-edit-checks';
import { toTimeEntries, type TimeEntry, type TimeValidationActionFailure } from './types';
import { validateDayEntrySequence, validateManualEntries, validateTimestampUpdate } from './validation';
import type { TimeValidationFailure } from './validation-messages';

// The save of a recorded block (saveEntryBlock in entry-block-actions.ts): the
// day rules are checked on the block as the save leaves it, never on a step
// between, and one database function writes it. The action authorizes the
// caller first.

type BlockEdit = z.infer<typeof saveEntryBlockInputSchema>;
type BlockRefusal = ActionFailure | TimeValidationActionFailure;

const refused = (error: string): ActionFailure => ({ success: false, error });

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
  // A save that only removes a break or changes a job may leave a day that was
  // out of order before as it is.
  const movesTime =
    newBreaks.length > 0 || edit.changes.some(({ timestamp, entryType }) => timestamp ?? entryType);
  for (const day of days) {
    const onDay = (entry: TimeEntry) => formatBerlinLocalDate(entry.timestamp) === day;
    const rule = validateDayEntrySequence(saved.filter(onDay));
    if (!rule.valid && (movesTime || validateDayEntrySequence(recorded.filter(onDay)).valid))
      return rule.failure;
  }
  return null;
}

/** The refusal of the edit against the time recorded now, or null when it may be written. */
async function refuseBlockEdit(
  admin: AdminClient,
  edit: BlockEdit,
  callerRole: OrgRole,
): Promise<BlockRefusal | null> {
  const { organizationId, userId } = edit;
  const block = await readInBatches(
    edit.entries.map((entry) => entry.id),
    (batch) =>
      admin
        .from('time_entries')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('user_id', userId)
        .in('id', [...batch]),
  );
  if (block.error) return refused('load_failed');
  const blockRows = new Map(block.data.map((row) => [row.id, row]));
  const [blockEntry] = toTimeEntries(block.data);
  if (!blockEntry || edit.entries.some((entry) => !blockRows.has(entry.id)))
    return refused('entry_not_found');
  const isStale = edit.entries.some(
    (entry) => !isSameSourceVersion(entry.version, blockRows.get(entry.id)?.updated_at ?? ''),
  );
  if (isStale) return refused('stale_version');

  const writtenIds = [...edit.changes.map((change) => change.id), ...edit.removedIds];
  if (writtenIds.some((id) => !blockRows.has(id))) return refused('invalid_input');
  const newBreaks = newBreakEntries(edit, blockEntry);
  const writtenTimes = [
    ...writtenIds.flatMap((id) => blockRows.get(id)?.timestamp ?? []),
    ...edit.changes.flatMap((change) => change.timestamp ?? []),
    ...newBreaks.flat().map((entry) => entry.timestamp),
  ];
  if (await touchesClosedTimePeriod(admin, organizationId, writtenTimes)) return refused('period_closed');

  const days = new Map(writtenTimes.map((time) => [formatBerlinLocalDate(time), new Date(time)]));
  const dayRows = await getUserEntriesOnDays(admin, userId, organizationId, [...days.values()]);
  if (!dayRows) return refused('fetch_failed');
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
  if (await changeAddsWorkOnStampedTime(admin, change)) return refused('overlapping_time_block');

  for (const jobId of new Set(edit.changes.flatMap((entry) => entry.jobId ?? []))) {
    const jobRefusal = await refuseForeignJob(admin, organizationId, jobId);
    if (jobRefusal) return jobRefusal;
  }
  return null;
}

/**
 * How often a save reads and checks again after other time of the organization
 * was written between its check and its write.
 */
const SAVE_TRIES = 4;

/** Checks the edit against the time recorded now and writes it whole, or changes nothing. */
export async function saveCheckedEntryBlock(
  admin: AdminClient,
  caller: { userId: string; role: OrgRole },
  edit: BlockEdit,
): Promise<ActionResult | BlockRefusal> {
  for (let attempt = 1; attempt <= SAVE_TRIES; attempt += 1) {
    // Read before the time it stands for, so the function refuses a write that landed in between.
    const timeline = await readCorrectionTimelineRevision(edit.organizationId);
    if (!timeline.success) return refused('load_failed');
    const refusal = await refuseBlockEdit(admin, edit, caller.role);
    if (refusal) return refusal;
    const { error } = await admin.rpc('save_time_entry_block', {
      p_actor_id: caller.userId,
      p_organization_id: edit.organizationId,
      p_user_id: edit.userId,
      p_timeline_revision: timeline.revision,
      p_versions: edit.entries.map(({ id, version }) => ({ id, updated_at: version })),
      p_changes: edit.changes.map(({ id, timestamp, entryType, jobId }) => ({
        id,
        ...(timestamp === undefined ? {} : { timestamp }),
        ...(entryType === undefined ? {} : { entry_type: entryType }),
        ...(jobId === undefined ? {} : { job_id: jobId }),
      })),
      p_added: edit.addedBreaks.flatMap(({ start, end }) => [
        { entry_type: 'break_start', timestamp: start },
        { entry_type: 'break_end', timestamp: end },
      ]),
      p_removed_ids: edit.removedIds,
    });
    if (!error) return { success: true };
    if (error.message !== 'timeline_changed')
      return timeEntryBatchFailure('Error saving a recorded block:', error, 'update_failed');
  }
  return refused('update_failed');
}
