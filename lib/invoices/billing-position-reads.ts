import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import type { BillingWork } from '@/lib/orders/billing-types';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { HeldBillingPosition } from './billing-step-lines';
import { invoiceKindSchema, type InvoiceKind } from './types';

// Which invoices hold a work's reviewed positions
// (get_work_invoiced_billing_positions in
// supabase/migrations/20271003100000_draft_an_invoice_from_a_billing_step.sql).
// „Billed“ is derived here, never stored: an issued, uncancelled invoice
// whose line names the position. Admin and Büro only.

const heldSchema = z
  .array(
    z.object({
      positionId: uuidSchema,
      invoiceId: uuidSchema,
      invoiceNumber: z.string().nullable(),
      kind: invoiceKindSchema,
      status: z.enum(['entwurf', 'ausgestellt']),
    }),
  )
  .max(100_000);

/**
 * Every position of the work an invoice holds that is not cancelled, drafts
 * included, without the draft `attemptKey` created; null on a failed read.
 */
export async function readHeldBillingPositions(
  orgId: string,
  work: BillingWork,
  attemptKey: string | null = null,
): Promise<HeldBillingPosition[] | null> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_invoiced_billing_positions', {
    p_organization_id: orgId,
    p_work_kind: work.targetType,
    p_work_id: work.targetId,
    ...(attemptKey ? { p_attempt_key: attemptKey } : {}),
  });
  const held = heldSchema.safeParse(data);
  if (error || !held.success) {
    logReadFailure(
      'readHeldBillingPositions: get_work_invoiced_billing_positions failed',
      error ?? {
        code: 'malformed_result',
      },
    );
    return null;
  }
  return held.data;
}

/** A position on an issued, uncancelled invoice. */
type InvoicedBillingPosition = {
  positionId: string;
  invoiceId: string;
  invoiceNumber: string;
  kind: InvoiceKind;
};

/**
 * Per reviewed position of a job or project, the issued, uncancelled
 * invoices that bill it, with their number and kind: one invoice, or an
 * Abschlagsrechnung and the Schlussrechnung that deducts it. A position on none
 * is not listed. Admin and Büro only. E2a's review page may show it
 * (werk-flow/werkflow-planning#17); until it does, only the boundary test
 * calls it.
 * @internal
 */
export async function readInvoicedBillingPositions(
  rawWork: BillingWork,
): Promise<ActionResult<{ positions: InvoicedBillingPosition[] }>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const held = await readHeldBillingPositions(caller.context.orgId, work.data);
  if (!held) return { success: false, error: 'load_failed' };
  return {
    success: true,
    positions: held.flatMap(({ status, invoiceNumber, ...position }) =>
      status === 'ausgestellt' && invoiceNumber !== null ? [{ ...position, invoiceNumber }] : [],
    ),
  };
}
