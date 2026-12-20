import 'server-only';

import { sendKiLiveRows } from '@/lib/ai/live/broadcast';
import { rowFromItem } from '@/lib/ai/thread-rows';
import type { AiThreadRow, aiApprovalDecisionSchema } from '@/lib/ai/thread-types';
import type { AiApprovalStage } from '@/lib/ai/tools/define-tool';
import { AI_TOOLS } from '@/lib/ai/tools/registry';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isJsonRecord } from '@/lib/supabase/json';
import type { Json } from '@werkflow/database-types';
import { z } from '@/lib/zod';

// The person's decision on WerkFlow KI's changes (B7 of werk-flow/werkflow-planning#20,
// #536). A confirm call left a pending approval with its card in the thread
// (lib/ai/tools/tool-calls.ts). A decision takes the whole card of one
// settled turn in one database transaction (decide_ai_card): approving runs
// each change once, as the approving caller, through its tool's database
// function under the approval's id, with the arguments its tool parses here
// again; the database takes an approval only from its author, while WerkFlow
// KI is on, before it expires, for arguments of its hash, and lets a card end
// only one way. Either way the card changes on every tab of the thread.

type Admin = ReturnType<typeof createSupabaseAdminClient>;
type Input = z.infer<typeof aiApprovalDecisionSchema>;

/**
 * Why a decision did not take the card: it is not the caller's, not their
 * role's, changed or still being written, WerkFlow KI is off, another tab
 * decided it the other way, or a write failed.
 */
type AiApprovalRefusal =
  | 'not_found'
  | 'not_authorized'
  | 'card_changed'
  | 'disabled'
  | 'decided'
  | 'load_failed';

const cardSchema = z.object({
  verdict: z.enum(['ok', 'card_changed', 'not_found']),
  approvals: z.array(
    z.object({
      id: z.string(),
      item_key: z.string(),
      tool_name: z.string(),
      arguments: z.json(),
      status: z.enum(['pending', 'executed', 'denied', 'failed', 'expired']),
    }),
  ),
  written: z.array(z.string()).default([]),
});
type Card = z.infer<typeof cardSchema>;

/** The refusals of decide_ai_card a person can act on. */
const DECISION_REFUSALS: Readonly<Record<string, AiApprovalRefusal>> = {
  ai_disabled: 'disabled',
  ai_card_approved: 'decided',
  ai_actor_without_access: 'not_found',
  not_authorized: 'not_authorized',
};

/**
 * The rows of the named changes as they read now, which every tab of the thread then shows: a card's,
 * or every change a new message declined, which can span earlier cards.
 */
export async function readCards(
  admin: Admin,
  organizationId: string,
  threadId: string,
  keys: readonly string[],
): Promise<AiThreadRow[] | null> {
  const { data, error } = await admin
    .from('ai_thread_items')
    .select('idempotency_key, sequence, kind, status, body')
    .eq('organization_id', organizationId)
    .eq('thread_id', threadId)
    .in('idempotency_key', keys)
    .limit(keys.length);
  if (error) {
    logError('aiApprovals: card read failed', error);
    return null;
  }
  return data.flatMap((item) => rowFromItem(item) ?? []);
}

/**
 * The whole card the decision names, under its thread's lock (read_ai_card):
 * refused when an id is not the caller's card's, or while the card still has
 * a waiting change the decision leaves out or its thread's turn runs.
 */
async function readCard(admin: Admin, ctx: ActionContext, input: Input): Promise<Card | null> {
  const { data, error } = await admin.rpc('read_ai_card', {
    p_organization_id: ctx.orgId,
    p_user_id: ctx.userId,
    p_thread_id: input.threadId,
    p_approval_ids: input.approvalIds,
  });
  const card = cardSchema.safeParse(data);
  if (error || !card.success) {
    logError('aiApprovals: card read failed', error ?? 'invalid_result');
    return null;
  }
  return card.data;
}

/**
 * The arguments each named change runs with, as its tool parses them again;
 * null when they no longer parse, which the database refuses as changed. A
 * tool with an approval binding gets them with the person's parsed
 * correction (lib/ai/tools/define-tool.ts); 'invalid' when a correction does
 * not parse, does not fit what the card lets the person change, or names a
 * change that takes none.
 */
function revalidated(card: Card, input: Input): Record<string, Json> | 'invalid' {
  const entries: [string, Json][] = [];
  for (const id of input.approvalIds) {
    const approval = card.approvals.find((entry) => entry.id === id);
    const tool = AI_TOOLS.find((entry) => entry.name === approval?.tool_name);
    const raw = input.corrections?.[id];
    if (raw !== undefined && (input.decision !== 'approve' || !tool?.approval)) return 'invalid';
    const parsed =
      input.decision === 'approve'
        ? (tool?.approval?.input ?? tool?.inputSchema)?.safeParse(approval?.arguments)
        : undefined;
    const correction = raw === undefined ? undefined : tool?.approval?.correction.safeParse(raw);
    if (
      correction &&
      (!correction.success || !parsed?.success || !tool?.approval?.fits(parsed.data, correction.data))
    )
      return 'invalid';
    const value = parsed?.success
      ? tool?.approval
        ? { arguments: parsed.data, correction: correction?.data ?? null }
        : parsed.data
      : null;
    const json = z.json().safeParse(value);
    entries.push([id, json.success && json.data !== undefined ? json.data : null]);
  }
  return Object.fromEntries(entries);
}

