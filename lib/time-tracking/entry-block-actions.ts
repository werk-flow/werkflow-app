'use server';
import type { ActionResult } from '@/lib/action-result';
import { getAuthenticatedUser } from '@/lib/data/cached';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { z } from '@/lib/zod';
import { verifyCurrentMembership } from './action-access';
import { saveEntryBlockInputSchema } from './action-schemas';
import { saveCheckedEntryBlock } from './entry-block-save';
import { canManageEntries } from './helpers';
import { readOrganizationSettings } from './organization-settings-read';
import type { TimeValidationActionFailure } from './types';

/**
 * Saves a recorded block of the calendar's entry details whole or not at all:
 * its changed times, its new breaks and its removed breaks. Admin changes any
 * block, Büro an employee's; `entries` names every entry of the block with the
 * version the person saw, and a later one refuses the save.
 */
export async function saveEntryBlock(
  rawInput: z.input<typeof saveEntryBlockInputSchema>,
): Promise<ActionResult | TimeValidationActionFailure> {
  try {
    const parsed = saveEntryBlockInputSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const edit = parsed.data;
    const user = await getAuthenticatedUser();
    if (!user) return { success: false, error: 'not_authenticated' };

    const callerRole = await verifyCurrentMembership(edit.organizationId);
    if (!callerRole) return { success: false, error: 'not_a_member' };

    const admin = createSupabaseAdminClient();
    const [target, settings] = await Promise.all([
      loggedRead(
        'saveEntryBlock: organization_members read failed',
        admin
          .from('organization_members')
          .select('role')
          .eq('user_id', edit.userId)
          .eq('organization_id', edit.organizationId)
          .maybeSingle(),
      ),
      readOrganizationSettings(edit.organizationId),
    ]);
    if (target.error || !settings) return { success: false, error: 'load_failed' };
    if (!target.data) return { success: false, error: 'target_not_found' };
    if (!canManageEntries(callerRole, target.data.role, edit.userId === user.id))
      return { success: false, error: 'not_authorized' };
    if (settings.breakMode === 'automatic' && edit.addedBreaks.length > 0)
      return { success: false, error: 'break_mode_automatic' };

    return await saveCheckedEntryBlock(admin, { userId: user.id, role: callerRole }, edit);
  } catch (error) {
    logError('Unexpected error in saveEntryBlock:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
