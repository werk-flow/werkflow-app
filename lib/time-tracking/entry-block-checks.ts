import 'server-only';
import type { ActionFailure } from '@/lib/action-result';
import { canAdminister } from '@/lib/org/can-administer';
import type { OrgRole } from '@/lib/roles';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { addsWorkOnStampedTime } from '@/lib/time-corrections/added-overlap';
import type { StampedDay } from '@/lib/time-corrections/added-overlap-read';
import { correctedEntriesInWindow } from '@/lib/time-corrections/projection';
import { isSameSourceVersion } from '@/lib/time-corrections/types';
import { brokenDayRule, keptEntries, newBreakEntries, type BlockEdit } from './entry-block-rules';
import { readTouchedDays, refuseForeignJob, type WrittenEntry } from './entry-edit-checks';
import { hasOpenSession } from './helpers';
import type { BreakPolicy } from './settings';
import { toTimeEntries, type TimeEntry, type TimeValidationActionFailure } from './types';
import { dayBreakPolicy } from './weekly';

// The checks of saveEntryBlock (entry-block-actions.ts) on the time recorded
// now; entry-block-rules.ts holds the day rules. The action authorizes the
// caller first.

export type BlockRefusal = ActionFailure | TimeValidationActionFailure;

const blockRefusal = (error: string): ActionFailure => ({ success: false, error });

/** What a save changes in the block recorded now: its new breaks, and every entry it writes, before and after. */
type EditedBlock = { success: true; newBreaks: TimeEntry[][]; written: WrittenEntry[] };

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
  const blockEntries = toTimeEntries(block.data);
  const [blockEntry] = blockEntries;
  if (!blockEntry || edit.entries.some((entry) => !blockRows.has(entry.id)))
    return blockRefusal('entry_not_found');
  const isStale = edit.entries.some(
    (entry) => !isSameSourceVersion(entry.version, blockRows.get(entry.id)?.updated_at ?? ''),
  );
  if (isStale) return blockRefusal('stale_version');

  const writtenIds = [...edit.changes.map((change) => change.id), ...edit.removedIds];
  if (writtenIds.some((id) => !blockRows.has(id))) return blockRefusal('invalid_input');
  const newBreaks = newBreakEntries(edit, blockEntry);
  const writtenEntries = blockEntries.filter(({ id }) => writtenIds.includes(id));
  return {
    success: true,
    newBreaks,
    written: [...writtenEntries, ...keptEntries(writtenEntries, edit), ...newBreaks.flat()],
  };
}

/**
 * Whether a new break lands on a day that counts by the automatic break rule, where a break by hand
 * is no break. The day is read as the week reads it, with the edit in it.
 */
function addsBreakToAutomaticDay(
  { organizationId, userId }: BlockEdit,
  days: readonly StampedDay[],
  after: { saved: readonly TimeEntry[]; newBreaks: readonly TimeEntry[][] },
  policy: BreakPolicy,
): boolean {
  return days.some(({ window, stamped, applications }) => {
    const { fromMs, toMs } = window;
    const isOnDay = ({ timestamp }: TimeEntry) =>
      Date.parse(timestamp) >= fromMs && Date.parse(timestamp) <= toMs;
    if (!after.newBreaks.flat().some(isOnDay)) return false;
    const entries = correctedEntriesInWindow(
      [...after.saved, ...stamped],
      applications,
      organizationId,
      window,
    ).filter((entry) => entry.userId === userId);
    return dayBreakPolicy(policy, entries, hasOpenSession(entries)).breakMode === 'automatic';
  });
}

/** The rule of a touched day or of a job the edit breaks, or null when it may be written. */
export async function refuseBlockEdit(
  admin: AdminClient,
  edit: BlockEdit,
  { newBreaks, written }: EditedBlock,
  { callerRole, breakPolicy }: { callerRole: OrgRole; breakPolicy: BreakPolicy },
): Promise<BlockRefusal | null> {
  const { organizationId, userId } = edit;
  const days = await readTouchedDays(admin, { organizationId, userId }, written);
  if (!days) return blockRefusal('fetch_failed');
  const { dates, recorded, stampedDays, entered } = days;
  if (edit.entries.some(({ id }) => entered.isReplaced(id))) return blockRefusal('stale_version');
  const shared = entered.sharedWithCorrectedBreak(recorded);
  const newlyTimed = edit.changes.flatMap(({ id, timestamp }) => (timestamp ? [id] : []));
  if ([...newlyTimed, ...edit.removedIds].some((id) => shared.has(id)))
    return blockRefusal('break_in_corrected_time');
  const kept = keptEntries(recorded, edit);
  const saved = [...kept, ...newBreaks.flat()];
  if (addsBreakToAutomaticDay(edit, stampedDays, { saved, newBreaks }, breakPolicy))
    return blockRefusal('break_mode_automatic');
  // An overlap comes before the order of the day: it names the cause when a change breaks both.
  const change = { organizationId, userId, before: recorded, after: saved, now: Date.now() };
  if (stampedDays.some((day) => addsWorkOnStampedTime({ ...change, ...day })))
    return blockRefusal('overlapping_time_block');
  const rule = brokenDayRule(
    edit,
    dates,
    { recorded: entered.counted(recorded), kept: entered.counted(kept), stored: kept, newBreaks },
    canAdminister(callerRole),
  );
  if (rule) return { success: false, ...rule };

  for (const jobId of new Set(edit.changes.flatMap((entry) => entry.jobId ?? []))) {
    const jobRefusal = await refuseForeignJob(admin, organizationId, jobId);
    if (jobRefusal) return jobRefusal;
  }
  return null;
}
