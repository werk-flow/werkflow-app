'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int().positive();
const paid = {
  attemptKey: uuidSchema,
  invoiceId: uuidSchema,
  amountCents: cents,
  side: z.enum(['customer', 'supplier']),
  day: z.iso.date(),
};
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
  ]),
);

function saved(
  invoiceId: string | null,
  { data, error }: { data: string | null; error: { message: string } | null },
): ActionResult {
  const stale =
    error?.message === 'open_amount_changed' ||
    error?.message === 'payment_exceeds_claim' ||
    error?.message === 'refund_exceeds_credit';
  if (!stale && (error || !uuidSchema.safeParse(data).success))
    return refused(error, 'save_failed', 'Open item write failed');
  revalidatePath('/rechnungen/offene-posten');
  if (invoiceId) revalidatePath('/rechnungen/' + invoiceId);
  return error ? refused(error, 'save_failed', 'Open item write failed') : { success: true };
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
        customer ? input.invoiceId : null,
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
      customer ? input.invoiceId : null,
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
