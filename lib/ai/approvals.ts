import 'server-only';

import { sendKiLiveRows } from '@/lib/ai/live/broadcast';
import { rowFromItem } from '@/lib/ai/thread-rows';
import type { AiThreadRow, aiApprovalDecisionInput } from '@/lib/ai/thread-types';
import { AI_TOOLS } from '@/lib/ai/tools/registry';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';

// The person's decision on WerkFlow KI's changes (B7 of werk-flow/werkflow-planning#20,
// #536). A confirm call left a pending approval with its card in the thread
// (lib/ai/tools/tool-calls.ts). Approving runs each change once, as the
// approving caller, through its tool's domain function under the approval's
// id; the database takes the approval only from its author, before it
// expires, for arguments of its hash. Denying closes it. Either way the
// cards change on every tab of the thread.

type Admin = ReturnType<typeof createSupabaseAdminClient>;
type Closing = 'denied' | 'failed' | 'expired';

/** Why a decision changed nothing. */
type AiApprovalRefusal = 'not_found' | 'not_authorized' | 'disabled' | 'load_failed';

const approvalSchema = z.object({
  id: z.string(),
  item_key: z.string(),
  tool_name: z.string(),
  arguments: z.json(),
  status: z.enum(['pending', 'executed', 'denied', 'failed', 'expired']),
  expires_at: z.string(),
});
type Approval = z.infer<typeof approvalSchema>;

/** Closes the caller's pending approval; resolves false when the write failed. */
async function closeApproval(
  admin: Admin,
  ctx: ActionContext,
  id: string,
  status: Closing,
): Promise<boolean> {
  const { error } = await admin.rpc('close_ai_approval', {
    p_organization_id: ctx.orgId,
    p_user_id: ctx.userId,
    p_approval_id: id,
    p_status: status,
  });
  if (error) logError('aiApprovals: close failed', error);
  return !error;
}

/**
 * Runs one pending approval's change with the arguments it holds, which its
 * tool parses again. One past its expiry closes as expired, a change its
 * domain refused as failed; one another tab decided meanwhile stays as it
 * is. A switched-off organization and a failure that may pass leave it
 * waiting.
 */
async function approve(
  admin: Admin,
  ctx: ActionContext,
  approval: Approval,
): Promise<'done' | 'disabled' | 'failed'> {
  const close = async (status: Closing) =>
    (await closeApproval(admin, ctx, approval.id, status)) ? 'done' : 'failed';
  const tool = AI_TOOLS.find((entry) => entry.name === approval.tool_name);
  if (!tool?.approved) return close('failed');
  if (Date.parse(approval.expires_at) <= Date.now()) return close('expired');
  const result = await tool.approved(approval.arguments, ctx, approval.id);
  if (result.status === 'executed' || result.code === 'ai_approval_closed') return 'done';
  if (result.code === 'ai_disabled') return 'disabled';
  if (result.code === 'create_failed') return 'failed';
  return close(result.code === 'ai_approval_expired' ? 'expired' : 'failed');
}

/** The cards' rows as they read now, which every tab of the thread then shows. */
async function readCards(
  admin: Admin,
  ctx: ActionContext,
  threadId: string,
  keys: string[],
): Promise<AiThreadRow[] | null> {
  const { data, error } = await admin
    .from('ai_thread_items')
    .select('idempotency_key, sequence, kind, status, body')
    .eq('organization_id', ctx.orgId)
    .eq('thread_id', threadId)
    .in('idempotency_key', keys);
  if (error) {
    logError('aiApprovals: card read failed', error);
    return null;
  }
  return data.flatMap((item) => rowFromItem(item) ?? []);
}

/**
 * The caller's decision on the pending approvals of one card in their own
 * thread. Every approval must be the caller's and its tool one their role
 * may use, or nothing runs. Decided approvals stay as they are, so a second
 * approve runs nothing. Every tab hears the cards as they read afterwards,
 * also when a later change of the card failed.
 */
export async function decideAiApprovals(
  ctx: ActionContext,
  input: z.infer<typeof aiApprovalDecisionInput>,
): Promise<{ status: 'decided'; rows: AiThreadRow[] } | { status: 'refused'; error: AiApprovalRefusal }> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('ai_approvals')
    .select('id, item_key, tool_name, arguments, status, expires_at')
    .eq('organization_id', ctx.orgId)
    .eq('user_id', ctx.userId)
    .eq('thread_id', input.threadId)
    .in('id', input.approvalIds)
    .order('created_at');
  const read = z.array(approvalSchema).safeParse(data);
  if (error || !read.success) {
    logError('aiApprovals: approval read failed', error ?? 'invalid_result');
    return { status: 'refused', error: 'load_failed' };
  }
  const approvals = read.data;
  if (approvals.length !== new Set(input.approvalIds).size) return { status: 'refused', error: 'not_found' };
  const pending = approvals.filter((approval) => approval.status === 'pending');
  if (
    input.decision === 'approve' &&
    pending.some(
      (approval) =>
        !AI_TOOLS.some((tool) => tool.name === approval.tool_name && tool.roles.includes(ctx.role)),
    )
  )
    return { status: 'refused', error: 'not_authorized' };
  // Each change keeps its own outcome: one that ran is shown as run even when a later one fails.
  let refusal: AiApprovalRefusal | null = null;
  for (const approval of pending) {
    if (refusal) break;
    const outcome =
      input.decision === 'approve'
        ? await approve(admin, ctx, approval)
        : (await closeApproval(admin, ctx, approval.id, 'denied'))
          ? 'done'
          : 'failed';
    if (outcome === 'disabled') refusal = 'disabled';
    else if (outcome === 'failed') refusal = 'load_failed';
  }
  const rows = await readCards(
    admin,
    ctx,
    input.threadId,
    approvals.map((approval) => approval.item_key),
  );
  // A missed send costs only freshness: another tab shows the card's state when it reads the thread.
  if (rows) await sendKiLiveRows(input.threadId, input.approvalIds[0] ?? input.threadId, rows);
  if (refusal || !rows) return { status: 'refused', error: refusal ?? 'load_failed' };
  return { status: 'decided', rows };
}
