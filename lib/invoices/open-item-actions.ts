'use server';

import { revalidatePath } from 'next/cache';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import { readSetOffChoices, type SetOffInvoice } from '@/lib/incoming-invoices/payment-read';
import { readItemBalance, type ItemBalance } from '@/lib/invoices/invoice-payment-read';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int().positive();
const entry = { attemptKey: uuidSchema, invoiceId: uuidSchema, amountCents: cents };
// The credit and the open amount of the invoice that the page showed.
const offset = z.object({
  ...entry,
  creditNoteId: uuidSchema,
  expectedCreditCents: cents,
  expectedOpenCents: cents,
});
/** What is left on the credit and on the invoice after a set-off was refused as outdated. */
export type SetOffAmounts = { creditCents: number; openCents: number };
const paid = { ...entry, side: z.enum(['customer', 'supplier']), day: z.iso.date() };
const payment = z.union([
  // The open amount the page showed, negative for a credit.
  z.object({ ...paid, kind: z.enum(['payment', 'refund']), expectedBalanceCents: z.number().int() }),
  z.object({ ...paid, kind: z.literal('skonto'), expectedOpenCents: cents }),
  z.object({
    ...paid,
    kind: z.literal('reduction'),
    expectedOpenCents: cents,
    reason: z.string().trim().min(1),
  }),
]);
const refused = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'invoice_not_found',
    'invoice_not_issued',
    'payment_exceeds_claim',
    'refund_exceeds_credit',
    'supplier_invoice_not_found',
    'supplier_invoice_not_payable',
    'open_amount_changed',
    'supplier_mismatch',
    'not_a_credit_note',
    'supplier_invoice_is_credit_note',
    'credit_note_not_approved',
    'supplier_invoice_not_approved',
    'set_off_exceeds_open',
  ]),
);

function saved(
  side: 'supplier' | 'customer',
  ids: string[],
  { data, error }: { data: string | null; error: { message: string } | null },
): ActionResult<{ entryId?: string }> {
  const saved = !error && uuidSchema.safeParse(data).success;
  if (
    saved ||
    (side === 'supplier' && error?.message === 'attempt_changed') ||
    error?.message === 'open_amount_changed' ||
    error?.message === 'supplier_invoice_not_payable' ||
    error?.message === 'credit_note_not_approved' ||
    error?.message === 'supplier_invoice_not_approved' ||
    error?.message === 'set_off_exceeds_open' ||
    error?.message === 'supplier_mismatch' ||
    error?.message === 'payment_exceeds_claim' ||
    error?.message === 'refund_exceeds_credit'
  ) {
    revalidatePath('/rechnungen/offene-posten');
    for (const id of ids) revalidatePath(side === 'customer' ? '/rechnungen/' + id : incomingRecordHref(id));
  }
  if (!saved || !data) return refused(error, 'save_failed', 'Open item write failed');
  return side === 'supplier' ? { success: true, entryId: data } : { success: true };
}

export async function recordOpenItemPayment(
  rawInput: z.input<typeof payment>,
): Promise<ActionResult<{ entryId?: string }> | (ActionFailure & { balance: ItemBalance })> {
  const parsed = payment.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { userId, orgId } = caller.context;
    const input = parsed.data;
    const admin = createSupabaseAdminClient();
    const args = {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_attempt_key: input.attemptKey,
      p_amount_cents: input.amountCents,
      p_payment_date: input.day,
    };
    const customer = input.side === 'customer';
    const document = {
      p_invoice_id: customer ? input.invoiceId : null,
      p_supplier_invoice_id: customer ? null : input.invoiceId,
    };
    const result = saved(
      input.side,
      [input.invoiceId],
      input.kind === 'skonto' || input.kind === 'reduction'
        ? await admin.rpc(
            'record_payment_with_rest',
            rpcArgs('record_payment_with_rest', {
              ...args,
              ...document,
              p_rest_kind: input.kind,
              p_expected_open_cents: input.expectedOpenCents,
              p_rest_note: input.kind === 'reduction' ? input.reason : null,
            }),
          )
        : await admin.rpc(
            'record_open_item_payment',
            rpcArgs('record_open_item_payment', {
              ...args,
              ...document,
              p_kind: input.kind,
              p_expected_balance_cents: input.expectedBalanceCents,
            }),
          ),
    );
    if (result.success || result.error !== 'open_amount_changed') return result;
    const balance = await readItemBalance(userId, orgId, input.side, input.invoiceId);
    return balance ? { ...result, balance } : result;
  } catch (error) {
    logError('recordOpenItemPayment failed', error);
    return { success: false, error: 'unexpected_error' };
  }
}

export async function setOffCredit(
  rawInput: z.input<typeof offset>,
): Promise<ActionResult<{ entryId?: string }> | (ActionFailure & { amounts: SetOffAmounts })> {
  const parsed = offset.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { userId, orgId } = caller.context;
    const input = parsed.data;
    const result = saved(
      'supplier',
      [input.invoiceId, input.creditNoteId],
      await createSupabaseAdminClient().rpc('set_off_shown_supplier_credit', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_attempt_key: input.attemptKey,
        p_credit_note_id: input.creditNoteId,
        p_supplier_invoice_id: input.invoiceId,
        p_amount_cents: input.amountCents,
        p_expected_credit_cents: input.expectedCreditCents,
        p_expected_open_cents: input.expectedOpenCents,
      }),
    );
    if (result.success || result.error !== 'open_amount_changed') return result;
    const [credit, invoice] = await Promise.all([
      readItemBalance(userId, orgId, 'supplier', input.creditNoteId),
      readItemBalance(userId, orgId, 'supplier', input.invoiceId),
    ]);
    if (!credit || !invoice) return result;
    return { ...result, amounts: { creditCents: credit.creditCents, openCents: invoice.openCents } };
  } catch (error) {
    logError('setOffCredit failed', error);
    return { success: false, error: 'unexpected_error' };
  }
}

export async function listSetOffInvoices(
  creditNoteId: string,
): Promise<ActionResult<{ invoices: SetOffInvoice[] }>> {
  const parsed = uuidSchema.safeParse(creditNoteId);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { userId, orgId } = caller.context;
    const invoices = await readSetOffChoices(userId, orgId, parsed.data);
    return invoices.length ? { success: true, invoices } : { success: false, error: 'set_off_not_found' };
  } catch (error) {
    logError('listSetOffInvoices failed', error);
    return { success: false, error: 'load_failed' };
  }
}
