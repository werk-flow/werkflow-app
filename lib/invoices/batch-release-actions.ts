'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import {
  batchReleaseSchema,
  type BatchReleaseInput,
  type BatchReleaseOutcome,
  type ReleaseQueueEntry,
} from './batch-release';
import { issueInvoice } from './issue-actions';
import { readIssuedInvoice } from './reads';
import { readIssueAttempts, readReleaseQueue } from './release-queue';
import { unusualReasonsOf } from './unusual';

type PressedInvoice = BatchReleaseInput['invoices'][number];

/**
 * „Alle unauffälligen freigeben“: issues the batch the Admin saw, each draft
 * through „Freigeben“ (issueInvoice) with its own attempt key, oldest
 * submission first. A draft the rules or the database refuse, or one that
 * stands out by the time its turn comes, stays submitted and the answer
 * names why; the others still issue. When a draft the Admin saw changed,
 * nothing issues. A draft submitted since is not part of the press.
 */
export async function releaseUnremarkableInvoices(
  rawInput: BatchReleaseInput,
): Promise<ActionResult<BatchReleaseOutcome>> {
  const parsed = batchReleaseSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { context } = caller;
    if (context.role !== 'admin') return { success: false, error: 'not_authorized' };
    const [queue, replayed] = await Promise.all([
      readReleaseQueue(context.orgId),
      replayedInvoices(context, parsed.data.invoices),
    ]);
    const order = releaseOrder(queue, parsed.data.invoices, replayed);
    if (!order) return { success: false, error: 'release_set_changed' };
    const outcome: BatchReleaseOutcome = { released: [], failed: [] };
    for (const pressed of order) {
      if (!replayed.has(pressed.invoiceId) && !(await stillUnremarkable(context.orgId, pressed.invoiceId))) {
        outcome.failed.push({ invoiceId: pressed.invoiceId, error: 'invoice_unusual', findings: [] });
        continue;
      }
      const result = await issueInvoice(pressed);
      if (result.success) {
        const { invoiceNumber, originalFiled } = result;
        outcome.released.push({ invoiceId: pressed.invoiceId, invoiceNumber, originalFiled });
      } else {
        const findings = 'findings' in result ? result.findings : [];
        outcome.failed.push({ invoiceId: pressed.invoiceId, error: result.error, findings });
      }
    }
    return { success: true, ...outcome };
  } catch (error) {
    logError('releaseUnremarkableInvoices: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** The pressed drafts this caller already issued under the key the press gave them: a press repeated after a lost answer. */
async function replayedInvoices(
  context: { orgId: string; userId: string },
  pressed: readonly PressedInvoice[],
): Promise<Set<string>> {
  const attempts = await readIssueAttempts(
    context.orgId,
    context.userId,
    pressed.map((entry) => entry.attemptKey),
  );
  const keyOf = new Map(pressed.map((entry) => [entry.invoiceId, entry.attemptKey]));
  return new Set(
    attempts.filter((attempt) => keyOf.get(attempt.invoiceId) === attempt.attemptKey).map((a) => a.invoiceId),
  );
}

/**
 * The pressed drafts in submission order, replays first, or null when one the
 * Admin saw changed: issued under another key, returned, at another version,
 * or standing out now.
 */
function releaseOrder(
  queue: readonly ReleaseQueueEntry[],
  pressed: readonly PressedInvoice[],
  replayed: ReadonlySet<string>,
): PressedInvoice[] | null {
  const waiting = new Map(queue.map((entry) => [entry.id, entry]));
  const fresh = pressed.filter((entry) => !replayed.has(entry.invoiceId));
  const unchanged = fresh.every((entry) => {
    const now = waiting.get(entry.invoiceId);
    return now !== undefined && now.version === entry.expectedVersion && now.reasons.length === 0;
  });
  if (!unchanged) return null;
  const byId = new Map(fresh.map((entry) => [entry.invoiceId, entry]));
  return [
    ...pressed.filter((entry) => replayed.has(entry.invoiceId)),
    ...queue.flatMap((entry) => byId.get(entry.id) ?? []),
  ];
}

/**
 * Whether the draft still has no unusual fact right before its issue: a
 * Schlussrechnung's undeducted instalments change with another invoice of its
 * work, not with its own version.
 */
async function stillUnremarkable(organizationId: string, invoiceId: string): Promise<boolean> {
  const invoice = await readIssuedInvoice(organizationId, invoiceId);
  // A draft gone or issued meanwhile is issueInvoice's to refuse.
  return !invoice || invoice.status !== 'entwurf' || unusualReasonsOf(invoice).length === 0;
}
