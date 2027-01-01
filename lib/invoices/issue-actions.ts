'use server';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { En16931CheckError } from '@/lib/invoicing/check-en16931';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { toJson } from '@/lib/supabase/json';
import { isConfirmedWriteRefusal, writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  fileInvoiceOriginalSchema,
  issueInvoiceSchema,
  type FileInvoiceOriginalInput,
  type IssueInvoiceInput,
} from './action-schemas';
import { resolveManagerContext } from '@/lib/org/manager-context';
import type { InvoiceCheckFailure, IssueSnapshot } from './issue-model';
import { completenessFindings, readIssueSnapshot } from './issue-sources';
import {
  discardInvoiceOriginal,
  fileInvoiceOriginalFor,
  issueUnderCheckedNumber,
  type NextIssue,
  type StoredOriginal,
} from './original';
import { readIssuedInvoice } from './reads';
import { draftAmounts } from './amounts';
import { allowancePercentOf, storedAllowances } from './prepayment-skonto';
import type { InvoiceDetail } from './types';

// „Ausstellen“ (supabase/migrations/20270205090000_issue_invoices_with_gapless_numbers.sql).
// Order of work: the server builds the invoice from the draft and one
// company-profile snapshot and runs the EN 16931 rules and the renderer under
// the series' next number and today's date; a refusal answers the fields at
// fault and the draft stays a draft. The original rendered under them is
// stored, and issue_invoice assigns exactly that number and date, freezes the
// invoice and registers and files the original in one transaction, or
// refuses when another issue took the number meanwhile, and the server checks
// again. If the original could not be stored the invoice is issued with its
// original pending, and „Beleg erstellen“ renders the same bytes again.

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invoice_not_found',
    'invoice_not_draft',
    'stale_version',
    'invoice_incomplete',
    'invoice_work_required',
    'invoice_number_moved',
    'invoice_numbers_exhausted',
    'invoice_final_issued',
    'invoice_deductions_moved',
    'invoice_skonto_moved',
    'invoice_final_negative',
    'invoice_deductions_exceeded',
    'invoice_release_required',
    'billing_position_invoiced',
  ]),
);

/** Whether `ids` names exactly the instalments `deductions` deduct, each once. */
function sameInstalments(ids: readonly string[] | null, deductions: InvoiceDetail['deductions']): boolean {
  const deducted = new Set(deductions.map((entry) => entry.invoiceId));
  const seen = new Set(ids);
  return (
    ids !== null &&
    seen.size === ids.length &&
    seen.size === deducted.size &&
    ids.every((id) => deducted.has(id))
  );
}

/**
 * What a Schlussrechnung's issue copies besides the number: its Skonto für
 * Anzahlung and each deduction as the server computed them, and the totals
 * left after them; null for any other kind.
 */
function finalIssueOf(invoice: InvoiceDetail) {
  if (invoice.kind !== 'schlussrechnung') return null;
  return {
    p_allowances: toJson(storedAllowances(invoice.allowances)),
    // The removal they were computed under; another session's change since then is refused.
    p_prepayment_skonto_removed: invoice.prepaymentSkonto?.removed ?? false,
    // And the work's tiers they came from, null when its orders disagree; an order converted since is refused.
    p_skonto_tiers: invoice.prepaymentSkonto?.conflict ? null : toJson(invoice.prepaymentSkonto?.tiers ?? []),
    p_deductions: toJson(
      invoice.deductions.map(({ invoiceId, taxRateBasisPoints, netCents, taxCents }) => ({
        invoiceId,
        taxCategory: taxRateBasisPoints === 0 ? 'Z' : 'S',
        taxRateBasisPoints,
        netCents,
        taxCents,
      })),
    ),
    p_totals: toJson(
      draftAmounts(invoice.lines, invoice.deductions, allowancePercentOf(invoice.allowances)).totals,
    ),
  };
}

export type IssueInvoiceResult =
  | ActionResult<{ invoiceNumber: string; originalFiled: boolean }>
  | InvoiceCheckFailure
  | (ActionFailure<'invoice_other_recipient_instalment'> & { blockingInstalmentNumber: string });

const issuedSchema = z.object({
  invoiceNumber: z.string(),
  issueDate: z.iso.date(),
  version: z.number().int(),
  originalDocumentId: uuidSchema.nullable(),
});

