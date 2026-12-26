'use server';

// The office's step on a refused phone operation (decision record 0010, the
// refusal record amendment).

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';

/** Every way a settlement writes nothing. */
type RefusalSettleError = 'not_authorized' | 'not_found' | 'settle_failed';

/** The database function's refusals by their message; anything else is a write that did not complete. */
const SETTLE_REFUSALS: Readonly<Record<string, RefusalSettleError>> = {
  not_authorized: 'not_authorized',
  not_found: 'not_found',
};

/**
 * The office settles one refusal of the caller's organization, without a note.
 * Admin and Büro only; the database function checks the actor and the
 * organization again. A refusal somebody or a later send settled before
 * stays as it was, and the call succeeds: it is off the list either way.
 */
export async function settleRefusedPhoneWork(refusalId: string): Promise<ActionResult> {
  const parsedId = uuidSchema.safeParse(refusalId);
  if (!parsedId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  const { error } = await createSupabaseAdminClient().rpc('settle_field_sync_refusal', {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_refusal_id: parsedId.data,
  });
  if (!error) return { success: true };
  const refusal = SETTLE_REFUSALS[error.message];
  if (refusal) return { success: false, error: refusal };
  logError('settleRefusedPhoneWork: settlement failed', error);
  return { success: false, error: 'settle_failed' };
}
