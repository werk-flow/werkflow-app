// Admin's „Kontolöschungen“ tasks behind the attention Server Actions in
// `./actions`: members who asked for their account to be deleted
// (lib/account-deletion/actions.ts). The database returns them with the
// office's other pending sets (`./first-sets`, read_office_attention_sets),
// so they add no request.

import { formatProfileName } from '@/lib/members/profile-name';
import type { ActionContext } from '@/lib/org/action-context';
import { canAdminister } from '@/lib/org/can-administer';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { AttentionTask } from './types';

const accountDeletionRowSchema = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  requested_at: z.string(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
});

/** The set of read_office_attention_sets; it holds at most LIST_ROW_CAP + 1 rows, one more is an overflow. */
export const accountDeletionSetSchema = z.object({
  account_deletion_requests: z.array(accountDeletionRowSchema).max(LIST_ROW_CAP),
});

/** Only Admin decides about an account, so Büro gets no task from the set. */
export function deriveAccountDeletionTasks(
  context: ActionContext,
  { office }: { office: z.infer<typeof accountDeletionSetSchema> | null },
): AttentionTask[] {
  if (!office || !canAdminister(context.role)) return [];
  return office.account_deletion_requests.map((row) => ({
    sourceType: 'account_deletion_request',
    sourceId: row.id,
    userId: row.user_id,
    personName: formatProfileName({ first_name: row.first_name, last_name: row.last_name, email: null }),
    requestedAt: row.requested_at,
  }));
}
