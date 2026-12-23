// The „WerkFlow KI wartet auf dich“ tasks behind the attention Server Actions
// in `./actions`: the changes WerkFlow KI proposed that wait for their
// author's confirmation and have not expired (werk-flow/werkflow-planning#536),
// and the changes to the organization's memory it proposed, which any Admin or
// Büro member reviews with its diff here and decides on the settings page (#539). The database returns them
// with the office's pending sets (`./first-sets`), so they cost no backend request.

import {
  ORGANIZATION_DOCUMENT_LABELS,
  ORGANIZATION_DOCUMENTS,
  ORGANIZATION_MEMORY_PATH,
  personMemoryChange,
} from '@/lib/ai/memory/note';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { kiThreadHref } from '@/lib/ai/thread-types';
import type { ActionContext } from '@/lib/org/action-context';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { AttentionTask } from './types';

const pendingApprovalRowSchema = z.object({
  id: uuidSchema,
  thread_id: uuidSchema,
  expires_at: z.string(),
  title: z.string().nullable(),
});

const memoryProposalRowSchema = z.object({
  id: uuidSchema,
  document: z.enum(ORGANIZATION_DOCUMENTS),
  // A stored change the tool's rule no longer reads fails the set, never shows as a shorter list.
  change: personMemoryChange,
  expires_at: z.string(),
});

/**
 * The approvals and memory proposal sets of read_office_attention_sets; each
 * holds at most LIST_ROW_CAP + 1 rows, one more is an overflow.
 */
export const pendingApprovalSetSchema = z.object({
  ai_approvals: z.array(pendingApprovalRowSchema).max(LIST_ROW_CAP),
  ai_memory_proposals: z.array(memoryProposalRowSchema).max(LIST_ROW_CAP),
});

/**
 * Each open approval of the caller, soonest expiry first, linking to its card
 * in the chat; none while WerkFlow KI is not released to the organization, as
 * the database leaves them out while it is switched off: no card can be
 * decided then. A role without confirm tools has no office sets.
 */
export function deriveKiApprovalTasks(
  context: ActionContext,
  { office }: { office: z.infer<typeof pendingApprovalSetSchema> | null },
): AttentionTask[] {
  if (!office || !isAiReleasedFor(context.orgId)) return [];
  const approvals = office.ai_approvals.map(
    (row): AttentionTask => ({
      sourceType: 'ki_approval',
      sourceId: row.id,
      title: row.title ?? 'Änderung',
      agentName: AI_PRODUCT_NAME,
      href: kiThreadHref(row.thread_id),
      expiresAt: row.expires_at,
    }),
  );
  const proposals = office.ai_memory_proposals.map(
    (row): AttentionTask => ({
      sourceType: 'ki_approval',
      sourceId: row.id,
      title: `Vorschlag für das Wissen des Betriebs: ${ORGANIZATION_DOCUMENT_LABELS[row.document]}`,
      agentName: AI_PRODUCT_NAME,
      href: ORGANIZATION_MEMORY_PATH,
      expiresAt: row.expires_at,
      diff: { alt: row.change.alt ?? null, neu: row.change.neu ?? null },
    }),
  );
  return [...approvals, ...proposals];
}