/** Recover a committed press from its history and frozen invoice. The rendered file and live tiers were server inputs. */
async function replayFinalIssue(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  context: { userId: string; orgId: string },
  input: IssueInvoiceInput,
  issuedInvoice?: ReadInvoice,
): Promise<IssueInvoiceResult | null> {
  const { data: event, error } = await admin
    .from('invoice_events')
    .select('version')
    .eq('organization_id', context.orgId)
    .eq('actor_id', context.userId)
    .eq('invoice_id', input.invoiceId)
    .eq('attempt_key', input.attemptKey)
    .eq('event_type', 'issued')
    .maybeSingle();
  if (error) return refusal(error, 'issue_failed', 'issueInvoice: replay history read failed');
  if (!event) return null;
  const invoice = issuedInvoice ?? (await readIssuedInvoice(context.orgId, input.invoiceId));
  if (!invoice?.issue || invoice.kind !== 'schlussrechnung' || invoice.cancels) return null;
  if (
    event.version !== input.expectedVersion + 1 ||
    !sameInstalments(input.deductedInvoiceIds ?? null, invoice.deductions) ||
    allowancePercentOf(invoice.allowances) !== (input.expectedSkontoBasisPoints ?? null)
  ) {
    return { success: false, error: 'attempt_changed' };
  }
  return {
    success: true,
    invoiceNumber: invoice.issue.invoiceNumber,
    originalFiled: invoice.issue.snapshot.originalFiledAtIssue ?? invoice.original !== null,
  };
}

/**
 * Issues a checked draft: the next number of the series, frozen for good, its
 * original filed for ten years. A draft that fails the check stays a draft
 * and the answer names what is wrong.
 */
