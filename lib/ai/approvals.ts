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

/** The card a change belongs to: the turn that proposed it, which every key of the turn starts with. */
const cardOf = (approval: Approval): string => approval.item_key.split(':tool:')[0] ?? approval.item_key;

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

/**
 * The card the decision names, read whole: the caller's approvals of one
 * turn in the thread. Refused when an id is not among them, when the decision
 * leaves out a change still waiting on the card, or while the thread's turn
 * is still running and may add one.
 */
async function readCard(
  admin: Admin,
  ctx: ActionContext,
  input: z.infer<typeof aiApprovalDecisionInput>,
): Promise<Approval[] | AiApprovalRefusal> {
  const asked = await admin
    .from('ai_approvals')
    .select('id, item_key, tool_name, arguments, status, expires_at')
    .eq('organization_id', ctx.orgId)
    .eq('user_id', ctx.userId)
    .eq('thread_id', input.threadId)
    .in('id', input.approvalIds);
  const approvals = z.array(approvalSchema).safeParse(asked.data);
  if (asked.error || !approvals.success) {
    logError('aiApprovals: approval read failed', asked.error ?? 'invalid_result');
    return 'load_failed';
  }
  const cards = new Set(approvals.data.map(cardOf));
  const [card] = cards;
  if (approvals.data.length !== new Set(input.approvalIds).size || cards.size !== 1 || !card)
    return 'not_found';
  const [whole, running] = await Promise.all([
    admin
      .from('ai_approvals')
      .select('id, item_key, tool_name, arguments, status, expires_at')
      .eq('organization_id', ctx.orgId)
      .eq('user_id', ctx.userId)
      .eq('thread_id', input.threadId)
      .like('item_key', `${card}:tool:%`)
      .order('created_at'),
    admin
      .from('ai_runs')
      .select('id')
      .eq('organization_id', ctx.orgId)
      .eq('thread_id', input.threadId)
      .eq('status', 'reserved')
      .limit(1),
  ]);
  const read = z.array(approvalSchema).safeParse(whole.data);
  if (whole.error || running.error || !read.success) {
    logError('aiApprovals: card read failed', whole.error ?? running.error ?? 'invalid_result');
    return 'load_failed';
  }
  const named = new Set(input.approvalIds);
  const left = read.data.some((approval) => approval.status === 'pending' && !named.has(approval.id));
  return left || running.data.length > 0 ? 'card_changed' : read.data;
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
  const card = await readCard(admin, ctx, input);
  if (typeof card === 'string') return { status: 'refused', error: card, rows: [] };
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
  for (const approval of pending) {
    const outcome =
      input.decision === 'approve'
        ? await approve(admin, ctx, approval)
        : await closeApproval(admin, ctx, approval.id, 'denied');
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
