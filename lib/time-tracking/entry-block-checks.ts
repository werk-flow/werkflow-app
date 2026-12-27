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
import type { z } from '@/lib/zod';
import type { deleteEntryBlockInputSchema } from './action-schemas';
import { splitIntoBlocks } from './calendar-blocks';
import {
  blockDeletion,
  brokenClock,
  brokenDayRule,
  keepsOtherWork,
  keptEntries,
  newBreakEntries,
  otherTimeRefusal,
  removesOnlyWholeBreaks,
  type BlockEdit,
} from './entry-block-rules';
import { getEffectiveTimeEntries } from '@werkflow/domain/time-entries';
import { readTouchedDays, refuseForeignJob, type WrittenEntry } from './entry-edit-checks';
import { hasOpenSession } from './helpers';
import type { BreakPolicy } from './settings';
import { toTimeEntries, type TimeEntry, type TimeValidationActionFailure } from './types';
import { dayBreakPolicy } from './weekly';
import { isInEntryWindow } from './work-sessions';

// The checks of saveEntryBlock and deleteEntry (entry-block-actions.ts) on
// the time recorded now; entry-block-rules.ts holds the rules. The action
// authorizes the caller first.

export type BlockRefusal = ActionFailure | TimeValidationActionFailure;

const blockRefusal = (error: string): ActionFailure => ({ success: false, error });

/** A recorded block as the person saw it. */
type NamedBlock = z.infer<typeof deleteEntryBlockInputSchema>;

/** Reads the named entries of the person, and refuses a foreign, missing or since changed one. */
async function readNamedEntries(
  admin: AdminClient,
  edit: NamedBlock,
): Promise<{ success: true; entries: TimeEntry[] } | ActionFailure> {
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
  if (edit.entries.some((entry) => !blockRows.has(entry.id))) return blockRefusal('entry_not_found');
  const isStale = edit.entries.some(
    (entry) => !isSameSourceVersion(entry.version, blockRows.get(entry.id)?.updated_at ?? ''),
  );
  return isStale ? blockRefusal('stale_version') : { success: true, entries: toTimeEntries(block.data) };
}

/** What a save changes in the block recorded now: its new breaks, and every entry it writes, before and after. */
type EditedBlock = { success: true; newBreaks: TimeEntry[][]; written: WrittenEntry[] };

/** The block a save changes, as it is recorded now. */
export async function readEditedBlock(
  admin: AdminClient,
  edit: BlockEdit,
  tooOld: (timestamp: string) => boolean,
): Promise<EditedBlock | ActionFailure> {
  const block = await readNamedEntries(admin, edit);
  if (!block.success) return block;
  const { entries: blockEntries } = block;
  const [blockEntry] = blockEntries;
  if (!blockEntry) return blockRefusal('entry_not_found');

  const recorded = new Map(blockEntries.map(({ id, timestamp }) => [id, Date.parse(timestamp)]));
  const writtenIds = [...edit.changes.map((change) => change.id), ...edit.removedIds];
  if (writtenIds.some((id) => !recorded.has(id))) return blockRefusal('invalid_input');
  if (
    edit.changes.some(
      ({ id, timestamp }) =>
        timestamp !== undefined && Date.parse(timestamp) !== recorded.get(id) && tooOld(timestamp),
    ) ||
    edit.addedBreaks.some(({ start, end }) => tooOld(start) || tooOld(end))
  )
    return blockRefusal('recorded_time_too_old');
  const newBreaks = newBreakEntries(edit, blockEntry);
  const writtenEntries = blockEntries.filter(({ id }) => writtenIds.includes(id));
  return {
    success: true,
    newBreaks,
    written: [...writtenEntries, ...keptEntries(writtenEntries, edit), ...newBreaks.flat()],
  };
}

/** What counts of the person on a day, as the week reads it: the entries, the stamped time and the corrections. */
const timeOnDay = (
  { organizationId, userId }: Pick<NamedBlock, 'organizationId' | 'userId'>,
  { window, stamped, applications }: StampedDay,
  entries: readonly TimeEntry[],
) =>
  correctedEntriesInWindow([...entries, ...stamped], applications, organizationId, window).filter(
    (entry) => entry.userId === userId,
  );

/**
 * Whether a new break lands on a day that counts by the automatic break rule, where a break by hand
 * is no break. The day is read as the week reads it, with the edit in it.
 */
