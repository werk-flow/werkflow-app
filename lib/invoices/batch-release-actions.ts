'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import {
  batchOf,
  batchReleaseSchema,
  type BatchReleaseInput,
  type BatchReleaseOutcome,
  type ReleaseQueueEntry,
} from './batch-release';
import { issueInvoice } from './issue-actions';
import { readIssuedInvoice } from './reads';
import { readReleaseQueue } from './release-queue';

type PressedInvoice = BatchReleaseInput['invoices'][number];

/**
 * „Alle unauffälligen freigeben“: issues the batch the Admin saw, each draft
 * through „Freigeben“ (issueInvoice) with its own attempt key, oldest
 * submission first. A draft the rules or the database refuse stays
 * submitted and the answer names why; the others still issue. When the
 * batch differs from the one the list shows now, nothing issues.
 */
export async function releaseUnremarkableInvoices(
  rawInput: BatchReleaseInput,
): Promise<ActionResult<BatchReleaseOutcome>> {
  const parsed = batchReleaseSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    if (caller.context.role !== 'admin') return { success: false, error: 'not_authorized' };
    const queue = await readReleaseQueue(caller.context.orgId);
    const order = await releaseOrder(caller.context.orgId, queue, parsed.data.invoices);
    if (!order) return { success: false, error: 'release_set_changed' };
    const outcome: BatchReleaseOutcome = { released: [], failed: [] };
    for (const pressed of order) {
      const result = await issueInvoice(pressed);
      if (result.success) {
        outcome.released.push({ invoiceId: pressed.invoiceId, invoiceNumber: result.invoiceNumber });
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

/**
 * The pressed drafts in submission order, or null when they are not the
 * batch the list shows now. Every draft of today's batch must be pressed at
 * the version the Admin saw. A pressed draft outside it must be issued: a
 * retried press after a lost answer, which issueInvoice answers with the
 * first issue under the same key. One still waiting with a reason, returned
 * or gone means the list changed.
 */
async function releaseOrder(
  organizationId: string,
  queue: readonly ReleaseQueueEntry[],
  pressed: readonly PressedInvoice[],
): Promise<PressedInvoice[] | null> {
  const byId = new Map(pressed.map((entry) => [entry.invoiceId, entry]));
  const batch: PressedInvoice[] = [];
  for (const entry of batchOf(queue)) {
    const seen = byId.get(entry.id);
    if (seen?.expectedVersion !== entry.version) return null;
    batch.push(seen);
  }
  const waiting = new Set(queue.map((entry) => entry.id));
  const batchIds = new Set(batch.map((entry) => entry.invoiceId));
  const issuedBefore = pressed.filter((entry) => !batchIds.has(entry.invoiceId));
  for (const entry of issuedBefore) {
    if (waiting.has(entry.invoiceId)) return null;
    const invoice = await readIssuedInvoice(organizationId, entry.invoiceId);
    if (!invoice?.issue) return null;
  }
  return [...issuedBefore, ...batch];
}
