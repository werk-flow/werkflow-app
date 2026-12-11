'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { readWorkSkontoTerms } from '@/lib/offers/reads';
import type { SkontoTier } from '@/lib/offers/skonto-tiers';
import type { ActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { readWorkOrders } from '@/lib/orders/reads';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import {
  createInvoiceSchema,
  deleteInvoiceDraftSchema,
  saveInvoiceDraftSchema,
  setPrepaymentSkontoSchema,
  type CreateInvoiceInput,
  type DeleteInvoiceDraftInput,
  type SaveInvoiceDraftInput,
  type SetPrepaymentSkontoInput,
} from './action-schemas';
import { draftAmountsOrNull, storedDraftLines } from './amounts';
import { draftOfAttempt } from './draft-attempt';
import { prepaymentDraftLines } from './prepayment-draft';
import type { InvoiceLineValues } from './types';

// Admin and Büro keep the invoices. Every action resolves the caller's
// organization and manager role on the server and passes only those; the
// database function checks the actor again, refuses every id outside the
// organization and writes the history in the same call
// (supabase/migrations/20261219100000_keep_invoice_drafts_with_their_lines_and_totals.sql).
// The server computes every amount with the invoice core and stores it.

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'client_not_found',
    'client_archived',
    'work_not_found',
    'attempt_changed',
    'invoice_deposit_changed',
    'invoice_not_found',
    'invoice_not_draft',
    'invoice_work_required',
    'stale_version',
    'invoice_submitted',
  ]),
);

type DraftCaller = Pick<ActionContext, 'orgId' | 'userId'>;
type ParsedDraftInput = ReturnType<typeof createInvoiceSchema.parse>;

async function createEmptyInvoiceDraft(
  { orgId, userId }: DraftCaller,
  input: ParsedDraftInput,
): Promise<ActionResult<{ invoiceId: string }>> {
  const { data, error } = await createSupabaseAdminClient().rpc(
    'create_invoice',
    rpcArgs('create_invoice', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_attempt_key: input.attemptKey,
      p_client_id: input.clientId,
      p_work_kind: input.work?.kind ?? null,
      p_work_id: input.work?.id ?? null,
      p_kind: input.kind,
    }),
  );
  if (error || !data) return refusal(error, 'save_failed', 'createInvoice: create_invoice failed');
  return { success: true, invoiceId: data };
}

type DepositPreparation = {
  lines: InvoiceLineValues[];
  scope: { chosenTier: SkontoTier; sourceIds: string[] } | null;
};

const EMPTY_DEPOSIT: DepositPreparation = { lines: [], scope: null };

async function readDepositLines(work: WorkLeadTarget): Promise<ActionResult<DepositPreparation>> {
  const terms = await readWorkSkontoTerms(work);
  if (!terms.success) {
    // Conflicting orders have no agreed choice to prefill.
    if (terms.error !== 'skonto_terms_conflict') return terms;
    return { success: true, ...EMPTY_DEPOSIT };
  }
  if (!terms.chosenTier) return { success: true, ...EMPTY_DEPOSIT };
  const workOrders = await readWorkOrders(work);
  if (!workOrders.success) return workOrders;
  const lines = prepaymentDraftLines(workOrders.orders, terms.chosenTier.prepaymentShareBasisPoints);
  if (!lines) return { success: false, error: 'invoice_too_many_lines' };
  const sourceIds = workOrders.orders
    .flatMap((order) => [
      order.id,
      ...order.changes
        .filter((change) => change.decision === 'released')
        .map((change) => change.acceptanceId),
    ])
    .sort();
  return { success: true, lines, scope: { chosenTier: terms.chosenTier, sourceIds } };
}

