'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { batchReleaseSchema, type BatchReleaseInput, type BatchReleaseOutcome } from './batch-release';
import { issueInvoice } from './issue-actions';
import { readIssuedInvoice } from './reads';
import { readIssueAttempts } from './release-queue';
import { readInvoiceRelease } from './release-reads';
import { unusualReasonsOf } from './unusual';

type PressedInvoice = BatchReleaseInput['invoices'][number];

/**
 * „Alle unauffälligen freigeben“: issues the batch the Admin saw, each draft
 * through „Freigeben“ (issueInvoice) with its own attempt key, in the order
 * the list showed them (oldest submission first). Nothing issues when a
 * pressed draft is not waiting for release or changed since: issued under
 * another key, returned, at another version, standing out, or a
 * Schlussrechnung deducting other instalments. A draft that stands out by its turn, or that the rules or the
 * database refuse, stays submitted and the answer names why; the others
 * still issue.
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
    const pressed = parsed.data.invoices;
    const replayed = await replayedInvoices(context, pressed);
    const fresh = pressed.filter((entry) => !replayed.has(entry.invoiceId));
    const seen = await Promise.all(
      fresh.map(async (entry) => {
        const [invoice, release] = await Promise.all([
          readIssuedInvoice(context.orgId, entry.invoiceId),
          readInvoiceRelease(context.orgId, entry.invoiceId),
        ]);
        // Only a draft Büro submitted while release is on belongs to a batch; an Admin issues any other directly.
        return release.required && release.submission ? invoice : null;
      }),
    );
    if (fresh.some((entry, index) => !unchangedSince(entry, seen[index] ?? null))) {
      return { success: false, error: 'release_set_changed' };
    }
    const outcome: BatchReleaseOutcome = { released: [], failed: [] };
    for (const entry of pressed) {
      const refusal = replayed.has(entry.invoiceId) ? null : await refusalBeforeIssue(context.orgId, entry);
      if (refusal) {
        outcome.failed.push({ invoiceId: entry.invoiceId, error: refusal, findings: [] });
        continue;
      }
      const result = await issueInvoice(entry);
      if (result.success) {
        const { invoiceNumber, originalFiled } = result;
        outcome.released.push({ invoiceId: entry.invoiceId, invoiceNumber, originalFiled });
      } else {
        const findings = 'findings' in result ? result.findings : [];
        outcome.failed.push({ invoiceId: entry.invoiceId, error: result.error, findings });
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

type ReadInvoice = Awaited<ReturnType<typeof readIssuedInvoice>>;

/**
 * Whether the draft is still the one the Admin saw waiting: a draft at the
 * same version (every release, return and switch moves it), without an
 * unusual fact, a Schlussrechnung deducting the same instalments.
 */
function unchangedSince(pressed: PressedInvoice, invoice: ReadInvoice): boolean {
  if (!invoice || invoice.status !== 'entwurf' || invoice.version !== pressed.expectedVersion) return false;
  if (unusualReasonsOf(invoice).length > 0) return false;
  if (invoice.kind !== 'schlussrechnung') return true;
  const deducted = new Set(invoice.deductions.map((entry) => entry.invoiceId));
  const confirmed = new Set(pressed.deductedInvoiceIds);
  return deducted.size === confirmed.size && [...confirmed].every((id) => deducted.has(id));
}

/**
 * Why the draft must not issue now, read right before its issue: a
 * Schlussrechnung's undeducted instalments change with another invoice of
 * its work, not with its own version. A failed read refuses this draft only.
 */
async function refusalBeforeIssue(organizationId: string, pressed: PressedInvoice): Promise<string | null> {
  try {
    const invoice = await readIssuedInvoice(organizationId, pressed.invoiceId);
    // A draft gone or issued meanwhile is issueInvoice's to refuse.
    if (!invoice || invoice.status !== 'entwurf') return null;
    return unusualReasonsOf(invoice).length > 0 ? 'invoice_unusual' : null;
  } catch (error) {
    logError('releaseUnremarkableInvoices: a draft could not be read again', error);
    return 'load_failed';
  }
}