function addsBreakToAutomaticDay(
  person: BlockEdit,
  days: readonly StampedDay[],
  after: { saved: readonly TimeEntry[]; newBreaks: readonly TimeEntry[][] },
  policy: BreakPolicy,
): boolean {
  return days.some((day) => {
    if (!after.newBreaks.flat().some((entry) => isInEntryWindow(entry, day.window))) return false;
    const entries = timeOnDay(person, day, after.saved);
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
  const days = await readTouchedDays(admin, { organizationId, userId }, written, true);
  if (!days) return blockRefusal('fetch_failed');
  const { dates, recorded, stampedDays, entered } = days;
  if (edit.entries.some(({ id }) => entered.isReplaced(id))) return blockRefusal('stale_version');
  const shared = entered.sharedWithCorrectedBreak(recorded);
  const newlyTimed = edit.changes.flatMap(({ id, timestamp }) => (timestamp ? [id] : []));
  if ([...newlyTimed, ...edit.removedIds].some((id) => shared.has(id)))
    return blockRefusal('break_in_corrected_time');
  if (!removesOnlyWholeBreaks(entered.counted(recorded), edit)) return blockRefusal('invalid_input');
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
  // A removed break can stop the work that starts at its end. The sentences of a refused clock are
  // about a deletion, so a save says only that it cannot be.
  const shown = stampedDays.map((day) => timeOnDay(edit, day, recorded));
  if (edit.removedIds.length > 0) {
    const ownIds = new Set([...edit.entries, ...newBreaks.flat()].map(({ id }) => id));
    if (brokenClock(ownIds, { recorded, kept: saved, shown })) return blockRefusal('invalid_input');
  }

  for (const jobId of new Set(edit.changes.flatMap((entry) => entry.jobId ?? []))) {
    const jobRefusal = await refuseForeignJob(admin, organizationId, jobId);
    if (jobRefusal) return jobRefusal;
  }
  const before = { week: shown, period: days.period(recorded) };
  const after = { week: stampedDays.map((day) => timeOnDay(edit, day, saved)), period: days.period(saved) };
  const refusal = otherTimeRefusal(edit, before, after, newBreaks);
  return refusal && { success: false, ...refusal };
}

/** The start of the block that the calendar shows with exactly the named entries now, if it still shows one. */
function startOfShownBlock(
  named: NamedBlock,
  recorded: readonly TimeEntry[],
  days: readonly StampedDay[],
): string | undefined {
  const namedIds = new Set(named.entries.map(({ id }) => id));
  return days
    .flatMap((day) => {
      const counting = getEffectiveTimeEntries(timeOnDay(named, day, recorded));
      const ids = new Set(counting.map(({ id }) => id));
      return splitIntoBlocks(counting).map(({ startEntry, sourceEntries }) => ({
        startId: startEntry.id,
        ids: new Set(sourceEntries.flatMap(({ id }) => (ids.has(id) ? [id] : []))),
      }));
    })
    .find(({ ids }) => ids.symmetricDifference(namedIds).size === 0)?.startId;
}

/** The change that deletes a block, and every entry it writes, before and after. */
type PlannedDeletion = {
  success: true;
  edit: Pick<BlockEdit, 'entries' | 'changes' | 'removedIds'>;
  written: WrittenEntry[];
};

/** Finds the named block in the time that counts now and works out what deletes it alone. */
export async function planBlockDeletion(
  admin: AdminClient,
  named: NamedBlock,
): Promise<PlannedDeletion | BlockRefusal> {
  const block = await readNamedEntries(admin, named);
  if (!block.success) return block;
  const days = await readTouchedDays(admin, named, block.entries);
  if (!days) return blockRefusal('fetch_failed');
  const { recorded, stampedDays, entered } = days;
  const startId = startOfShownBlock(named, recorded, stampedDays);
  if (!startId) return blockRefusal('stale_version');
  const counted = entered.counted(recorded);
  const deletion = blockDeletion(startId, counted);
  if ('error' in deletion) return blockRefusal(deletion.error);
  // An end that the calendar did not show yet, such as one in the future, was never the person's to delete.
  const namedIds = new Set(named.entries.map(({ id }) => id));
  if (deletion.removedIds.some((id) => !namedIds.has(id))) return blockRefusal('stale_version');
  const kept = keptEntries(recorded, deletion);
  if (!keepsOtherWork(deletion, startId, { recorded: counted, kept: entered.counted(kept) }))
    return blockRefusal('stale_version');
  const shown = stampedDays.map((day) => timeOnDay(named, day, recorded));
  const clock = brokenClock(namedIds, { recorded, kept, shown });
  if (clock) return { success: false, ...clock };

  const writtenIds = new Set([...deletion.changes.map(({ id }) => id), ...deletion.removedIds]);
  const written = recorded.filter(({ id }) => writtenIds.has(id));
  const versions = new Map([
    ...written.map(({ id, updatedAt }) => [id, updatedAt] as const),
    ...named.entries.map(({ id, version }) => [id, version] as const),
  ]);
  return {
    success: true,
    edit: { entries: [...versions].map(([id, version]) => ({ id, version })), ...deletion },
    written: [...written, ...keptEntries(written, deletion)],
  };
}
