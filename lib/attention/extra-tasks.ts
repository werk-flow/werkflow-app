// The office's Nachtrag tasks behind the attention Server Actions in
// `./actions`: Nachträge not declined that are unpriced or disputed. The
// database returns them with the office's other pending sets
// (`./manager-sets`, read_manager_attention_sets), so they add no request.

import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import type { ActionContext } from '@/lib/org/action-context';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { ManagerAttentionSetsRead } from './manager-sets';
import type { AttentionTask } from './types';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

const openExtraRowSchema = z.object({
  id: uuidSchema,
  job_id: uuidSchema.nullable(),
  project_id: uuidSchema.nullable(),
  price_status: z.enum(['unpriced', 'disputed']),
  title: z.string(),
  job_number: z.string().nullable(),
  job_title: z.string().nullable(),
  project_number: z.string().nullable(),
  project_name: z.string().nullable(),
});

/** The Nachtrag set of read_manager_attention_sets; it holds at most LIST_ROW_CAP + 1 rows, one more is an overflow. */
export const openExtraSetSchema = z.object({
  order_extras: z.array(openExtraRowSchema).max(LIST_ROW_CAP),
});

export type OpenExtraRow = z.infer<typeof openExtraRowSchema>;

/** One task per open Nachtrag, oldest first, linked to its job's or project's page. */
function toOrderExtraTasks(rows: readonly OpenExtraRow[]): AttentionTask[] {
  return rows.map((row): AttentionTask => {
    const project = row.project_id ? { id: row.project_id, projectNumber: row.project_number } : null;
    return {
      sourceType: 'order_extra_open',
      sourceId: row.id,
      title: row.title,
      priceStatus: row.price_status,
      targetLabel: (row.job_id ? row.job_title : row.project_name) ?? 'Arbeit',
      targetHref: row.job_id
        ? jobDetailHref({ id: row.job_id, jobNumber: row.job_number }, project)
        : project
          ? projectDetailHref(project)
          : '/auftraege',
    };
  });
}

/** Pricing and settling a Nachtrag is office work, so only Admin and Büro get these tasks. */
export async function deriveOrderExtraTasks(
  context: ActionContext,
  managerSets: ManagerAttentionSetsRead,
): Promise<{ tasks: AttentionTask[]; failed: boolean }> {
  if (!canDoOfficeWork(context.role)) return { tasks: [], failed: false };
  const sets = await managerSets;
  if (sets.failed) return { tasks: [], failed: true };
  return { tasks: toOrderExtraTasks(sets.orderExtras), failed: false };
}
