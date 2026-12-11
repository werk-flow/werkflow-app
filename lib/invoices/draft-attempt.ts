import 'server-only';

import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** The draft the caller's press created; null for none, `load_failed` for a failed read. */
export async function draftOfAttempt(
  orgId: string,
  userId: string,
  attemptKey: string,
): Promise<string | null | 'load_failed'> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_invoice_created_by_attempt', {
    p_organization_id: orgId,
    p_actor_id: userId,
    p_attempt_key: attemptKey,
  });
  if (error) {
    logError('draftOfAttempt: get_invoice_created_by_attempt failed', error);
    return 'load_failed';
  }
  return data;
}
