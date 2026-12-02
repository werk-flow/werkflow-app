'use server';

import type { ActionResult } from '@/lib/action-result';
import { decideAiApprovals } from '@/lib/ai/approvals';
import { type AiThreadRow, aiApprovalDecisionInput } from '@/lib/ai/thread-types';
import { resolveActionContextFor } from '@/lib/org/action-context';

export type DecideKiChangesResult = ActionResult<
  { rows: AiThreadRow[] },
  'not_authenticated' | 'not_a_member' | 'invalid_input' | 'not_found' | 'not_authorized' | 'load_failed'
>;

/**
 * The person approves or denies the changes of one WerkFlow KI card in the
 * thread and organization the card showed. Identity and role come from the
 * session; lib/ai/approvals.ts checks that each approval is the caller's.
 */
export async function decideKiChanges(input: {
  organizationId: string;
  threadId: string;
  approvalIds: string[];
  decision: 'approve' | 'deny';
}): Promise<DecideKiChangesResult> {
  const parsed = aiApprovalDecisionInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return { success: false, error: auth.error };
  const outcome = await decideAiApprovals(auth.context, parsed.data);
  if (outcome.status === 'refused') return { success: false, error: outcome.error };
  return { success: true, rows: outcome.rows };
}
