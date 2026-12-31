'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import {
  batchReleaseSchema,
  type BatchReleaseFailure,
  type BatchReleaseInput,
  type BatchReleaseOutcome,
} from './batch-release';
import { issueInvoice } from './issue-actions';
import { allowancePercentOf } from './prepayment-skonto';
import { readIssuedInvoice } from './reads';
import { readIssueAttempts } from './release-queue';
import { readInvoiceRelease } from './release-reads';
import { unusualReasonsOf } from './unusual';
import { canAdminister } from '@/lib/org/can-administer';

type PressedInvoice = BatchReleaseInput['invoices'][number];

/** Refusals that do not say whether the issue committed: its answer was lost or unreadable. */
const UNCERTAIN_ISSUES = new Set(['issue_failed', 'unexpected_error']);

/**
 * „Alle unauffälligen freigeben“: issues the batch the Admin saw, each draft
 * through „Freigeben“ (issueInvoice) with its own attempt key, in the order
 * the list showed them (oldest submission first). Nothing issues when a
 * pressed draft is not waiting for release or changed since: issued under
 * another key, returned, at another version, standing out, or a
 * Schlussrechnung deducting other instalments or Skonto. A draft that stands out by
 * its turn, or that the rules or the database refuse, is not issued and the
 * answer names why; the others still issue. An issue whose answer was lost
 * is looked up by its key before the answer calls it not issued.
 */
// separate-writes: independent — each invoice issues through issueInvoice with its own number and original. A changed draft stops the batch before the first new issue; after that check, one that the rules or the database refuse stays submitted and must not keep the others from issuing (werk-flow/werkflow-planning#681).
export async function releaseUnremarkableInvoices(
  rawInput: BatchReleaseInput,
): Promise<ActionResult<BatchReleaseOutcome>> {
  const parsed = batchReleaseSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { context } = caller;
    if (!canAdminister(context.role)) return { success: false, error: 'not_authorized' };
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
      if (replayed.size === 0) return { success: false, error: 'release_set_changed' };
      return {
        success: true,
        released: await readConfirmedIssues(context.orgId, replayed),
        failed: fresh.map(({ invoiceId }) => ({ invoiceId, error: 'release_set_changed', findings: [] })),
      };
    }
    const outcome: BatchReleaseOutcome = { released: [], failed: [] };
    for (const entry of pressed) {
      const refusal = replayed.has(entry.invoiceId) ? null : await refusalBeforeIssue(context.orgId, entry);
      if (refusal) {
        outcome.failed.push(refusal);
        continue;
      }
      // The single release checks the confirmed instalments and Skonto against its own read.
      const result = await issueInvoice(entry);
      if (result.success) {
        const { invoiceNumber, originalFiled } = result;
        outcome.released.push({ invoiceId: entry.invoiceId, invoiceNumber, originalFiled });
      } else {
        const findings = 'findings' in result ? result.findings : [];
        outcome.failed.push({
          invoiceId: entry.invoiceId,
          error: result.error,
          findings,
          ...('blockingInstalmentNumber' in result && {
            blockingInstalmentNumber: result.blockingInstalmentNumber,
          }),
        });
      }
    }
    return { success: true, ...(await settledOutcome(context, pressed, outcome)) };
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

/** Reads the current original status of issues already matched to the caller's attempt keys. */
async function readConfirmedIssues(
  organizationId: string,
  ids: ReadonlySet<string>,
): Promise<BatchReleaseOutcome['released']> {
  const invoices = await Promise.all([...ids].map((id) => readIssuedInvoice(organizationId, id)));
  return invoices.flatMap((invoice) =>
    invoice?.issue
      ? [
          {
            invoiceId: invoice.id,
            invoiceNumber: invoice.issue.invoiceNumber,
            originalFiled: invoice.original?.filed ?? false,
          },
        ]
      : [],
  );
}

type ReadInvoice = Awaited<ReturnType<typeof readIssuedInvoice>>;

/**
 * Whether the draft is still the one the Admin saw waiting: a draft at the
 * same version (every release, return and switch moves it), without an
 * unusual fact, a Schlussrechnung deducting the same instalments and Skonto.
 */
function unchangedSince(pressed: PressedInvoice, invoice: ReadInvoice): boolean {
  if (!invoice || invoice.status !== 'entwurf' || invoice.version !== pressed.expectedVersion) return false;
  if (unusualReasonsOf(invoice).length > 0) return false;
  if (invoice.kind !== 'schlussrechnung') return true;
  if (allowancePercentOf(invoice.allowances) !== (pressed.expectedSkontoBasisPoints ?? null)) return false;
  const deducted = new Set(invoice.deductions.map((entry) => entry.invoiceId));
  const confirmed = new Set(pressed.deductedInvoiceIds);
  return deducted.size === confirmed.size && [...confirmed].every((id) => deducted.has(id));
}

/**
 * Why the draft must not issue now, read right before its issue: a
 * Schlussrechnung's undeducted instalments change with another invoice of
 * its work, not with its own version. A failed read refuses this draft only.
 */
async function refusalBeforeIssue(
  organizationId: string,
  pressed: PressedInvoice,
): Promise<BatchReleaseFailure | null> {
  const failedDraft = { invoiceId: pressed.invoiceId, findings: [] };
  try {
    const invoice = await readIssuedInvoice(organizationId, pressed.invoiceId);
    // A draft gone or issued meanwhile is issueInvoice's to refuse.
    if (!invoice || invoice.status !== 'entwurf' || unusualReasonsOf(invoice).length === 0) return null;
    const { blockingInstalmentNumber = null } = invoice;
    return blockingInstalmentNumber !== null
      ? {
          ...failedDraft,
          error: 'invoice_other_recipient_instalment',
          blockingInstalmentNumber,
        }
      : { ...failedDraft, error: 'invoice_unusual' };
  } catch (error) {
    logError('releaseUnremarkableInvoices: a draft could not be read again', error);
    return { ...failedDraft, error: 'load_failed' };
  }
}

/**
 * The outcome with each issue whose answer was lost but whose key issued it
 * among the released ones. Any other such draft, or all of them when the
 * lookup fails, is reported as `issue_unconfirmed`, never as not issued.
 */
async function settledOutcome(
  context: { orgId: string; userId: string },
  pressed: readonly PressedInvoice[],
  outcome: BatchReleaseOutcome,
): Promise<BatchReleaseOutcome> {
  const uncertain = new Set(
    outcome.failed
      .filter((failure) => UNCERTAIN_ISSUES.has(failure.error))
      .map((failure) => failure.invoiceId),
  );
  if (uncertain.size === 0) return outcome;
  try {
    const issued = await replayedInvoices(
      context,
      pressed.filter((entry) => uncertain.has(entry.invoiceId)),
    );
    const confirmed = await readConfirmedIssues(context.orgId, issued);
    const confirmedIds = new Set(confirmed.map((entry) => entry.invoiceId));
    // An issue still committing reads as none yet, so an unconfirmed one stays unclear, never „not issued“.
    return {
      released: [...outcome.released, ...confirmed],
      failed: outcome.failed.flatMap((failure) => {
        if (confirmedIds.has(failure.invoiceId)) return [];
        return uncertain.has(failure.invoiceId) ? [{ ...failure, error: 'issue_unconfirmed' }] : [failure];
      }),
    };
  } catch (error) {
    logError('releaseUnremarkableInvoices: uncertain issues could not be looked up', error);
    return {
      released: outcome.released,
      failed: outcome.failed.map((failure) =>
        uncertain.has(failure.invoiceId) ? { ...failure, error: 'issue_unconfirmed' } : failure,
      ),
    };
  }
}
