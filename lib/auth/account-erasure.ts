import 'server-only';

import { isAuthSessionMissingError } from '@supabase/supabase-js';

import { AuthUnavailableError, isRejectedIdentity } from '@/lib/auth/identity-errors';
import { logError } from '@/lib/logging';
import { PROFILE_AVATAR_BUCKET } from '@/lib/profile-avatar';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const tokenClaimsSchema = z.object({ sub: uuidSchema });

/**
 * Whether the session Auth has just rejected belongs to a login that its own
 * person already deleted, so a repeat after a lost answer ends as the first
 * try did. Only an answer that proves the token genuine counts: Auth checks
 * the signature before it looks for the user (`user_not_found`: the row is
 * gone) and for the session (missing: the claims name a real user). Throws
 * while Auth or the profile cannot answer: that is no sign-out.
 */
export async function isTokenOfDeletedLogin(admin: AdminClient, token: string): Promise<boolean> {
  const { error } = await admin.auth.getUser(token);
  if (!error) return false;
  if (!isRejectedIdentity(error)) throw new AuthUnavailableError();
  if (error.code === 'user_not_found') return true;
  if (!isAuthSessionMissingError(error)) return false;
  const claims = tokenClaimsSchema.safeParse(
    JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')),
  );
  if (!claims.success) return false;
  const { data, error: readError } = await admin
    .from('profiles')
    .select('login_deleted_at')
    .eq('id', claims.data.sub)
    .maybeSingle();
  if (readError) {
    logError('isTokenOfDeletedLogin: profile read failed', readError);
    throw new AuthUnavailableError();
  }
  return data !== null && data.login_deleted_at !== null;
}

/**
 * Removes every profile picture the person ever uploaded: the bucket is
 * public, and a replaced picture can still lie in their folder. Throws while
 * one may be left.
 */
async function removeProfileFiles(admin: AdminClient, folder: string): Promise<void> {
  const bucket = admin.storage.from(PROFILE_AVATAR_BUCKET);
  // One listing holds at most 100 entries; the removed ones make room for the next.
  for (;;) {
    // The slash makes Storage list a folder without a name as well, which `<folder>//x.png` creates.
    const { data: entries, error } = await bucket.list(`${folder}/`);
    if (error) throw error;
    if (entries.length === 0) return;
    // Storage lists a subfolder without an id.
    for (const entry of entries) if (!entry.id) await removeProfileFiles(admin, `${folder}/${entry.name}`);
    const files = entries.filter((entry) => entry.id).map((entry) => `${folder}/${entry.name}`);
    if (files.length === 0) continue;
    const { data: removed, error: removeError } = await bucket.remove(files);
    if (removeError) throw removeError;
    if (removed.length === 0) throw new Error('profile_files_not_removed');
  }
}

/**
 * What is left once Auth has soft-deleted a login: its pictures, and the
 * emptied login itself when no personnel record names the person. Throws while
 * something is left, which `finishLoginDeletions` then finishes.
 */
export async function finishLoginDeletion(admin: AdminClient, userId: string): Promise<void> {
  await removeProfileFiles(admin, userId);
  // tenant-scope: cross-organization-by-design — the rule spans every organization of the one login that its own person deleted; it answers with the rule alone
  const { data: rule, error } = await admin.rpc('read_login_deletion_rule', { p_user_id: userId });
  if (error) throw error;
  if (rule !== 'erase') return;
  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) throw deleteError;
}

// Far more than one night leaves; the rest waits for the next one, the oldest first.
const UNFINISHED_PER_NIGHT = 500;

/** The nightly run over the deletions that are not finished (app/api/storage-purge/route.ts). */
export async function finishLoginDeletions(): Promise<{ finished: number; failed: number }> {
  const admin = createSupabaseAdminClient();
  // tenant-scope: cross-organization-by-design — the storage-purge cron runs this sweep for every organization; it lists only logins their own person deleted, and an ended membership may still name one
  const { data: userIds, error } = await admin.rpc('list_unfinished_login_deletions', {
    p_limit: UNFINISHED_PER_NIGHT,
  });
  if (error) {
    logError('finishLoginDeletions: list failed', error);
    return { finished: 0, failed: 1 };
  }
  let failed = 0;
  for (const userId of userIds) {
    try {
      await finishLoginDeletion(admin, userId);
    } catch (failure) {
      logError('finishLoginDeletions: a deletion stays unfinished', failure);
      failed += 1;
    }
  }
  return { finished: userIds.length - failed, failed };
}
