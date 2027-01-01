import 'server-only';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import type { AuthContext } from '@/lib/jobs/auth';
import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { cleanText, invalidateInventory, normalizeQuantity } from './write-support';

// The planned material line writes behind the job and project Server Actions
// in `./actions`. The callers authorize the caller and the job or project
// first.

// plan_job_material raises these refusals; the action passes them on.
const PLAN_REFUSALS = new Set([
  'not_authorized',
  'quantity_required',
  'job_not_found',
  'project_not_found',
  'item_not_found',
  'location_not_found',
]);

/**
 * Plans an article on a job or a project whose access the calling action has
 * already checked, through plan_job_material: one call checks the article and
 * the Lager inside the caller's organization and inserts the line. A database
 * function that plans material inside its own transaction calls
 * plan_job_material directly.
 */
export async function planMaterialLine(
  admin: AdminClient,
  context: AuthContext,
  {
    target,
    input,
    failureLabel,
  }: {
    target: { jobId: string; projectId: null } | { jobId: null; projectId: string };
    input: {
      operationId: string;
      itemId: string;
      preferredLocationId?: string | null | undefined;
      plannedQuantity: number;
      notes?: string | null | undefined;
    };
    failureLabel: string;
  },
): Promise<ActionResult<{ lineId: string }>> {
  const plannedQuantity = normalizeQuantity(input.plannedQuantity);
  if (plannedQuantity <= 0) return { success: false, error: 'quantity_required' };

  const { data, error } = await admin.rpc(
    'plan_job_material',
    rpcArgs('plan_job_material', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_job_id: target.jobId,
      p_project_id: target.projectId,
      p_item_id: input.itemId,
      p_planned_quantity: plannedQuantity,
      p_preferred_location_id: cleanText(input.preferredLocationId),
      p_notes: cleanText(input.notes),
      p_source_kind: 'material_dialog_row',
      p_source_id: input.operationId,
    }),
  );

  if (error || !data) {
    const message = error?.message ?? '';
    if (PLAN_REFUSALS.has(message)) return { success: false, error: message };
    logError(failureLabel, error);
    return { success: false, error: 'create_failed' };
  }

  invalidateInventory();
  revalidatePath('/auftraege', 'layout');

  // The write already committed. Refreshing labels/stock belongs to the reader;
  // a failed read must never tell the caller to repeat this mutation.
  return { success: true, lineId: data };
}
