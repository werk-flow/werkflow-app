'use server';
import { revalidatePath } from 'next/cache';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import type { ActionResult } from '@/lib/action-result';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { logError } from '@/lib/logging';

const answerSchema = z.object({
  organizationId: uuidSchema,
  exportId: uuidSchema,
  attemptKey: uuidSchema,
  state: z.enum(['handed_over', 'accepted', 'rejected']),
  reason: z.string().trim().optional(),
});
const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'state_not_allowed',
    'accounting_export_not_found',
    'reason_required',
  ]),
);

export async function recordAccountingAnswer(input: z.infer<typeof answerSchema>): Promise<ActionResult> {
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, exportId, attemptKey, state, reason } = parsed.data;
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  if (state === 'rejected' && !reason) return { success: false, error: 'reason_required' };
  try {
    // The RPC rechecks the actor, organization, batch and transition under the accounting lock.
    const { error } = await createSupabaseAdminClient().rpc(
      'record_accounting_export_state',
      rpcArgs('record_accounting_export_state', {
        p_actor_id: auth.context.userId,
        p_organization_id: auth.context.orgId,
        p_export_id: exportId,
        p_attempt_key: attemptKey,
        p_state: state,
        p_reason: state === 'rejected' ? (reason ?? null) : null,
      }),
    );
    if (error) return refusal(error, 'update_failed', 'recordAccountingAnswer: write failed');
    revalidatePath('/rechnungen/buchhaltung', 'layout');
    return { success: true };
  } catch (error) {
    logError('recordAccountingAnswer: save failed', error);
    return { success: false, error: 'update_failed' };
  }
}