/**
 * Stages the work each approved change's tool needs before the transaction, such as the copy of a
 * file it registers (lib/ai/tools/define-tool.ts); its payload then carries `staged`, null when
 * the work is gone for good, which its database function refuses. 'failed' when a staging may
 * work on a retry: the work staged so far is removed, and the decision does not run.
 */
async function withStaged(
  ctx: ActionContext,
  input: Input,
  card: Card,
  changes: Record<string, Json>,
): Promise<
  { changes: Record<string, Json>; stages: Array<{ tool: string; stage: AiApprovalStage }> } | 'failed'
> {
  const stages: Array<{ tool: string; stage: AiApprovalStage }> = [];
  const next = { ...changes };
  for (const [id, payload] of Object.entries(changes)) {
    const approval = card.approvals.find((entry) => entry.id === id);
    const tool = AI_TOOLS.find((entry) => entry.name === approval?.tool_name);
    const stage = tool?.approval?.stage;
    if (input.decision !== 'approve' || approval?.status !== 'pending' || !stage || !isJsonRecord(payload))
      continue;
    const done = await stage(ctx, payload.arguments);
    if (done === 'failed') {
      for (const staged of stages) await staged.stage.unstage();
      return 'failed';
    }
    if (done !== 'gone') stages.push({ tool: tool.name, stage: done });
    next[id] = { ...payload, staged: done === 'gone' ? null : done.staged };
  }
  return { changes: next, stages };
}

/** Applies the decision to the whole card in one transaction (decide_ai_card). */
async function applyDecision(
  admin: Admin,
  ctx: ActionContext,
  input: Input,
  card: Card,
): Promise<Card | AiApprovalRefusal> {
  const changes = revalidated(card, input);
  // A correction the card could not have made changes nothing and leaves the card waiting.
  if (changes === 'invalid') return 'card_changed';
  const staging = await withStaged(ctx, input, card, changes);
  // Staging that may work on a retry runs nothing: the card keeps waiting for the next approve.
  if (staging === 'failed') return 'load_failed';
  const { changes: payloads, stages } = staging;
  const { data, error } = await admin.rpc('decide_ai_card', {
    p_organization_id: ctx.orgId,
    p_user_id: ctx.userId,
    p_thread_id: input.threadId,
    p_decision: input.decision,
    p_arguments: payloads,
  });
  const decided = cardSchema.safeParse(data);
  // Work for a change that certainly did not run goes now; after an unknown outcome it stays, and
  // the storage purge removes a copy no row names (lib/ai/tools/wareneingang-vorschlagen.ts).
  if (!error && decided.success)
    for (const { tool, stage } of stages) if (!decided.data.written.includes(tool)) await stage.unstage();
  if (error && DECISION_REFUSALS[error.message]) for (const { stage } of stages) await stage.unstage();
  if (!error && decided.success) return decided.data;
  const refusal = error ? DECISION_REFUSALS[error.message] : undefined;
  if (refusal) return refusal;
  logError('aiApprovals: decision failed', error ?? 'invalid_result');
  return 'load_failed';
}

/**
 * The caller's decision on one whole card in their own thread. Every change
 * must be the caller's and its tool one their role may use, or nothing runs.
 * Decided changes stay as they are, so a second approve runs nothing. Every
 * tab hears the card as it reads afterwards, and a refusal carries it too.
 */
export async function decideAiApprovals(
  ctx: ActionContext,
  input: Input,
): Promise<
  | { status: 'decided'; rows: AiThreadRow[] }
  | { status: 'refused'; error: AiApprovalRefusal; rows: AiThreadRow[] }
> {
  const admin = createSupabaseAdminClient();
  const card = await readCard(admin, ctx, input);
  if (!card) return { status: 'refused', error: 'load_failed', rows: [] };
  if (card.verdict === 'not_found') return { status: 'refused', error: 'not_found', rows: [] };
  const allowed = card.approvals.every(
    (approval) =>
      approval.status !== 'pending' ||
      AI_TOOLS.some((tool) => tool.name === approval.tool_name && tool.roles.includes(ctx.role)),
  );
  if (input.decision === 'approve' && !allowed)
    return { status: 'refused', error: 'not_authorized', rows: [] };
  const decided = card.verdict === 'ok' ? await applyDecision(admin, ctx, input, card) : 'card_changed';
  for (const name of typeof decided === 'string' ? [] : decided.written)
    AI_TOOLS.find((tool) => tool.name === name)?.approved?.(ctx);
  const refusal = typeof decided === 'string' ? decided : decided.verdict === 'ok' ? null : decided.verdict;
  const rows = await readCards(
    admin,
    ctx.orgId,
    input.threadId,
    card.approvals.map((approval) => approval.item_key),
  );
  // A missed send costs only freshness: another tab shows the card's state when it reads the thread.
  if (rows) await sendKiLiveRows(input.threadId, card.approvals[0]?.id ?? input.threadId, rows);
  if (refusal || !rows) return { status: 'refused', error: refusal ?? 'load_failed', rows: rows ?? [] };
  return { status: 'decided', rows };
}
