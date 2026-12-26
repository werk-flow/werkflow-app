'use server';
import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { resolveActionContextFor, type ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { readCorrectionTimelineRevision } from '@/lib/time-corrections/timeline-server';
import type { z } from '@/lib/zod';
import { saveEntryBlockInputSchema } from './action-schemas';
import { timeEntryBatchFailure, touchesClosedTimePeriod } from './closed-periods';
import { readEditedBlock, refuseBlockEdit, type BlockRefusal } from './entry-block-checks';
import type { BlockEdit } from './entry-block-rules';
import { canManageEntries } from './helpers';
import { readOrganizationSettings } from './organization-settings-read';
import type { BreakPolicy } from './settings';

/**
 * How often a save reads and checks again after other time of the organization
 * was written between its check and its write.
 */
const SAVE_TRIES = 4;

/** Checks the edit against the time recorded now and writes it whole, or changes nothing. */
async function checkAndSaveBlock(
  admin: AdminClient,
  { userId, orgId, role }: ActionContext,
  edit: BlockEdit,
  breakPolicy: BreakPolicy,
): Promise<ActionResult | BlockRefusal> {
  for (let attempt = 1; attempt <= SAVE_TRIES; attempt += 1) {
    // Read before the time it stands for, so the function refuses a write that landed in between.
    const timeline = await readCorrectionTimelineRevision(orgId);
    if (!timeline.success) return { success: false, error: 'load_failed' };
    const block = await readEditedBlock(admin, edit);
    if (!block.success) return block;
    if (
      await touchesClosedTimePeriod(
        admin,
        orgId,
        block.written.map(({ timestamp }) => timestamp),
      )
    )
      return { success: false, error: 'period_closed' };
    const refusal = await refuseBlockEdit(admin, edit, block, { callerRole: role, breakPolicy });
    if (refusal) return refusal;
    const { error } = await admin.rpc('save_time_entry_block', {
      p_actor_id: userId,
      p_organization_id: orgId,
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
  return { success: false, error: 'update_failed' };
}

/**
 * Saves a recorded block of the calendar's entry details whole or not at all:
 * its changed times, its new breaks and its removed breaks. Admin changes any
 * block, Büro an employee's; `entries` names every entry of the block with the
 * version the person saw, and a later one refuses the save.
 */
export async function saveEntryBlock(
  rawInput: z.input<typeof saveEntryBlockInputSchema>,
): Promise<ActionResult | BlockRefusal> {
  try {
    const parsed = saveEntryBlockInputSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const edit = parsed.data;
    const caller = await resolveActionContextFor(edit.organizationId);
    if (!caller.success) return caller;
    const { userId, orgId, role } = caller.context;

    const admin = createSupabaseAdminClient();
    const [target, settings] = await Promise.all([
      loggedRead(
        'saveEntryBlock: organization_members read failed',
        admin
          .from('organization_members')
          .select('role')
          .eq('user_id', edit.userId)
          .eq('organization_id', orgId)
          .maybeSingle(),
      ),
      readOrganizationSettings(orgId),
    ]);
    if (target.error || !settings) return { success: false, error: 'load_failed' };
    if (!target.data) return { success: false, error: 'target_not_found' };
    if (!canManageEntries(role, target.data.role, edit.userId === userId))
      return { success: false, error: 'not_authorized' };

    return await checkAndSaveBlock(admin, caller.context, edit, settings);
  } catch (error) {
    logError('Unexpected error in saveEntryBlock:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