// separate-writes: outside-system — queue_storage_purge queues the original's new key before its bytes are stored; issue_invoice or issue_final_invoice_with_work_skonto then issues and files in one call, and a call that never commits leaves the file to the purge.
export async function issueInvoice(rawInput: IssueInvoiceInput): Promise<IssueInvoiceResult> {
  const parsed = issueInvoiceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { context } = caller;
    const admin = createSupabaseAdminClient();
    const invoice = await readIssuedInvoice(context.orgId, input.invoiceId);
    if (!invoice) return { success: false, error: 'invoice_not_found' };
    // Issued already: the function answers a retry of the same press with its first issue, else refuses.
    if (invoice.issue) {
      if (invoice.kind === 'schlussrechnung') {
        return (
          (await replayFinalIssue(admin, context, input, invoice)) ?? {
            success: false,
            error: 'invoice_not_draft',
          }
        );
      }
      const { snapshot, invoiceNumber, issueDate } = invoice.issue;
      return await issueChecked(
        admin,
        context,
        input,
        { snapshot, final: null },
        { number: invoiceNumber, issueDate },
        null,
      );
    }
    if (invoice.status !== 'entwurf') return { success: false, error: 'invoice_not_draft' };
    if (invoice.version !== input.expectedVersion) return { success: false, error: 'stale_version' };

    // The office confirmed the deductions it saw; an instalment issued or cancelled since then asks for a reload.
    if (
      invoice.kind === 'schlussrechnung' &&
      !sameInstalments(input.deductedInvoiceIds ?? null, invoice.deductions)
    ) {
      return (
        (await replayFinalIssue(admin, context, input)) ?? {
          success: false,
          error: 'invoice_deductions_moved',
        }
      );
    }
    // And the Skonto für Anzahlung it saw: a tier reached or lost since, or the office's removal, asks for a reload.
    if (
      invoice.kind === 'schlussrechnung' &&
      allowancePercentOf(invoice.allowances) !== (input.expectedSkontoBasisPoints ?? null)
    ) {
      return (
        (await replayFinalIssue(admin, context, input)) ?? { success: false, error: 'invoice_skonto_moved' }
      );
    }
    const missing = completenessFindings(invoice);
    if (missing.length > 0) return { success: false, error: 'invoice_check_failed', findings: missing };
    const snapshot = await readIssueSnapshot(admin, context, invoice);
    if (!snapshot) return { success: false, error: 'load_failed' };
    const final = finalIssueOf(invoice);
    return await issueUnderCheckedNumber(context, input.invoiceId, invoice, snapshot, (next, stored) =>
      issueChecked(admin, context, input, { snapshot, final }, next, stored),
    );
  } catch (error) {
    if (error instanceof En16931CheckError) {
      logError('issueInvoice: rule check unavailable', error.cause);
      return { success: false, error: 'invoice_check_unavailable' };
    }
    logError('issueInvoice: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Assigns the checked number and date, freezes the checked draft and files
 * the original stored for them in one call; a Schlussrechnung copies its
 * deductions in that call. A stored original that is not the invoice's registered one is
 * discarded; after an unknown outcome it stays, as the call may commit.
 */
async function issueChecked(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  context: { userId: string; orgId: string },
  input: IssueInvoiceInput,
  issue: { snapshot: IssueSnapshot; final: ReturnType<typeof finalIssueOf> },
  checked: NextIssue,
  stored: StoredOriginal | null,
): Promise<IssueInvoiceResult> {
  const args = {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_invoice_id: input.invoiceId,
    p_expected_version: input.expectedVersion,
    p_attempt_key: input.attemptKey,
    p_snapshot: toJson(issue.snapshot),
    p_expected_number: checked.number,
    p_expected_issue_date: checked.issueDate,
    ...(stored && {
      p_original_document_id: stored.documentId,
      p_original_storage_path: stored.path,
      p_original_file_name: stored.fileName,
      p_original_size_bytes: stored.sizeBytes,
      p_original_content_hash: stored.contentHash,
    }),
  };
  const { data, error } = issue.final
    ? await admin.rpc('issue_final_invoice_with_work_skonto', {
        ...args,
        ...issue.final,
        p_organization_id: context.orgId,
      })
    : await admin.rpc('issue_invoice', args);
  const issued = issuedSchema.safeParse(data);
  const registeredOther = issued.success && issued.data.originalDocumentId !== stored?.documentId;
  if (stored && (isConfirmedWriteRefusal(error) || registeredOther)) {
    await discardInvoiceOriginal(context.orgId, stored);
  }
  // Two overlapping copies of the same press can render different file IDs before one commits.
  if (issue.final && error?.message === 'attempt_changed') {
    const replay = await replayFinalIssue(admin, context, input);
    if (replay) return replay;
  }
  if (error?.code === 'P0001' && error.message === 'invoice_other_recipient_instalment') {
    // The guard supplies one invoice number from this organization's work.
    const number = z
      .string()
      .regex(/^[A-Za-z0-9._/-]{1,35}$/)
      .safeParse(error.details);
    return {
      success: false,
      error: 'invoice_other_recipient_instalment',
      ...(number.success ? { blockingInstalmentNumber: number.data } : {}),
    };
  }
  if (error || !issued.success) return refusal(error, 'issue_failed', 'issueInvoice: issue_invoice failed');
  return {
    success: true,
    invoiceNumber: issued.data.invoiceNumber,
    originalFiled: issued.data.originalDocumentId !== null,
  };
}

type ReadInvoice = Awaited<ReturnType<typeof readIssuedInvoice>>;

/** Files the original of an issued invoice; a failure leaves it pending and is logged. */
async function fileOriginal(
  context: { userId: string; orgId: string },
  issued: ReadInvoice,
): Promise<boolean> {
  try {
    if (!issued?.issue) return false;
    return await fileInvoiceOriginalFor(createSupabaseAdminClient(), context, { ...issued, ...issued.issue });
  } catch (error) {
    if (error instanceof En16931CheckError) throw error;
    logError('fileInvoiceOriginal: original not filed', error);
    return false;
  }
}

/** „Beleg erstellen“: renders, registers and files the original an issued invoice still lacks. */
// separate-writes: outside-system — queue_storage_purge queues the original's new key before its bytes are stored; register_invoice_original then files it in one call, and a call that never commits leaves the file to the purge.
export async function fileInvoiceOriginal(rawInput: FileInvoiceOriginalInput): Promise<ActionResult> {
  const parsed = fileInvoiceOriginalSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const invoice = await readIssuedInvoice(caller.context.orgId, parsed.data.invoiceId);
    if (!invoice) return { success: false, error: 'invoice_not_found' };
    if (!invoice.issue) return { success: false, error: 'invoice_not_issued' };
    return (await fileOriginal(caller.context, invoice))
      ? { success: true }
      : { success: false, error: 'original_failed' };
  } catch (error) {
    if (error instanceof En16931CheckError) {
      logError('fileInvoiceOriginal: rule check unavailable', error.cause);
      return { success: false, error: 'invoice_check_unavailable' };
    }
    logError('fileInvoiceOriginal: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
