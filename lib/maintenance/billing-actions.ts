'use server';

import type { ActionResult } from '@/lib/action-result';
import { requireServiceManager } from '@/lib/service-cases/manager-context';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { rowWriteResultFor } from '@/lib/supabase/write-refusal';
import { billingDecisionSchema, billingReversalSchema } from './billing-types';

const writeResult = rowWriteResultFor<string, { decisionId: string }>(
  new Set([
    'maintenance_not_authorized',
    'maintenance_billing_visit_not_found',
    'maintenance_billing_stale',
    'maintenance_billing_idempotency_conflict',
  ]),
  (decisionId) => ({ decisionId }),
);

/** Records an office decision for a completed visit in one transaction. */
export async function recordMaintenanceBillingDecision(
  input: unknown,
): Promise<ActionResult<{ decisionId: string }>> {
  const parsed = billingDecisionSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireServiceManager();
  if ('success' in context) return context;
  const value = parsed.data;
  const result = await context.admin.rpc(
    'record_maintenance_billing_decision',
    rpcArgs('record_maintenance_billing_decision', {
      p_organization_id: context.organizationId,
      p_actor_id: context.actorId,
      p_job_id: value.jobId,
      p_idempotency_key: value.idempotencyKey,
      p_kind: value.kind,
      ...(value.kind === 'in_sykasoft_abgerechnet'
        ? { p_invoice_number: value.invoiceNumber, p_billing_day: value.billingDay }
        : { p_reason: value.reason }),
    }),
  );
  return writeResult(
    result,
    'maintenance_billing_save_failed',
    'recordMaintenanceBillingDecision: write failed',
  );
}

/** Adds a reversal naming the standing decision; earlier rows stay unchanged. */
export async function reverseMaintenanceBillingDecision(
  input: unknown,
): Promise<ActionResult<{ decisionId: string }>> {
  const parsed = billingReversalSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireServiceManager();
  if ('success' in context) return context;
  const value = parsed.data;
  const result = await context.admin.rpc(
    'reverse_maintenance_billing_decision',
    rpcArgs('reverse_maintenance_billing_decision', {
      p_organization_id: context.organizationId,
      p_actor_id: context.actorId,
      p_job_id: value.jobId,
      p_idempotency_key: value.idempotencyKey,
      p_decision_id: value.decisionId,
      p_reason: value.reason,
    }),
  );
  return writeResult(
    result,
    'maintenance_billing_save_failed',
    'reverseMaintenanceBillingDecision: write failed',
  );
}