async function createDepositDraft(
  { orgId, userId }: DraftCaller,
  input: ParsedDraftInput,
  work: WorkLeadTarget,
): Promise<ActionResult<{ invoiceId: string }>> {
  const earlier = await draftOfAttempt(orgId, userId, input.attemptKey);
  if (earlier === 'load_failed') return { success: false, error: 'load_failed' };

  // A retry skips the work reads but still matches the request in the write function.
  const prepared: ActionResult<DepositPreparation> = earlier
    ? { success: true, ...EMPTY_DEPOSIT }
    : await readDepositLines(work);
  if (!prepared.success) return prepared;
  const amounts = draftAmountsOrNull(prepared.lines);
  if (!amounts) return { success: false, error: 'save_failed' };
  const { data, error } = await createSupabaseAdminClient().rpc(
    'create_prefilled_deposit_invoice',
    rpcArgs('create_prefilled_deposit_invoice', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_attempt_key: input.attemptKey,
      p_client_id: input.clientId,
      p_work_kind: work.targetType,
      p_work_id: work.targetId,
      p_expected_scope: prepared.scope,
      p_lines: storedDraftLines(prepared.lines, amounts),
      p_totals: amounts.totals,
    }),
  );
  if (error || !data)
    return refusal(error, 'save_failed', 'createInvoice: create_prefilled_deposit_invoice failed');
  return { success: true, invoiceId: data };
}

/**
 * Creates a draft of a kind for a customer, optionally for one of its jobs,
 * projects or Servicefälle; an instalment always for one of its jobs or projects.
 */
export async function createInvoice(
  rawInput: CreateInvoiceInput,
): Promise<ActionResult<{ invoiceId: string }>> {
  const parsed = createInvoiceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    if (input.kind === 'anzahlungsrechnung' && input.work && input.work.kind !== 'service_case') {
      return await createDepositDraft(caller.context, input, {
        targetType: input.work.kind,
        targetId: input.work.id,
      });
    }
    return await createEmptyInvoiceDraft(caller.context, input);
  } catch (error) {
    logError('createInvoice: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Saves a draft's terms and lines with the amounts the server computed; answers the new version. */
export async function saveInvoiceDraft(
  rawInput: SaveInvoiceDraftInput,
): Promise<ActionResult<{ version: number }>> {
  const parsed = saveInvoiceDraftSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    // A line the line rule refuses (an amount beyond the safe range) is the office's input to fix.
    const amounts = draftAmountsOrNull(input.lines);
    if (!amounts) return { success: false, error: 'invalid_input' };
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_invoice_draft',
      rpcArgs('save_invoice_draft', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_invoice_id: input.invoiceId,
        p_expected_version: input.expectedVersion,
        p_attempt_key: input.attemptKey,
        // The mark that every line names its source: no line inherits a position by its values.
        p_terms: { ...input.terms, linesCarrySources: true },
        p_lines: storedDraftLines(input.lines, amounts),
        p_totals: amounts.totals,
      }),
    );
    if (error || data === null)
      return refusal(error, 'save_failed', 'saveInvoiceDraft: save_invoice_draft failed');
    return { success: true, version: data };
  } catch (error) {
    logError('saveInvoiceDraft: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Deletes a draft with its lines; its history stays. */
export async function deleteInvoiceDraft(rawInput: DeleteInvoiceDraftInput): Promise<ActionResult> {
  const parsed = deleteInvoiceDraftSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const { error } = await createSupabaseAdminClient().rpc('delete_invoice_draft', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_invoice_id: input.invoiceId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
    });
    if (error) return refusal(error, 'delete_failed', 'deleteInvoiceDraft: delete_invoice_draft failed');
    return { success: true };
  } catch (error) {
    logError('deleteInvoiceDraft: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Removes the Skonto für Anzahlung from a Schlussrechnung draft, for example
 * when the Anzahlung came late, or takes it back. The draft's version stays,
 * so the editor's unsaved lines still save; the issue confirms the Skonto.
 */
export async function setPrepaymentSkonto(rawInput: SetPrepaymentSkontoInput): Promise<ActionResult> {
  const parsed = setPrepaymentSkontoSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const { error } = await createSupabaseAdminClient().rpc('set_invoice_prepayment_skonto', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_invoice_id: input.invoiceId,
      p_attempt_key: input.attemptKey,
      p_removed: input.removed,
    });
    if (error)
      return refusal(error, 'save_failed', 'setPrepaymentSkonto: set_invoice_prepayment_skonto failed');
    return { success: true };
  } catch (error) {
    logError('setPrepaymentSkonto: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
