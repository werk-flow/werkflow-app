'use server';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import type { BillingWork } from '@/lib/orders/billing-types';
import { readReviewedPositions } from '@/lib/orders/billing-reads';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { draftAmountsOrNull, storedDraftLines } from './amounts';
import { readHeldBillingPositions } from './billing-position-reads';
import {
  billingPositionCorrectionsSchema,
  invoiceLineOfPosition,
  positionsToDraft,
  stepInvoiceKindSchema,
} from './billing-step-lines';

// „Rechnung erstellen“ on a frozen billing step: the server reads the step's
// work, its reviewed positions through E2a's reader and the invoices that hold them,
// maps the step's free billable positions to lines, computes every amount
// with the invoice core, and create_invoice_from_billing_step creates the
// draft with its lines in one call. The database checks each position again
// under the billing-step and organization locks, so two presses or two tabs never draft one
// position twice in a role, and refuses a Schlussrechnung with billing_changed
// when the work holds another number of steps than were read here.

const createFromStepSchema = z.object({
  stepId: uuidSchema,
  kind: stepInvoiceKindSchema.default('rechnung'),
  /** One key per press: a retried press opens the first draft. */
  attemptKey: uuidSchema,
});
type CreateFromStepInput = z.input<typeof createFromStepSchema>;

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'billing_step_not_found',
    'billing_changed',
    'billing_position_not_found',
    'billing_position_invoiced',
    'invoice_too_many_lines',
    'work_without_client',
    'client_archived',
  ]),
);

/** The job or project of the organization's step; null for none, `load_failed` for a failed read. */
async function readStepWork(orgId: string, stepId: string): Promise<BillingWork | null | 'load_failed'> {
  const label = 'createInvoiceDraftFromStep: billing_steps read failed';
  const { data, error } = await loggedRead(
    label,
    createSupabaseAdminClient()
      .from('billing_steps')
      .select('job_id, project_id')
      .eq('organization_id', orgId)
      .eq('id', stepId)
      .maybeSingle(),
  );
  if (error) return 'load_failed';
  if (data?.job_id) return { targetType: 'job', targetId: data.job_id };
  if (data?.project_id) return { targetType: 'project', targetId: data.project_id };
  return null;
}

/** Position-only correction links: the database matches private source keys without returning them. */
async function readPositionCorrections(orgId: string, work: BillingWork) {
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_billing_position_corrections', {
    p_organization_id: orgId,
    p_work_kind: work.targetType,
    p_work_id: work.targetId,
  });
  const parsed = billingPositionCorrectionsSchema.safeParse(data);
  if (error || !parsed.success) {
    logError(
      'createInvoiceDraftFromStep: correction links read failed',
      error ?? { code: 'malformed_result' },
    );
    return null;
  }
  return parsed.data;
}

const loadFailed: ActionFailure = { success: false, error: 'load_failed' };

/** The draft the caller's press created; null for none, `load_failed` for a failed read. */
async function draftOfAttempt(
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
    logError('createInvoiceDraftFromStep: get_invoice_created_by_attempt failed', error);
    return 'load_failed';
  }
  return data;
}

/**
 * A draft of a plain Rechnung or Abschlagsrechnung from the step's billable
 * positions, or of the Schlussrechnung from every step's, each position at
 * most once per role; answers the draft's id. Admin and Büro only.
 */
export async function createInvoiceDraftFromStep(
  rawInput: CreateFromStepInput,
): Promise<ActionResult<{ invoiceId: string }>> {
  const parsed = createFromStepSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    // A press repeated after a lost answer opens its draft, whatever changed on the work since.
    const earlier = await draftOfAttempt(orgId, userId, input.attemptKey);
    if (earlier === 'load_failed') return loadFailed;
    if (earlier) return { success: true, invoiceId: earlier };
    const work = await readStepWork(orgId, input.stepId);
    if (work === 'load_failed') return { success: false, error: 'load_failed' };
    if (!work) return { success: false, error: 'billing_step_not_found' };
    const [reviewed, held, corrections] = await Promise.all([
      readReviewedPositions(work),
      readHeldBillingPositions(orgId, work),
      readPositionCorrections(orgId, work),
    ]);
    if (!reviewed.success) return reviewed;
    if (!held || !corrections) return { success: false, error: 'load_failed' };
    if (!reviewed.positions.some((position) => position.stepId === input.stepId))
      return { success: false, error: 'billing_step_not_found' };
    const positions = positionsToDraft(reviewed.positions, held, input.stepId, input.kind, corrections);
    if (positions === 'nothing_billable' || positions === 'all_held') {
      // The first press of an overlapping retry may have committed after the lookup above.
      const committed = await draftOfAttempt(orgId, userId, input.attemptKey);
      if (committed === 'load_failed') return loadFailed;
      return committed
        ? { success: true, invoiceId: committed }
        : {
            success: false,
            error:
              positions === 'nothing_billable' ? 'billing_step_not_billable' : 'billing_position_invoiced',
          };
    }
    // A unit or VAT rate a line does not take, or an amount beyond the line rule's range.
    const lines = positions.map(invoiceLineOfPosition);
    if (!lines.every((line) => line !== null))
      return { success: false, error: 'billing_position_unsupported' };
    const amounts = draftAmountsOrNull(lines);
    if (!amounts) return { success: false, error: 'billing_position_unsupported' };
    const { data, error } = await createSupabaseAdminClient().rpc(
      'create_invoice_from_billing_step',
      rpcArgs('create_invoice_from_billing_step', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_attempt_key: input.attemptKey,
        p_step_id: input.stepId,
        // Every step holds a position (save_billing_step refuses an empty one), so these are the steps read.
        p_expected_steps: new Set(reviewed.positions.map((position) => position.stepId)).size,
        p_kind: input.kind,
        p_lines: storedDraftLines(lines, amounts),
        p_totals: amounts.totals,
      }),
    );
    if (error || !data)
      return refusal(
        error,
        'save_failed',
        'createInvoiceDraftFromStep: create_invoice_from_billing_step failed',
      );
    return { success: true, invoiceId: data };
  } catch (error) {
    logError('createInvoiceDraftFromStep: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
