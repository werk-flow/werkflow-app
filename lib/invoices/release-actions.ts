'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { En16931CheckError } from '@/lib/invoicing/check-en16931';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { z } from '@/lib/zod';
import type { InvoiceCheckFailure } from './issue-model';
import { completenessFindings, readIssueSnapshot } from './issue-sources';
import { checkUnderNextNumber } from './original';
import { readIssuedInvoice } from './reads';
import {
  returnInvoiceSchema,
  setInvoiceReleaseSchema,
  submitInvoiceSchema,
  type ReturnInvoiceInput,
  type SetInvoiceReleaseInput,
  type SubmitInvoiceInput,
} from './release';
import { canAdminister } from '@/lib/org/can-administer';

// „Zur Freigabe vorlegen“, „Zurückgeben“ and the setting
// (supabase/migrations/20270902090000_require_an_admin_release_for_invoices.sql).
// „Freigeben“ is the Admin's „Ausstellen“ (issue-actions.ts). Each function
// checks the actor's role and the setting again under the series' lock.

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invoice_not_found',
    'invoice_not_draft',
    'stale_version',
    'invoice_incomplete',
    'invoice_final_issued',
    'invoice_submitted',
    'invoice_not_submitted',
    'invoice_release_off',
    'invoice_release_moved',
  ]),
);

const versionSchema = z.number().int().min(1);

/** How often the switch is called when a release in flight moved a waiting invoice. */
const SWITCH_ATTEMPTS = 3;

/**
 * Submits a draft for the Admin's release. The issue's checks run first,
 * under the number the series would give it now, so only a draft that would
 * issue is submitted; a draft that fails them stays a draft and the answer
 * names what is wrong.
 */
export async function submitInvoiceForRelease(
  rawInput: SubmitInvoiceInput,
): Promise<ActionResult<{ version: number }> | InvoiceCheckFailure> {
  const parsed = submitInvoiceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { context } = caller;
    const admin = createSupabaseAdminClient();
    const invoice = await readIssuedInvoice(context.orgId, input.invoiceId);
    if (!invoice) return { success: false, error: 'invoice_not_found' };
    // Not the draft the press saw: a retry after a lost answer, whose first submit the function answers
    // without checking again, or a change the function refuses.
    if (invoice.status === 'entwurf' && invoice.version === input.expectedVersion) {
      const missing = completenessFindings(invoice);
      if (missing.length > 0) return { success: false, error: 'invoice_check_failed', findings: missing };
      const snapshot = await readIssueSnapshot(admin, context, invoice);
      if (!snapshot) return { success: false, error: 'load_failed' };
      const checked = await checkUnderNextNumber(context.orgId, input.invoiceId, invoice, snapshot);
      if (!checked.success) return checked;
    }
    const { data, error } = await admin.rpc('submit_invoice', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_invoice_id: input.invoiceId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
    });
    const version = versionSchema.safeParse(data);
    if (error || !version.success) {
      return refusal(error, 'submit_failed', 'submitInvoiceForRelease: submit_invoice failed');
    }
    return { success: true, version: version.data };
  } catch (error) {
    if (error instanceof En16931CheckError) {
      logError('submitInvoiceForRelease: rule check unavailable', error.cause);
      return { success: false, error: 'invoice_check_unavailable' };
    }
    logError('submitInvoiceForRelease: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * „Zurückgeben“: the Admin turns a submitted invoice back into a draft for Büro, with an optional note. A
 * repeat under the same key answers the first return; one with another note is refused with `attempt_changed`.
 */
export async function returnInvoiceToDraft(
  rawInput: ReturnInvoiceInput,
): Promise<ActionResult<{ version: number }>> {
  const parsed = returnInvoiceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { context } = caller;
    if (!canAdminister(context.role)) return { success: false, error: 'not_authorized' };
    const { data, error } = await createSupabaseAdminClient().rpc('return_invoice', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_invoice_id: input.invoiceId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
      p_note: input.note,
    });
    const version = versionSchema.safeParse(data);
    if (error || !version.success) {
      return refusal(error, 'return_failed', 'returnInvoiceToDraft: return_invoice failed');
    }
    return { success: true, version: version.data };
  } catch (error) {
    logError('returnInvoiceToDraft: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Turns „Rechnungen brauchen Freigabe“ on or off, Admin only. Turning it off
 * returns every waiting invoice to a draft; the answer says how many.
 */
export async function setInvoiceReleaseRequired(
  rawInput: SetInvoiceReleaseInput,
): Promise<ActionResult<{ returned: number }>> {
  const parsed = setInvoiceReleaseSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (caller.context.orgId !== parsed.data.organizationId) {
      return { success: false, error: 'organization_changed' };
    }
    if (!canAdminister(caller.context.role)) return { success: false, error: 'not_authorized' };
    const call = () =>
      createSupabaseAdminClient().rpc('set_invoice_release_required', {
        p_actor_id: caller.context.userId,
        p_organization_id: caller.context.orgId,
        p_release_required: parsed.data.releaseRequired,
      });
    // A release in flight of an invoice submitted meanwhile refuses the switch; it waits for it on the next call.
    let { data, error } = await call();
    for (
      let attempt = 1;
      attempt < SWITCH_ATTEMPTS && error?.message === 'invoice_release_moved';
      attempt += 1
    ) {
      ({ data, error } = await call());
    }
    const returned = z.number().int().nonnegative().safeParse(data);
    if (error || !returned.success) {
      return refusal(error, 'save_failed', 'setInvoiceReleaseRequired: set_invoice_release_required failed');
    }
    revalidatePath('/einstellungen/rechnungen');
    return { success: true, returned: returned.data };
  } catch (error) {
    logError('setInvoiceReleaseRequired: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
