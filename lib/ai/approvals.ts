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
// (lib/ai/tools/tool-calls.ts). A decision takes the whole card of one
// settled turn. Approving runs each change once, as the approving caller,
// through its tool's database function under the approval's id; the database
// takes the approval only from its author, while WerkFlow KI is on, before it
// expires, for arguments of its hash, and lets a card end only one way.
// Denying closes it. Either way the card changes on every tab of the thread.

type Admin = ReturnType<typeof createSupabaseAdminClient>;
type Closing = 'denied' | 'failed' | 'expired';
type Outcome = 'done' | 'disabled' | 'decided' | 'failed';

/**
 * Why a decision did not take every change of the card: the card is not the
 * caller's, not their role's, changed or still being written, WerkFlow KI is
 * off, another tab decided it the other way, or a write failed.
 */
type AiApprovalRefusal =
  | 'not_found'
  | 'not_authorized'
  | 'card_changed'
  | 'disabled'
  | 'decided'
  | 'load_failed';

const approvalSchema = z.object({
  id: z.string(),
  item_key: z.string(),
  tool_name: z.string(),
  arguments: z.json(),
  status: z.enum(['pending', 'executed', 'denied', 'failed', 'expired']),
  expires_at: z.string(),
});
type Approval = z.infer<typeof approvalSchema>;

/** Closes the caller's pending approval; a card with a change that ran refuses a denial. */
async function closeApproval(
  admin: Admin,
  ctx: ActionContext,
  id: string,
  status: Closing,
): Promise<Outcome> {
  const { error } = await admin.rpc('close_ai_approval', {
    p_organization_id: ctx.orgId,
    p_user_id: ctx.userId,
    p_approval_id: id,
    p_status: status,
  });
  if (!error) return 'done';
  if (error.message === 'ai_card_approved') return 'decided';
  logError('aiApprovals: close failed', error);
  return 'failed';
}

/** Denies the card's waiting changes in one transaction: all of them or none. */
async function denyCard(admin: Admin, ctx: ActionContext, ids: string[]): Promise<Outcome> {
  if (ids.length === 0) return 'done';
  const { error } = await admin.rpc('deny_ai_card', {
    p_organization_id: ctx.orgId,
    p_user_id: ctx.userId,
    p_approval_ids: ids,
  });
  if (!error) return 'done';
  if (error.message === 'ai_card_approved') return 'decided';
  logError('aiApprovals: denial failed', error);
  return 'failed';
}

/**
 * Runs one pending approval's change with the arguments it holds, which its
 * tool parses again. One past its expiry closes as expired, one on a card
 * another tab denied as denied, a change its domain refused as failed; one
 * another tab decided meanwhile stays as it is. A switched-off organization
 * and a failure that may pass leave it waiting.
 */
async function approve(admin: Admin, ctx: ActionContext, approval: Approval): Promise<Outcome> {
  const tool = AI_TOOLS.find((entry) => entry.name === approval.tool_name);
  if (!tool?.approved) return closeApproval(admin, ctx, approval.id, 'failed');
  if (Date.parse(approval.expires_at) <= Date.now()) return closeApproval(admin, ctx, approval.id, 'expired');
  const result = await tool.approved(approval.arguments, ctx, approval.id);
  if (result.status === 'executed' || result.code === 'ai_approval_closed') return 'done';
  if (result.code === 'ai_disabled') return 'disabled';
  if (result.code === 'create_failed') return 'failed';
  const closing: Closing =
    result.code === 'ai_approval_expired'
      ? 'expired'
      : result.code === 'ai_card_denied'
        ? 'denied'
        : 'failed';
  return closeApproval(admin, ctx, approval.id, closing);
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

const cardSchema = z.object({
  verdict: z.enum(['ok', 'card_changed', 'not_found']),
  approvals: z.array(approvalSchema),
});

/**
 * The card the decision names, read whole in one database call under its
 * thread's lock, which every approval's write takes too (read_ai_card):
 * refused when an id is not the caller's card's, or while the card still
 * has a waiting change the decision leaves out or its thread's turn runs.
 */
async function readCard(
  admin: Admin,
  ctx: ActionContext,
  input: z.infer<typeof aiApprovalDecisionInput>,
): Promise<z.infer<typeof cardSchema> | 'load_failed'> {
  const { data, error } = await admin.rpc('read_ai_card', {
    p_organization_id: ctx.orgId,
    p_user_id: ctx.userId,
    p_thread_id: input.threadId,
    p_approval_ids: input.approvalIds,
  });
  const card = cardSchema.safeParse(data);
  if (error || !card.success) {
    logError('aiApprovals: card read failed', error ?? 'invalid_result');
    return 'load_failed';
  }
  return card.data;
}

/**
 * The caller's decision on one whole card in their own thread. Every change
 * must be the caller's and its tool one their role may use, or nothing runs.
 * Decided changes stay as they are, so a second approve runs nothing, and the
 * database serializes the decisions on one card so it ends one way. Every tab
 * hears the card as it reads afterwards, and the caller gets it too when a
 * later change of the card failed.
 */
export async function decideAiApprovals(
  ctx: ActionContext,
  input: z.infer<typeof aiApprovalDecisionInput>,
): Promise<
  | { status: 'decided'; rows: AiThreadRow[] }
  | { status: 'refused'; error: AiApprovalRefusal; rows: AiThreadRow[] }
> {
  const admin = createSupabaseAdminClient();
  const read = await readCard(admin, ctx, input);
  if (read === 'load_failed') return { status: 'refused', error: 'load_failed', rows: [] };
  if (read.verdict === 'not_found') return { status: 'refused', error: 'not_found', rows: [] };
  const card = read.approvals;
  // A card that changed comes back whole, so the person reviews it before choosing again.
  if (read.verdict === 'card_changed') {
    const rows = await readCards(
      admin,
      ctx,
      input.threadId,
      card.map((approval) => approval.item_key),
    );
    return { status: 'refused', error: 'card_changed', rows: rows ?? [] };
  }
  const pending = card.filter((approval) => approval.status === 'pending');
  if (
    input.decision === 'approve' &&
    pending.some(
      (approval) =>
        !AI_TOOLS.some((tool) => tool.name === approval.tool_name && tool.roles.includes(ctx.role)),
    )
  )
    return { status: 'refused', error: 'not_authorized', rows: [] };
  // Each change keeps its own outcome: one that ran is shown as run even when a later one fails.
  let refusal: AiApprovalRefusal | null = null;
  if (input.decision === 'deny') {
    const outcome = await denyCard(
      admin,
      ctx,
      pending.map((approval) => approval.id),
    );
    if (outcome !== 'done') refusal = outcome === 'failed' ? 'load_failed' : outcome;
  }
  for (const approval of input.decision === 'approve' ? pending : []) {
    const outcome = await approve(admin, ctx, approval);
    if (outcome !== 'done') {
      refusal = outcome === 'failed' ? 'load_failed' : outcome;
      break;
    }
  }
  const rows = await readCards(
    admin,
    ctx,
    input.threadId,
    card.map((approval) => approval.item_key),
  );
  // A missed send costs only freshness: another tab shows the card's state when it reads the thread.
  if (rows) await sendKiLiveRows(input.threadId, card[0]?.id ?? input.threadId, rows);
  if (refusal || !rows) return { status: 'refused', error: refusal ?? 'load_failed', rows: rows ?? [] };
  return { status: 'decided', rows };
}
