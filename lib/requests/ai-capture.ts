import 'server-only';

import { revalidatePath } from 'next/cache';

import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@/lib/supabase/database.types';
import { captureUsage } from '@/lib/usage-statistics/capture';
import { z } from '@/lib/zod';

// The Anfrage WerkFlow KI's `anfrage_anlegen` captures once its author
// approved the card (werk-flow/werkflow-planning#536). The database writes it
// from the approved arguments through create_client_request, the capture
// dialog's write function, so both captures check and record alike.

/** The refusals a person can act on; every other failure is logged as create_failed. */
const REFUSALS: ReadonlySet<string> = new Set([
  'not_authorized',
  'summary_required',
  'client_not_found',
  'ai_approval_not_found',
  'ai_actor_without_access',
  'ai_disabled',
  'ai_approval_closed',
  'ai_card_denied',
  'ai_approval_expired',
  'ai_approval_changed',
  'ai_approval_key_taken',
]);

/**
 * Captures the Anfrage of the caller's approval with the arguments their
 * tool parsed again; the database takes the approval only for arguments of
 * its hash. A repeat answers with the first request and writes nothing.
 */
export async function captureApprovedRequest(
  ctx: ActionContext,
  approval: { id: string; arguments: Json },
): Promise<{ success: true } | { success: false; error: string }> {
  const { data, error } = await createSupabaseAdminClient().rpc('create_client_request_from_ai_approval', {
    p_organization_id: ctx.orgId,
    p_actor_id: ctx.userId,
    p_approval_id: approval.id,
    p_arguments: approval.arguments,
  });
  if (error) {
    if (REFUSALS.has(error.message)) return { success: false, error: error.message };
    logError('captureApprovedRequest: capture failed', error);
    return { success: false, error: 'create_failed' };
  }
  // A repeat from another tab answers with the first request: only the call that wrote it counts.
  if (z.object({ created: z.literal(true) }).safeParse(data).success)
    captureUsage(ctx.orgId, 'request', 'started');
  revalidatePath('/anfragen');
  return { success: true };
}
