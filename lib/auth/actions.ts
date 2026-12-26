'use server';

import { updateTag } from 'next/cache';
import { cookies } from 'next/headers';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getAuthenticatedUser, readSessionToken, CACHE_TAGS } from '@/lib/data/cached';
import { logError } from '@/lib/logging';
import type { ActionResult } from '@/lib/action-result';
import { isTokenOfDeletedLogin, removeProfileFiles } from '@/lib/auth/account-erasure';
import { RESET_ADDRESS_COOKIE, RESET_ADDRESS_COOKIE_OPTIONS } from '@/lib/auth/address-cookies';
import { endReservedSubscriptions } from '@/lib/subscription/end';

/**
 * Invalidate the authenticated caller's cached profile.
 * Call this after upserting a profile from a client component. The identity is
 * taken from the verified session, never from the caller (SI-004).
 */
export async function invalidateProfileCache(): Promise<ActionResult<object, 'not_authenticated'>> {
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  updateTag(CACHE_TAGS.profile(user.id));
  return { success: true };
}

/**
 * Leaves the caller's own address for the reset form, which the password
 * change in the settings opens after it has signed out everywhere. The address
 * comes from the verified session, never from the caller, and travels in an
 * httpOnly cookie scoped to the form instead of its URL.
 */
export async function rememberPasswordResetAddress(): Promise<
  ActionResult<object, 'not_authenticated' | 'no_address'>
> {
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  if (!user.email) return { success: false, error: 'no_address' };
  (await cookies()).set(RESET_ADDRESS_COOKIE, user.email, RESET_ADDRESS_COOKIE_OPTIONS);
  return { success: true };
}

export type DeleteAccountResult = ActionResult;

/**
 * Deletes the current user's own login, once their access has ended in every
 * organization and they own none (`read_login_deletion_rule`). A person whom a
 * personnel record names keeps an emptied Auth row and their name in the
 * profile, because the company's records point at them; anyone else goes
 * completely. The database checks the rule again and erases the personal rows
 * inside the transaction of Auth's soft deletion
 * (`app_private.erase_deleted_login`), so a refusal leaves the login as it was.
 */
export async function deleteAccount(): Promise<DeleteAccountResult> {
  // Read first: checking a session that is gone clears it.
  const { token } = await readSessionToken(await createSupabaseServerClient());
  const user = await getAuthenticatedUser();
  if (!user) {
    // The first try went through and only its answer was lost.
    if (token && (await isTokenOfDeletedLogin(createSupabaseAdminClient(), token))) return { success: true };
    return { success: false, error: 'not_authenticated' };
  }

  const admin = createSupabaseAdminClient();

  const { data: rule, error: ruleError } = await admin.rpc('read_login_deletion_rule', {
    p_user_id: user.id,
  });
  if (rule === 'owns_organization') return { success: false, error: 'owns_organization' };
  if (rule === 'has_access') return { success: false, error: 'has_memberships' };
  if (ruleError || (rule !== 'keep_record' && rule !== 'erase')) {
    logError('deleteAccount: deletion rule read failed', ruleError);
    return { success: false, error: 'delete_failed' };
  }

  // A Checkout paid before the person's organization existed: Stripe never debits a deleted account.
  const ended = await endReservedSubscriptions(user.id);
  if (!ended.ok) return { success: false, error: ended.code };

  // Before the login: afterwards nobody could try again to remove a file that stayed.
  try {
    await removeProfileFiles(admin, user.id);
  } catch (failure) {
    logError('deleteAccount: profile files could not be removed', failure);
    return { success: false, error: 'delete_failed' };
  }

  // Pending invitations for this email stay: admins keep the full invitation
  // history of their organization, and open invites expire or are revoked.
  // Softly first for everyone: only that way asks the rule again, and it keeps new access out afterwards.
  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id, true);

  if (deleteError) {
    logError('deleteAccount: Auth user deletion failed', deleteError);
    return { success: false, error: 'delete_failed' };
  }

  if (rule === 'erase') {
    // The login and everything personal is gone already; a failure leaves an empty row the person cannot retry.
    const { error: rowError } = await admin.auth.admin.deleteUser(user.id);
    if (rowError) logError('deleteAccount: the emptied Auth row could not be removed', rowError);
  }

  return { success: true };
}
