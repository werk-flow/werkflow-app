'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int().positive();
const entry = { attemptKey: uuidSchema, invoiceId: uuidSchema, amountCents: cents };
const offset = z.object({ ...entry, creditNoteId: uuidSchema });
const paid = { ...entry, side: z.enum(['customer', 'supplier']), day: z.iso.date() };
const payment = z.union([
  z.object({ ...paid, kind: z.enum(['payment', 'refund']) }),
  z.object({ ...paid, kind: z.literal('skonto'), expectedOpenCents: cents }),
  z.object({
    ...paid,
    kind: z.literal('reduction'),
    expectedOpenCents: cents,
    reason: z.string().trim().min(1),
  }),
]);
const invoice = z.object({
  supplier_invoice_id: uuidSchema,
  invoice_number: z.string().nullable(),
  due_date: z.iso.date().nullable(),
  open_cents: cents,
});
export type SetOffInvoice = z.output<typeof invoice>;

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
    'credit_note_not_approved',
    'supplier_invoice_not_approved',
    'not_a_credit_note',
    'supplier_invoice_is_credit_note',
    'supplier_mismatch',
    'set_off_exceeds_open',
    'open_amount_changed',
    'set_off_not_found',
    'supplier_invoice_set_off',
  ]),
);

function saved({ data, error }: { data: string | null; error: { message: string } | null }): ActionResult {
  if (error || !uuidSchema.safeParse(data).success)
    return refused(error, 'save_failed', 'Open item write failed');
  revalidatePath('/rechnungen/offene-posten');
  return { success: true };
}

export async function recordOpenItemPayment(rawInput: z.input<typeof payment>): Promise<ActionResult> {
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
    if (input.kind === 'skonto' || input.kind === 'reduction') {
      return saved(
        await admin.rpc(
          'record_payment_with_rest',
          rpcArgs('record_payment_with_rest', {
            ...args,
            p_invoice_id: customer ? input.invoiceId : null,
            p_supplier_invoice_id: customer ? null : input.invoiceId,
            p_rest_kind: input.kind,
            p_expected_open_cents: input.expectedOpenCents,
            p_rest_note: input.kind === 'reduction' ? input.reason : null,
          }),
        ),
      );
    }
    return saved(
      customer
        ? await admin.rpc('record_invoice_payment', {
            ...args,
            p_kind: input.kind,
            p_invoice_id: input.invoiceId,
          })
        : await admin.rpc('record_supplier_invoice_payment', {
            ...args,
            p_kind: input.kind,
            p_supplier_invoice_id: input.invoiceId,
          }),
    );
  } catch (error) {
    logError('recordOpenItemPayment failed', error);
    return { success: false, error: 'unexpected_error' };
  }
}

export async function setOffCredit(rawInput: z.input<typeof offset>): Promise<ActionResult> {
  const parsed = offset.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { userId, orgId } = caller.context;
    const input = parsed.data;
    return saved(
      await createSupabaseAdminClient().rpc('set_off_supplier_credit', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_attempt_key: input.attemptKey,
        p_credit_note_id: input.creditNoteId,
        p_supplier_invoice_id: input.invoiceId,
        p_amount_cents: input.amountCents,
      }),
    );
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
    const admin = createSupabaseAdminClient();
    // The function orders by link, due day and id. Keep its proposal first across pages.
    const { data, error } = await readCompleteRows(
      (from, to) =>
        admin
          .rpc('list_set_off_invoices', {
            p_actor_id: userId,
            p_organization_id: orgId,
            p_credit_note_id: parsed.data,
          })
          .range(from, to),
      LIST_ROW_CAP,
    );
    const rows = z.array(invoice).safeParse(data);
    if (error || !rows.success) return refused(error, 'load_failed', 'listSetOffInvoices failed');
    if (!rows.data.length) return { success: false, error: 'set_off_not_found' };
    return { success: true, invoices: rows.data };
  } catch (error) {
    logError('listSetOffInvoices failed', error);
    return { success: false, error: 'unexpected_error' };
  }
}
