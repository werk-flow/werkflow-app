'use server';

// A member asks the Admin of an organization to delete their account and takes
// that back (docs/features/employee-management.md). Nothing is deleted here:
// the Admin ends the membership in the personnel record.

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canAdminister } from '@/lib/org/can-administer';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';

const PAGE_PATH = '/einstellungen/konto-sicherheit';

type AccountDeletionResult = ActionResult<
  object,
  'invalid_input' | 'not_authenticated' | 'not_a_member' | 'admin_cannot_request' | 'write_failed'
>;

/**
 * Asks for the caller's own account in the organization the card showed. A
 * repeat keeps the first request and its time. An Admin decides these requests,
 * so theirs would reach nobody else.
 */
export async function requestAccountDeletion(organizationId: string): Promise<AccountDeletionResult> {
  const parsedId = uuidSchema.safeParse(organizationId);
  if (!parsedId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsedId.data);
  if (!auth.success) return auth;
  const { orgId, userId, role } = auth.context;
  if (canAdminister(role)) return { success: false, error: 'admin_cannot_request' };

  const { error } = await createSupabaseAdminClient()
    .from('account_deletion_requests')
    .upsert(
      { organization_id: orgId, user_id: userId },
      { onConflict: 'organization_id,user_id', ignoreDuplicates: true },
    );
  if (error) {
    logError('requestAccountDeletion: request write failed', error);
    return { success: false, error: 'write_failed' };
  }
  revalidatePath(PAGE_PATH);
  return { success: true };
}

/** Takes back the caller's own request; without one there is nothing left to do. */
export async function withdrawAccountDeletionRequest(organizationId: string): Promise<AccountDeletionResult> {
  const parsedId = uuidSchema.safeParse(organizationId);
  if (!parsedId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsedId.data);
  if (!auth.success) return auth;

  const { error } = await createSupabaseAdminClient()
    .from('account_deletion_requests')
    .delete()
    .eq('organization_id', auth.context.orgId)
    .eq('user_id', auth.context.userId);
  if (error) {
    logError('withdrawAccountDeletionRequest: request delete failed', error);
    return { success: false, error: 'write_failed' };
  }
  revalidatePath(PAGE_PATH);
  return { success: true };
}
