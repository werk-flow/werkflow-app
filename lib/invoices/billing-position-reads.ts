import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import type { BillingWork } from '@/lib/orders/billing-types';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { HeldBillingPosition, InvoicedWork } from './billing-step-lines';
import { invoiceKindSchema } from './types';

// Which invoices hold a work's reviewed positions
// (get_work_invoiced_billing_positions in
// supabase/migrations/20271222120062_name_a_waiting_invoice_on_its_billing_positions.sql).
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
      submitted: z.boolean(),
    }),
  )
  .max(100_000);

/** Every position of the work an invoice holds that is not cancelled, drafts included; null on a failed read. */
async function readHeldBillingPositions(
  orgId: string,
  work: BillingWork,
): Promise<HeldBillingPosition[] | null> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_invoiced_billing_positions', {
    p_organization_id: orgId,
    p_work_kind: work.targetType,
    p_work_id: work.targetId,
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

/** Whether the work's Schlussrechnung is issued and not cancelled, at most one per work; null on a failed read. */
async function readFinalIssued(orgId: string, work: BillingWork): Promise<boolean | null> {
  const { data, error } = await loggedRead(
    'readFinalIssued: invoices read failed',
    createSupabaseAdminClient()
      .from('invoices')
      .select('id')
      .eq('organization_id', orgId)
      .eq(work.targetType === 'job' ? 'job_id' : 'project_id', work.targetId)
      .eq('kind', 'schlussrechnung')
      .eq('status', 'ausgestellt')
      .is('cancels_invoice_id', null)
      .maybeSingle(),
  );
  return error ? null : data !== null;
}

/** What the work's invoices leave a new draft; null when either read failed. */
export async function readInvoicedWork(orgId: string, work: BillingWork): Promise<InvoicedWork | null> {
  const [positions, finalIssued] = await Promise.all([
    readHeldBillingPositions(orgId, work),
    readFinalIssued(orgId, work),
  ]);
  if (!positions || finalIssued === null) return null;
  // A Schlussrechnung issued between the two reads shows only among the positions it holds.
  const heldByIssued = positions.some(
    ({ kind, status }) => kind === 'schlussrechnung' && status === 'ausgestellt',
  );
  return { positions, finalIssued: finalIssued || heldByIssued };
}

/**
 * Per reviewed position of a job or project, the invoices that hold it, drafts
 * included and cancelled ones not: one invoice, or an Abschlagsrechnung and
 * the Schlussrechnung that deducts it. A position on none is not listed. With
 * them, whether the work's Schlussrechnung is issued.
 * Admin and Büro only.
 */
export async function readInvoicedBillingPositions(
  rawWork: BillingWork,
): Promise<ActionResult<InvoicedWork>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const invoiced = await readInvoicedWork(caller.context.orgId, work.data);
  return invoiced ? { success: true, ...invoiced } : { success: false, error: 'load_failed' };
}
