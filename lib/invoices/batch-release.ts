import { z } from '@/lib/zod';
import { issueInvoiceSchema } from './action-schemas';
import type { IssueFinding } from './issue-model';
import type { InvoiceKind } from './types';
import type { UnusualReason } from './unusual';

// „Alle unauffälligen freigeben“: the Admin releases every submitted draft
// without an unusual fact (unusual.ts) with one press. Each issues through
// the single release, „Freigeben“ (issue-actions.ts), in submission order.
// Unit-tested in batch-release.test.ts; the action's boundaries in
// lib/testing/fixtures/invoice-batch-release-boundaries.ts.

/**
 * The most drafts one press releases. Each renders, checks and files its
 * original, so a longer press would outrun the page's time limit; the
 * oldest ones go first and the next press takes the rest.
 */
const BATCH_RELEASE_MAX = 20;

/** A submitted draft as the release list shows it. */
export type ReleaseQueueEntry = {
  id: string;
  version: number;
  submittedAt: string;
  submittedByName: string | null;
  kind: InvoiceKind;
  clientName: string;
  /** The Rechnungsempfänger when it is not the customer. */
  recipientName: string | null;
  /** The work it bills, such as „Auftrag AUF-2026-0142 · Bad sanieren“; null for an invoice without one. */
  workLabel: string | null;
  /** Gross after deductions, or null when there are more deductions than the reader returns. */
  grossCents: number | null;
  /** The Skonto shown for confirmation when a Schlussrechnung deducts one. */
  skonto: { basisPoints: number; netCents: number } | null;
  /** A Schlussrechnung's instalments it deducts now; empty for any other kind. */
  deductedInvoiceIds: string[];
  /** Why it stands out; empty when it is unremarkable. */
  reasons: UnusualReason[];
};

/** The drafts one press releases: the oldest unremarkable ones, at most BATCH_RELEASE_MAX. */
export function batchOf(queue: readonly ReleaseQueueEntry[]): ReleaseQueueEntry[] {
  return queue.filter((entry) => entry.reasons.length === 0).slice(0, BATCH_RELEASE_MAX);
}

export const batchReleaseSchema = z.object({
  /** The drafts the Admin saw in the batch, each with its own attempt key from the confirmation. */
  invoices: z
    .array(issueInvoiceSchema.required({ deductedInvoiceIds: true }))
    .min(1)
    .max(BATCH_RELEASE_MAX)
    .refine((invoices) => new Set(invoices.map((entry) => entry.invoiceId)).size === invoices.length),
});
export type BatchReleaseInput = z.input<typeof batchReleaseSchema>;

/** One draft the batch did not issue, with the refusal or the rules' findings. */
export type BatchReleaseFailure = {
  invoiceId: string;
  error: string;
  findings: IssueFinding[];
  blockingInstalmentNumber?: string;
};

export type BatchReleaseOutcome = {
  /** Each issued draft; `originalFiled` false asks for „Beleg erstellen“ on its page. */
  released: Array<{ invoiceId: string; invoiceNumber: string; originalFiled: boolean }>;
  failed: BatchReleaseFailure[];
};
