// The author's „WerkFlow KI wartet auf dich“ tasks behind the attention
// Server Actions in `./actions`: the changes WerkFlow KI proposed that wait
// for their author's confirmation and have not expired
// (werk-flow/werkflow-planning#536). The database returns them with the
// office's pending sets (`./manager-sets`), so they cost no backend request.

import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { kiThreadHref } from '@/lib/ai/thread-types';
import type { ActionContext } from '@/lib/org/action-context';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { ManagerAttentionSetsRead } from './manager-sets';
import type { AttentionTask } from './types';

const pendingApprovalRowSchema = z.object({
  id: uuidSchema,
  thread_id: uuidSchema,
  expires_at: z.string(),
  title: z.string().nullable(),
});

/** The approvals set of read_office_attention_sets; it holds at most LIST_ROW_CAP + 1 rows, one more is an overflow. */
export const pendingApprovalSetSchema = z.object({
  ai_approvals: z.array(pendingApprovalRowSchema).max(LIST_ROW_CAP),
});

export type PendingApprovalRow = z.infer<typeof pendingApprovalRowSchema>;

/**
 * Each open approval of the caller, soonest expiry first, linking to its card
 * in the chat; none while WerkFlow KI is not released to the organization, as
 * the database leaves them out while it is switched off: no card can be
 * decided then. The set reader returns none for a role without confirm tools.
 */
export async function deriveKiApprovalTasks(
  context: ActionContext,
  managerSets: ManagerAttentionSetsRead,
): Promise<{ tasks: AttentionTask[]; failed: boolean }> {
  if (!isAiReleasedFor(context.orgId)) return { tasks: [], failed: false };
  const sets = await managerSets;
  if (sets.failed) return { tasks: [], failed: true };
  return {
    tasks: sets.kiApprovals.map(
      (row): AttentionTask => ({
        sourceType: 'ki_approval',
        sourceId: row.id,
        title: row.title ?? 'Änderung',
        agentName: AI_PRODUCT_NAME,
        href: kiThreadHref(row.thread_id),
        expiresAt: row.expires_at,
      }),
    ),
    failed: false,
  };
}
