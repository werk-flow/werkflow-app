'use server';

import type { ActionFailure } from '@/lib/action-result';
import { decideAiApprovals } from '@/lib/ai/approvals';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { type AiThreadRow, aiApprovalDecisionSchema } from '@/lib/ai/thread-types';
import { resolveActionContextFor } from '@/lib/org/action-context';

type DecisionFailure =
  | 'not_authenticated'
  | 'not_a_member'
  | 'invalid_input'
  | 'not_found'
  | 'not_authorized'
  | 'card_changed'
  | 'disabled'
  | 'decided'
  | 'load_failed';

/** A refusal carries the card as it reads afterwards: a change that ran before a later one failed shows as run. */
export type DecideKiChangesResult =
  | { success: true; rows: AiThreadRow[] }
  | (ActionFailure<DecisionFailure> & { rows: AiThreadRow[] });

/**
 * The person approves or denies the changes of one WerkFlow KI card in the
 * thread and organization the card showed. Identity and role come from the
 * session; lib/ai/approvals.ts checks that each approval is the caller's.
 * Denying always works; approving needs WerkFlow KI released and switched on.
 */
export async function decideKiChanges(input: {
  organizationId: string;
  threadId: string;
  approvalIds: string[];
  decision: 'approve' | 'deny';
  /** What the person corrected on a card that lets them, by approval. */
  corrections?: Record<string, unknown>;
}): Promise<DecideKiChangesResult> {
  const parsed = aiApprovalDecisionSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input', rows: [] };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return { success: false, error: auth.error, rows: [] };
  // A change runs only where WerkFlow released WerkFlow KI; the database reads the switch with the write.
  if (parsed.data.decision === 'approve' && !isAiReleasedFor(auth.context.orgId))
    return { success: false, error: 'disabled', rows: [] };
  const outcome = await decideAiApprovals(auth.context, parsed.data);
  if (outcome.status === 'refused') return { success: false, error: outcome.error, rows: outcome.rows };
  return { success: true, rows: outcome.rows };
}
