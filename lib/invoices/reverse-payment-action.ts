'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const reversal = z.object({
  invoiceId: uuidSchema,
  paymentId: uuidSchema,
  side: z.enum(['supplier', 'customer']).default('customer'),
  attemptKey: uuidSchema,
  day: z.iso.date(),
  reason: z.string().trim().min(1),
});
const refused = writeRefusalFor(new Set(['not_authorized', 'invalid_input', 'payment_not_reversible']));

export async function reverseInvoicePayment(
  rawInput: z.input<typeof reversal>,
): Promise<ActionResult<{ entryId?: string }>> {
  const parsed = reversal.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    const { orgId, userId, isManagerOrAbove } = caller.context;
    if (!isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { invoiceId, paymentId, attemptKey, day, reason } = parsed.data;
    const admin = createSupabaseAdminClient();
    // Match the immutable original on the requested side, including on an exact replay.
    const supplier = parsed.data.side === 'supplier';
    const entry = await admin
      .from('invoice_payments')
      .select('id')
      .eq('organization_id', orgId)
      .eq(supplier ? 'supplier_invoice_id' : 'invoice_id', invoiceId)
      .eq('id', paymentId)
      .is(supplier ? 'invoice_id' : 'supplier_invoice_id', null)
      .is('reverses_payment_id', null)
      .maybeSingle();
    if (entry.error) throw entry.error;
    if (!entry.data) return { success: false, error: 'invoice_not_found' };
    const { data, error } = await admin.rpc('reverse_invoice_payment', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_payment_id: entry.data.id,
      p_attempt_key: attemptKey,
      p_payment_date: day,
      p_reason: reason,
    });
    const saved = !error && uuidSchema.safeParse(data).success;
    if (
      saved ||
      (supplier && error?.message === 'attempt_changed') ||
      error?.message === 'payment_not_reversible'
    ) {
      revalidatePath('/rechnungen/offene-posten');
      revalidatePath(supplier ? incomingRecordHref(invoiceId) : '/rechnungen/' + invoiceId);
    }
    if (!saved) return refused(error, 'unexpected_error', 'Reverse invoice payment failed');
    return supplier ? { success: true, entryId: paymentId } : { success: true };
  } catch (error) {
    logError('reverseInvoicePayment failed', error);
    return { success: false, error: 'unexpected_error' };
  }
}
