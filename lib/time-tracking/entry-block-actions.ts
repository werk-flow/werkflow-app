'use server';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { resolveActionContextFor, type ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { readCorrectionTimelineRevision } from '@/lib/time-corrections/timeline-server';
import type { z } from '@/lib/zod';
import { deleteEntryBlockInputSchema, recordingTimeLimit, saveEntryBlockInputSchema } from './action-schemas';
import { timeEntryBatchFailure, touchesClosedTimePeriod } from './closed-periods';
import { planBlockDeletion, readEditedBlock, refuseBlockEdit, type BlockRefusal } from './entry-block-checks';
import type { BlockEdit } from './entry-block-rules';
import { canManageEntries } from './helpers';
import { readOrganizationSettings } from './organization-settings-read';
import type { BreakPolicy } from './settings';

/**
 * How often a save reads and checks again after other time of the organization
 * was written between its check and its write.
 */
const SAVE_TRIES = 4;

/** The checked change of a block as `save_time_entry_block` takes it. */
const blockWrite = (
  { entries, changes, removedIds }: Pick<BlockEdit, 'entries' | 'changes' | 'removedIds'>,
  addedBreaks: BlockEdit['addedBreaks'] = [],
) => ({
  p_versions: entries.map(({ id, version }) => ({ id, updated_at: version })),
  p_changes: changes.map(({ id, timestamp, entryType, jobId }) => ({
    id,
    ...(timestamp === undefined ? {} : { timestamp }),
    ...(entryType === undefined ? {} : { entry_type: entryType }),
    ...(jobId === undefined ? {} : { job_id: jobId }),
  })),
  p_added: addedBreaks.flatMap(({ start, end }) => [
    { entry_type: 'break_start', timestamp: start },
    { entry_type: 'break_end', timestamp: end },
  ]),
  p_removed_ids: removedIds,
});

/** Checks the edit against the time recorded now and writes it whole, or changes nothing. */
async function checkAndSaveBlock(
  admin: AdminClient,
  { userId, orgId, role }: ActionContext,
  edit: BlockEdit,
  breakPolicy: BreakPolicy,
): Promise<ActionResult | BlockRefusal> {
  const tooOld = recordingTimeLimit();
  for (let attempt = 1; attempt <= SAVE_TRIES; attempt += 1) {
    // Read before the time it stands for, so the function refuses a write that landed in between.
    const timeline = await readCorrectionTimelineRevision(orgId);
    if (!timeline.success) return { success: false, error: 'load_failed' };
    const block = await readEditedBlock(admin, edit, tooOld);
    if (!block.success) return block;
    if (await touchesClosedTimePeriod(admin, orgId, block.written))
      return { success: false, error: 'period_closed' };
    const refusal = await refuseBlockEdit(admin, edit, block, { callerRole: role, breakPolicy });
    if (refusal) return refusal;
    const { error } = await admin.rpc('save_time_entry_block', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_user_id: edit.userId,
      p_timeline_revision: timeline.revision,
      ...blockWrite(edit, edit.addedBreaks),
    });
    if (!error) return { success: true };
    if (error.message !== 'timeline_changed')
      return timeEntryBatchFailure('Error saving a recorded block:', error, 'update_failed');
  }
  return { success: false, error: 'update_failed' };
}

/** Why the caller may not write a person's blocks, or null when they may. */
async function refuseBlockWriter(
  admin: AdminClient,
  { userId, orgId, role }: ActionContext,
  personId: string,
): Promise<ActionFailure | null> {
  const target = await loggedRead(
    'refuseBlockWriter: organization_members read failed',
    admin
      .from('organization_members')
      .select('role')
      .eq('user_id', personId)
      .eq('organization_id', orgId)
      .maybeSingle(),
  );
  if (target.error) return { success: false, error: 'load_failed' };
  if (!target.data) return { success: false, error: 'target_not_found' };
  return canManageEntries(role, target.data.role, personId === userId)
    ? null
    : { success: false, error: 'not_authorized' };
}

/**
 * Saves a recorded block of the calendar's entry details whole or not at all:
 * its changed times, its new breaks and its removed breaks. Admin changes any
 * block, Büro an employee's; `entries` names every entry of the block with the
 * version the person saw, and a later one refuses the save.
 */
// separate-writes: one-write-retried — save_time_entry_block writes the whole block in one transaction; a try refused with timeline_changed has written nothing, and the next one checks the time recorded since.
export async function saveEntryBlock(
  rawInput: z.input<typeof saveEntryBlockInputSchema>,
): Promise<ActionResult | BlockRefusal> {
  try {
    const parsed = saveEntryBlockInputSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const edit = parsed.data;
    const caller = await resolveActionContextFor(edit.organizationId);
    if (!caller.success) return caller;

    const admin = createSupabaseAdminClient();
    const [refusal, settings] = await Promise.all([
      refuseBlockWriter(admin, caller.context, edit.userId),
      readOrganizationSettings(caller.context.orgId),
    ]);
    if (refusal) return refusal;
    if (!settings) return { success: false, error: 'load_failed' };
    return await checkAndSaveBlock(admin, caller.context, edit, settings);
  } catch (error) {
    logError('Unexpected error in saveEntryBlock:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Deletes one recorded block of the calendar, and nothing another block needs: a break end that the
 * next block starts with stays as its clock-in. Admin deletes any block, Büro an employee's;
 * `entries` names every recorded entry of the block with the version the person saw, and a block that
 * changed since is refused. It keeps the name pending-only-writes.json reviewed this write under.
 */
export async function deleteEntry(
  rawInput: z.input<typeof deleteEntryBlockInputSchema>,
): Promise<ActionResult | BlockRefusal> {
  try {
    const parsed = deleteEntryBlockInputSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const named = parsed.data;
    const caller = await resolveActionContextFor(named.organizationId);
    if (!caller.success) return caller;
    const { userId, orgId } = caller.context;

    const admin = createSupabaseAdminClient();
    const refusal = await refuseBlockWriter(admin, caller.context, named.userId);
    if (refusal) return refusal;

    // Read before the time it stands for, so the function refuses a write that landed in between.
    const timeline = await readCorrectionTimelineRevision(orgId);
    if (!timeline.success) return { success: false, error: 'load_failed' };
    const deletion = await planBlockDeletion(admin, named);
    if (!deletion.success) return deletion;
    const { edit, written } = deletion;
    if (await touchesClosedTimePeriod(admin, orgId, written))
      return { success: false, error: 'period_closed' };
    const { error } = await admin.rpc('save_time_entry_block', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_user_id: named.userId,
      p_timeline_revision: timeline.revision,
      ...blockWrite(edit),
    });
    if (!error) return { success: true };
    // Other time of the organization was written in between: nothing is deleted, and a new try checks it.
    if (error.message === 'timeline_changed') return { success: false, error: 'delete_failed' };
    return timeEntryBatchFailure('Error deleting a recorded block:', error, 'delete_failed');
  } catch (error) {
    logError('Unexpected error in deleteEntry:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
